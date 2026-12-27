/**
 * record.ts — 源码坐标存储与查询
 * 编译期插桩调用 recordPosition；运行时用 findTrace* 反查 DOM→文件行列
 */
import type { VNode } from 'vue'

const KEY_DATA = 'data-v-inspector' // DOM 兜底属性：file:line:col
const KEY_IGNORE = 'data-v-inspector-ignore' // 命中忽略标记
const KEY_PROPS_DATA = '__v_inspector' // props 上隐藏的同内容字段（不进 DOM）
const KEY_GLOBAL = '__vue_inspector_store__' // globalThis 上单例 store 键名

/** 源码位置：[相对路径, 行, 列] */
export type PositionInfo = [source: string, line: number, column: number]

/** 运行时索引结构 */
interface Store {
  hasData: boolean // 是否已有任意记录
  vnodeToPos: WeakMap<object, PositionInfo> // vnode.props → 坐标（Weak，随 GC）
  fileToVNode: Map<string, WeakSet<object>> // 文件 → 相关 props 集合
  posToVNode: Map<string, Map<number, Map<number, WeakSet<object>>>> // 文件→行→列→props
  events?: unknown // listeners 可挂事件总线
}

const globalStore = globalThis as typeof globalThis & {
  [KEY_GLOBAL]?: Store
}

/** 取已有 store 或新建（HMR 后仍复用同一份） */
const store: Store =
  globalStore[KEY_GLOBAL] ??
  ({
    hasData: false,
    vnodeToPos: new WeakMap(),
    fileToVNode: new Map(),
    posToVNode: new Map(),
  } satisfies Store)

if (!globalStore[KEY_GLOBAL]) {
  Object.defineProperty(globalStore, KEY_GLOBAL, {
    value: store,
    configurable: true,
    enumerable: false, // 不污染枚举
  })
}

/** 内部 store 访问（listeners 挂 events 用） */
export function getInternalStore(): Store {
  return store
}

/** 解析 "path:line:col" 字符串 */
function parsePositionInfo(value: unknown): PositionInfo | undefined {
  if (typeof value !== 'string') return
  const match = value.match(/^(.+):(\d+):(\d+)$/)
  if (!match) return
  return [match[1]!, Number(match[2]), Number(match[3])]
}

/**
 * 若 props 上仍有 data-v-inspector，挪到不可枚举的 __v_inspector
 * 避免渲染时把调试属性写进真实 DOM（VNode 插桩路径）
 */
function moveInspectorDataToHiddenProps(props: Record<string, unknown>): void {
  const data = props[KEY_DATA]
  if (typeof data !== 'string') return

  delete props[KEY_DATA] // 去掉公开属性

  if (KEY_PROPS_DATA in props) return // 已有隐藏字段则不覆盖

  Object.defineProperty(props, KEY_PROPS_DATA, {
    value: data,
    configurable: true,
    enumerable: false,
  })
}

/**
 * 编译插桩入口：在创建 VNode 时记录源码坐标
 * 由 index.ts 注入的 _vueInspectorRecord → recordPosition
 */
export function recordPosition(source: string, line: number, column: number, node: VNode): VNode {
  if (!node || typeof node === 'string' || typeof node === 'number') return node // 文本节点跳过

  store.hasData = true

  const props = (node.props ||= {}) as Record<string, unknown> // 确保有 props 对象
  moveInspectorDataToHiddenProps(props)
  store.vnodeToPos.set(props, [source, line, column]) // 主索引：props → 坐标

  // 按文件索引
  if (!store.fileToVNode.has(source)) store.fileToVNode.set(source, new WeakSet())
  store.fileToVNode.get(source)!.add(props)

  // 按 文件→行→列 三级索引
  if (!store.posToVNode.has(source)) store.posToVNode.set(source, new Map())
  const lineMap = store.posToVNode.get(source)!
  if (!lineMap.has(line)) lineMap.set(line, new Map())
  const columnMap = lineMap.get(line)!
  if (!columnMap.has(column)) columnMap.set(column, new WeakSet())
  columnMap.get(column)!.add(props)

  return node // 原样返回，不改变渲染
}

/** 从 VNode.props 取坐标：WeakMap 优先，否则读隐藏 props */
function getPositionFromVNode(node: VNode): PositionInfo | undefined {
  const props = node?.props as Record<string, unknown> | undefined
  if (!props) return
  return store.vnodeToPos.get(props) ?? parsePositionInfo(props[KEY_PROPS_DATA])
}

/**
 * 组件根：通过 el.__vnode.ctx.vnode 找组件自身坐标
 * （点在组件根 DOM 上时，元素 vnode 可能没有插桩）
 */
function getComponentPositionFromElement(el: Element): [PositionInfo, VNode] | undefined {
  const vnode = (el as any).__vnode?.ctx?.vnode as VNode | undefined
  if (!vnode || vnode.el !== el) return // 必须是该组件根元素

  const pos = getPositionFromVNode(vnode)
  if (!pos) return

  return [pos, vnode]
}

/** 两个 PositionInfo 是否完全相同 */
function isSamePosition(a: PositionInfo | undefined, b: PositionInfo): boolean {
  return Boolean(a && a[0] === b[0] && a[1] === b[1] && a[2] === b[2])
}

/** 命中结果封装：坐标 + DOM + VNode，供 overlay / open-in-editor 使用 */
export class ElementTraceInfo {
  pos: PositionInfo
  vnode: VNode | undefined
  el: Element | undefined

  constructor(pos: PositionInfo, el?: Element, vnode?: VNode) {
    this.vnode = vnode
    this.pos = pos
    this.el = el
  }

  /** 仅文件路径 */
  get filepath(): string {
    return this.pos[0]
  }

  /** file:line:column，给 __open-in-editor */
  get fullpath(): string {
    let file = this.pos[0]
    if (this.pos[1]) {
      file += `:${this.pos[1]}`
      if (this.pos[2]) file += `:${this.pos[2]}`
    }
    return file
  }

  /** 元素视口矩形 */
  get rect(): DOMRect | undefined {
    return this.el?.getBoundingClientRect()
  }

  /** 同文件的其它已追踪元素（全页扫描，偏慢，按需用） */
  getElementsSameFile(): Element[] | undefined {
    return Array.from(document.querySelectorAll('*')).filter(
      (el) => el !== this.el && findTraceFromElement(el)?.filepath === this.filepath,
    )
  }

  /** 向上找父级追踪信息：先 VNode.parent，再 DOM parent */
  getParent(): ElementTraceInfo | undefined {
    const parentVNode = (this.vnode as any)?.parent
    const parentEl = this.el?.parentElement
    return findTraceFromVNode(parentVNode) ?? findTraceFromElement(parentEl)
  }

  /** 同坐标的其它 DOM（overlay 辅助高亮） */
  getElementsSamePosition(): Element[] | undefined {
    const selector =
      typeof this.vnode?.type === 'string' ? this.vnode.type : this.el?.tagName.toLowerCase() || '*'

    return Array.from(document.querySelectorAll(selector)).filter(
      (el) => el !== this.el && isSamePosition(findTraceFromElement(el)?.pos, this.pos),
    )
  }
}

/**
 * 从 DOM 反查源码坐标，优先级：
 * 1) 元素自身 __vnode 插桩
 * 2) 组件根 ctx.vnode
 * 3) data-v-inspector 属性兜底
 */
export function findTraceFromElement(el?: Element | null): ElementTraceInfo | undefined {
  if (!el) return
  const vnode: VNode | undefined = (el as any).__vnode
  const vnodeTrace = findTraceFromVNode(vnode, el)
  if (vnodeTrace) return vnodeTrace

  const componentPosition = getComponentPositionFromElement(el)
  if (componentPosition) return new ElementTraceInfo(componentPosition[0], el, componentPosition[1])

  const attrPos = parsePositionInfo(el.getAttribute(KEY_DATA))
  if (attrPos) return new ElementTraceInfo(attrPos, el, vnode)
}

/** 直接从 VNode 取追踪信息 */
export function findTraceFromVNode(vnode?: VNode, el?: Element): ElementTraceInfo | undefined {
  if (!vnode) return
  const pos = getPositionFromVNode(vnode)
  if (!pos) return
  return new ElementTraceInfo(pos, (el ?? vnode?.el ?? undefined) as any, vnode)
}

/**
 * 按指针坐标从上到下找第一个可追踪元素
 * 遇到 ignore 节点则只看其下方（更深层）元素
 */
export function findTraceAtPointer(e: { x: number; y: number }): ElementTraceInfo | undefined {
  let elements = document.elementsFromPoint(e.x, e.y) // 顶→底叠层
  const ignoreIndex = elements.findIndex((node) => node?.hasAttribute?.(KEY_IGNORE))
  if (ignoreIndex !== -1) elements = elements.slice(ignoreIndex + 1) // 丢掉 ignore 及以上遮罩

  for (const el of elements) {
    const match = findTraceFromElement(el)
    if (match) return match
  }
}

/** 是否已有任何坐标数据（插桩或 DOM 属性） */
export function hasData(): boolean {
  return (
    store.hasData ||
    (typeof document !== 'undefined' && document.querySelector(`[${KEY_DATA}]`) != null)
  )
}
