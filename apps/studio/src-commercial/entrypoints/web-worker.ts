// One of these runs per signed-in user, forked by the web engine
// (web-engine.ts). It is the desktop app's utility process, with the user's
// own app database and data directory, talking to the engine over fork IPC.
import '../web/worker/parentPortShim'
import './utility'
import rawLog from '@bksLogger'
import { mkdirSync } from 'fs'
import platformInfo from '@/common/platform_info'
import ORMConnection from '@/common/appdb/Connection'
import Migration from '@/migration/index'

const log = rawLog.scope('WebWorker')

async function migrate() {
  mkdirSync(platformInfo.userDirectory, { recursive: true })
  // On desktop the main process migrates the app database before the
  // utility process starts. Here the worker is the only process that has one.
  const connection = new ORMConnection(platformInfo.appDbPath, false)
  await connection.connect()
  try {
    await new Migration(connection, process.env.NODE_ENV).run()
  } finally {
    await connection.connection.destroy()
  }
}

migrate()
  .then(() => process.send({ kind: 'parent', msg: { type: 'migrated' } }))
  .catch((e) => {
    log.error('Migrating the app database failed', e)
    process.exit(1)
  })
