/**
 * inspect-detail.ts —「查看详情」九段信息采集，经 postMessage 交给宿主窗口
 */
import inspectorOptions from 'virtual:vue-inspector-options'
import type { ElementTraceInfo } from './record'
import { collectNodeDump } from './inspect-dump'
import { events, pinnedInfo } from './listeners'

import {
  postV3InspectorMessageToHost,
  V3INSPECTOR_INSPECT_DETAIL_MESSAGE,
  V3INSPECTOR_MESSAGE_SOURCE_CHILD,
} from './host-protocol'

export { V3INSPECTOR_INSPECT_DETAIL_MESSAGE } from './host-protocol'

const LEGACY_PANEL_ID = 'vue-inspector-detail-panel'
const KEY_IGNORE = 'data-v-inspector-ignore'

const STYLE_REPORT_KEYS = [
  'color',
  'backgroundColor',
  'fontSize',
  'fontWeight',
  'margin',
  'padding',
  'border',
  'width',
  'height',
  'opacity',
  'zIndex',
  'overflow',
] as const

interface StyleRuleItem {
  origin: string
  selector?: string
  cssText: string
  href?: string | null
}

interface ScreenshotResult {
  /** 预览用（多为 PNG data URL） */
  dataUrl: string | null
  /** JPEG data URL（下载） */
  dataUrlJpeg?: string | null
  /** WebP data URL（下载） */
  dataUrlWebp?: string | null
  note: string
  /** 截图耗时（毫秒） */
  durationMs: number
}

export interface InspectDetailReport {
  name: {
    tag: string
    componentName: string
    componentPath: string
    codeLine: string
    filepath: string
  }
  styles: {
    inline: string
    computed: Record<string, string>
    rules: StyleRuleItem[]
  }
  layout: Record<string, string>
  events: { source: string; name: string; detail: string }[]
  dataSources: Record<string, unknown>
  sharedState: Record<string, unknown>
  children: ReturnType<typeof collectNodeDump>
  animation: Record<string, string>
  screenshotSnapdom: ScreenshotResult
}

/** postMessage 载荷（宿主监听 `v3inspector:inspect-detail`） */
export interface V3InspectorInspectDetailPayload {
  trace: {
    fullpath: string
    filepath: string
    line: number
    column: number
    pos: ElementTraceInfo['pos']
  }
  report: InspectDetailReport
}

export interface V3InspectorInspectDetailMessage {
  type: typeof V3INSPECTOR_INSPECT_DETAIL_MESSAGE
  source: typeof V3INSPECTOR_MESSAGE_SOURCE_CHILD
  payload: V3InspectorInspectDetailPayload
}

function safeJson(value: unknown, depth = 0): unknown {
  if (value == null) return value
  if (typeof value === 'function') return `[Function ${value.name || 'anonymous'}]`
  if (typeof value !== 'object') return value
  if (depth > 2) return '[Object]'
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => safeJson(v, depth + 1))
  const out: Record<string, unknown> = {}
  let n = 0
  for (const key of Object.keys(value as object)) {
    if (n++ > 40) {
      out['…'] = 'truncated'
      break
    }
    try {
      out[key] = safeJson((value as Record<string, unknown>)[key], depth + 1)
    } catch {
      out[key] = '[unreadable]'
    }
  }
  return out
}

function getVueComponent(el: Element): any {
  const vnode = (el as any).__vnode
  if (vnode?.component) return vnode.component
  if ((el as any).__vueParentComponent) return (el as any).__vueParentComponent
  // 向上找最近组件实例
  let cur: Element | null = el
  while (cur) {
    const vn = (cur as any).__vnode
    if (vn?.component) return vn.component
    if ((cur as any).__vueParentComponent) return (cur as any).__vueParentComponent
    cur = cur.parentElement
  }
  return undefined
}

function getComponentName(comp: any): string {
  const type = comp?.type
  if (!type) return '（未知）'
  if (typeof type === 'string') return type
  return type.name || type.__name || type.displayName || 'Anonymous'
}

function getComponentPath(comp: any, fallback: string): string {
  return comp?.type?.__file || fallback || '（未知）'
}

function classifySheetOrigin(href: string | null): string {
  if (!href) return '页面/组件样式'
  if (/node_modules|cdn\.|unpkg|jsdelivr|googleapis|bootcdn|staticfile/i.test(href)) return '第三方'
  try {
    const u = new URL(href, location.href)
    if (u.origin !== location.origin) return '第三方/跨域'
  } catch {
    /* ignore */
  }
  return '外部样式表'
}

function collectMatchedRules(el: Element): StyleRuleItem[] {
  const items: StyleRuleItem[] = []
  const inline = el.getAttribute('style')
  if (inline) {
    items.push({ origin: 'inline', cssText: inline, selector: '[style]' })
  }

  for (const sheet of Array.from(document.styleSheets)) {
    const href = sheet.href
    const origin = classifySheetOrigin(href)
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      items.push({
        origin: origin.includes('第三方') ? '第三方(跨域不可读)' : '跨域样式表(不可读)',
        cssText: '',
        href,
      })
      continue
    }
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSStyleRule)) continue
      try {
        if (!el.matches(rule.selectorText)) continue
      } catch {
        continue
      }
      items.push({
        origin,
        selector: rule.selectorText,
        cssText: rule.style.cssText,
        href,
      })
    }
  }
  return items
}

function pickComputed(el: Element, keys: string[]): Record<string, string> {
  const cs = getComputedStyle(el)
  const out: Record<string, string> = {}
  for (const key of keys) {
    const v = (cs as any)[key]
    if (typeof v === 'string' && v) out[key] = v
  }
  return out
}

function collectEvents(el: Element, info: ElementTraceInfo): InspectDetailReport['events'] {
  const list: InspectDetailReport['events'] = []

  for (const attr of Array.from(el.attributes)) {
    if (/^on/i.test(attr.name)) {
      list.push({ source: 'DOM属性', name: attr.name, detail: attr.value.slice(0, 200) })
    }
  }

  const anyEl = el as any
  const domKeys = Object.keys(anyEl).filter(
    (k) => /^on[a-z]/i.test(k) && typeof anyEl[k] === 'function',
  )
  for (const k of domKeys) {
    list.push({ source: 'DOM属性处理器', name: k, detail: anyEl[k]?.name || 'fn' })
  }

  const vnode = info.vnode ?? (el as any).__vnode
  const props = vnode?.props as Record<string, unknown> | undefined
  if (props) {
    for (const [key, val] of Object.entries(props)) {
      if (!/^on[A-Z]/.test(key)) continue
      list.push({
        source: 'Vue vnode.props',
        name: key,
        detail: typeof val === 'function' ? `[Function ${val.name || 'handler'}]` : String(val),
      })
    }
  }

  // 埋点启发式
  const trackAttrs = ['data-track', 'data-sensors', 'data-growing', 'data-log', 'data-event']
  for (const name of trackAttrs) {
    const v = el.getAttribute(name)
    if (v) list.push({ source: '埋点属性(启发式)', name, detail: v })
  }
  if (!list.length) {
    list.push({ source: '—', name: '（未检测到）', detail: '运行时无法枚举全部监听器' })
  }
  return list
}

function collectDataAndShared(comp: any): {
  dataSources: Record<string, unknown>
  sharedState: Record<string, unknown>
} {
  const dataSources: Record<string, unknown> = {
    说明: '尽力采集；接口/缓存需业务约定，不可保证完整',
  }
  const sharedState: Record<string, unknown> = {}

  if (!comp) {
    dataSources['组件实例'] = '不可采集'
    sharedState['说明'] = '未找到 Vue 组件实例'
    return { dataSources, sharedState }
  }

  try {
    dataSources.props = safeJson(comp.props)
  } catch {
    dataSources.props = '[unreadable]'
  }
  try {
    dataSources.setupState = safeJson(comp.setupState)
  } catch {
    dataSources.setupState = '[unreadable]'
  }
  try {
    dataSources.data = safeJson(comp.data)
  } catch {
    dataSources.data = '[unreadable]'
  }
  try {
    dataSources.attrs = safeJson(comp.attrs)
  } catch {
    dataSources.attrs = '[unreadable]'
  }

  // computed / ctx 启发式
  try {
    const ctx = comp.ctx || comp.proxy
    if (ctx) {
      const keys = Object.keys(ctx)
        .filter((k) => !k.startsWith('$') && !k.startsWith('_'))
        .slice(0, 30)
      const snapshot: Record<string, unknown> = {}
      for (const k of keys) {
        try {
          snapshot[k] = safeJson(ctx[k])
        } catch {
          snapshot[k] = '[unreadable]'
        }
      }
      dataSources.ctxSnapshot = snapshot
    }
  } catch {
    /* ignore */
  }

  // Pinia 启发式
  try {
    const pinia = comp.appContext?.app?.config?.globalProperties?.$pinia
    if (pinia?._s) {
      const stores: Record<string, unknown> = {}
      for (const [id, store] of pinia._s) {
        try {
          stores[id] = safeJson({ ...store.$state })
        } catch {
          stores[id] = '[unreadable]'
        }
      }
      sharedState.pinia = stores
    } else {
      sharedState.pinia = '未检测到'
    }
  } catch {
    sharedState.pinia = '不可采集'
  }

  try {
    sharedState.provides = safeJson(comp.provides)
  } catch {
    sharedState.provides = '[unreadable]'
  }

  try {
    const keys = Object.keys(sessionStorage).slice(0, 20)
    sharedState.sessionStorageKeys = keys
  } catch {
    sharedState.sessionStorageKeys = '不可读'
  }
  try {
    const keys = Object.keys(localStorage).slice(0, 20)
    sharedState.localStorageKeys = keys
  } catch {
    sharedState.localStorageKeys = '不可读'
  }

  return { dataSources, sharedState }
}

function parsePx(value: string): number {
  const n = Number.parseFloat(value)
  return Number.isFinite(n) ? n : 0
}

/** 与 overlay2 marginBox 一致，页面坐标（用于 clip 截取可视区域） */
function getMarginBoxPageRect(el: HTMLElement): {
  x: number
  y: number
  width: number
  height: number
} {
  const cs = getComputedStyle(el)
  const mt = parsePx(cs.marginTop)
  const mr = parsePx(cs.marginRight)
  const mb = parsePx(cs.marginBottom)
  const ml = parsePx(cs.marginLeft)
  const bb = el.getBoundingClientRect()
  return {
    x: Math.max(0, bb.left + window.scrollX - ml),
    y: Math.max(0, bb.top + window.scrollY - mt),
    width: Math.max(1, bb.width + ml + mr),
    height: Math.max(1, bb.height + mt + mb),
  }
}

/** 取用于截图的不透明背景（含元素自身 padding 区背景） */
function getCaptureBackgroundColor(el: HTMLElement): string {
  let cur: Element | null = el
  while (cur) {
    const bg = getComputedStyle(cur).backgroundColor
    if (bg && bg !== 'transparent' && !/^rgba?\(\s*0\s*,\s*0\s*,\s*0\s*(,\s*0\s*)?\)$/i.test(bg)) {
      return bg
    }
    cur = cur.parentElement
  }
  return '#ffffff'
}

const INSPECTOR_ROOT_IDS = [
  LEGACY_PANEL_ID,
  'vue-inspector-entry',
  'vue-inspector-overlay-classic',
  'vue-inspector-overlay-box',
] as const

/** 截图时排除 inspector 节点 */
function shouldExcludeCaptureNode(node: Element, target: HTMLElement): boolean {
  if (node === target || target.contains(node)) return false
  if (INSPECTOR_ROOT_IDS.includes(node.id as (typeof INSPECTOR_ROOT_IDS)[number])) return true
  if (node.id.startsWith('vue-inspector-')) return true
  if (node.hasAttribute(KEY_IGNORE)) return true
  return false
}

/** 并行截图时共用：避免后结束的截图把遮罩错误恢复成 hidden */
let inspectorHideDepth = 0
const inspectorVisibilitySaved = new Map<HTMLElement, string>()

/** 截图时短暂隐藏 inspector UI，避免遮罩入镜 */
async function withInspectorHidden<T>(target: Element, run: () => Promise<T>): Promise<T> {
  if (inspectorHideDepth === 0) {
    for (const id of INSPECTOR_ROOT_IDS) {
      const node = document.getElementById(id)
      if (!node || node === target || node.contains(target) || target.contains(node)) continue
      if (!inspectorVisibilitySaved.has(node)) {
        inspectorVisibilitySaved.set(node, node.style.visibility)
      }
      node.style.visibility = 'hidden'
    }
  }
  inspectorHideDepth += 1
  try {
    return await run()
  } finally {
    inspectorHideDepth -= 1
    if (inspectorHideDepth <= 0) {
      inspectorHideDepth = 0
      for (const [node, visibility] of inspectorVisibilitySaved) {
        node.style.visibility = visibility
      }
      inspectorVisibilitySaved.clear()
    }
  }
}

/** 供「添加到 AI 聊天框」复用：截取元素缩略图，优先 JPEG 控制体积，失败回退 PNG */
export async function captureElementThumbnail(el: Element): Promise<string | null> {
  const result = await captureWithSnapdom(el)
  return result.dataUrlJpeg || result.dataUrl || null
}

/** 供「添加到 AI 聊天框」复用：读取元素所属 Vue 组件名 */
export function getComponentNameForElement(el: Element): string {
  const comp = getVueComponent(el)
  return getComponentName(comp)
}

/** SnapDOM 截图（https://snapdom.dev/docs/） */
async function captureWithSnapdom(el: Element): Promise<ScreenshotResult> {
  const htmlEl = el as HTMLElement
  const backgroundColor = getCaptureBackgroundColor(htmlEl)
  const clip = getMarginBoxPageRect(htmlEl)
  const start = performance.now()
  try {
    const result = await withInspectorHidden(htmlEl, async () => {
      const { snapdom } = await import('@zumer/snapdom')
      // 按 margin 外框 clip，与橙色固定框一致（含 padding / margin 可视空白）
      const root = document.body
      const capture = await snapdom(root, {
        clip,
        backgroundColor,
        dpr: window.devicePixelRatio || 1,
        embedFonts: 'auto',
        exclude: (node) => node instanceof Element && shouldExcludeCaptureNode(node, htmlEl),
        excludeMode: 'remove',
      })
      const png = await capture.toPng()
      const jpg = await capture.toJpg({ quality: 0.82 })
      const webp = await capture.toWebp({ quality: 0.82 })
      return {
        dataUrl: png.src,
        dataUrlJpeg: jpg.src,
        dataUrlWebp: webp.src,
        note: 'SnapDOM · marginBox clip（预览 PNG，可下 JPG/WebP）',
      }
    })
    return { ...result, durationMs: Math.round(performance.now() - start) }
  } catch (e) {
    return {
      dataUrl: null,
      note: `SnapDOM 截图失败: ${String(e)}`,
      durationMs: Math.round(performance.now() - start),
    }
  }
}

/** 汇总九段报告 */
export async function buildDetailReport(
  info: ElementTraceInfo,
): Promise<InspectDetailReport | null> {
  const el = info.el
  if (!el) return null

  const comp = getVueComponent(el)
  const [file, line, column] = info.pos
  const { dataSources, sharedState } = collectDataAndShared(comp)
  const screenshotSnapdom = await captureWithSnapdom(el)

  const styleKeys = [
    ...STYLE_REPORT_KEYS,
    'display',
    'position',
    'flexDirection',
    'justifyContent',
    'alignItems',
    'gridTemplateColumns',
    'gap',
    'top',
    'left',
    'right',
    'bottom',
  ]

  return {
    name: {
      tag: el.tagName.toLowerCase(),
      componentName: getComponentName(comp),
      componentPath: getComponentPath(comp, file),
      codeLine: `${line}:${column}`,
      filepath: file,
    },
    styles: {
      inline: el.getAttribute('style') || '',
      computed: pickComputed(el, [...styleKeys]),
      rules: collectMatchedRules(el),
    },
    layout: pickComputed(el, [
      'display',
      'position',
      'flexDirection',
      'justifyContent',
      'alignItems',
      'flexWrap',
      'gridTemplateColumns',
      'gridTemplateRows',
      'gap',
      'float',
      'top',
      'left',
      'right',
      'bottom',
    ]),
    events: collectEvents(el, info),
    dataSources,
    sharedState,
    children: collectNodeDump(el, 0, 4, 30),
    animation: pickComputed(el, [
      'animation',
      'animationName',
      'animationDuration',
      'animationDelay',
      'animationIterationCount',
      'transition',
      'transitionProperty',
      'transitionDuration',
      'transform',
    ]),
    screenshotSnapdom,
  }
}

function buildHostPayload(
  info: ElementTraceInfo,
  report: InspectDetailReport,
): V3InspectorInspectDetailPayload {
  const [filepath, line, column] = info.pos
  const file = String(filepath ?? '')
  const ln = Number(line ?? 0)
  const col = Number(column ?? 0)
  return {
    trace: {
      fullpath: String(info.fullpath),
      filepath: file,
      line: ln,
      column: col,
      pos: [file, ln, col],
    },
    report,
  }
}

function postDetailToHost(message: V3InspectorInspectDetailMessage): void {
  const targetOrigin = inspectorOptions.hostTargetOrigin ?? '*'

  if (window.parent === window) {
    console.warn(
      '[Vue Inspector] 当前页面未嵌入 iframe，详情不会发给宿主窗口（仅 CustomEvent + 控制台）。请用 iframe 加载子项目，并在宿主监听 message。',
    )
  } else {
    postV3InspectorMessageToHost(message, targetOrigin)
  }

  let detailPayload = message.payload
  try {
    detailPayload = JSON.parse(JSON.stringify(message.payload)) as typeof message.payload
  } catch {}

  window.dispatchEvent(
    new CustomEvent(V3INSPECTOR_INSPECT_DETAIL_MESSAGE, { detail: detailPayload }),
  )
}

function logReport(report: InspectDetailReport): void {
  console.group('[Vue Inspector] 查看详情')
  console.log('一、名称', report.name)
  console.log('二、样式', report.styles)
  console.log('三、布局', report.layout)
  console.log('四、事件', report.events)
  console.log('五、数据源', report.dataSources)
  console.log('六、共享状态/缓存', report.sharedState)
  console.log('七、子元素结构', report.children)
  console.log('八、动画', report.animation)
  console.log('九、截图 · SnapDOM', report.screenshotSnapdom)
  console.groupEnd()
}

/** 查看详情：控制台输出 + postMessage 交给宿主（iframe 父窗口） */
export async function openInspectDetail(info: ElementTraceInfo): Promise<void> {
  if (!info.el) {
    console.warn('[Vue Inspector] 查看详情失败：无目标元素')
    return
  }
  document.getElementById(LEGACY_PANEL_ID)?.remove()

  const report = await buildDetailReport(info)
  if (!report) return
  logReport(report)

  const payload = buildHostPayload(info, report)
  const message: V3InspectorInspectDetailMessage = {
    type: V3INSPECTOR_INSPECT_DETAIL_MESSAGE,
    source: V3INSPECTOR_MESSAGE_SOURCE_CHILD,
    payload,
  }
  postDetailToHost(message)

  if (pinnedInfo.value) events.emit('pin', pinnedInfo.value)
}

/** 兼容旧版侧栏：仅移除遗留 DOM */
export function closeInspectDetail(): void {
  document.getElementById(LEGACY_PANEL_ID)?.remove()
}
