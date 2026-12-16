import { readFileSync } from 'fs'
import { join, resolve } from 'path'

export interface EngineOptions {
  /** Port the engine listens on (HTTP + WebSocket). */
  port: number
  /** Base URL of the Rails app (beekeeper-studio/cloud) that signs users in. */
  railsUrl: string
  /** Shared secret Rails signs launch tickets with (HS256). */
  secret: string
  /** Where per-user app databases, settings and temp files live. */
  dataDir: string
  /** The esbuild output folder (dist/), holding web/ (the browser build) and web-worker.js. */
  distDir: string
  appVersion: string
  development: boolean
  /** Stop a user's worker this long after their last browser tab closes. */
  idleWorkerMs: number
}

export function readOptions(env = process.env): EngineOptions {
  const development = env.NODE_ENV !== 'production'
  const secret = env.BKS_ENGINE_SECRET || (development ? 'development-engine-secret' : undefined)
  if (!secret) {
    throw new Error('BKS_ENGINE_SECRET must be set: Rails signs launch tickets with it')
  }
  const distDir = resolve(env.BKS_ENGINE_DIST || __dirname)
  const packageJson = JSON.parse(readFileSync(join(distDir, '..', 'package.json'), 'utf8'))
  return {
    port: Number(env.PORT || 3500),
    railsUrl: (env.BKS_RAILS_URL || 'http://localhost:3000').replace(/\/$/, ''),
    secret,
    dataDir: resolve(env.BKS_ENGINE_DATA || join(distDir, '..', 'tmp', 'web-engine')),
    distDir,
    appVersion: packageJson.version,
    development,
    idleWorkerMs: Number(env.BKS_ENGINE_IDLE_MS || 10 * 60 * 1000),
  }
}
