/// <reference types="vite/client" />

/**
 * vite-devtools.ts — Vite DevTools Dock Action
 * 激活后使用经典遮罩选点，经 RPC 打开编辑器
 */
import type { DockClientScriptContext } from '@vitejs/devtools-kit/client'
import { events, isEnabled, setInspectorMode } from './listeners'

const OPEN_IN_EDITOR_RPC = 'vite:core:open-in-editor'

export default function clientScriptSetup(ctx: DockClientScriptContext): void {
  let cleanupClick: (() => void) | undefined
  let classicDispose: (() => void) | undefined

  const deactivate = () => {
    cleanupClick?.()
    cleanupClick = undefined
    classicDispose?.()
    classicDispose = undefined
    setInspectorMode(null)
  }

  ctx.current.events.on('entry:activated', () => {
    cleanupClick?.()
    void (async () => {
      const mod = await import('virtual:vue-inspector-path:client/overlay.ts')
      classicDispose?.()
      classicDispose = mod.mountOverlay()
      setInspectorMode('classic')

      cleanupClick = events.on('click', async (info) => {
        await (ctx.rpc.call as (name: string, ...args: unknown[]) => Promise<unknown>)(
          OPEN_IN_EDITOR_RPC,
          info.fullpath,
        )
        deactivate()
        void ctx.docks.switchEntry(null)
      })
      isEnabled.value = true
    })()
  })

  ctx.current.events.on('entry:deactivated', () => {
    deactivate()
  })
}
