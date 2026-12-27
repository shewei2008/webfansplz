/**
 * inspect-dump.ts — 收集并打印 DOM 节点详细信息
 */

const STYLE_KEYS = [
  'display',
  'position',
  'boxSizing',
  'width',
  'height',
  'margin',
  'padding',
  'border',
  'color',
  'backgroundColor',
  'fontSize',
  'fontFamily',
  'lineHeight',
  'overflow',
  'zIndex',
  'opacity',
  'flex',
  'flexDirection',
  'gridTemplateColumns',
  'transform',
] as const

export interface NodeDump {
  tag: string
  id: string | null
  className: string
  attrs: Record<string, string>
  text: string
  rect: { x: number; y: number; width: number; height: number }
  style: Record<string, string>
  childElementCount: number
  children: NodeDump[]
}

function attrsOf(el: Element): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const attr of Array.from(el.attributes)) {
    attrs[attr.name] = attr.value
  }
  return attrs
}

function styleSummary(el: Element): Record<string, string> {
  const cs = getComputedStyle(el)
  const out: Record<string, string> = {}
  for (const key of STYLE_KEYS) {
    const v = cs[key as keyof CSSStyleDeclaration]
    if (typeof v === 'string' && v) out[key] = v
  }
  return out
}

function directText(el: Element): string {
  let text = ''
  for (const node of el.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) text += node.textContent ?? ''
  }
  return text.trim().slice(0, 200)
}

/** 递归收集节点信息（限制深度与子节点数量，避免刷爆控制台） */
export function collectNodeDump(
  el: Element,
  depth = 0,
  maxDepth = 4,
  maxChildren = 30,
): NodeDump {
  const rect = el.getBoundingClientRect()
  const children: NodeDump[] = []
  if (depth < maxDepth) {
    const list = Array.from(el.children).slice(0, maxChildren)
    for (const child of list) children.push(collectNodeDump(child, depth + 1, maxDepth, maxChildren))
  }

  return {
    tag: el.tagName.toLowerCase(),
    id: el.id || null,
    className: typeof el.className === 'string' ? el.className : '',
    attrs: attrsOf(el),
    text: directText(el),
    rect: {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    },
    style: styleSummary(el),
    childElementCount: el.childElementCount,
    children,
  }
}

/** 控制台输出节点详情 */
export function logDetailedNodeInfo(el: Element, label = '[Vue Inspector]'): void {
  const dump = collectNodeDump(el)
  console.group(`${label} ${dump.tag}${dump.id ? `#${dump.id}` : ''}`)
  console.log('summary', {
    tag: dump.tag,
    id: dump.id,
    className: dump.className,
    rect: dump.rect,
    childElementCount: dump.childElementCount,
    text: dump.text,
  })
  console.log('attrs', dump.attrs)
  console.log('style', dump.style)
  console.log('tree', dump)
  console.log('element', el)
  console.groupEnd()
}
