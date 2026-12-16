// Entry point of Beekeeper Studio in the browser (web.html). Signs in to the
// web engine, gives the app the browser versions of what Electron's preload
// script provides, then starts the normal renderer (renderer.ts) unchanged.
import { EngineSocket } from '../web/browser/EngineSocket'
import { createBrowserMain } from '../web/browser/browserMain'
import '../web/browser/web.scss'

interface BootInfo {
  platformInfo: any
  bksConfigSource: any
  user: { id: number, email: string, app: string, token: string, workspaceId: number | null }
  railsUrl: string
}

function showNotice(text: string, action?: { label: string, run: () => void }) {
  const notice = document.createElement('div')
  notice.className = 'web-engine-notice'
  const message = document.createElement('p')
  message.textContent = text
  notice.appendChild(message)
  if (action) {
    const button = document.createElement('button')
    button.className = 'btn btn-primary'
    button.textContent = action.label
    button.onclick = action.run
    notice.appendChild(button)
  }
  document.body.appendChild(notice)
}

async function signIn(): Promise<BootInfo> {
  const hash = new URLSearchParams(window.location.hash.slice(1))
  const ticket = hash.get('ticket')
  let response: Response
  if (ticket) {
    // Drop the ticket from the address bar and history: it is single use.
    history.replaceState(null, '', window.location.pathname + window.location.search)
    response = await fetch('/engine/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket }),
      credentials: 'same-origin',
    })
  } else {
    response = await fetch('/engine/boot', { credentials: 'same-origin' })
  }
  const body = await response.json()
  if (response.status === 401) {
    window.location.href = body.signInUrl
    throw new Error('Not signed in')
  }
  if (!response.ok) throw new Error(body.error ?? 'Could not start Beekeeper Studio')
  return body
}

/** A request on the raw port, before the app's UtilityConnection takes it over. */
function request(port: MessagePort, name: string, args: any = {}): Promise<any> {
  const id = `web-boot-${Math.random().toString(36).slice(2)}`
  return new Promise((resolve, reject) => {
    const previous = port.onmessage
    port.onmessage = (event) => {
      if (event.data?.id !== id) return
      port.onmessage = previous
      if (event.data.type === 'error') reject(new Error(event.data.error))
      else resolve(event.data.data)
    }
    port.postMessage({ id, name, args })
  })
}

/**
 * Sign the app in to the user's Rails workspaces with the token Rails put in
 * the ticket, the way "Sign in" in the desktop app would, and open the
 * workspace they launched from.
 */
async function connectCloud(port: MessagePort, boot: BootInfo) {
  const { email, app, token, workspaceId } = boot.user
  const existing = await request(port, 'appdb/credential/findOneBy', { email })
  await request(port, 'appdb/credential/save', {
    obj: { ...(existing ?? {}), email, appId: app, token },
  })
  if (workspaceId) {
    await request(port, 'appdb/setting/set', { key: 'lastUsedWorkspace', value: String(workspaceId) })
  }
}

// electron-log's renderer transport forwards to the main process through
// this (electron-log/preload on desktop). There is no main process here: the
// console transport is the log.
(window as any).__electronLog = { sendToMain() {} }

;(async () => {
  const boot = await signIn()

  window.platformInfo = { ...boot.platformInfo, cloudUrl: window.location.origin }
  window.bksConfigSource = boot.bksConfigSource
  window.bksThemeBaseUrl = '/theme'

  const socket = new EngineSocket()
  let portSent = false
  const main = createBrowserMain({
    username: boot.user.email,
    onRequestPorts() {
      if (portSent) return
      portSent = true
      window.postMessage({ type: 'port', sId: socket.sId }, '*', [socket.appPort])
    },
  })
  window.main = main.api as any

  socket.onParentMessage((msg) => {
    if (msg?.type === 'openExternal') main.api.openExternally(msg.url)
    if (msg?.type === 'configChanged') main.configChanged(msg.source)
  })

  await socket.connect()
  socket.appPort.start()
  await connectCloud(socket.appPort, boot)

  socket.onClose(() => {
    showNotice('The connection to Beekeeper Studio was lost.', {
      label: 'Reload',
      run: () => window.location.reload(),
    })
  })

  await import('./renderer')
})().catch((e) => {
  console.error(e)
  showNotice(`Beekeeper Studio couldn't start: ${e.message}`, { label: 'Try again', run: () => window.location.reload() })
})
