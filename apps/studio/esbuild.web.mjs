#!/usr/bin/env node
// Builds the server half of the browser version: the web engine and the
// per-user worker it forks. Both are plain Node (no Electron). The browser
// half is built by vite.web.config.mjs. `node esbuild.web.mjs watch` rebuilds
// on change.
import esbuild from 'esbuild';
import path from 'path';

const isWatching = process.argv[2] === 'watch';

// keep in sync with esbuild.mjs
const externals = ['better-sqlite3', 'sqlite3',
  'sequelize', 'reflect-metadata',
  'cassandra-driver', 'mysql2', 'ssh2', 'mysql',
  'oracledb', '@electron/remote', '@google-cloud/bigquery',
  'pg-query-stream', 'electron', '@duckdb/node-api',
  '@mongosh/browser-runtime-electron', '@mongosh/service-provider-node-driver',
  'mongodb-client-encryption', 'sqlanywhere', 'ws', 'kerberos', 'msnodesqlv8',
  '@beekeeperstudio/bks-ai-shell', '@beekeeperstudio/bks-er-diagram',
];

// Native database drivers a server might not have built (the desktop app
// rebuilds them for Electron at install). One that's missing makes only its
// own database type fail to connect, instead of stopping every worker.
const optionalNative = ['sqlanywhere', 'oracledb', 'msnodesqlv8', 'kerberos',
  '@duckdb/node-api', 'mongodb-client-encryption'];

const optionalNativePlugin = {
  name: 'optional-native',
  setup(build) {
    const filter = new RegExp(`^(${optionalNative.map((m) => m.replace(/[/@]/g, '\\$&')).join('|')})$`);
    build.onResolve({ filter }, (args) => {
      if (args.namespace === 'optional-native') return { path: args.path, external: true };
      return { path: args.path, namespace: 'optional-native' };
    });
    build.onLoad({ filter: /.*/, namespace: 'optional-native' }, (args) => ({
      contents: `
        let mod;
        try {
          mod = require(${JSON.stringify(args.path)});
        } catch (error) {
          const fail = () => { throw new Error(${JSON.stringify(args.path)} + " isn't installed on this server: " + error.message) };
          mod = new Proxy(function () {}, {
            get(_t, prop) {
              if (prop === '__esModule') return false;
              if (prop === 'default') return mod;
              if (prop === 'then' || typeof prop === 'symbol') return undefined;
              fail();
            },
            apply: fail,
            construct: fail,
          });
        }
        module.exports = mod;
      `,
      loader: 'js',
    }));
  },
};

const args = {
  plugins: [optionalNativePlugin],
  platform: 'node',
  publicPath: '.',
  outdir: 'dist',
  bundle: true,
  external: [...externals, '*.woff', '*.woff2', '*.ttf', '*.svg', '*.png'],
  sourcemap: true,
  minify: false,
  define: {
    'process.env.NODE_ENV': isWatching ? '"development"' : '"production"',
  },
  entryPoints: ['src-commercial/entrypoints/web-engine.ts', 'src-commercial/entrypoints/web-worker.ts'],
  // workers are the utility process, so they log like it
  alias: { '@bksLogger': path.resolve('./src/lib/log/utilityLogger.ts') },
};

if (isWatching) {
  const ctx = await esbuild.context(args);
  await ctx.watch();
} else {
  await esbuild.build(args);
}
