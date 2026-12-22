import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Azure AD SSO tokens used to be fetched once at connect and handed to the driver as a
// static value, so connections the pool opened after the token expired (e.g. after an
// idle session) failed with "Token is expired" -- #5128. These specs pin the credential
// that replaced it: cached while valid, re-fetched shortly before expiry.

const { acquireTokenSilent } = vi.hoisted(() => ({ acquireTokenSilent: vi.fn() }));

// Heavy modules pulled by azure.ts. MSAL is replaced by a fake that already holds a
// signed-in account, so a token request goes through the silent refresh path.
vi.mock("@azure/msal-node", () => ({
  PublicClientApplication: class {
    getTokenCache() {
      return { getAccountByHomeId: async () => ({ homeAccountId: "home-id" }) };
    }
    acquireTokenSilent = acquireTokenSilent;
  },
}));
vi.mock("@/common/appdb/models/token_cache", () => ({
  TokenCache: { findOneBy: vi.fn(async () => ({ id: 1, homeId: "home-id", cache: "" })) },
}));
vi.mock("axios", () => ({ default: {} }));

import { AzureAuthService, RefreshingTokenCredential } from "@/lib/db/authentication/azure";
import { AzureAuthType } from "@/lib/db/types";

const NOW = new Date("2026-01-01T12:00:00Z").getTime();
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

function token(value: string, expiresInMs: number) {
  return { token: value, expiresOnTimestamp: Date.now() + expiresInMs };
}

describe("RefreshingTokenCredential", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the cached token while it is still valid", async () => {
    const fetchToken = vi.fn(async () => token("first", HOUR));
    const credential = new RefreshingTokenCredential(fetchToken);

    expect((await credential.getToken()).token).toBe("first");
    vi.setSystemTime(NOW + 30 * MINUTE);
    expect((await credential.getToken()).token).toBe("first");
    expect(fetchToken).toHaveBeenCalledTimes(1);
  });

  it("fetches a new token once the cached one is about to expire", async () => {
    const fetchToken = vi
      .fn()
      .mockImplementationOnce(async () => token("first", HOUR))
      .mockImplementationOnce(async () => token("second", HOUR));
    const credential = new RefreshingTokenCredential(fetchToken);

    expect((await credential.getToken()).token).toBe("first");
    // Inside the 5 minute margin before expiry.
    vi.setSystemTime(NOW + HOUR - 4 * MINUTE);
    expect((await credential.getToken()).token).toBe("second");
    expect(fetchToken).toHaveBeenCalledTimes(2);
  });

  it("fetches a new token after a long idle period", async () => {
    const fetchToken = vi
      .fn()
      .mockImplementationOnce(async () => token("first", HOUR))
      .mockImplementationOnce(async () => token("second", HOUR));
    const credential = new RefreshingTokenCredential(fetchToken);

    await credential.getToken();
    vi.setSystemTime(NOW + 8 * HOUR);
    expect((await credential.getToken()).token).toBe("second");
  });

  it("shares one fetch between concurrent callers", async () => {
    let resolve: (t: { token: string, expiresOnTimestamp: number }) => void;
    const fetchToken = vi.fn(() => new Promise<{ token: string, expiresOnTimestamp: number }>((r) => (resolve = r)));
    const credential = new RefreshingTokenCredential(fetchToken);

    // A pool opening several connections at once must not start several sign-ins.
    const pending = [credential.getToken(), credential.getToken(), credential.getToken()];
    resolve(token("shared", HOUR));
    const results = await Promise.all(pending);

    expect(fetchToken).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.token)).toEqual(["shared", "shared", "shared"]);
  });

  it("retries after a failed fetch instead of caching the failure", async () => {
    const fetchToken = vi
      .fn()
      .mockImplementationOnce(async () => { throw new Error("network down"); })
      .mockImplementationOnce(async () => token("recovered", HOUR));
    const credential = new RefreshingTokenCredential(fetchToken);

    await expect(credential.getToken()).rejects.toThrow("network down");
    expect((await credential.getToken()).token).toBe("recovered");
  });

  it("does not cache a token without a usable expiry", async () => {
    const fetchToken = vi.fn(async () => ({ token: "no-expiry", expiresOnTimestamp: NaN }));
    const credential = new RefreshingTokenCredential(fetchToken);

    await credential.getToken();
    await credential.getToken();
    expect(fetchToken).toHaveBeenCalledTimes(2);
  });
});

describe("AzureAuthService.createTokenCredential", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    acquireTokenSilent.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("SSO: gets a fresh token from MSAL once the first one has expired", async () => {
    acquireTokenSilent
      .mockResolvedValueOnce({ accessToken: "sso-first", expiresOn: new Date(NOW + HOUR) })
      .mockResolvedValueOnce({ accessToken: "sso-second", expiresOn: new Date(NOW + 3 * HOUR) });

    const service = new AzureAuthService();
    await service.init(1);
    const credential = service.createTokenCredential(AzureAuthType.AccessToken, {});

    expect((await credential.getToken()).token).toBe("sso-first");

    // The pool opens a new connection after the session sat idle past expiry.
    vi.setSystemTime(NOW + 2 * HOUR);
    expect((await credential.getToken()).token).toBe("sso-second");

    expect(acquireTokenSilent).toHaveBeenCalledTimes(2);
    expect(acquireTokenSilent).toHaveBeenLastCalledWith(expect.objectContaining({ forceRefresh: true }));
  });

  it("returns no credential for auth types the driver handles itself", async () => {
    const service = new AzureAuthService();
    await service.init(1);

    expect(service.createTokenCredential(AzureAuthType.ServicePrincipalSecret, {})).toBeNull();
    expect(service.createTokenCredential(AzureAuthType.MSIVM, {})).toBeNull();
  });

  it("CLI: requires the az command path", async () => {
    const service = new AzureAuthService();
    await service.init(1);

    expect(() => service.createTokenCredential(AzureAuthType.CLI, {})).toThrow("AZ command not specified");
  });
});
