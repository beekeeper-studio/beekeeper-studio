// Runs before anything else in the web engine. Code shared with the desktop
// app reads platformInfo and config from env vars when it runs in Electron's
// utility process; the engine (and each worker it forks) presents itself the
// same way, so that code works unchanged without Electron.
import { join, resolve } from 'path'
import { readOptions } from './options'
import { webPlatformInfo } from './webPlatformInfo'
import { webConfigSource } from './webConfigSource'

const options = readOptions()
const platformInfo = webPlatformInfo(options, join(options.dataDir, 'engine'))
const p = process as any
p.type = 'utility'
// Electron sets this; shared config code reads it at import time.
p.resourcesPath ??= platformInfo.resourcesPath
process.env.bksPlatformInfo = JSON.stringify(platformInfo)
process.env.bksConfigSource = JSON.stringify(webConfigSource(resolve(options.distDir, '..')))

export default options
