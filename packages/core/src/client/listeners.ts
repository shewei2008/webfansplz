/**
 * listeners.ts — 浏览器端事件层
 * 职责：模式开关、固定选中、pointer 命中、向外 emit hover/click/pin/unpin
 */
import type { Emitter } from 'nanoevents'
import type { ElementTraceInfo } from './record'
import { createNanoEvents } from 'nanoevents'
import { customRef, ref, shallowRef } from 'vue'
import { findTraceAtPointer, getInternalStore } from './record'

/** 固定工具栏操作类型 */
export type PinToolbarAction = 'add-to-ai' | 'view-detail' | 'delete'

export * from './record'

const KEY_IGNORE = 'data-v-inspector-ignore'
/** 检查作用域标记：声明后只对该容器内的元素命中，移出容器即关闭遮罩 */
const KEY_SCOPE = 'data-v-inspector-scope'

/** 当前遮罩模式：classic=简单高亮，box=盒模型，null=关闭 */
export type InspectorMode = 'classic' | 'box' | null

export const lastMatchedElement = shallowRef<ElementTraceInfo | undefined>()

/** 固定选中的节点（独立固定层；hover 仍可自由切换） */
export const pinnedInfo = shallowRef<ElementTraceInfo | undefined>()

/** 固定时点击点相对选中框左上角的偏移（视口 px，随框滚动更新） */
export type PinnedPointerOffset = { dx: number; dy: number }

export const pinnedPointer = shallowRef<PinnedPointerOffset | undefined>()

/** 当前激活的遮罩模式 */
export const activeMode = ref<InspectorMode>(null)

export interface Events {
  hover: (info: ElementTraceInfo | undefined, event: MouseEvent | PointerEvent) => void
  click: (info: ElementTraceInfo, event: MouseEvent | PointerEvent) => void
  enabled: () => void
  disabled: () => void
  /** 模式切换（entry 双按钮用） */
  mode: (mode: InspectorMode) => void
  /** 固定选中 */
  pin: (info: ElementTraceInfo) => void
  /** 取消固定（入口按钮关闭 / Esc） */
  unpin: () => void
  /** 固定工具栏操作 */
  pinAction: (action: PinToolbarAction, info: ElementTraceInfo) => void
}

const store = getInternalStore() as ReturnType<typeof getInternalStore> & {
  events?: Emitter<Events>
}

export const events: Emitter<Events> = (store.events ||= createNanoEvents<Events>())

export const isEnabled = customRef<boolean>(() => {
  const value = ref(false)

  return {
    get() {
      return value.value
    },
    set(newValue) {
      if (newValue === value.value) return
      value.value = newValue
      events.emit(newValue ? 'enabled' : 'disabled')
    },
  }
})

/** 关闭检查交互（箭头熄灭），保留固定框与已挂载 overlay */
export function exitInspectModeKeepPin(): void {
  if (activeMode.value === null && !isEnabled.value) return
  activeMode.value = null
  isEnabled.value = false
  lastMatchedElement.value = undefined
  events.emit('mode', null)
}

/** 固定选中某节点 */
export function pinElement(info: ElementTraceInfo, pointer?: PinnedPointerOffset): void {
  pinnedInfo.value = info
  pinnedPointer.value = pointer
  lastMatchedElement.value = info
  events.emit('pin', info)
  exitInspectModeKeepPin()
}

/** 取消固定；暴露给入口按钮 / Esc / 外部 */
export function unpinElement(): void {
  if (!pinnedInfo.value) return
  pinnedInfo.value = undefined
  pinnedPointer.value = undefined
  events.emit('unpin')
}

/** 清除选中悬浮框（固定层 + 工具栏 + 标线） */
export const clearPinnedSelection = unpinElement

/** 切换遮罩模式；传 null 关闭交互（不取消固定） */
export function setInspectorMode(mode: InspectorMode): void {
  if (activeMode.value === mode) {
    if (mode == null) return
    mode = null
  }
  if (mode == null) {
    exitInspectModeKeepPin()
    return
  }
  if (mode != null && activeMode.value && activeMode.value !== mode) unpinElement()

  activeMode.value = mode
  isEnabled.value = true
  events.emit('mode', mode)
}

function isIgnoredEvent(event: Event): boolean {
  const target = event.target
  return target instanceof Element && Boolean(target.closest(`[${KEY_IGNORE}]`))
}

/** 事件目标是否落在检查作用域之外；未声明作用域时全站生效 */
function isOutOfScope(event: Event): boolean {
  const scope = document.querySelector(`[${KEY_SCOPE}]`)
  if (!scope) return false
  const target = event.target
  return !(target instanceof Node) || !scope.contains(target)
}

/** 鼠标移出视口后暂停 hover 高亮（固定选中层不受影响） */
function clearHoverHighlight(event: Event): void {
  if (lastMatchedElement.value === undefined) return
  lastMatchedElement.value = undefined
  events.emit('hover', undefined, event as MouseEvent)
}

function restoreHoverHighlight(event: MouseEvent | PointerEvent): void {
  if (!isEnabled.value) return
  if (isIgnoredEvent(event)) return
  if (isOutOfScope(event)) {
    clearHoverHighlight(event)
    return
  }
  const result = findTraceAtPointer({ x: event.clientX, y: event.clientY })
  if (result?.el === lastMatchedElement.value?.el) return
  lastMatchedElement.value = result
  events.emit('hover', result, event)
}

if (typeof document !== 'undefined') {
  document.documentElement.addEventListener('mouseleave', (event) => {
    if (!isEnabled.value) return
    clearHoverHighlight(event)
  })

  document.documentElement.addEventListener('mouseenter', (event) => {
    restoreHoverHighlight(event)
  })

  document.addEventListener('pointermove', (event) => {
    if (!isEnabled.value) return
    if (isIgnoredEvent(event)) return

    // 移出作用域：清空悬停，让遮罩立即关闭
    if (isOutOfScope(event)) {
      if (lastMatchedElement.value) clearHoverHighlight(event)
      return
    }

    const result = findTraceAtPointer({ x: event.clientX, y: event.clientY })
    if (result?.el === lastMatchedElement.value?.el) return
    lastMatchedElement.value = result
    events.emit('hover', result, event)
  })

  document.addEventListener(
    'click',
    (event) => {
      if (!isEnabled.value) return
      if (isIgnoredEvent(event)) return
      if (isOutOfScope(event)) return

      const result = findTraceAtPointer({ x: event.clientX, y: event.clientY })
      if (!result) return

      events.emit('click', result, event)
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
      return false
    },
    true,
  )

  // Esc 取消固定（保持模式开启，可继续 hover）
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    if (!pinnedInfo.value) return
    event.preventDefault()
    unpinElement()
  })

  // 点击固定框外清除选中（空白或其它区域；框内与 inspector 自身不处理）
  document.addEventListener(
    'click',
    (event) => {
      const pinned = pinnedInfo.value
      if (!pinned?.el) return
      if (isIgnoredEvent(event)) return
      if (isOutOfScope(event)) return

      const path = typeof event.composedPath === 'function' ? event.composedPath() : []
      const insidePinned =
        path.length > 0
          ? path.includes(pinned.el)
          : event.target instanceof Node && pinned.el.contains(event.target)
      if (insidePinned) return

      // 检查态下点击其它可追溯组件：交给既有 click 逻辑换选，不在此处清除
      if (isEnabled.value) {
        const hit = findTraceAtPointer({ x: event.clientX, y: event.clientY })
        if (hit?.el && hit.el !== pinned.el) return
      }

      unpinElement()
    },
    true,
  )
}
