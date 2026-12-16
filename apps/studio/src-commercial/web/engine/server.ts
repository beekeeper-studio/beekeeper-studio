import http, { IncomingMessage, ServerResponse } from 'http'
import https from 'https'
import { createReadStream, promises as fs } from 'fs'
import { extname, join, normalize, sep } from 'path'
import { WebSocketServer, WebSocket } from 'ws'
import rawLog from '@bksLogger'
import { uuidv4 } from '@/lib/uuid'
import { ThemeProtocol } from '@/background/lib/electron/ThemeProtocol'
import { EngineOptions } from './options'
import { TicketVerifier, TicketError } from './ticket'
import { Sessions, Session } from './Sessions'
import { WorkerPool } from './WorkerPool'
import { webPlatformInfo } from './webPlatformInfo'
import { checkRequest, PolicyError } from './policy'
import { encode, decode } from '../shared/wireCodec'

const log = rawLog.scope('WebEngine')

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.map': 'application/json',
}

/** Body of POST /engine/session and GET /engine/boot: what the browser needs before the app starts. */
export interface BootInfo {
  platformInfo: any
  bksConfigSource: any
  user: { id: number, email: string, app: string, token: string, workspaceId: number | null }
  railsUrl: string
}

export function createEngine(options: EngineOptions) {
  const tickets = new TicketVerifier(options.secret)
  const sessions = new Sessions()
  const workers = new WorkerPool(options)
  const themes = new ThemeProtocol()
  const webRoot = join(options.distDir, 'web')
  const secureCookies = !options.development

  function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers })
    res.end(JSON.stringify(body))
  }

  function bootInfo(session: Session): BootInfo {
    const t = session.ticket
    // The browser's copy: no server paths it could act on, and the Rails API
    // reached through this origin.
    const platformInfo = {
      ...webPlatformInfo(options, '/'),
      cloudUrl: '',
    }
    return {
      platformInfo,
      bksConfigSource: JSON.parse(process.env.bksConfigSource),
      user: { id: t.sub, email: t.email, app: t.app, token: t.token, workspaceId: t.workspace_id ?? null },
      railsUrl: options.railsUrl,
    }
  }

  async function readBody(req: IncomingMessage, limit = 64 * 1024): Promise<string> {
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > limit) throw new Error('Body too large')
    }
    return body
  }

  async function createSession(req: IncomingMessage, res: ServerResponse) {
    try {
      const { ticket } = JSON.parse(await readBody(req))
      const session = sessions.create(tickets.verify(ticket))
      json(res, 200, bootInfo(session), { 'Set-Cookie': sessions.cookie(session, secureCookies) })
    } catch (e) {
      const message = e instanceof TicketError ? e.message : 'Invalid request'
      json(res, 401, { error: message, signInUrl: `${options.railsUrl}/studio` })
    }
  }

  /** The browser's CloudClient calls /api on this origin; pass it to Rails. */
  function proxyApi(req: IncomingMessage, res: ServerResponse) {
    const target = new URL(req.url, options.railsUrl)
    const headers = { ...req.headers }
    delete headers.cookie
    delete headers.host
    const client = target.protocol === 'https:' ? https : http
    const upstream = client.request(target, { method: req.method, headers }, (up) => {
      const out = { ...up.headers }
      delete out['set-cookie']
      res.writeHead(up.statusCode ?? 502, out)
      up.pipe(res)
    })
    upstream.on('error', (e) => {
      log.error('Rails API proxy failed', e)
      if (!res.headersSent) json(res, 502, { error: 'Beekeeper Studio Cloud is unreachable' })
      else res.end()
    })
    req.pipe(upstream)
  }

  async function serveTheme(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url, 'http://engine')
    const [, , themeId, ...rest] = url.pathname.split('/')
    const response = await themes.serve(new URL(`theme://${themeId}/${rest.join('/')}${url.search}`))
    res.writeHead(response.status, Object.fromEntries(response.headers.entries()))
    res.end(Buffer.from(await response.arrayBuffer()))
  }

  async function serveStatic(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url, 'http://engine')
    let path = normalize(join(webRoot, decodeURIComponent(url.pathname)))
    if (!path.startsWith(webRoot + sep) && path !== webRoot) {
      res.writeHead(404).end()
      return
    }
    let stat = await fs.stat(path).catch(() => null)
    if (!stat || stat.isDirectory()) {
      // the app is a single page: anything that isn't a file gets the page
      path = join(webRoot, 'web.html')
      stat = await fs.stat(path).catch(() => null)
      if (!stat) {
        res.writeHead(404).end('The browser build is missing: run `pnpm web:build`')
        return
      }
    }
    const isPage = path.endsWith('.html')
    res.writeHead(200, {
      'Content-Type': MIME[extname(path)] ?? 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': isPage ? 'no-cache' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    })
    createReadStream(path).pipe(res)
  }

  const server = http.createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url, 'http://engine')
      if (pathname === '/engine/health') return json(res, 200, { ok: true })
      if (pathname === '/engine/session' && req.method === 'POST') return await createSession(req, res)

      const session = sessions.fromCookieHeader(req.headers.cookie)
      if (pathname === '/engine/boot') {
        if (!session) return json(res, 401, { error: 'Not signed in', signInUrl: `${options.railsUrl}/studio` })
        return json(res, 200, bootInfo(session))
      }
      if (pathname === '/engine/signout' && req.method === 'POST') {
        if (session) sessions.destroy(session.id)
        return json(res, 200, { signInUrl: `${options.railsUrl}/studio` })
      }
      if (pathname.startsWith('/api/')) {
        if (!session) return json(res, 401, { error: 'Not signed in' })
        return proxyApi(req, res)
      }
      if (pathname.startsWith('/theme/')) return await serveTheme(req, res)
      return await serveStatic(req, res)
    } catch (e) {
      log.error('request failed', req.url, e)
      if (!res.headersSent) json(res, 500, { error: 'Internal error' })
      else res.end()
    }
  })

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 * 1024 })

  server.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url, 'http://engine')
    const session = sessions.fromCookieHeader(req.headers.cookie)
    const origin = req.headers.origin
    const host = req.headers.host
    // Cookies ride along on cross-site WebSocket handshakes: only take our own pages.
    const sameOrigin = !origin || new URL(origin).host === host
    if (pathname !== '/engine/socket' || !session || !sameOrigin) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n')
      socket.destroy()
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => connect(ws, session))
  })

  /** One browser tab: a renderer session (sId) on the user's worker. */
  async function connect(ws: WebSocket, session: Session) {
    const sId = uuidv4()
    const worker = workers.get(session.ticket.sub)
    const send = (message: unknown) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(encode(message))
    }

    // Requests can arrive before the worker is up; hold them until it is.
    const queued: string[] = []
    let open = false

    const handle = (raw: string) => {
      let message: any
      try {
        message = decode(raw)
      } catch {
        return
      }
      const { id, name, args } = message ?? {}
      try {
        checkRequest(name, args)
      } catch (e) {
        if (!(e instanceof PolicyError)) throw e
        send({ kind: 'port', data: { id, type: 'error', error: e.message, errorName: 'Error' } })
        return
      }
      // the worker trusts sId: it must be this tab's, whatever the page sent
      worker.postToPort(sId, { id, name, args: { ...args, sId } })
    }

    ws.on('message', (data) => {
      const raw = data.toString()
      if (open) handle(raw)
      else queued.push(raw)
    })
    ws.on('close', () => worker.closePort(sId, options.idleWorkerMs))

    try {
      await worker.openPort(sId, {
        onMessage: (data) => send({ kind: 'port', data }),
        onParentMessage: (msg) => send({ kind: 'parent', msg }),
        onExit: () => ws.close(4000, 'Worker exited'),
      })
    } catch (e) {
      log.error('worker failed to start', e)
      ws.close(1011, 'Worker failed to start')
      return
    }
    if (ws.readyState !== WebSocket.OPEN) {
      worker.closePort(sId, options.idleWorkerMs)
      return
    }
    open = true
    send({ kind: 'ready', sId })
    queued.splice(0).forEach(handle)
  }

  return {
    server,
    listen() {
      return new Promise<void>((resolve) => server.listen(options.port, resolve))
    },
    close() {
      workers.stopAll()
      wss.close()
      server.close()
    },
  }
}
