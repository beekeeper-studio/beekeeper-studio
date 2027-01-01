import { IMenuActionHandler } from '@/common/interfaces/IMenuActionHandler';
import { DevLicenseState } from '@/lib/license';
import { IPlatformInfo } from '../IPlatformInfo';
import { IGroupedUserSettings } from '../transport/TransportUserSetting';


export function menuItems(actionHandler: IMenuActionHandler, settings: IGroupedUserSettings, platformInfo: IPlatformInfo) {
  return {
    upgradeModal: (label: string) => {
      return {
        id: `upgrade-${label}`,
        label: label,
        click: actionHandler.upgradeModal
      }
    },
    quit: {
      id: 'quit',
      label: platformInfo.isMac ? 'Quit' : 'Exit',
      accelerator: platformInfo.isMac ? 'CommandOrControl+Q' : undefined,
      click: actionHandler.quit
    },
    undo: {
      id: 'undo',
      label: "Undo",
      // Displayed only — the focused editor (CodeMirror, text inputs)
      // handles the shortcut itself. Registering it would fire an extra
      // webContents.undo() per keypress, undoing 2-3 steps at once.
      accelerator: "CommandOrControl+Z",
      click: actionHandler.undo,
      registerAccelerator: false,
      role: 'undo',
    },
    redo: {
      id: "redo",
      label: "Redo",
      accelerator: platformInfo.isWindows ? 'Ctrl+Y' : 'Shift+CommandOrControl+Z',
      click: actionHandler.redo,
      registerAccelerator: false,
      role: 'redo',
    },
    cut: {
      id: 'cut',
      label: 'Cut',
      accelerator: 'CommandOrControl+X',
      click: actionHandler.cut,
      registerAccelerator: false,
      role: 'cut',
    },
    copy: {
      id: 'copy',
      label: 'Copy',
      accelerator: 'CommandOrControl+C',
      click: actionHandler.copy,
      registerAccelerator: false,
      role: 'copy',
    },
    paste: {
      id: 'paste',
      label: 'Paste',
      accelerator: 'CommandOrControl+V',
      click: actionHandler.paste,
      registerAccelerator: false,
      role: 'paste',
    },
    pasteAsNewRows: {
      id: 'paste-as-new-rows',
      label: 'Paste as new rows',
      // Displayed only — the shortcut is handled by the table grid's own
      // keymap so it stays scoped to the table and doesn't fire elsewhere
      // (e.g. plain-text paste in the query editor).
      accelerator: 'CommandOrControl+Shift+V',
      registerAccelerator: false,
      click: actionHandler.pasteAsNewRows,
    },

    selectAll: {
      id: 'select-all',
      label: 'Select All',
      accelerator: 'CommandOrControl+A',
      click: actionHandler.selectAll,
      role: 'selectAll',
    },
    // view
    zoomreset: {
      id: 'zoom-reset',
      label: "Reset Zoom",
      accelerator: "CommandOrControl+0",
      click: actionHandler.zoomreset
    },
    zoomin: {
      id: 'zoom-in',
      label: "Zoom In",
      accelerator: 'CommandOrControl+=',
      click: actionHandler.zoomin
    },
    zoominNumpad: {
      id: 'zoom-in-numpad',
      label: "Zoom In (numpad)",
      accelerator: 'CommandOrControl+numadd',
      click: actionHandler.zoomin,
      visible: false,
    },
    zoomout: {
      id: 'zoom-out',
      label: "Zoom Out",
      accelerator: "CommandOrControl+-",
      click: actionHandler.zoomout
    },
    zoomoutNumpad: {
      id: 'zoom-out-numpad',
      label: "Zoom Out (numpad)",
      accelerator: "CommandOrControl+numsub",
      click: actionHandler.zoomout,
      visible: false,
    },
    editorFontSizeReset: {
      id: 'editor-font-size-reset',
      label: "Reset Editor Font Size",
      click: actionHandler.editorFontSizeReset
    },
    editorFontSizeIncrease: {
      id: 'editor-font-size-increase',
      label: "Increase Editor Font Size",
      accelerator: platformInfo.isMac ? "Command+Shift+." : "Ctrl+Shift+.",
      click: actionHandler.editorFontSizeIncrease
    },
    editorFontSizeDecrease: {
      id: 'editor-font-size-decrease',
      label: "Decrease Editor Font Size",
      accelerator: platformInfo.isMac ? "Command+Shift+," : "Ctrl+Shift+,",
      click: actionHandler.editorFontSizeDecrease
    },
    fullscreen: {
      id: 'fullscreen',
      label: "Toggle Full Screen",
      accelerator: platformInfo.isMac ? 'Command+Control+F' : 'F11',
      click: actionHandler.fullscreen
    },
    // help
    about: {
      id: 'about',
      label: 'About Beekeeper Studio',
      click: actionHandler.about,
      role: 'about',
    },
    devtools: {
      id: 'dev-tools',
      label: "Show Developer Tools",
      nonNativeMacOSRole: true,
      click: actionHandler.devtools
    },
    restart: {
      id: 'restart',
      label: "Restart Beekeeper",
      click: actionHandler.restart
    },
    checkForUpdate: {
      id: 'updatecheck',
      label: 'Check for Software Updates',
      click: actionHandler.checkForUpdates
    },
    opendocs : {
      id: 'opendocs',
      label: 'Documentation',
      click: actionHandler.opendocs
    },
    support: {
      id: 'contactSupport',
      label: 'Contact Support',
      click: actionHandler.contactSupport
    },
    gettingStartedGuide: {
      id: 'gettingStartedGuide',
      label: 'Getting Started Guide',
      click: actionHandler.openGettingStarted
    },
    showUserConfig: {
      id: 'showUserConfig',
      label: 'Show User Config in Filesystem',
      click: actionHandler.showUserConfig
    },
    reload: {
      id: 'reload-window',
      label: "Reload Window",
      accelerator: "CommandOrControl+Shift+R",
      click: actionHandler.reload
    },
    newWindow: {
      id: 'new-window',
      label: "New Window",
      accelerator: "CommandOrControl+Shift+N",
      click: actionHandler.newWindow
    },
    addBeekeeper: {
      id: 'add-beekeeper',
      label: "Add Beekeeper's Database",
      click: actionHandler.addBeekeeper
    },
    newTab: {
      id: "new-query-menu",
      label: "New Tab",
      accelerator: "CommandOrControl+T",
      click: actionHandler.newQuery,
      enabled: false,
    },
    closeTab: {
      id: 'close-tab',
      label: "Close Tab",
      accelerator: "CommandOrControl+W",
      click: actionHandler.closeTab,
      registerAccelerator: false,
      enabled: false,
    },
    importSqlFiles: {
      id: 'import-sql-files',
      label: "Import Saved Queries",
      accelerator: "CommandOrControl+I",
      click: actionHandler.importSqlFiles,
      showWhenConnected: true,
      enabled: false,
    },
    importConnectionFiles: {
      id: 'import-connection-files',
      label: "Import Saved Connections",
      click: actionHandler.importConnectionFiles,
      enabled: true
    },
    quickSearch: {
      id: 'go-to',
      label: "Quick Search",
      accelerator: "CommandOrControl+P",
      registerAccelerator: false,
      click: actionHandler.quickSearch,
      enabled: false,
    },
    reconnect: {
      id: 'reconnect',
      label: "Reconnect",
      click: actionHandler.reconnect,
      enabled: false,
    },
    disconnect: {
      id: 'disconnect',
      label: "Disconnect",
      accelerator: "Shift+CommandOrControl+Q",
      click: actionHandler.disconnect,
      enabled: false,
    },
    primarySidebarToggle: {
      id: 'menu-toggle-sidebar',
      label: 'Toggle Primary Sidebar',
      accelerator: platformInfo.isMac? "CommandOrControl+B" : "Alt+S",
      click: actionHandler.togglePrimarySidebar,
      enabled: false,
    },
    secondarySidebarToggle: {
      id: 'menu-secondary-sidebar',
      label: 'Toggle Secondary Sidebar',
      // accelerator: "Alt+S",
      click: actionHandler.toggleSecondarySidebar,
      enabled: false,
    },
    privacyModeToggle: {
      id: 'privacy-mode-toggle',
      label: 'Toggle Privacy Mode',
      click: actionHandler.togglePrivacyMode,
      checked: settings?.privacyMode?.value
    },
    confirmWindowCloseToggle: {
      id: 'confirm-window-close-toggle',
      label: 'Confirm Before Closing Unsaved Tabs',
      type: 'checkbox',
      click: actionHandler.toggleConfirmWindowClose,
      checked: !settings?.dontConfirmWindowClose?.value
    },
    appearance: {
      id: "appearance-menu",
      label: "Appearance",
      click: actionHandler.openAppearanceModal,
    },
    enterLicense: {
      id: 'enter-license',
      label: "Manage License Keys",
      click: actionHandler.enterLicense,

    },
    backupDatabase: {
      id: 'backup-database',
      label: "Create a Database Backup",
      click: actionHandler.backupDatabase,
      enabled: false,
    },
    restoreDatabase: {
      id: 'restore-database',
      label: "Restore a Database Backup",
      click: actionHandler.restoreDatabase,
      enabled: false,
    },
    exportTables: {
      id: 'export-tables',
      label: 'Export Data',
      click: actionHandler.exportTables,
      enabled: false,
    },
    updatePin: {
      id: 'update-pin',
      label: 'Update Pin',
      click: actionHandler.updatePin,
    },
    minimalModeToggle: {
      id: "minimal-mode-toggle",
      label: "Toggle Minimal Mode",
      click: actionHandler.toggleMinimalMode,
    },
    simulatePlatform: {
      id: "simulate-platform",
      label: "DEV Simulate Platform",
      submenu: [
        {
          type: 'radio',
          label: "None (use real platform)",
          checked: true,
          click: (item, win) => actionHandler.simulatePlatform(item, win, 'none'),
        },
        {
          type: 'radio',
          label: "Snap",
          click: (item, win) => actionHandler.simulatePlatform(item, win, 'snap'),
        },
        {
          type: 'radio',
          label: "Flatpak",
          click: (item, win) => actionHandler.simulatePlatform(item, win, 'flatpak'),
        },
      ],
    },
    licenseState: {
      id: "license-state",
      label: "DEV Switch License State",
      submenu: [
        { label: ">>> BEWARE: ALL LICENSES WILL BE LOST! <<<" },
        {
          label: "First time install (no license; the trial starts on its own)",
          click: (item, win) => actionHandler.switchLicenseState(item, win, DevLicenseState.firstInstall),
        },
        {
          label: "On a trial license (day one)",
          click: (item, win) => actionHandler.switchLicenseState(item, win, DevLicenseState.onTrial),
        },
        {
          label: "On a trial license, 9 days left",
          click: (item, win) => actionHandler.switchLicenseState(item, win, DevLicenseState.trialNineDaysLeft),
        },
        {
          label: "On a trial license, last day",
          click: (item, win) => actionHandler.switchLicenseState(item, win, DevLicenseState.trialLastDay),
        },
        {
          label: "Trial expired (shows the trial-ended dialog)",
          click: (item, win) => actionHandler.switchLicenseState(item, win, DevLicenseState.trialExpired),
        },
        {
          label: "On an active subscription",
          click: (item, win) => actionHandler.switchLicenseState(item, win, DevLicenseState.activePaidLicense),
        },
        {
          label: "On a cancelled subscription, ends next month, lifetime access after",
          click: (item, win) => actionHandler.switchLicenseState(item, win, DevLicenseState.subscriptionEndingWithLifetime),
        },
        {
          label: "On a cancelled subscription, ends next month, no lifetime access",
          click: (item, win) => actionHandler.switchLicenseState(item, win, DevLicenseState.subscriptionEndingWithoutLifetime),
        },
        {
          label: "On an expired, lifetime license, that covers this version",
          click: (item, win) => actionHandler.switchLicenseState(item, win, DevLicenseState.expiredLifetimeCoversThisVersion),
        },
        {
          label: "On an expired, lifetime license, that covers an earlier version (shows the version dialog)",
          click: (item, win) => actionHandler.switchLicenseState(item, win, DevLicenseState.expiredLifetimeCoversEarlierVersion),
        },
      ],
    },
    toggleBeta: {
      id: "toggle-beta",
      label: "Release Channel",
      submenu: [
        {
          type: 'radio',
          label: 'Stable',
          click: actionHandler.toggleBeta,
          checked: settings?.useBeta?.value == false
        },
        {
          type: 'radio',
          label: 'Beta',
          click: actionHandler.toggleBeta,
          checked: settings?.useBeta?.value == true
        }
      ]
    },
    themePlayground: {
      id: 'theme-playground',
      label: 'DEV Theme Playground',
      click: actionHandler.themePlayground,
    },
    managePlugins: {
      id: 'manage-plugins',
      label: 'Manage Plugins',
      click: actionHandler.managePlugins,
    },
    keyboardShortcuts: {
      id: 'keyboard-shortcuts',
      label: 'Keyboard Shortcuts',
      click: actionHandler.keyboardShortcuts,
    },
  }
}
