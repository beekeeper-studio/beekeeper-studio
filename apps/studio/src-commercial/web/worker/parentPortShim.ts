// A web-engine worker is a plain Node child process (child_process.fork), not
// an Electron utility process. utility.ts talks to Electron through
// process.parentPort and one MessagePortMain per window; this gives it the
// same shapes over the fork IPC channel, so it runs unchanged. Must be
// imported before utility.ts.
import { EventEmitter } from 'events'

export type FromEngine =
  | { kind: 'parent', data: any, sId?: string }
  | { kind: 'port', sId: string, data: any }

export type ToEngine =
  | { kind: 'parent', msg: any }
  | { kind: 'port', sId: string, data: any }

/** Stands in for a MessagePortMain: one per browser tab (sId). */
class ChildPort extends EventEmitter {
  constructor(private sId: string) {
    super()
  }

  start() {
    // messages flow as soon as a listener is attached
  }

  postMessage(data: any) {
    send({ kind: 'port', sId: this.sId, data })
  }

  close() {
    ports.delete(this.sId)
    this.removeAllListeners()
  }
}

const ports = new Map<string, ChildPort>()
const parentListeners: Array<(e: { data: any, ports: any[] }) => void> = []

function send(message: ToEngine) {
  if (process.connected) process.send(message)
}

const p = process as any
p.type = 'utility'
// Electron sets this; shared config code reads it at import time.
p.resourcesPath ??= JSON.parse(process.env.bksPlatformInfo).resourcesPath
p.parentPort = {
  on(event: string, listener: (e: { data: any, ports: any[] }) => void) {
    if (event === 'message') parentListeners.push(listener)
  },
  postMessage(msg: any) {
    send({ kind: 'parent', msg })
  },
}

process.on('message', (message: FromEngine) => {
  if (message.kind === 'parent') {
    const transferred = []
    if (message.sId) {
      const port = new ChildPort(message.sId)
      ports.set(message.sId, port)
      transferred.push(port)
    }
    parentListeners.forEach((l) => l({ data: message.data, ports: transferred }))
  } else if (message.kind === 'port') {
    ports.get(message.sId)?.emit('message', { data: message.data })
  }
})

// The engine went away: nothing can reach this worker any more.
process.on('disconnect', () => process.exit(0))
