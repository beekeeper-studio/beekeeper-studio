# Beekeeper Studio in the browser (experimental)

The desktop app's UI running in a browser, with the Rails app
(beekeeper-studio/cloud) as the front door and source of workspace
connections and queries.

```
browser ──HTTPS──▶ Rails (cloud)        sign in, GET /studio → launch ticket
   │
   └──HTTP + WebSocket──▶ web engine (Node, this folder)
                             ├─ serves the browser build (web.html)
                             ├─ /api/* → Rails API (same origin, no CORS)
                             └─ one worker process per user
                                  = the desktop utility process
                                    (database clients, app DB, handlers)
                                  └──▶ the user's databases
```

## How it fits together

- **Launch.** `GET /studio` on Rails (or *Open in browser* on a workspace
  page) issues the user an API token (`AppToken`, app `beekeeper-web`) and
  redirects to the engine with a short-lived HS256 ticket in the URL
  fragment. The page trades it at `POST /engine/session` for an HttpOnly
  session cookie, so reloads don't need a new ticket.
- **Renderer.** `web-renderer.ts` sets up `window.main` (`browser/browserMain.ts`,
  the browser version of `preload.ts`), `window.platformInfo` and the config,
  then imports the normal `renderer.ts`. The app's `UtilityConnection` gets
  one end of a `MessageChannel`; `browser/EngineSocket.ts` relays the other
  end over a WebSocket. App code is unchanged.
- **Worker.** `web-worker.ts` is `utility.ts` in a plain Node child process.
  `worker/parentPortShim.ts` stands in for Electron's `parentPort` and
  `MessagePortMain`. Each user has their own app database and data folder
  under `BKS_ENGINE_DATA/users/<id>`. Messages use structured clone between
  engine and worker and `shared/wireCodec.ts` over the WebSocket, so Dates,
  BigInts and binary cells survive like they do on desktop.
- **Workspace.** Before the app starts, the page saves the ticket's token as
  the user's cloud credential and selects the workspace they launched from, as
  signing in on desktop would. Connections and queries then come from Rails.
- **Policy.** `engine/policy.ts` refuses handlers that would act on the
  server's files or binaries (file, backup, import, export, temp, aws, CLI,
  driver downloads, config writes) and connections that open server files
  (SQLite, DuckDB, key and certificate paths, socket paths, ssh-agent).

## Running it

```
pnpm install
pnpm web:build              # engine + worker (esbuild) and web.html (vite)
NODE_ENV=development pnpm web:start   # http://localhost:3500
```

In the Rails app, `studio.enabled` is on in development, and both sides
default to the same development secret. Sign in at localhost:3000, open a
workspace and click *Open in browser*.

| Variable | Default | |
| --- | --- | --- |
| `PORT` | 3500 | engine port |
| `BKS_RAILS_URL` | http://localhost:3000 | Rails app |
| `BKS_ENGINE_SECRET` | development secret | must match Rails' `studio.engine_secret` credential; required in production |
| `BKS_ENGINE_DATA` | `tmp/web-engine` | per-user app databases |
| `BKS_ENGINE_IDLE_MS` | 10 minutes | stop a user's worker after their last tab closes |

The engine runs on plain Node, so native drivers must be built for Node, not
Electron. A driver that isn't built only fails its own database type.

## Not done yet

- Connections run from the engine's network: anything it can reach, a user can
  reach. Needs an outbound allowlist (or the gateway/agent from the design)
  before it's exposed beyond a trusted network.
- Import, export, backups, SQL files, and key/certificate files need browser
  uploads and downloads instead of server paths.
- Window chrome (title bar buttons, native-style menu) still shows.
- Sessions are in memory: restarting the engine signs everyone out.
- Each launch rotates the user's `beekeeper-web` token, so an older tab must be
  reloaded from Rails.
