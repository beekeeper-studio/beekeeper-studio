// The browser build of the renderer: web.html, served by the web engine
// (src-commercial/entrypoints/web-engine.ts). Same app as vite.config.mjs,
// with an ES module bundle a browser can load instead of Electron's CJS.
import { defineConfig, mergeConfig } from 'vite'
import base from './vite.config.mjs'

export default mergeConfig(base, defineConfig({
  build: {
    outDir: 'dist/web',
    rollupOptions: {
      input: './web.html',
      output: {
        format: 'es',
      },
    },
  },
}))
