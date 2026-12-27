# v3inspector

Jump from a Vue element in the browser to its source file in your editor.

This package is Vue 3 and Vite only. It records source locations from Vue's compiled render output with Vite source maps, and uses dev-only `data-v-inspector` DOM markers as a fallback for cases such as Vapor mode or nodes missed by VNode instrumentation. The browser overlay is drawn by `client/overlay` with DOM/SVG APIs instead of a Vue SFC. It can also register itself as a Vite DevTools dock action through `@vitejs/devtools-kit`.

## Install

```bash
pnpm add -D v3inspector
```

## Vite

```ts
import Vue from '@vitejs/plugin-vue'
import Inspector from 'v3inspector'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [Vue(), Inspector()],
})
```

Press `Command+Shift` on macOS or `Ctrl+Shift` on Windows/Linux to toggle the inspector. Click a highlighted element to open the source location in your editor.

## Nuxt

Use the Vite plugin directly and append the client loader to Nuxt's entry module:

```ts
import Inspector from 'v3inspector'
import { defineNuxtConfig } from 'nuxt/config'

export default defineNuxtConfig({
  vite: {
    plugins: [
      Inspector({
        appendTo: /\/entry\.m?js$/,
      }),
    ],
  },
})
```

## Vite DevTools

Vite DevTools integration is enabled by default:

```ts
Inspector({
  viteDevtools: true,
})
```

When the dock action is activated, the inspector is enabled and editor opening goes through the Vite DevTools RPC.

## Options

```ts
interface VitePluginInspectorOptions {
  enabled?: boolean
  toggleComboKey?: string | false
  toggleButtonVisibility?: 'always' | 'active' | 'never'
  toggleButtonPos?: 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left'
  appendTo?: string | RegExp
  lazyLoad?: number | false
  disableInspectorOnEditorOpen?: boolean
  launchEditor?: string
  reduceMotion?: boolean
  viteDevtools?: boolean
}
```

## Client API

The overlay exposes a browser control object:

```ts
window.__VUE_INSPECTOR__?.enable()
window.__VUE_INSPECTOR__?.disable()
window.__VUE_INSPECTOR__?.toggleEnabled()
```

Headless helpers are also available:

```ts
import {
  events,
  findTraceAtPointer,
  findTraceFromElement,
  isEnabled,
} from 'v3inspector/client/listeners'
```

To use the built-in DOM overlay directly:

```ts
if (import.meta.hot) import('v3inspector/client/overlay')
```

## Playgrounds

```bash
pnpm play:vue
pnpm play:nuxt
```


**前置**：Node ≥ 22.12，用 pnpm。

```powershell
cd "d:\项目\vite-plugin-vue-inspector-main"
pnpm install
```

**跑演示**：

```powershell
pnpm play:vue    # Vite + Vue
# 或
pnpm play:nuxt   # Nuxt
```

**开发插件本身**（watch 打包）：

```powershell
pnpm dev
```

Vue playground 里默认 `launchEditor: 'cursor'`，按 **Ctrl+Shift** 开关 Inspector，点元素跳源码。

【指阅】


