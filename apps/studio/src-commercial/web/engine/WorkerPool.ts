import { fork, ChildProcess } from 'child_process'
import { join } from 'path'
import { mkdirSync } from 'fs'
import rawLog from '@bksLogger'
import { EngineOptions } from './options'
import { webPlatformInfo } from './webPlatformInfo'
import type { FromEngine, ToEngine } from '../worker/parentPortShim'

const log = rawLog.scope('WorkerPool')

export interface PortListener {
  /** A reply or event from the worker for this tab. */
  onMessage(data: any): void
  /** A message the desktop app would send from the main process (openExternal, configChanged). */
  onParentMessage(msg: any): void
  /** The worker exited; the tab has to reconnect. */
  onExit(): void
}

/**
 * The desktop app's utility process, for one user. Holds that user's app
 * database (saved connections, history, settings) and their open database
 * connections, one set per browser tab.
 */
export class UserWorker {
  private proc: ChildProcess
  private ports = new Map<string, PortListener>()
  private idleTimer: NodeJS.Timeout = null
  readonly ready: Promise<void>

  constructor(readonly userId: number, options: EngineOptions, private onGone: () => void) {
    const userDirectory = join(options.dataDir, 'users', String(userId))
    mkdirSync(userDirectory, { recursive: true })
    const platformInfo = webPlatformInfo(options, userDirectory)

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      bksPlatformInfo: JSON.stringify(platformInfo),
      bksConfigSource: process.env.bksConfigSource,
    }
    // A worker runs whatever the user's queries make it do; never hand it the
    // secret that signs every user's tickets.
    delete env.BKS_ENGINE_SECRET

    this.proc = fork(join(options.distDir, 'web-worker.js'), [], {
      env,
      cwd: userDirectory,
      // structured clone, like Electron's MessagePorts: keeps Dates, Buffers, BigInts
      serialization: 'advanced',
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    })

    this.ready = new Promise((resolve, reject) => {
      const onMessage = (m: ToEngine) => {
        if (m.kind !== 'parent') return
        if (m.msg?.type === 'migrated') {
          this.send({ kind: 'parent', data: { type: 'init' } })
        } else if (m.msg?.type === 'ready') {
          this.proc.off('message', onMessage)
          resolve()
        }
      }
      this.proc.on('message', onMessage)
      this.proc.once('exit', (code) => reject(new Error(`Worker exited during startup (${code})`)))
    })
    // nobody may be awaiting yet; the rejection is reported through `ready`
    this.ready.catch(() => undefined)

    this.proc.on('message', (m: ToEngine) => this.route(m))
    this.proc.on('exit', (code, signal) => {
      log.info(`worker for user ${userId} exited`, code, signal)
      this.ports.forEach((p) => p.onExit())
      this.ports.clear()
      this.onGone()
    })
  }

  private send(message: FromEngine) {
    if (this.proc.connected) this.proc.send(message)
  }

  private route(m: ToEngine) {
    if (m.kind === 'port') {
      this.ports.get(m.sId)?.onMessage(m.data)
    } else if (m.msg?.type !== 'ready' && m.msg?.type !== 'migrated') {
      this.ports.forEach((p) => p.onParentMessage(m.msg))
    }
  }

  async openPort(sId: string, listener: PortListener) {
    await this.ready
    clearTimeout(this.idleTimer)
    this.ports.set(sId, listener)
    this.send({ kind: 'parent', data: { type: 'init', sId }, sId })
  }

  postToPort(sId: string, data: any) {
    if (!this.ports.has(sId)) return
    this.send({ kind: 'port', sId, data })
  }

  closePort(sId: string, idleMs: number) {
    if (!this.ports.delete(sId)) return
    this.send({ kind: 'parent', data: { type: 'close', sId } })
    if (this.ports.size === 0) {
      clearTimeout(this.idleTimer)
      this.idleTimer = setTimeout(() => this.stop(), idleMs)
    }
  }

  stop() {
    clearTimeout(this.idleTimer)
    this.proc.kill()
  }
}

export class WorkerPool {
  private workers = new Map<number, UserWorker>()

  constructor(private options: EngineOptions) {}

  get(userId: number): UserWorker {
    let worker = this.workers.get(userId)
    if (!worker) {
      worker = new UserWorker(userId, this.options, () => {
        if (this.workers.get(userId) === worker) this.workers.delete(userId)
      })
      this.workers.set(userId, worker)
    }
    return worker
  }

  stopAll() {
    this.workers.forEach((w) => w.stop())
  }
}
