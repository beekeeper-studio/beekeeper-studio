import yargs from 'yargs-parser'
import _ from 'lodash'
import { existsSync } from 'fs'
import { resolve, join } from 'path'
import { IPlatformInfo } from '../IPlatformInfo'
import { BksVersion } from '@/lib/license'
import { isMsiInstall } from '@/common/msiInstall'
import { resolveCliSocketPath } from '@beekeeperstudio/rpc'


// TODO: Automatically enable wayland without flags once
// we're confident it will 'just work' for all Wayland users.
const p = process

export function resolveAppVersion(appVersion): BksVersion {
  const [major, minor, patch, channelVersion] = appVersion.split('.')

  if(!patch?.includes('-')) {
    // no -beta or -alpha
    return { major: Number(major), minor: Number(minor), patch: Number(patch), channel: 'stable' }
  }

  const [ realPatch, channel ] = patch.split('-')

  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(realPatch),
    channel,
    channelRelease: Number(channelVersion || 0)
  }

}

const VALID = ['error', 'warn', 'info', 'verbose', 'debug', 'silly'];

export function resolveLevel(env: any, isDev = false) {
  const override = env.BKS_LOG_LEVEL?.toLowerCase() || undefined;
  if (override && (VALID as string[]).includes(override)) return override;
  if (env.NODE_ENV === 'development' || env.DEBUG || isDev) return 'silly';
  return 'warn';
}


export function mainPlatformInfo(): IPlatformInfo {

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const e = require('electron')
  const platform = p.env.OS_OVERRIDE ? p.env.OS_OVERRIDE : p.platform
  const testMode = p.env.TEST_MODE ? true : false
  const isDevEnv = testMode ? false : !e.app.isPackaged;
  const isWindows = platform === 'win32'
  const isMac = platform === 'darwin'
  const isArm = p.arch.startsWith('arm')
  // process.arch reports x64 in this case, so isArm is false.
  const runningUnderArm64Translation = testMode ? false : !!e.app.runningUnderARM64Translation
  const easyPlatform = isWindows ? 'windows' : (isMac ? 'mac' : 'linux')
  const locale = testMode ? 'test' : e.app.getLocale();

  const updatesDisabled = !!p.env.BEEKEEPER_DISABLE_UPDATES

  // previous builds of Beekeeper Studio required native libs for Oracle,
  // but now it should work on all platforms
  const oracleSupported = true
  // Oracle publishes no Instant Client for Windows ARM64, and node-oracledb
  // ships no thick-mode binary for it, so Oracle connects in thin mode there.
  const oracleInstantClientSupported = !(isWindows && p.arch === 'arm64')

  const resourcesPath = isDevEnv ? resolve('./extra_resources') : resolve(p.resourcesPath)
  const bksDirectory = isDevEnv ? resolve("./build") : join(resourcesPath, "bin");
  let userDirectory = testMode ? './tmp' : e.app.getPath("userData")
  const downloadsDirectory = testMode ? './tmp' : e.app.getPath('downloads')
  const homeDirectory = testMode ? './tmp' : e.app.getPath('home')
  if (p.env.PORTABLE_EXECUTABLE_DIR) {
    userDirectory = join(p.env.PORTABLE_EXECUTABLE_DIR, 'beekeeper_studio_data')
  }
  const pluginsDirectory = join(userDirectory, 'plugins')
  const driverDepsDirectory = join(userDirectory, 'driver-deps')
  const themesDirectory = join(userDirectory, 'themes')
  const builtinThemesDirectory = isDevEnv
    ? resolve("./public/themes")
    : join(__dirname, "renderer", "themes");

  const sessionType = p.env.XDG_SESSION_TYPE

  // `electron <app path>` (dev, and the e2e tests) puts the app path at
  // argv[1]; a packaged build doesn't. Keying this off isDevEnv missed test
  // mode, where the app read its own entry script as a URL to open on launch.
  const slice = p.defaultApp ? 2 : 1
  const parsedArgs = yargs(p.argv.slice(slice))
  const appVersion = testMode ? '0.0.0' : e.app.getVersion()

  const parsedAppVersion = resolveAppVersion(appVersion)
  function isWaylandMode() {
    return parsedArgs['ozone-platform-hint'] === 'auto' &&
      sessionType === 'wayland' && !isWindows && !isMac
  }
   return {
    isWindows, isMac, isArm, runningUnderArm64Translation,
    oracleSupported, oracleInstantClientSupported,
    parsedArgs,
    isLinux: !isWindows && !isMac,
    sessionType,
    isWayland: isWaylandMode(),
    isSnap: p.env.ELECTRON_SNAP,
    isFlatpak: !!p.env.FLATPAK_ID || existsSync('/.flatpak-info'),
    isPortable: isWindows && p.env.PORTABLE_EXECUTABLE_DIR,
    isMsi: isWindows && !isDevEnv && !testMode && isMsiInstall(p.execPath),
    isDevelopment: isDevEnv,
    isAppImage: !!process.env.APPIMAGE,
    isAppImageLauncher: process.env.DESKTOPINTEGRATION === 'AppImageLauncher',
    sshAuthSock: p.env.SSH_AUTH_SOCK,
    sshConfigExists: existsSync(join(homeDirectory, '.ssh', 'config')),
    defaultSshIdentityFile: ['id_ed25519', 'id_ecdsa', 'id_rsa', 'id_dsa']
      .map((name) => join(homeDirectory, '.ssh', name))
      .find((path) => existsSync(path)) || '',
    environment: p.env.NODE_ENV,
    resourcesPath,
    env: {
      development: isDevEnv,
      test: testMode,
      production: !isDevEnv && !testMode
    },
    debugEnabled: !!p.env.DEBUG,
    DEBUG: p.env.DEBUG,
    platform: easyPlatform,
    userDirectory,
    downloadsDirectory,
    homeDirectory,
    pluginsDirectory,
    builtinThemesDirectory,
    themesDirectory,
    driverDepsDirectory,
    testMode,
    appDbPath: join(userDirectory, isDevEnv ? 'app-dev.db' : 'app.db'),
    cliSocketPath: resolveCliSocketPath({ userDirectory, isWindows, isDevelopment: isDevEnv }),
    bksPath: join(bksDirectory, isWindows ? "bks.cmd" : "bks"),
    updatesDisabled,
    appVersion,
    parsedAppVersion,
    // cloudUrl: isDevEnv ? 'https://staging.beekeeperstudio.io' : 'https://app.beekeeperstudio.io',
    // cloudUrl: 'https://app.beekeeperstudio.io',
    locale,
    // Resolved here once so main, utility, and renderer all read the same
    // value: main consumes platformInfo directly, utility receives it as a
    // JSON env var when forked, renderer fetches it over IPC.
    logLevel: resolveLevel(p.env, isDevEnv),

    cloudUrl: isDevEnv ? 'http://localhost:3000' : 'https://app.beekeeperstudio.io'
  }
}

