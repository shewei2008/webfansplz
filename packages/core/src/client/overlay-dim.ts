/**
 * overlay-dim.ts — classic / box 遮罩共用的宽高标线 + 数字徽标
 */
import type { ElementTraceInfo } from './record'

export const OVERLAY_DIM_STYLE_ID = 'vue-inspector-overlay-dim-style'

export interface OverlayDimBox {
  x: number
  y: number
  width: number
  height: number
}

export interface OverlayDimPair {
  width: HTMLElement
  height: HTMLElement
}

/** 悬浮 hover 标线/数字色 */
export const OVERLAY_DIM_COLOR_HOVER = '#dc2626'
/** classic 固定框描边色（与 overlay.ts pinRect 一致） */
export const OVERLAY_DIM_COLOR_PIN_CLASSIC = '#d97706'
/** box 固定框描边色（与 overlay2.ts pinBorder 一致） */
export const OVERLAY_DIM_COLOR_PIN_BOX = '#c97a2e'

export type OverlayDimAccent = 'hover' | 'pin'

export const OVERLAY_DIM_STYLE_TEXT = `
.vue-inspector-dim {
  --vue-inspector-dim-stroke: ${OVERLAY_DIM_COLOR_HOVER};
  --vue-inspector-dim-badge-bg: ${OVERLAY_DIM_COLOR_HOVER};
  --vue-inspector-dim-badge-fg: #fff;
  position: fixed;
  z-index: 2147483647;
  box-sizing: border-box;
  pointer-events: none;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
}
.vue-inspector-dim-value {
  color: var(--vue-inspector-dim-badge-fg);
  background: var(--vue-inspector-dim-badge-bg);
  border-radius: 4px;
  padding: 2px 6px;
}
.vue-inspector-dim-width {
  position: relative;
  overflow: visible;
  height: 1px;
}
.vue-inspector-dim-width .vue-inspector-dim-line {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 1px;
  background: var(--vue-inspector-dim-stroke);
}
.vue-inspector-dim-width:not(.is-below):not(.is-center-value) .vue-inspector-dim-value {
  transform: translateY(calc(-100% - 4px));
}
.vue-inspector-dim-width:not(.is-below).is-center-value .vue-inspector-dim-value {
  left: 50%;
  transform: translate(-50%, calc(-100% - 4px));
}
.vue-inspector-dim-width .vue-inspector-dim-value {
  position: absolute;
  top: 0;
  left: 20px;
  z-index: 1;
}
.vue-inspector-dim-width.is-offset-wide:not(.is-center-value) .vue-inspector-dim-value {
  left: 100px;
}
.vue-inspector-dim-width.is-center-value .vue-inspector-dim-value {
  left: 50%;
}
.vue-inspector-dim-width.is-below:not(.is-center-value) .vue-inspector-dim-value {
  transform: translateY(8px);
}
.vue-inspector-dim-width.is-below.is-center-value .vue-inspector-dim-value {
  transform: translate(-50%, 8px);
}
.vue-inspector-dim-width .vue-inspector-dim-line::before,
.vue-inspector-dim-width .vue-inspector-dim-line::after {
  content: "";
  position: absolute;
  top: -2px;
  width: 1px;
  height: 5px;
  background: var(--vue-inspector-dim-stroke);
}
.vue-inspector-dim-width .vue-inspector-dim-line::before {
  left: 0;
}
.vue-inspector-dim-width .vue-inspector-dim-line::after {
  right: 0;
}
.vue-inspector-dim-height {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
}
.vue-inspector-dim-height.is-inside-right {
  flex-direction: row-reverse;
}
.vue-inspector-dim-height .vue-inspector-dim-value {
  flex-shrink: 0;
  margin-top: 20px;
  margin-right: 4px;
}
.vue-inspector-dim-height.is-center-value {
  align-items: center;
}
.vue-inspector-dim-height.is-center-value .vue-inspector-dim-value {
  margin-top: 0;
}
.vue-inspector-dim-height.is-offset-tall:not(.is-center-value) .vue-inspector-dim-value {
  margin-top: 100px;
}
.vue-inspector-dim-height.is-inside-right .vue-inspector-dim-value {
  margin-right: 0;
  margin-left: 4px;
}
.vue-inspector-dim-height .vue-inspector-dim-line {
  position: relative;
  flex-shrink: 0;
  align-self: stretch;
  width: 1px;
  min-height: 100%;
  background: var(--vue-inspector-dim-stroke);
}
.vue-inspector-dim-height .vue-inspector-dim-line::before,
.vue-inspector-dim-height .vue-inspector-dim-line::after {
  content: "";
  position: absolute;
  left: -2px;
  width: 5px;
  height: 1px;
  background: var(--vue-inspector-dim-stroke);
}
.vue-inspector-dim-height .vue-inspector-dim-line::before {
  top: 0;
}
.vue-inspector-dim-height .vue-inspector-dim-line::after {
  bottom: 0;
}
`

const DIM_LABEL_GAP = 6
const WIDTH_LINE_OFFSET_ABOVE = 8
const DIM_VIEWPORT_MARGIN = 2
const WIDTH_DIM_FLIP_TOP_PX = 50
const WIDTH_DIM_CENTER_MAX = 100
const HEIGHT_DIM_CENTER_MAX = 40
const DIM_OFFSET_LARGE_MIN = 300

export function injectOverlayDimStyle(): void {
  let style = document.getElementById(OVERLAY_DIM_STYLE_ID) as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = OVERLAY_DIM_STYLE_ID
    document.head.appendChild(style)
  }
  style.textContent = OVERLAY_DIM_STYLE_TEXT
}

function formatElementDimension(
  el: Element | undefined,
  prop: 'width' | 'height',
  pixelSize: number,
): string {
  if (!(el instanceof HTMLElement)) return `${Math.round(pixelSize)}px`
  const raw = el.style[prop]?.trim()
  if (raw && !/^(auto|inherit|initial|unset|revert)$/i.test(raw)) return raw
  return `${Math.round(pixelSize)}px`
}

function createDimensionLabel(kind: 'width' | 'height'): HTMLElement {
  const root = document.createElement('div')
  root.className = `vue-inspector-dim vue-inspector-dim-${kind}`
  const value = document.createElement('span')
  value.className = 'vue-inspector-dim-value'
  const line = document.createElement('span')
  line.className = 'vue-inspector-dim-line'
  if (kind === 'width') root.append(line, value)
  else root.append(value, line)
  return root
}

function setDimensionLabelValue(el: HTMLElement, text: string): void {
  el.querySelector('.vue-inspector-dim-value')!.textContent = text
}

function applyOverlayDimAccent(
  pair: OverlayDimPair,
  accent: OverlayDimAccent,
  pinStroke?: string,
): void {
  const color =
    accent === 'hover'
      ? OVERLAY_DIM_COLOR_HOVER
      : (pinStroke ?? OVERLAY_DIM_COLOR_PIN_CLASSIC)
  for (const el of [pair.width, pair.height]) {
    el.classList.toggle('is-pinned', accent === 'pin')
    el.style.setProperty('--vue-inspector-dim-stroke', color)
    el.style.setProperty('--vue-inspector-dim-badge-bg', color)
  }
}

/** @param accent hover 红色；pin 橙色（与固定框一致，box 模式可传 pinStroke） */
export function createOverlayDimPair(
  accent: OverlayDimAccent = 'hover',
  pinStroke?: string,
): OverlayDimPair {
  injectOverlayDimStyle()
  const pair: OverlayDimPair = {
    width: createDimensionLabel('width'),
    height: createDimensionLabel('height'),
  }
  applyOverlayDimAccent(pair, accent, pinStroke)
  return pair
}

export function hideOverlayDimPair(pair: OverlayDimPair): void {
  pair.width.style.opacity = '0'
  pair.height.style.opacity = '0'
}

export function domRectToOverlayDimBox(rect: DOMRect): OverlayDimBox {
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
}

export function positionOverlayDimPair(
  pair: OverlayDimPair,
  box: OverlayDimBox,
  el: Element | undefined,
): void {
  const { width: widthEl, height: heightEl } = pair
  if (!widthEl.isConnected || !heightEl.isConnected) return
  setDimensionLabelValue(widthEl, formatElementDimension(el, 'width', box.width))
  setDimensionLabelValue(heightEl, formatElementDimension(el, 'height', box.height))

  widthEl.classList.remove('is-below', 'is-center-value', 'is-offset-wide')
  heightEl.classList.remove('is-inside-right', 'is-center-value', 'is-offset-tall')

  widthEl.style.left = `${box.x}px`
  widthEl.style.width = `${box.width}px`
  widthEl.style.height = ''

  heightEl.style.left = `${box.x}px`
  heightEl.style.top = `${box.y}px`
  heightEl.style.width = ''
  heightEl.style.height = `${box.height}px`

  widthEl.style.visibility = 'visible'
  heightEl.style.visibility = 'visible'
  widthEl.style.opacity = '0'
  heightEl.style.opacity = '0'
  widthEl.style.transform = 'none'
  heightEl.style.transform = 'none'

  const heightBand = heightEl.offsetWidth

  widthEl.classList.toggle('is-center-value', box.width < WIDTH_DIM_CENTER_MAX)
  widthEl.classList.toggle('is-offset-wide', box.width > DIM_OFFSET_LARGE_MIN)
  heightEl.classList.toggle('is-center-value', box.height < HEIGHT_DIM_CENTER_MAX)
  heightEl.classList.toggle('is-offset-tall', box.height > DIM_OFFSET_LARGE_MIN)

  const widthBelow = box.y < WIDTH_DIM_FLIP_TOP_PX
  widthEl.classList.toggle('is-below', widthBelow)
  const widthLineY = widthBelow ? box.y + DIM_LABEL_GAP : box.y - WIDTH_LINE_OFFSET_ABOVE
  widthEl.style.top = `${widthLineY}px`
  widthEl.style.transform = 'none'

  const heightLabelLeft = box.x - heightBand - DIM_LABEL_GAP
  if (heightLabelLeft < DIM_VIEWPORT_MARGIN) {
    heightEl.classList.add('is-inside-right')
    heightEl.style.transform = `translateX(${DIM_LABEL_GAP}px)`
  } else {
    heightEl.style.transform = `translateX(calc(-100% - ${DIM_LABEL_GAP}px))`
  }

  widthEl.style.opacity = '1'
  heightEl.style.opacity = '1'
}

/** 从定位信息更新标线（classic / box 共用） */
export function positionOverlayDimPairFromTrace(
  pair: OverlayDimPair,
  info: ElementTraceInfo | undefined,
  box?: OverlayDimBox,
): void {
  if (!info?.el) {
    hideOverlayDimPair(pair)
    return
  }
  const rect = info.el.getBoundingClientRect()
  const dimBox =
    box ??
    ({
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    } satisfies OverlayDimBox)
  positionOverlayDimPair(pair, dimBox, info.el)
}