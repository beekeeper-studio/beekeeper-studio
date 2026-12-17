import { ipcMain } from 'electron'
import { autoUpdater } from 'electron-updater'
import { getActiveWindows, bypassCloseListeners } from './WindowBuilder'
import rawlog from '@bksLogger'

const log = rawlog.scope('update-manager')

import platformInfo from '../common/platform_info'
import BksConfig from '@/common/bksConfig'

autoUpdater.autoDownload = false
autoUpdater.logger = log

// HACK(mc, 2019-09-10): work around https://github.com/electron-userland/electron-builder/issues/4046
function dealWithAppImage() {
  if (platformInfo.isAppImageLauncher) {
    // remap temporary running AppImage to actual source
    // THIS IS PROBABLY SUPER BRITTLE AND MAKES ME WANT TO STOP USING APPIMAGE
    // eslint-disable-next-line
    // @ts-ignore
    autoUpdater.logger?.info('rewriting $APPIMAGE', {
      oldValue: process.env.APPIMAGE,
      newValue: process.env.ARGV0,
    })
    process.env.APPIMAGE = process.env.ARGV0
  } else {
    autoUpdater.logger?.info('Not running in AppImageLauncher')
  }
}

function shouldSkipUpdater() {
  if (platformInfo.isLinux && !platformInfo.isAppImage) return true
  return false
}

function checkForUpdates() {
  log.info('checking for updates right now')
  try {
    autoUpdater.checkForUpdates()
  } catch (error) {
    log.error(`Could not check for updates: ${error.message}`)
  }
}

// MSI installs are upgraded by IT, so their users are told to ask for the
// update. Portable users download it from the website.
function updateAvailableEvent() {
  if (platformInfo.isMsi) return 'managed-update'
  if (platformInfo.isPortable) return 'manual-update'
  return 'update-available'
}

export function setAllowBeta(allowBeta: boolean) {
  autoUpdater.allowPrerelease = allowBeta;
  autoUpdater.channel = allowBeta ? 'beta' : 'latest';
}

export function manageUpdates(allowBeta: boolean, debug?: boolean): void {

  if (platformInfo.environment === 'development' || platformInfo.isSnap || (platformInfo.isLinux && !platformInfo.isAppImage)) {
    log.info("not doing any updates, didn't meet conditional")
    return
  }

  if (BksConfig.general.checkForUpdatesDisabled) {
    log.info("automatic update checks are disabled")
    return
  }

  // IT deploys stable MSIs, so don't tell those users about betas
  setAllowBeta(platformInfo.isMsi ? false : allowBeta);

  dealWithAppImage();

  if (shouldSkipUpdater()) {
    log.info("Skipping auto-updater for this platform");
    return;
  }

  autoUpdater.logger?.debug?.(JSON.stringify(process.env))

  ipcMain.on('updater-ready', () => {
    checkForUpdates()
    if (debug) {
      getActiveWindows().forEach(beeWin => beeWin.send(updateAvailableEvent()))
    }
  })

  autoUpdater.on('update-available', (info) => {
    getActiveWindows().forEach(beeWin => beeWin.send(updateAvailableEvent(), info?.version))
  })

  // An MSI install never downloads or installs updates itself: the NSIS
  // installer the updater runs would leave a second, per-user copy behind.
  if (!platformInfo.isMsi) {
    let downloadInProgress = false

    // downloadUpdate() rejects when the download fails (electron-updater 6.3
    // also emits 'error' from that same rejection). checkForUpdates() emits
    // 'error' too, so the promise is the download-failure signal.
    const reportDownloadFailure = (error: unknown) => {
      if (!downloadInProgress) return
      downloadInProgress = false
      log.error('Update download failed', error)
      getActiveWindows().forEach(beeWin => beeWin.send('update-error'))
    }

    ipcMain.on('download-update', () => {
      if (downloadInProgress) return
      downloadInProgress = true
      try {
        const pending = autoUpdater.downloadUpdate()
        void Promise.resolve(pending).catch((error: unknown) => {
          reportDownloadFailure(error)
        })
      } catch (error) {
        reportDownloadFailure(error)
      }
    })

    autoUpdater.on('download-progress', (progress) => {
      getActiveWindows().forEach(beeWin => beeWin.send('download-progress', progress))
    })

    autoUpdater.on('update-downloaded', () => {
      downloadInProgress = false
      getActiveWindows().forEach(beeWin => beeWin.send('update-downloaded'))
    })

    ipcMain.on('install-update', () => {
      bypassCloseListeners()
      autoUpdater.quitAndInstall()
    })
  }

  setInterval(() => {
    checkForUpdates()
  }, BksConfig.general.checkForUpdatesInterval)
}
