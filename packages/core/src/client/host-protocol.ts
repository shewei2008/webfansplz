/**
 * iframe 宿主 ↔ 子项目（v3inspector）postMessage 约定
 */
import type { ElementTraceInfo, InspectorMode, PinToolbarAction } from './listeners'
import type { PositionInfo } from './record'

/** 可经 postMessage 传递的源码定位快照（不含 DOM / VNode） */
export interface V3InspectorTraceSnapshot {
  fullpath: string
  filepath: string
  line: number
  column: number
  pos: PositionInfo
  tagName: string
  /** 元素所属 Vue 组件名（add-to-ai 时附带，供宿主展示） */
  componentName?: string
  rect: {
    top: number
    left: number
    width: number
    height: number
    bottom: number
    right: number
  } | null
}

export function serializeTraceForHost(info: ElementTraceInfo): V3InspectorTraceSnapshot {
  const [filepath, line, column] = info.pos
  const r = info.rect
  const file = String(filepath ?? '')
  const ln = Number(line ?? 0)
  const col = Number(column ?? 0)
  return {
    fullpath: String(info.fullpath),
    filepath: file,
    line: ln,
    column: col,
    pos: [file, ln, col],
    tagName: info.el?.tagName?.toLowerCase() ?? '',
    rect: r
      ? {
          top: r.top,
          left: r.left,
          width: r.width,
          height: r.height,
          bottom: r.bottom,
          right: r.right,
        }
      : null,
  }
}

/** 经 JSON 深拷贝后再 postMessage，避免 VNode/DOM 等不可克隆对象 */
export function postV3InspectorMessage(
  target: Window,
  message: unknown,
  targetOrigin: string,
): boolean {
  let body: unknown
  try {
    body = JSON.parse(JSON.stringify(message))
  } catch (e) {
    console.warn('[Vue Inspector] 消息无法 JSON 序列化，已取消 postMessage', e)
    return false
  }
  try {
    target.postMessage(body, targetOrigin)
    return true
  } catch (e) {
    console.warn('[Vue Inspector] postMessage 失败', e)
    return false
  }
}

/** 向 iframe 父级（及 top / opener）发送消息 */
export function postV3InspectorMessageToHost(message: unknown, targetOrigin = '*'): void {
  const inFrame = window.parent !== window
  if (inFrame) {
    postV3InspectorMessage(window.parent, message, targetOrigin)
    if (window.top && window.top !== window.parent) {
      postV3InspectorMessage(window.top, message, targetOrigin)
    }
  }
  if (window.opener && !window.opener.closed) {
    postV3InspectorMessage(window.opener, message, targetOrigin)
  }
}

export const V3INSPECTOR_INSPECT_DETAIL_MESSAGE = 'v3inspector:inspect-detail' as const
export const V3INSPECTOR_HOST_COMMAND_MESSAGE = 'v3inspector:host-command' as const
export const V3INSPECTOR_PIN_ACTION_MESSAGE = 'v3inspector:pin-action' as const
/** 子项目双箭头检查模式（classic / box / 关闭）同步给宿主 */
export const V3INSPECTOR_MODE_STATE_MESSAGE = 'v3inspector:mode-state' as const

export const V3INSPECTOR_MESSAGE_SOURCE_CHILD = 'v3inspector' as const
export const V3INSPECTOR_MESSAGE_SOURCE_HOST = 'v3inspector-host' as const

export type V3InspectorHostCommandPayload =
  | { command: 'switchMode'; mode: InspectorMode }
  | { command: 'unpin' }

export interface V3InspectorHostCommandMessage {
  type: typeof V3INSPECTOR_HOST_COMMAND_MESSAGE
  source: typeof V3INSPECTOR_MESSAGE_SOURCE_HOST
  payload: V3InspectorHostCommandPayload
}

/** 固定工具栏操作（添加到AI聊天框 / 查看详情 / 删除）回传宿主的消息 */
export interface V3InspectorPinActionMessage {
  type: typeof V3INSPECTOR_PIN_ACTION_MESSAGE
  source: typeof V3INSPECTOR_MESSAGE_SOURCE_CHILD
  payload: {
    action: PinToolbarAction
    trace: V3InspectorTraceSnapshot
    /** add-to-ai 时附带的元素截图（JPEG/PNG dataURL，仅用于宿主展示） */
    screenshot?: string | null
    /** add-to-ai 时附带的当前页面地址 */
    pageUrl?: string
  }
}

/** 双箭头激活状态回传宿主 */
export interface V3InspectorModeStateMessage {
  type: typeof V3INSPECTOR_MODE_STATE_MESSAGE
  source: typeof V3INSPECTOR_MESSAGE_SOURCE_CHILD
  payload: {
    mode: InspectorMode
  }
}
