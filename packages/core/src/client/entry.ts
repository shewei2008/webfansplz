/**
 * entry.ts — 双箭头入口
 * 箭头 A → 经典遮罩 overlay.ts
 * 箭头 B → 盒模型遮罩 overlay2.ts
 * 互斥：同时只激活一种
 */
import inspectorOptions from 'virtual:vue-inspector-options'
import { watchEffect } from 'vue'
import {
  postV3InspectorMessageToHost,
  V3INSPECTOR_HOST_COMMAND_MESSAGE,
  V3INSPECTOR_MESSAGE_SOURCE_CHILD,
  V3INSPECTOR_MODE_STATE_MESSAGE,
  V3INSPECTOR_MESSAGE_SOURCE_HOST,
  type V3InspectorHostCommandMessage,
} from './host-protocol'
import {
  activeMode,
  events,
  pinnedInfo,
  setInspectorMode,
  clearPinnedSelection,
  unpinElement,
  type InspectorMode,
} from './listeners'

function postModeStateToHost(mode: InspectorMode): void {
  if (window.parent === window && !window.opener) return
  postV3InspectorMessageToHost(
    {
      type: V3INSPECTOR_MODE_STATE_MESSAGE,
      source: V3INSPECTOR_MESSAGE_SOURCE_CHILD,
      payload: { mode },
    },
    inspectorOptions.hostTargetOrigin ?? '*',
  )
}

function isAllowedHostOrigin(origin: string): boolean {
  const expected = inspectorOptions.hostTargetOrigin ?? '*'
  return expected === '*' || origin === expected
}

const KEY_IGNORE = 'data-v-inspector-ignore'
const ENTRY_ID = 'vue-inspector-entry'
const ENTRY_STYLE_ID = 'vue-inspector-entry-style'
const ENTRY_DISPOSE_KEY = '__VUE_INSPECTOR_ENTRY_DISPOSE__'

declare global {
  interface Window {
    [ENTRY_DISPOSE_KEY]?: () => void
  }
}

type ModeKey = Exclude<InspectorMode, null>

let classicDispose: (() => void) | undefined
let boxDispose: (() => void) | undefined

function getMountedMode(): ModeKey | null {
  if (classicDispose) return 'classic'
  if (boxDispose) return 'box'
  return null
}

/** 双箭头互斥：换另一种遮罩时取消固定（标线随旧 overlay dispose 一并移除） */
function prepareSwitchToMode(next: ModeKey): void {
  const mounted = getMountedMode()
  if (mounted && mounted !== next) unpinElement()
}

const ARROW_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M5 12h12M13 6l6 6-6 6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`

function injectEntryStyle(): void {
  let style = document.getElementById(ENTRY_STYLE_ID) as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = ENTRY_STYLE_ID
    document.head.appendChild(style)
  }
  style.textContent = `
#${ENTRY_ID} {
  position: fixed;
  z-index: 2147483647;
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: none;
}
.vue-inspector-entry-btn {
  pointer-events: auto;
  width: 36px;
  height: 36px;
  margin: 0;
  padding: 0;
  border: 1px solid rgba(0,0,0,.08);
  border-radius: 8px;
  background: #fff;
  color: #94a3b8;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 1px 3px rgba(0,0,0,.12);
  transition: color .15s, background .15s, border-color .15s;
}
.vue-inspector-entry-btn:hover {
  color: #42b883;
  border-color: #42b88355;
}
.vue-inspector-entry-btn.is-active {
  color: #fff;
  background: #42b883;
  border-color: #42b883;
}
.vue-inspector-entry-btn[data-mode="box"].is-active {
  background: #3b82f6;
  border-color: #3b82f6;
}
.vue-inspector-entry-btn[data-mode="box"]:hover {
  color: #3b82f6;
  border-color: #3b82f655;
}
.vue-inspector-entry-btn[data-mode="box"].is-active:hover {
  color: #fff;
}
.vue-inspector-entry-btn[data-mode="box"] svg {
  transform: rotate(90deg);
}
`
}

async function ensureModeMounted(mode: ModeKey): Promise<void> {
  if (mode === 'classic') {
    if (boxDispose) {
      boxDispose()
      boxDispose = undefined
    }
    if (!classicDispose) {
      const mod = await import('virtual:vue-inspector-path:client/overlay.ts')
      classicDispose = mod.mountOverlay()
    }
  } else {
    if (classicDispose) {
      classicDispose()
      classicDispose = undefined
    }
    if (!boxDispose) {
      const mod = await import('virtual:vue-inspector-path:client/overlay2.ts')
      boxDispose = mod.mountOverlay()
    }
  }
}

function unmountAllOverlays(): void {
  classicDispose?.()
  classicDispose = undefined
  boxDispose?.()
  boxDispose = undefined
}

/**
 * 宿主下发的模式：先确保遮罩挂载，再置位
 * 不复用 switchMode 的「同模式取反」语义，避免宿主与子项目状态不一致时点不动
 */
async function applyModeFromHost(mode: InspectorMode): Promise<void> {
  if (mode == null) {
    if (!pinnedInfo.value) unmountAllOverlays()
    setInspectorMode(null)
    return
  }
  prepareSwitchToMode(mode)
  await ensureModeMounted(mode)
  if (activeMode.value !== mode) setInspectorMode(mode)
}

function isKeyActive(key: string, event: KeyboardEvent): boolean {
  switch (key) {
    case 'shift':
    case 'control':
    case 'alt':
    case 'meta':
      return event.getModifierState(key.charAt(0).toUpperCase() + key.slice(1))
    default:
      return key === event.key.toLowerCase()
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.repeat || event.key === undefined) return

  // Ctrl+E：经典箭头（开/关，与点击经典按钮一致）
  if (event.ctrlKey && !event.altKey && !event.metaKey && event.key.toLowerCase() === 'e') {
    event.preventDefault()
    const next: InspectorMode = activeMode.value === 'classic' ? null : 'classic'
    void switchMode(next)
    return
  }

  const combo =
    typeof inspectorOptions.toggleComboKey === 'string'
      ? inspectorOptions.toggleComboKey.toLowerCase().split('-')
      : false
  if (!combo) return
  if (!combo.every((key: string) => isKeyActive(key, event))) return

  const next: InspectorMode = activeMode.value ? null : 'classic'
  void switchMode(next)
}

/** 开关遮罩模式；关闭时不卸固定层（有 pin 时保留 overlay） */
export async function switchMode(mode: InspectorMode): Promise<void> {
  if (mode == null) {
    setInspectorMode(null)
    if (!pinnedInfo.value) unmountAllOverlays()
    return
  }
  prepareSwitchToMode(mode)
  await ensureModeMounted(mode)
  setInspectorMode(mode)
  if (pinnedInfo.value) events.emit('pin', pinnedInfo.value)
}

function createButton(mode: ModeKey, label: string): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'vue-inspector-entry-btn'
  btn.dataset.mode = mode
  btn.setAttribute(KEY_IGNORE, 'true')
  btn.setAttribute('aria-label', label)
  btn.title = label
  btn.innerHTML = ARROW_SVG
  btn.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    const next: InspectorMode = activeMode.value === mode ? null : mode
    void switchMode(next)
  })
  return btn
}

function setupEntry(): () => void {
  window[ENTRY_DISPOSE_KEY]?.()
  injectEntryStyle()

  const root = document.createElement('div')
  root.id = ENTRY_ID
  root.setAttribute(KEY_IGNORE, 'true')

  const classicBtn = createButton('classic', 'Classic overlay')
  const boxBtn = createButton('box', 'Box-model overlay')
  root.append(classicBtn, boxBtn)
  document.body.appendChild(root)

  const stopPosEffect = watchEffect(() => {
    const { toggleButtonVisibility, toggleButtonPos } = inspectorOptions
    const hidden = toggleButtonVisibility === 'never'
    root.style.display = hidden ? 'none' : 'flex'
    root.style.position = 'fixed'

    const [x, y] = (toggleButtonPos || 'top-right').split('-')
    root.style.top = ''
    root.style.right = ''
    root.style.bottom = ''
    root.style.left = ''
    ;(root.style as any)[x!] = '15px'
    ;(root.style as any)[y!] = '15px'
  })

  const stopActiveEffect = watchEffect(() => {
    const mode = activeMode.value
    classicBtn.classList.toggle('is-active', mode === 'classic')
    boxBtn.classList.toggle('is-active', mode === 'box')
    postModeStateToHost(mode)
  })

  document.body.addEventListener('keydown', onKeydown)

  const onHostMessage = (event: MessageEvent) => {
    const data = event.data as Partial<V3InspectorHostCommandMessage> | undefined
    if (
      data?.type !== V3INSPECTOR_HOST_COMMAND_MESSAGE ||
      data.source !== V3INSPECTOR_MESSAGE_SOURCE_HOST
    )
      return
    if (!isAllowedHostOrigin(event.origin)) return
    const payload = data.payload
    if (!payload || typeof payload !== 'object' || !('command' in payload)) return
    if (payload.command === 'switchMode') {
      // 宿主下发的模式直接以「目标状态」应用，不做同模式取反
      void applyModeFromHost(payload.mode ?? null)
    } else if (payload.command === 'unpin') unpinElement()
  }
  window.addEventListener('message', onHostMessage)

  const dispose = () => {
    stopPosEffect()
    stopActiveEffect()
    document.body.removeEventListener('keydown', onKeydown)
    window.removeEventListener('message', onHostMessage)
    unmountAllOverlays()
    setInspectorMode(null)
    root.remove()
    if (window[ENTRY_DISPOSE_KEY] === dispose) delete window[ENTRY_DISPOSE_KEY]
  }

  window[ENTRY_DISPOSE_KEY] = dispose
  return dispose
}

function bootstrapEntry(): () => void {
  if (!document.body) {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        dispose = setupEntry()
      },
      { once: true },
    )
    return () => {}
  }
  return setupEntry()
}

let dispose = bootstrapEntry()
if (import.meta.hot) {
  import.meta.hot.dispose(() => dispose())
  import.meta.hot.accept(() => {
    dispose = bootstrapEntry()
  })
}

export { activeMode, clearPinnedSelection, unpinElement, events }
