import { IMenuActionHandler } from '@/common/interfaces/IMenuActionHandler'
import _ from 'lodash'
import {AppEvent} from '../../common/AppEvent'
import rawLog from '@bksLogger'
import { CustomMenuAction } from '@/types'

const log = rawLog.scope("ClientMenuActionHandler")


function send(name: string, arg?: any) {
  log.debug("Sending menu action to electron thread", name, arg)
  window.main.send(AppEvent.menuClick, name, arg);
}

export default class ClientMenuActionHandler implements IMenuActionHandler {

  constructor() {
    // TODO: implement
  }
  upgradeModal = () => send('upgradeModal')

  quit = () => send('quit')
  undo = () => send('undo')
  redo = () => send('redo')
  cut = () => send('cut')
  copy = () => send('copy')
  paste = () => send('paste')
  pasteAsNewRows = () => send('pasteAsNewRows')
  selectAll = () => send('selectAll')
  zoomreset = () => send('zoomreset')
  zoomin = () => send('zoomin')
  zoomout = () => send('zoomout')
  fullscreen = () => send('fullscreen')
  about = () => send('about')
  devtools = () => send('devtools')
  restart = () => send('restart')
  opendocs = () => send('opendocs')
  contactSupport = () => send('contactSupport')
  openGettingStarted = () => send('openGettingStarted')
  showUserConfig = () => send('showUserConfig')
  installBksCommandOnMac = () => send("installBksCommandOnMac");
  uninstallBksCommandOnMac = () => send("uninstallBksCommandOnMac");
  newWindow = () => send('newWindow')
  newQuery = () => send('newQuery')
  newTab = () => send('newTab')
  closeTab = () => send('closeTab')
  quickSearch  = () => send('quickSearch')
  openAppearanceModal = () => send("openAppearanceModal")
  reload = () => send('reload')
  reconnect = () => send('reconnect')
  disconnect = () => send('disconnect')
  addBeekeeper = () => send('addBeekeeper')
  togglePrimarySidebar = () => send('togglePrimarySidebar')
  toggleSecondarySidebar = () => send('toggleSecondarySidebar')
  enterLicense = () => send('enterLicense')
  backupDatabase = () => send('backupDatabase')
  restoreDatabase = () => send('restoreDatabase')
  exportTables = () => send('exportTables')
  checkForUpdates = () => send('checkForUpdates')
  importSqlFiles = () => send('importSqlFiles')
  importConnectionFiles = () => send('importConnectionFiles')
  toggleMinimalMode = () => send('toggleMinimalMode')
  togglePrivacyMode = () => send('togglePrivacyMode')
  toggleConfirmWindowClose = () => send('toggleConfirmWindowClose')
  switchLicenseState = (_menuItem, _win, type) => send('switchLicenseState', type)
  simulatePlatform = (_menuItem, _win, platform) => send('simulatePlatform', platform)
  toggleBeta = (menuItem) => {
    send('toggleBeta', menuItem);
  }
  updatePin = () => send('updatePin')
  managePlugins = () => send("managePlugins")
  openConfig = () => send("openConfig")
  themePlayground = () => send("themePlayground")
  keyboardShortcuts = () => send("keyboardShortcuts")
  handleAction = (action: CustomMenuAction) => send('handleAction', action)
  editorFontSizeReset = () => send('editorFontSizeReset')
  editorFontSizeIncrease = () => send('editorFontSizeIncrease')
  editorFontSizeDecrease = () => send('editorFontSizeDecrease')
}
