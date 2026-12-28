import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import { resolve } from 'path'
import type { Plugin } from 'vite'
import { createManualChunks, isBase } from './src/manual-chunks'

/**
 * Content-Security-Policy of the packaged app. Build only: Vite's dev server
 * needs inline scripts. connect-, img- and media-src stay open because the
 * user picks the server (and the local library server runs on 127.0.0.1).
 * hls.js plays through a blob: worker and blob: media.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-src 'none'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  'img-src * data: blob:',
  'media-src * data: blob:',
  'connect-src *',
  "font-src 'self' data:",
].join('; ')

function contentSecurityPolicy(): Plugin {
  return {
    name: 'rimelight-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) =>
        html.replace(
          /(<meta charset="UTF-8" \/>)/,
          `$1\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
        ),
    },
  }
}

export default defineConfig({
  main: {
    build: {
      minify: 'terser',
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'electron/main/index.ts'),
        },
        // index.ts loads the app or the mini player's helper; both find the
        // pages and preloads from their own folder, so it has to be the same.
        output: {
          chunkFileNames: '[name]-[hash].js',
          // What both use has a file of its own. Otherwise it is part of the
          // app's, and the helper would start a second Rimelight with it.
          manualChunks: (id) =>
            /electron\/main\/core\/(mini\/(window|rules)|desktop\/|icon)|src\/design\/tokens|@electron-toolkit/.test(
              id,
            )
              ? 'shared'
              : undefined,
        },
      },
      externalizeDeps: {
        exclude: [
          '@electron-toolkit/utils',
          'electron-store',
          'electron-dl',
          'electron-updater',
          'music-metadata',
        ],
      },
    },
  },
  preload: {
    build: {
      minify: 'terser',
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'electron/preload/index.ts'),
          // Nothing may be shared by the two but types: a sandboxed preload
          // can't load a second file.
          mini: resolve(__dirname, 'electron/preload/mini.ts'),
        },
        // Sandboxed preloads run as plain scripts, not ES modules, and
        // package.json's "type": "module" would make this one ESM.
        output: { format: 'cjs' },
      },
      externalizeDeps: {
        exclude: ['electron-updater'],
      },
    },
  },
  renderer: {
    root: '.',
    // RIMELIGHT_PERF_NAMES=1 (tools/dev-rig/perf/scenarios.mjs only): keep
    // component names, so the measured React renders say which component
    // rendered. Release builds don't set it.
    plugins: [react(), contentSecurityPolicy()],
    resolve: {
      alias: [
        { find: '@', replacement: resolve(__dirname, './src') },
        // Its styles come from main.tsx, before ours; by itself it would add
        // them to the page after ours.
        { find: /^react-toastify$/, replacement: 'react-toastify/unstyled' },
      ],
    },
    build: {
      minify: 'terser',
      ...(process.env.RIMELIGHT_PERF_NAMES === '1'
        ? { terserOptions: { keep_fnames: true, keep_classnames: true } }
        : {}),
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'index.html'),
          mini: resolve(__dirname, 'mini.html'),
        },
        output: {
          codeSplitting: {
            groups: [
              { name: 'base', test: isBase, priority: 1 },
              { name: createManualChunks },
            ],
          },
        },
      },
    },
  },
})
