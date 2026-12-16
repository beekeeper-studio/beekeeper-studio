import * as msal from '@azure/msal-node';
import axios, {AxiosResponse} from 'axios';
import {wait} from '@shared/lib/wait';
import rawLog from '@bksLogger';
import {TokenCache} from '@/common/appdb/models/token_cache';
import globals from '@/common/globals';
import {AzureAuthOptions, AzureAuthType} from '../types';
import {spawn} from 'child_process'
import {getEntraOptions} from "@/lib/db/clients/utils";
import {IDbConnectionServer} from "@/lib/db/backendTypes";
import BksConfig from '@/common/bksConfig';
import platformInfo from "@/common/platform_info";

const log = rawLog.scope('auth/azure');

type CloudTokenResponse = {
  cloud_token: CloudToken,
  errors: [],
  status: number,
  success: boolean
}

type Response = AxiosResponse<CloudTokenResponse, any>;

export interface CloudToken {
  id: string,
  created_at: string,
  updated_at: string,
  params: string,
  status: string,
  url: string,
  fulfillment_url: string
}

export interface AuthConfig {
  type: string,
  options: {
    clientId?: string,
    token?: string,
    password?: string,
    userName?: string,
    tenantId?: string,
    msiEndpoint?: string,
    clientSecret?: string,
    credential?: AzureTokenCredential
  }
}

export interface AuthOptions {
  password?: string,
  userName?: string,
  tenantId?: string,
  clientId?: string,
  msiEndpoint?: string,
  clientSecret?: string
  cliPath?: string,
  signal?: AbortSignal
}

// Based on https://github.com/Azure/azure-sdk-for-js/blob/main/sdk/identity/identity/samples/AzureIdentityExamples.md#custom-credentials
export interface AzureAccessToken {
  token: string,
  expiresOnTimestamp: number
}

export interface AzureTokenCredential {
  getToken(scopes: string | string[]): Promise<AzureAccessToken>
}

function runAzGetAccessToken(cliPath: string, targetArgs: string[]): Promise<AzureAccessToken> {
  return new Promise<AzureAccessToken>((resolve, reject) => {
    const commandArgs = [
      'account',
      'get-access-token',
      ...targetArgs,
      '--output',
      'json'
    ];

    if (platformInfo.isWindows && /["\r\n]/.test(cliPath)) {
      throw new Error('Invalid azure CLI Path');
    }

    // spawn doesn't launch .cmd files, they need a shell, so we manually spawn
    // cmd to all .cmd files to be run on windows, but not allow for escaping into
    // the shell :)
    const proc = platformInfo.isWindows
      ? spawn('cmd.exe', ['/d', '/s', '/c', `""${cliPath}" ${commandArgs.join(' ')}"`], { shell: false, windowsVerbatimArguments: true })
      : spawn(cliPath, commandArgs, { shell: false });

    let stdout = '';
    let stderr = '';

    proc.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
    });

    proc.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    proc.on('error', (err) => {
      reject(err);
    });

    proc.on('close', (code) => {
      if (code === 0) {
        try {
          const tokenData = JSON.parse(stdout);
          const expiresOnTimestamp = tokenData.expires_on
            ? Number(tokenData.expires_on) * 1000
            : new Date(tokenData.expiresOn).getTime();
          resolve({ token: tokenData.accessToken, expiresOnTimestamp });
        } catch (err) {
          reject(new Error(`Failed to parse token JSON: ${err}\nRaw output: ${stdout}`));
        }
      } else {
        reject(new Error(`Azure CLI exited with code ${code}\nSTDERR: ${stderr}\nSTDOUT: ${stdout}`));
      }
    });
  });
}

function toAzureAccessToken(result: msal.AuthenticationResult): AzureAccessToken {
  // A missing expiry yields NaN, which credentials treat as "don't cache".
  return { token: result.accessToken, expiresOnTimestamp: result.expiresOn ? result.expiresOn.getTime() : NaN };
}

export class AzureCliTokenCredential implements AzureTokenCredential {
  private cached?: { scopes: string, token: AzureAccessToken };

  constructor(private cliPath: string) {
    if (!cliPath) {
      throw new Error('AZ command not specified');
    }
  }

  // Tedious re runs this when getting new connections for the pool, so it will refresh the token for us
  async getToken(scopes: string | string[]): Promise<AzureAccessToken> {
    const scopeList = Array.isArray(scopes) ? scopes : [scopes];
    const key = scopeList.join(' ');
    // Refresh a few minutes early so a token can't expire mid-login.
    if (this.cached?.scopes === key && this.cached.token.expiresOnTimestamp - 5 * 60 * 1000 > Date.now()) {
      return this.cached.token;
    }

    const token = await runAzGetAccessToken(this.cliPath, ['--scope', ...scopeList]);
    this.cached = Number.isFinite(token.expiresOnTimestamp) ? { scopes: key, token } : undefined;
    return token;
  }
}

// Hands out a cached token and fetches a new one once it is close to expiring. Pools open
// connections long after the initial connect (e.g. after the app sat idle), so a token
// captured once at connect time would be expired by then -- see #5128.
export class RefreshingTokenCredential implements AzureTokenCredential {
  private cached?: AzureAccessToken;
  private pending?: Promise<AzureAccessToken>;

  constructor(private fetchToken: () => Promise<AzureAccessToken>) {}

  async getToken(_scopes?: string | string[]): Promise<AzureAccessToken> {
    // Refresh a few minutes early so a token can't expire mid-login.
    if (this.cached && this.cached.expiresOnTimestamp - 5 * 60 * 1000 > Date.now()) {
      return this.cached;
    }

    // A pool opens several connections at once; share a single fetch between them.
    if (!this.pending) {
      this.pending = this.fetchToken()
        .then((token) => {
          this.cached = Number.isFinite(token.expiresOnTimestamp) ? token : undefined;
          return token;
        })
        .finally(() => {
          this.pending = undefined;
        });
    }
    return this.pending;
  }
}

let localCache: TokenCache;

const cachePlugin = {
  beforeCacheAccess: async (cacheContext: msal.TokenCacheContext): Promise<void> => {
    cacheContext.tokenCache.deserialize(localCache.cache)
  },
  afterCacheAccess: async (cacheContext: msal.TokenCacheContext): Promise<void> => {
    if (cacheContext.cacheHasChanged) {
      localCache.cache = cacheContext.tokenCache.serialize();
      localCache.save();
    }
  }
}

export class AzureAuthService {
  private pca: msal.PublicClientApplication;

  private signal?: AbortSignal;

  private authId?: number;

  // Set by configDB for auth types whose token can be re-fetched (SSO, az CLI).
  public tokenCredential?: AzureTokenCredential;

  public async init(authId: number) {
    if (!authId) {
      throw new Error("No TokenCache entry found in database");
    }

    this.authId = authId;
    localCache = await TokenCache.findOneBy({ id: authId });

    const clientConfig = {
     auth: {
       clientId: globals.clientId
     },
     cache: {
       cachePlugin
     }
    };

    log.debug('Creating PCA');
    this.pca = new msal.PublicClientApplication(clientConfig);
  }

  public async configDB(server: IDbConnectionServer, config: any){
    await this.init(server.config.authId)

    const options = getEntraOptions(server, { signal: 0 })
    const authType = server.config.azureAuthOptions.azureAuthType

    this.tokenCredential = this.createTokenCredential(authType, options);
    if (this.tokenCredential) {
      // Fetched up front so sign-in problems surface on connect. Connectors use
      // tokenCredential to get a fresh token for connections opened later.
      config.password = (await this.tokenCredential.getToken(globals.azureCloudScopes)).token
    } else {
      const authentication = await this.auth(authType, options);
      config.password = authentication.options.token
    }
    config.ssl = {}
    return config;
  }

  public createTokenCredential(authType: AzureAuthType, options: AuthOptions): AzureTokenCredential | null {
    switch (authType) {
      case AzureAuthType.AccessToken:
        return new RefreshingTokenCredential(() => this.getSsoAccessToken(options.signal));
      case AzureAuthType.CLI:
        if (!options?.cliPath) {
          throw new Error('AZ command not specified');
        }
        return new RefreshingTokenCredential(
          () => runAzGetAccessToken(options.cliPath, ['--resource', BksConfig.azure.azSQLLoginScope])
        );
      default:
        return null;
    }
  }

  // Always returns a new token (silent refresh, or browser sign-in if that fails) rather
  // than one captured earlier.
  public async getSsoAccessToken(signal?: AbortSignal): Promise<AzureAccessToken> {
    // localCache is shared by every AzureAuthService, so reload this connection's entry
    // in case another connection has initialised a different one since.
    await this.init(this.authId);
    this.signal = signal;
    return await this.ssoAccessToken();
  }

  public async auth(authType: AzureAuthType, options: AuthOptions): Promise<AuthConfig> {
    this.signal = options.signal;
    switch (authType) {
      case AzureAuthType.AccessToken:
        return await this.accessToken();
      case AzureAuthType.Password:
        return this.password(options);
      case AzureAuthType.MSIVM:
        return this.msiVM(options);
      case AzureAuthType.ServicePrincipalSecret:
        return this.servicePrincipal(options);
      case AzureAuthType.CLI:
        return await this.getAzureCLIToken(options);
      case AzureAuthType.Default:
      default:
        return this.default();
    }
  }

  public static async ssoSignOut(authId: number) {
    const service = new AzureAuthService();
    await service.init(authId);
    await service.signOut();
  }

  private servicePrincipal(options: AuthOptions): AuthConfig {
    return {
      type: 'azure-active-directory-service-principal-secret',
      options: {
        clientId: options.clientId,
        clientSecret: options.clientSecret,
        tenantId: options.tenantId
      }
    }
  }

  private msiVM(options: AuthOptions): AuthConfig {
    return {
      type: 'azure-active-directory-msi-vm',
      options: {
        clientId: globals.clientId,
        msiEndpoint: options.msiEndpoint
      }
    }
  }

  private password(options: AuthOptions): AuthConfig {
    return {
      type: 'azure-active-directory-password',
      options: {
        userName: options.userName,
        password: options.password,
        clientId: globals.clientId,
        tenantId: options.tenantId
      }
    }
  }

  private default(): AuthConfig {
    return {
      type: 'azure-active-directory-default',
      options: {
        clientId: globals.clientId
      }
    }
  }

  private async getAzureCLIToken(options: AzureAuthOptions): Promise<AuthConfig> {
    if (!options?.cliPath) {
      throw new Error('AZ command not specified');
    }

    const { token } = await runAzGetAccessToken(options.cliPath, ['--resource', BksConfig.azure.azSQLLoginScope]);
    return {
      type: 'azure-active-directory-access-token',
      options: { token }
    };
  }

  private async accessToken(): Promise<AuthConfig> {
    const { token } = await this.ssoAccessToken();
    return {
      type: 'azure-active-directory-access-token',
      options: { token }
    };
  }

  private async ssoAccessToken(): Promise<AzureAccessToken> {
    const refreshToken = await this.tryRefresh();
    if (refreshToken) {
      return refreshToken;
    }
    log.debug('Getting beekeeper cloud token');
    const res = await axios.post(globals.azureCloudTokenUrl) as Response;

    const beekeeperCloudToken = res.data?.cloud_token;
    const authCodeUrlParams: msal.AuthorizationUrlRequest = {
      scopes: globals.azureCloudScopes,
      redirectUri: beekeeperCloudToken.fulfillment_url,
      state: beekeeperCloudToken.id,
      prompt: BksConfig.azure.ssoPrompt
    };
    const authUrl = await this.pca.getAuthCodeUrl(authCodeUrlParams);

    log.debug('Getting auth code')

    process.parentPort.postMessage({ type: 'openExternal', url: authUrl });

    const result = await this.checkStatus(beekeeperCloudToken.url);
    if (!result || result?.data?.cloud_token?.status !== 'fulfilled') {
      throw new Error(`Looks like you didn't sign in on your browser. Please try again.`);
    }
    await axios.put(beekeeperCloudToken.url, { status: 'claimed' });

    const params = result.data.cloud_token.params;
    const code = params['code'];

    if (code) {
      const tokenRequest = {
        code: code,
        scopes: globals.azureCloudScopes,
        redirectUri: beekeeperCloudToken.fulfillment_url,
        state: beekeeperCloudToken.id
      };

      const tokenResponse = await this.pca.acquireTokenByCode(tokenRequest)

      localCache.homeId = tokenResponse.account.homeAccountId;
      localCache.name = tokenResponse.account.name;
      localCache.save();
      return toAzureAccessToken(tokenResponse);
    }

    throw new Error('No authorization code returned from sign-in. Please try again.');
  }

  public async signOut() {
    const tokenCache = this.pca.getTokenCache();
    const account = await tokenCache.getAccountByHomeId(localCache.homeId);
    await this.pca.signOut({ account })
    await localCache.remove()
  }

  private async tryRefresh(): Promise<AzureAccessToken | null> {
    const tokenCache = this.pca.getTokenCache();
    const account = await tokenCache.getAccountByHomeId(localCache.homeId);

    if (!account) {
      return null;
    }

    let refreshTokenResponse: msal.AuthenticationResult;

    try {
      refreshTokenResponse = await this.pca.acquireTokenSilent({
        account: account,
        scopes: globals.azureCloudScopes,
        forceRefresh: true
      });
    } catch {
      log.info('refresh failed');
      return null;
    }

    if (refreshTokenResponse) {
      return toAzureAccessToken(refreshTokenResponse);
    }

    return null;
  }

  private async checkStatus(url: string): Promise<Response> {
    this.checkAbortSignal();
    const result = await axios.get(url) as Response;
    if (result?.data?.cloud_token?.status !== 'fulfilled') {
      await wait(2000);
      return await this.checkStatus(url);
    } else {
      return result;
    }
  }

  private checkAbortSignal() {
    if (!this.signal) return;
    if (this.signal.aborted) {
      throw new Error("Aborted");
    }
  }
}
