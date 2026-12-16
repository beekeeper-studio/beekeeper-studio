import { encode, decode } from '../shared/wireCodec'

type ParentListener = (msg: any) => void

/**
 * The browser's link to its worker on the web engine. The app's
 * UtilityConnection talks to a MessagePort, as on desktop; this hands it one
 * end of a MessageChannel and relays the other end over a WebSocket, so the
 * app code doesn't change.
 */
export class EngineSocket {
  private ws: WebSocket
  private channel = new MessageChannel()
  private parentListeners: ParentListener[] = []
  private closeListeners: Array<(event: CloseEvent) => void> = []
  sId: string

  /** The end the app's UtilityConnection uses. */
  get appPort(): MessagePort {
    return this.channel.port2
  }

  connect(): Promise<void> {
    const url = new URL('/engine/socket', window.location.href)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    this.ws = new WebSocket(url)

    const relay = this.channel.port1
    relay.onmessage = (event) => {
      if (this.ws.readyState === WebSocket.OPEN) this.ws.send(encode(event.data))
    }

    return new Promise((resolve, reject) => {
      this.ws.onmessage = (event) => {
        const message = decode(event.data)
        if (message.kind === 'ready') {
          this.sId = message.sId
          relay.start()
          resolve()
        } else if (message.kind === 'port') {
          relay.postMessage(message.data)
        } else if (message.kind === 'parent') {
          this.parentListeners.forEach((l) => l(message.msg))
        }
      }
      this.ws.onclose = (event) => {
        reject(new Error(`Connection to Beekeeper Studio closed (${event.code})`))
        this.closeListeners.forEach((l) => l(event))
      }
    })
  }

  /** Messages the desktop app's main process would get from its utility process. */
  onParentMessage(listener: ParentListener) {
    this.parentListeners.push(listener)
  }

  onClose(listener: (event: CloseEvent) => void) {
    this.closeListeners.push(listener)
  }
}
