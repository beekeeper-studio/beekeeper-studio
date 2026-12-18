import { readFileSync, existsSync } from 'fs'
import { join } from 'path'
import { parseIni, processRawConfig } from '@/config/helpers'
import type { BksConfigSource } from '@/common/bksConfig/BksConfigProvider'

function read(file: string) {
  if (!existsSync(file)) return {}
  return processRawConfig(parseIni(readFileSync(file, 'utf8')))
}

/**
 * The bundled defaults plus an optional server-wide `web.config.ini` next to
 * them. There is no per-user config file in the browser build yet: settings a
 * user changes in the app go to their app database, as on desktop.
 */
export function webConfigSource(studioDir: string): BksConfigSource {
  return {
    defaultConfig: read(join(studioDir, 'default.config.ini')) as any,
    systemConfig: read(join(studioDir, 'web.config.ini')),
    userConfig: {},
    warnings: [],
  }
}
