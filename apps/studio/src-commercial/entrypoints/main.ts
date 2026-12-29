'use strict'
import * as fs from 'fs'
import path from 'path'
import { app, protocol, ipcMain, clipboard, ClipboardItem } from 'electron'
import * as electron from 'electron'
import _ from 'lodash'
import log from '@bksLogger'

// eslint-disable-next-line
require('@electron/remote/main').initialize()
log.info("initializing background")

import MenuHandler from '@/background/NativeMenuBuilder'
import { IGroupedUserSettings, UserSetting } from '@/common/appdb/models/user_setting'
import Connection from '@/common/appdb/Connection'
import Migration from '@/migration/index'
import { buildWindow, getActiveWindows, getCurrentWindow, setConfirmWindowClose } from '@/background/WindowBuilder'
import platformInfo from '@/common/platform_info'
import bksConfig from '@/common/bksConfig'

import { AppEvent } from '@/common/AppEvent'
import { ProtocolBuilder } from '@/background/lib/electron/ProtocolBuilder';
import { uuidv4 } from '@/lib/uuid';
import installExtension, { VUEJS_DEVTOOLS } from 'electron-devtools-installer';
import { UtilProcMessage } from '@/types'
import { manageUpdates } from '@/background/update_manager'
import * as sms from 'source-map-support'
import { initializeSecurity } from '@/backend/lib/security'
import { initializeFileHelpers } from '@/backend/lib/FileHelpers'
import { safeOpenExternal } from '@/background/lib/electron/safeOpenExternal'
import { cliLaunchArgs } from '@/services/cliServer/args'
import { spawn } from 'child_process'

if (platformInfo.env.development || platformInfo.env.test) {
  sms.install()
}

// Lets tools drive the dev app over the Chrome DevTools Protocol, e.g. to take screenshots.
if (platformInfo.env.development && process.env.BKS_DEBUG_PORT) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env.BKS_DEBUG_PORT)
}

log.transports.console.level = platformInfo.logLevel;
log.transports.file.level = platformInfo.logLevel;

// `beekeeper-studio bks ...` runs the bundled bks command, then exits before any window opens.
const cliArgs = cliLaunchArgs()
const cliMode = cliArgs !== null
if (cliMode) {
  // Only bks's own output belongs on the terminal (the main logger already
  // silenced the console transport while the modules loaded).
  log.transports.console.level = false
  app.dock?.hide()
  const cliJs = platformInfo.isDevelopment
    ? path.resolve('dist/cli.js')
    : path.join(platformInfo.resourcesPath, 'bin', 'cli.js')
  const child = spawn(process.execPath, [cliJs, ...cliArgs], {
    stdio: 'inherit',
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      ...(platformInfo.isDevelopment ? { BKS_CLI_DEV: '1' } : {}),
    },
  })
  child.on('exit', (code, signal) => app.exit(code ?? (signal ? 1 : 0)))
  child.on('error', () => app.exit(1))
}

electron.nativeTheme.on('updated', () => {
  const dark = electron.nativeTheme.shouldUseDarkColors
  getActiveWindows().forEach((w) => w.send('systemUsesDarkColors', dark))
})

function initUserDirectory(d: string) {
  if (!fs.existsSync(d)) {
    fs.mkdirSync(d, { recursive: true })
  }
}

let utilityProcess: Electron.UtilityProcess
// Resolves once the current utility process has reported 'ready'. Anything
// that talks to the utility process awaits this, so the process can boot in
// the background while the window loads.
let utilityReady: Promise<void> | null = null
let newWindows: number[] = [];
let appReady = false
let pendingOpens: string[] = []

function createUtilityProcess(): Promise<void> {
  if (utilityReady) {
    return utilityReady;
  }

  const args = {
    bksPlatformInfo: JSON.stringify(platformInfo),
    bksConfigSource: JSON.stringify(bksConfig.source),
  }

  const proc = electron.utilityProcess.fork(
    path.join(__dirname, 'utility.js'),
    [],
    {
      env: { ...process.env, ...args },
      stdio: ['ignore', 'inherit', 'inherit'],
      serviceName: 'BeekeeperUtility'
    }
  );
  utilityProcess = proc;

  proc.on('exit', async (code) => {
    // if non zero exit code
    log.log("UTILITY DEAD", code)
    // a later requestPorts must start a new process rather than wait on this one
    if (utilityProcess === proc) {
      utilityProcess = null;
      utilityReady = null;
    }
    if (code) {
      log.info('Utility process died, restarting')
      await createUtilityProcess();
      createAndSendPorts(false, true);
    }
  })

  proc.on("message", (msg: UtilProcMessage) => {
    if (msg.type === 'openExternal') {
      safeOpenExternal(msg.url)
    } else if (msg.type === 'configChanged') {
      bksConfig.reload(msg.source);
      for (const w of getActiveWindows()) {
        w.send('bksConfigChanged', msg.source);
      }
    }
  })

  proc.postMessage({ type: 'init' });
  utilityReady = new Promise<void>((resolve, _reject) => {
    proc.on('message', (msg: UtilProcMessage) => {
      if (msg.type === 'ready') {
        resolve()
      }
    })
  })
  return utilityReady
}


const transports = [log.transports.console, log.transports.file]
if (platformInfo.isDevelopment || platformInfo.debugEnabled) {
  transports.forEach(t => t.level = 'silly')
} else {
  transports.forEach(t => t.level = 'warn')
}

const isDevelopment = platformInfo.isDevelopment

initUserDirectory(platformInfo.userDirectory)
log.info("initializing user ORM connection!")
const ormConnection = new Connection(platformInfo.appDbPath, false)
log.debug("ELECTRON BOOTING")
log.debug("####################################")

log.debug("Platform Information (Electron)")
log.debug(JSON.stringify(platformInfo, null, 2))
// Keep a global reference of the window object, if you don't, the window will
// be closed automatically when the JavaScript object is garbage collected.
let settings: IGroupedUserSettings
let menuHandler
log.debug("registering schema")
// Scheme must be registered before the app is ready
protocol.registerSchemesAsPrivileged([
  // stream: lets <video> play clips served from app:// (upgrade modal demos).
  {scheme: 'app', privileges: { secure: true, standard: true, stream: true } },
  {scheme: 'plugin', privileges: { secure: true, standard: true } },
  {scheme: 'theme', privileges: { secure: true, standard: true, corsEnabled: true } }
])
let initPromise: Promise<IGroupedUserSettings> | null = null

// callers can run concurrently (eg 'ready' and 'open-url'), so they all share
// one init, and all wait for it to actually finish before getting settings.
function initBasics() {
  if (!initPromise) initPromise = doInitBasics()
  return initPromise
}

async function doInitBasics() {
  await ormConnection.connect()
  console.log("LD_LIBRARY_PATH", process.env.LD_LIBRARY_PATH)
  log.info("running migrations!!")
  const migrator = new Migration(ormConnection, process.env.NODE_ENV)
  await migrator.run()


  log.debug("getting settings")
  settings = await UserSetting.all()

  if (settings.oracleInstantClient) {
    process.env['LD_LIBRARY_PATH'] = `${process.env.LD_LIBRARY_PATH}:${settings.oracleInstantClient.value}`
  }

  const defaultChannel = settings.useBeta.defaultValue === 'true' ? 'beta' : 'stable'
  // we should change the default channel based on the current app channel
  if (platformInfo.parsedAppVersion.channel !== defaultChannel) {
    settings.useBeta.defaultValue = platformInfo.parsedAppVersion.channel === 'beta' ? 'true' : 'false'
    log.debug("Updating the default channel to", platformInfo.parsedAppVersion.channel)
    await settings.useBeta.save()
  }

  log.debug("setting up the menu")
  menuHandler = new MenuHandler(electron, settings, bksConfig)
  menuHandler.initialize()
  log.debug("Building the window")
  log.debug("managing updates")
  manageUpdates(settings.useBeta.valueAsBool)
  ipcMain.on(AppEvent.openExternally, (_e: electron.IpcMainEvent, args: any[]) => {
    safeOpenExternal(args?.[0])
  })
  return settings
}

// Quit when all windows are closed.
app.on('window-all-closed', () => {
  // On macOS it is common for applications and their menu bar
  // to stay active until the user quits explicitly with Cmd + Q
  ipcMain.emit("disable-connection-menu-items");

  if (process.platform !== 'darwin') {
    app.quit()
  }
})

ipcMain.handle('platformInfo', () => {
  return platformInfo;
})

ipcMain.handle('bksConfigSource', () => {
  return bksConfig.source;
})

app.on('activate', async (_event, hasVisibleWindows) => {
  // On macOS it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  // 'activate' also fires on first launch, where the ready handler is still
  // building the initial window - don't race it with an empty one.
  if (!hasVisibleWindows && appReady) {
    if (!settings) throw "No settings initialized!"
    await createUtilityProcess()

    buildWindow(settings)
  }
})

// for sending ports to new windows
app.on('browser-window-created', (_event: electron.Event, window: electron.BrowserWindow) => {
  log.log('window created!!!');

  newWindows.push(window.id);
})

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.on('ready', async () => {
  // CLI mode exits on its own once the reply is printed. Opening a window here
  // would start a second copy of the app.
  if (cliMode) return

  if (isDevelopment && !process.env.IS_TEST) {

    // Per: www.npmjs.com/package/electron-devtools-installer?activeTab=readme#what-extensions-can-i-use
    // https://chromewebstore.google.com/detail/vuejs-devtools/iaajmlceplecbljialhhkmedjlpdblhp
    installExtension('iaajmlceplecbljialhhkmedjlpdblhp')
      .then((name) => console.log(`Added Extension:  ${name}`))
      .catch((err) => console.log('An error occurred: ', err));
    // Need to explicitly disable CORS when running in dev mode because
    // we can't connect to bigquery-emulator on localhost.
    // See: https://github.com/electron/electron/issues/23664
    console.log("Dev mode detected, disabling CORS")
    app.commandLine.appendSwitch('disable-web-security');
    app.commandLine.appendSwitch('disable-features', 'OutOfBlinkCors')

  }

  // this creates the app:// protocol we use for loading assets
  ProtocolBuilder.createAppProtocol()
  // this creates the plugin:// protocol we use for loading plugins
  ProtocolBuilder.createPluginProtocol()
  // this creates the theme:// protocol we use for loading themes
  ProtocolBuilder.createThemeProtocol()

  const settings = await initBasics()
  initializeSecurity();
  initializeFileHelpers();
  // Not awaited: the utility process takes a while to boot, so it boots
  // while the window loads. The renderer's requestPorts call waits for it.
  createUtilityProcess().catch((e) => log.error('Utility process failed to start', e))

  // positional arguments, plus anything macOS handed us via open-file /
  // open-url before we were ready
  const urls = [...platformInfo.parsedArgs._, ...pendingOpens]
  pendingOpens = []
  appReady = true

  if (urls.length > 0) {
    await Promise.all(urls.map((url: string) => buildWindow(settings, { url })))
  } else if (getActiveWindows().length === 0) {
    await buildWindow(settings)
  }

})

function createAndSendPorts(filter: boolean, utilDied = false) {
  getActiveWindows().forEach((w) => {
    if (!filter || newWindows.includes(w.winId)) {
      const { port1, port2 } = new electron.MessageChannelMain();
      const cliRendererChannel = new electron.MessageChannelMain();
      const sId = uuidv4();
      log.info('SENDING PORT TO RENDERER: ', sId)
      w.sId = sId;
      utilityProcess.postMessage({ type: 'init', sId }, [port1, cliRendererChannel.port1]);
      w.webContents.postMessage('port', { sId, utilDied }, [port2, cliRendererChannel.port2]);
      w.onClose(() => {
        utilityProcess.postMessage({ type: 'close', sId })
      })
      if (filter) {
        newWindows = _.without(newWindows, w.winId);
      }
    }
  })
}

ipcMain.handle('requestPorts', async () => {
  log.info('Client requested ports');
  // starts the utility process if there isn't one, and waits until it is ready
  await createUtilityProcess();

  if (newWindows.length > 0) {
    createAndSendPorts(true);
  } else {
    createAndSendPorts(false);
  }
})

// On macOS a cold start fires open-file / open-url before 'ready'. Nothing can
// be built that early, so queue it and let the ready handler open the window.
async function openFromUrl(url: string) {
  if (!appReady) {
    pendingOpens.push(url)
    return
  }
  const settings = await initBasics()
  await buildWindow(settings, { url })
}

// Open a connection from a file (e.g. ./sqlite.db)
app.on('open-file', (event, file) => {
  event.preventDefault();
  openFromUrl(file).catch((e) => log.error("error opening file", file, e))
});

// Open a connection from a url (e.g. postgres://host)
app.on('open-url', (event, url) => {
  event.preventDefault();
  openFromUrl(url).catch((e) => log.error("error opening url", url, e))
});

ipcMain.handle('isMaximized', () => {
  return getCurrentWindow().isMaximized();
})

ipcMain.handle('isFullscreen', () => {
  return getCurrentWindow().isFullscreen();
})

ipcMain.handle('setFullscreen', (_event, value) => {
  getCurrentWindow().setFullscreen(value);
})

ipcMain.handle('minimizeWindow', () => {
  getCurrentWindow().minimizeWindow();
})

ipcMain.handle('unmaximizeWindow', () => {
  getCurrentWindow().unmaximizeWindow();
})

ipcMain.handle('maximizeWindow', () => {
  getCurrentWindow().maximizeWindow();
})

ipcMain.handle('closeWindow', () => {
  getCurrentWindow().closeWindow();
})

ipcMain.handle('setConfirmWindowClose', async (_event, enabled: boolean) => {
  await setConfirmWindowClose(settings, enabled);
})

ipcMain.handle('clipboard:write', async (_event, { content, image }: { content: string, image: boolean }) => {
  let item: ClipboardItem;
  if (image) {
    const im = electron.nativeImage.createFromDataURL(content);
    const pngBuffer = im.toPNG();
    const blob = new Blob([pngBuffer], { type: 'image/png' });
    item = new ClipboardItem({
      'image/png': blob
    });
  } else {
    item = new ClipboardItem({
      'text/plain': content
    });
  }
  await clipboard.write([item]);
})

ipcMain.handle('clipboard:read', async () => {
  return await clipboard.readText();
})

ipcMain.on('app:restart', async () => {
  app.relaunch();
  app.exit();
})

// Exit cleanly on request from parent process in development mode.
if (isDevelopment) {
  const rendererTrigger = path.join(process.cwd(), 'tmp/restart-renderer')

  // after messing around with SIGUSR, I just use a file, so much easier.
  if (fs.existsSync(rendererTrigger)) {
    fs.watchFile(rendererTrigger, (current, previous) => {
      if (current.mtime !== previous.mtime)
        console.log("reloading webcontents")
        getActiveWindows().forEach((w) => w.webContents.reload())
    })
  } else {
    console.log('not watching for restart trigger, file does not exist')
  }

  console.log("Setting DEV KILL flags")
  process.on('message', data => {
    if (data === 'graceful-exit') {
      app.quit()
    }
  })

  process.on('SIGTERM', () => {
    app.quit()
  })

}

