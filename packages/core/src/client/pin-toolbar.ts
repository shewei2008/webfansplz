/**
 * pin-toolbar.ts — 固定选中时的操作按钮组（点击点上方、悬停固定框时显示）
 */
import type { PinToolbarAction } from './listeners'
import inspectorOptions from 'virtual:vue-inspector-options'
import {
  postV3InspectorMessageToHost,
  serializeTraceForHost,
  V3INSPECTOR_MESSAGE_SOURCE_CHILD,
  V3INSPECTOR_PIN_ACTION_MESSAGE,
} from './host-protocol'
import type { ElementTraceInfo } from './listeners'
import {
  captureElementThumbnail,
  getComponentNameForElement,
  openInspectDetail,
} from './inspect-detail'
import { events, pinnedInfo, type PinnedPointerOffset } from './listeners'

export type { PinToolbarAction }

/** 把固定工具栏操作直接回传宿主（iframe 内才发送），供宿主做 AI 聊天/删除等后续处理 */
function postPinActionToHost(
  action: PinToolbarAction,
  info: ElementTraceInfo,
  extra?: { screenshot?: string | null; pageUrl?: string; componentName?: string },
): void {
  if (window.parent === window) return
  const trace = serializeTraceForHost(info)
  if (extra?.componentName) trace.componentName = extra.componentName
  postV3InspectorMessageToHost(
    {
      type: V3INSPECTOR_PIN_ACTION_MESSAGE,
      source: V3INSPECTOR_MESSAGE_SOURCE_CHILD,
      payload: { action, trace, screenshot: extra?.screenshot ?? null, pageUrl: extra?.pageUrl },
    },
    inspectorOptions.hostTargetOrigin ?? '*',
  )
}

const STYLE_ID = 'vue-inspector-pin-toolbar-style'
const KEY_IGNORE = 'data-v-inspector-ignore'
const GAP_ABOVE = 10
const EDGE = 8
/** 固定框与工具栏之间桥接区的外扩容差，避免临界坐标误判 */
const BRIDGE_PAD = 6

const ACTIONS: { id: PinToolbarAction; label: string; icon: string }[] = [
  {
    id: 'add-to-ai',
    label: '添加到AI聊天框',
    icon: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"/><path d="M8 9h8M8 13h5"/></svg>`,
  },
  {
    id: 'view-detail',
    label: '详情',
    icon: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/></svg>`,
  },
  {
    id: 'delete',
    label: '删除',
    icon: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>`,
  },
]

function injectToolbarStyle(): void {
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = STYLE_ID
    document.head.appendChild(style)
  }
  style.textContent = `
.vue-inspector-pin-toolbar {
  position: fixed;
  z-index: 2147483647;
  display: none;
  flex-direction: row;
  align-items: stretch;
  gap: 0;
  padding: 4px;
  border: 1px solid rgba(15,23,42,.08);
  border-radius: 6px;
  background: #fff;
  box-shadow: 0 8px 24px rgba(15,23,42,.12), 0 2px 6px rgba(15,23,42,.06);
  pointer-events: auto;
  font-family: system-ui, -apple-system, Segoe UI, sans-serif;
  opacity: 0;
  transform: translateY(4px);
  transition: opacity .15s ease, transform .15s ease;
}
.vue-inspector-pin-toolbar.is-visible {
  display: flex;
  opacity: 1;
  transform: translateY(0);
}
.vue-inspector-pin-btn {
  position: relative;
  min-width: 52px;
  margin: 0;
  padding: 6px 10px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: #64748b;
  cursor: pointer;
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 3px;
  transition: background .15s ease, color .15s ease, transform .1s ease;
}
.vue-inspector-pin-btn .vue-inspector-pin-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.vue-inspector-pin-btn .vue-inspector-pin-label {
  font-size: 11px;
  font-weight: 500;
  line-height: 1.15;
  color: #334155;
  text-align: left;
  white-space: nowrap;
  pointer-events: none;
}
.vue-inspector-pin-btn:hover .vue-inspector-pin-label,
.vue-inspector-pin-btn:focus-visible .vue-inspector-pin-label {
  color: inherit;
}
.vue-inspector-pin-btn:focus-visible {
  outline: 2px solid #42b883;
  outline-offset: 1px;
}
.vue-inspector-pin-btn:active {
  transform: scale(0.94);
}
.vue-inspector-pin-btn + .vue-inspector-pin-btn::before {
  content: "";
  position: absolute;
  left: 0;
  top: 6px;
  bottom: 6px;
  width: 1px;
  background: rgba(15,23,42,.08);
  pointer-events: none;
}
.vue-inspector-pin-btn[data-action="add-to-ai"]:hover {
  background: #ecfdf5;
  color: #059669;
}
.vue-inspector-pin-btn[data-action="view-detail"]:hover {
  background: #eff6ff;
  color: #2563eb;
}
.vue-inspector-pin-btn[data-action="delete"]:hover {
  background: #fef2f2;
  color: #dc2626;
}
`
}

function pointInRect(x: number, y: number, rect: DOMRect): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
}

/**
 * 固定框与工具栏之间的缝隙桥接区。
 * 工具栏在框外时（上方/下方），鼠标穿过两者间隙期间仍视为在「操作区域」内，
 * 否则工具栏会在 pointerenter 触发前消失，导致按钮无法点击。
 * 垂直方向重叠（工具栏压在框上）时返回 null，无需桥接。
 */
function getBridgeRect(anchor: DOMRect, toolbar: DOMRect): DOMRect | null {
  const left = Math.max(anchor.left, toolbar.left) - BRIDGE_PAD
  const right = Math.min(anchor.right, toolbar.right) + BRIDGE_PAD
  if (right <= left) return null

  // 工具栏在固定框上方
  if (toolbar.bottom <= anchor.top) {
    const top = toolbar.bottom - BRIDGE_PAD
    const bottom = anchor.top + BRIDGE_PAD
    if (bottom <= top) return null
    return new DOMRect(left, top, right - left, bottom - top)
  }

  // 工具栏在固定框下方（顶部空间不足时翻转）
  if (toolbar.top >= anchor.bottom) {
    const top = anchor.bottom - BRIDGE_PAD
    const bottom = toolbar.top + BRIDGE_PAD
    if (bottom <= top) return null
    return new DOMRect(left, top, right - left, bottom - top)
  }

  return null
}

function clampPos(
  left: number,
  top: number,
  tw: number,
  th: number,
): { left: number; top: number } {
  const vw = window.innerWidth
  const vh = window.innerHeight
  return {
    left: Math.min(Math.max(EDGE, left), Math.max(EDGE, vw - EDGE - tw)),
    top: Math.min(Math.max(EDGE, top), Math.max(EDGE, vh - EDGE - th)),
  }
}

export interface PinToolbarHandle {
  root: HTMLDivElement
  /** 更新固定框范围与点击锚点；传 null 隐藏 */
  update: (anchor: DOMRect | null, pointer?: PinnedPointerOffset) => void
  dispose: () => void
}

/**
 * 创建固定选中工具栏，挂到 parent 下
 */
export function createPinToolbar(parent: HTMLElement): PinToolbarHandle {
  injectToolbarStyle()

  const root = document.createElement('div')
  root.className = 'vue-inspector-pin-toolbar'
  root.setAttribute(KEY_IGNORE, 'true')

  for (const action of ACTIONS) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'vue-inspector-pin-btn'
    btn.setAttribute('data-action', action.id)
    btn.setAttribute('aria-label', action.label)
    btn.innerHTML = `<span class="vue-inspector-pin-icon">${action.icon}</span><span class="vue-inspector-pin-label">${action.label}</span>`
    btn.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      const info = pinnedInfo.value
      console.log(`[Vue Inspector] pin-action: ${action.id}`, info?.el ?? null)
      if (!info) return
      events.emit('pinAction', action.id, info)

      // 添加到 AI 聊天框：先截取元素缩略图，再把截图与定位信息一并回传宿主
      if (action.id === 'add-to-ai' && info.el) {
        const targetEl = info.el
        void (async () => {
          let screenshot: string | null = null
          let componentName = ''
          try {
            ;[screenshot, componentName] = await Promise.all([
              captureElementThumbnail(targetEl),
              Promise.resolve(getComponentNameForElement(targetEl)),
            ])
          } catch (e) {
            console.warn('[Vue Inspector] 元素截图失败', e)
          }
          postPinActionToHost('add-to-ai', info, {
            screenshot,
            componentName,
            pageUrl: location.href,
          })
        })()
        return
      }

      postPinActionToHost(action.id, info)
      if (action.id === 'view-detail') void openInspectDetail(info)
    })
    root.appendChild(btn)
  }

  parent.appendChild(root)

  let anchorRect: DOMRect | null = null
  let anchorOffset: PinnedPointerOffset | undefined
  let hoverInside = false
  let hoverToolbar = false
  /** 工具栏最近一次布局后的视口矩形（隐藏时沿用旧值用于桥接判定） */
  let toolbarRect: DOMRect | null = null

  const setShown = (show: boolean) => {
    if (show) root.classList.add('is-visible')
    else root.classList.remove('is-visible')
  }

  /** 指针是否仍处于「固定框 / 工具栏 / 两者缝隙桥接区」之内 */
  const isPointerInKeepAliveArea = (x: number, y: number): boolean => {
    if (!anchorRect) return false
    if (pointInRect(x, y, anchorRect)) return true
    if (toolbarRect && pointInRect(x, y, toolbarRect)) return true
    if (toolbarRect) {
      const bridge = getBridgeRect(anchorRect, toolbarRect)
      if (bridge && pointInRect(x, y, bridge)) return true
    }
    return false
  }

  const layoutToolbar = () => {
    if (!anchorRect || (!hoverInside && !hoverToolbar)) {
      setShown(false)
      toolbarRect = null
      return
    }

    const px = anchorRect.left + (anchorOffset?.dx ?? anchorRect.width / 2)
    const py = anchorRect.top + (anchorOffset?.dy ?? anchorRect.height / 2)

    setShown(true)
    const tw = root.offsetWidth || 200
    const th = root.offsetHeight || 56

    let left = px - tw / 2
    let top = py - GAP_ABOVE - th
    if (top < EDGE) top = py + GAP_ABOVE

    const pos = clampPos(left, top, tw, th)
    root.style.left = `${pos.left}px`
    root.style.top = `${pos.top}px`
    toolbarRect = root.getBoundingClientRect()
  }

  const onPointerMove = (event: PointerEvent) => {
    if (!anchorRect) return
    hoverInside = isPointerInKeepAliveArea(event.clientX, event.clientY)
    layoutToolbar()
  }

  const onToolbarEnter = () => {
    hoverToolbar = true
    layoutToolbar()
  }
  const onToolbarLeave = (event: PointerEvent) => {
    hoverToolbar = false
    // 离开工具栏时可能正进入下方缝隙桥接区，按坐标判定，避免提前隐藏
    hoverInside = isPointerInKeepAliveArea(event.clientX, event.clientY)
    layoutToolbar()
  }

  root.addEventListener('pointerenter', onToolbarEnter)
  root.addEventListener('pointerleave', onToolbarLeave)
  document.addEventListener('pointermove', onPointerMove, true)
  window.addEventListener('scroll', layoutToolbar, true)
  window.addEventListener('resize', layoutToolbar)

  const update = (anchor: DOMRect | null, pointer?: PinnedPointerOffset) => {
    if (!anchor || anchor.width <= 0 || anchor.height <= 0) {
      anchorRect = null
      anchorOffset = undefined
      hoverInside = false
      hoverToolbar = false
      toolbarRect = null
      setShown(false)
      return
    }

    anchorRect = anchor
    if (pointer) {
      anchorOffset = pointer
      hoverInside = pointInRect(anchor.left + pointer.dx, anchor.top + pointer.dy, anchor)
    }
    layoutToolbar()
  }

  const dispose = () => {
    document.removeEventListener('pointermove', onPointerMove, true)
    window.removeEventListener('scroll', layoutToolbar, true)
    window.removeEventListener('resize', layoutToolbar)
    root.removeEventListener('pointerenter', onToolbarEnter)
    root.removeEventListener('pointerleave', onToolbarLeave)
    root.remove()
  }

  return { root, update, dispose }
}
