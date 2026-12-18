import { join, resolve } from 'path'
import { IPlatformInfo } from '@/common/IPlatformInfo'
import { resolveAppVersion, resolveLevel } from '@/common/platform_info/mainPlatformInfo'
import { EngineOptions } from './options'

/**
 * platformInfo for the web engine and its per-user workers. The desktop app
 * builds this from Electron's `app`; here there is no Electron, and every
 * path points inside the engine's data directory (per user for workers), never
 * at the server's own home directory.
 */
export function webPlatformInfo(options: EngineOptions, userDirectory: string): IPlatformInfo {
  const p = process
  const isDevelopment = options.development
  const appVersion = options.appVersion
  return {
    isWindows: false,
    isMac: false,
    isArm: p.arch.startsWith('arm'),
    runningUnderArm64Translation: false,
    oracleSupported: true,
    oracleInstantClientSupported: false,
    parsedArgs: { _: [] },
    isLinux: true,
    sessionType: undefined,
    isWayland: false,
    isSnap: undefined,
    isFlatpak: false,
    isPortable: undefined,
    isMsi: false,
    isDevelopment,
    isAppImage: false,
    isAppImageLauncher: false,
    // The engine runs on a server: the visitor has no ssh-agent or ssh config there.
    sshAuthSock: undefined,
    sshConfigExists: false,
    defaultSshIdentityFile: '',
    environment: isDevelopment ? 'development' : 'production',
    resourcesPath: resolve(options.distDir, '..', 'extra_resources'),
    env: {
      development: isDevelopment,
      test: false,
      production: !isDevelopment,
    },
    debugEnabled: !!p.env.DEBUG,
    DEBUG: p.env.DEBUG,
    platform: 'linux',
    userDirectory,
    downloadsDirectory: join(userDirectory, 'downloads'),
    homeDirectory: userDirectory,
    pluginsDirectory: join(userDirectory, 'plugins'),
    themesDirectory: join(userDirectory, 'themes'),
    builtinThemesDirectory: join(options.distDir, 'web', 'themes'),
    driverDepsDirectory: join(userDirectory, 'driver-deps'),
    testMode: false,
    appDbPath: join(userDirectory, 'app.db'),
    updatesDisabled: true,
    appVersion,
    parsedAppVersion: resolveAppVersion(appVersion),
    locale: 'en-US',
    logLevel: resolveLevel(p.env, isDevelopment),
    // The browser talks to the Rails API through the engine (same origin, no
    // CORS); workers call Rails directly.
    cloudUrl: options.railsUrl,
  }
}
