import { AppEvent } from '@/common/AppEvent'
import type { BksConfigSource } from '@/common/bksConfig/BksConfigProvider'
import type { SaveFileOptions } from '@/backend/lib/FileHelpers'

/**
 * `window.main` for the browser build. On desktop the preload script gives the
 * app these through Electron (preload.ts); here each one is done with what a
 * browser has, or is a no-op where it has no meaning (window chrome, native
 * menus, auto-updates).
 */

type Handler = (...args: any[]) => void

const appEventListeners = new Map<string, Handler[]>()
const configListeners: Array<(source: BksConfigSource) => void> = []
let clipboardCache = ''

function emit(event: string, ...args: any[]) {
  (appEventListeners.get(event) ?? []).forEach((fn) => fn({}, ...args))
}

function download(fileName: string, content: Blob) {
  const url = URL.createObjectURL(content)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

function safeOpen(link: string) {
  try {
    const url = new URL(link)
    if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) return
    window.open(url.toString(), '_blank', 'noopener')
  } catch {
    // not a URL
  }
}

export function createBrowserMain(options: { username: string, onRequestPorts: () => void }) {
  const api = {
    async requestPlatformInfo() {
      // set by the web entrypoint before the app starts
    },
    async requestBksConfigSource() {
      // set by the web entrypoint before the app starts
    },
    isReady() {},
    enableConnectionMenuItems() {},
    disableConnectionMenuItems() {},
    sendUserActive() {},
    send(event: AppEvent, name: string, arg?: any) {
      // On desktop these go to the main process, which mostly drives native
      // menus. The one that matters in a browser is opening links.
      if (event === AppEvent.openExternally) safeOpen(Array.isArray(name) ? name[0] : name)
      void arg
    },
    on(event: AppEvent, bind: Handler) {
      if (!Object.values<string>(AppEvent).includes(event)) return
      appEventListeners.set(event, [...(appEventListeners.get(event) ?? []), bind])
    },
    onUtilDied(bind: Handler) {
      appEventListeners.set('utilDied', [...(appEventListeners.get('utilDied') ?? []), bind])
    },
    setWindowListenerCount(_type: string, _count: number) {},
    respondWindowClose(_prevented: boolean) {},
    async setConfirmWindowClose(enabled: boolean) {
      window.onbeforeunload = enabled ? (e) => { e.preventDefault(); return '' } : null
    },
    onUpdateEvent(_event: string, _bind: Handler) {},
    onBksConfigChanged(callback: (source: BksConfigSource) => void) {
      configListeners.push(callback)
    },
    updaterReady() {},
    triggerDownload() {},
    triggerInstall() {},
    triggerRestart() {
      window.location.reload()
    },
    openExternally(link: string) {
      safeOpen(link)
    },
    resolve(toResolve: string) {
      return toResolve
    },
    join(...paths: string[]): string {
      return paths.filter(Boolean).join('/').replace(/\/+/g, '/')
    },
    getPathForFile(file: File): string {
      return file.name
    },
    basename(p: string, ext?: string): string {
      const base = p.split(/[\\/]/).pop() ?? p
      return ext && base.endsWith(ext) ? base.slice(0, -ext.length) : base
    },
    readVimrc(_pathToVimrc?: string): string[] {
      return []
    },
    async defaultExportPath(filename?: string) {
      return filename
    },
    // Native file dialogs pick paths on the user's machine, which the server
    // can't read. Features that need them are blocked by the engine for now.
    showOpenDialogSync(_args: any) {
      return undefined
    },
    showSaveDialogSync(_args: any) {
      return undefined
    },
    openLink(link: string) {
      safeOpen(link)
    },
    onMaximize(_func: Handler, _sId: string) {},
    onUnmaximize(_func: Handler, _sId: string) {},
    onEnterFullscreen(_func: Handler, _sId: string) {},
    onLeaveFullscreen(_func: Handler, _sId: string) {},
    onSystemUsesDarkColors(func: (dark: boolean) => void) {
      matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => func(e.matches))
    },
    onWindowFocused(func: (focused: boolean) => void) {
      window.addEventListener('focus', () => func(true))
      window.addEventListener('blur', () => func(false))
    },
    async isMaximized() {
      return false
    },
    async isFullscreen() {
      return !!document.fullscreenElement
    },
    async setFullScreen(value: boolean) {
      if (value) await document.documentElement.requestFullscreen?.()
      else if (document.fullscreenElement) await document.exitFullscreen()
    },
    async minimizeWindow() {},
    async unmaximizeWindow() {},
    async maximizeWindow() {},
    async closeWindow() {},
    writeTextToClipboard(text: string) {
      clipboardCache = text
      return navigator.clipboard?.writeText(text).catch(() => undefined)
    },
    async writeImageToClipboard(dataUrl: string) {
      const blob = await (await fetch(dataUrl)).blob()
      await navigator.clipboard?.write([new ClipboardItem({ [blob.type]: blob })])
    },
    // Electron reads the clipboard synchronously; browsers only allow an
    // async read after a permission prompt. Callers await this, so a
    // promise works, and the last copy made in the app is the fallback.
    readTextFromClipboard(): any {
      return navigator.clipboard?.readText().catch(() => clipboardCache) ?? clipboardCache
    },
    showItemInFolder(_path: string) {},
    setTlsMinVersion(_version: string) {},
    async fetchUsername(): Promise<string> {
      return options.username
    },
    setWindowTitle(title: string) {
      document.title = title
    },
    hasSshKeysPlug() {
      return false
    },
    attachPortListener() {
      // the web entrypoint posts the port itself once the engine is connected
    },
    requestPorts() {
      options.onRequestPorts()
    },
    fileHelpers: {
      async save(opts: SaveFileOptions) {
        const content = typeof opts.content === 'string'
          ? new Blob([opts.content], { type: 'text/plain' })
          : new Blob([opts.content as Uint8Array])
        download(opts.fileName, content)
        return true
      },
    },
    addNativeMenuItem(_item: any) {},
    removeNativeMenuItem(_id: string) {},
  }

  return {
    api,
    emit,
    configChanged(source: BksConfigSource) {
      configListeners.forEach((fn) => fn(source))
    },
  }
}
