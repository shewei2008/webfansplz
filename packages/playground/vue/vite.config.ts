import { fileURLToPath } from 'node:url'
import { DevTools } from '@vitejs/devtools'
import { defineConfig } from 'vite'
import Vue from '@vitejs/plugin-vue'
import VueJsx from '@vitejs/plugin-vue-jsx'
import Inspect from 'vite-plugin-inspect'
import Inspector from '../../core/src'

const r = (filepath: string) => fileURLToPath(new URL(filepath, import.meta.url))

export default defineConfig({
  plugins: [
    DevTools(),
    Vue(),
    VueJsx(),
    Inspector({
      toggleButtonVisibility: 'always',
      launchEditor: 'cursor',
      viteDevtools: true,
    }),
    Inspect(),
  ],
  resolve: {
    alias: {
      'v3inspector/client/record': r('../../core/src/client/record.ts'),
      'v3inspector/client/listeners': r('../../core/src/client/listeners.ts'),
      'v3inspector/client/overlay': r('../../core/src/client/overlay.ts'),
      'v3inspector/client/overlay2': r('../../core/src/client/overlay2.ts'),
      'v3inspector/client/entry': r('../../core/src/client/entry.ts'),
      'v3inspector/client/vite-devtools': r('../../core/src/client/vite-devtools.ts'),
    },
  },
})
