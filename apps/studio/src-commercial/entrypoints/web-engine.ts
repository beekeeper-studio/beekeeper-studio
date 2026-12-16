// The server half of Beekeeper Studio in the browser. Serves the browser
// build, signs users in with launch tickets from the Rails app, and runs the
// desktop app's utility process once per user (web-worker.ts) to talk to
// their databases. See src-commercial/web/README.md.
import options from '../web/engine/bootstrap'
import rawLog from '@bksLogger'
import { createEngine } from '../web/engine/server'

const log = rawLog.scope('WebEngine')

const engine = createEngine(options)
engine.listen().then(() => {
  log.info(`Beekeeper Studio web engine on http://localhost:${options.port} (Rails: ${options.railsUrl})`)
  console.log(`Beekeeper Studio web engine listening on http://localhost:${options.port}`)
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    engine.close()
    process.exit(0)
  })
}
