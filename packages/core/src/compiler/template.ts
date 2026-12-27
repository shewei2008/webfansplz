/**
 * template.ts — Template 兜底编译
 * 在 .vue template 节点上注入 data-v-inspector="file:line:col"
 * 用于 Vapor / VNode 插桩漏检等情况
 */
import path from 'node:path'
import { parse as vueParse, transform as vueTransform } from '@vue/compiler-dom'
import MagicString from 'magic-string'
import { normalizePath } from 'vite'

/** 不注入属性的 SFC 根级标签 */
const EXCLUDE_TAG = ['template', 'script', 'style']
/** 注入的 DOM 属性名 */
const KEY_DATA = 'data-v-inspector'

interface CompileTemplateFallbackOptions {
  code: string // SFC 或 template 块源码
  id: string // 文件绝对路径
  vapor?: boolean // 已知是否 Vapor
  onVaporDetected?: (vapor: boolean) => void // 回写检测结果
}

/** AST 里 script/template 是否带 vapor 属性 */
function hasVaporAttribute(ast: ReturnType<typeof vueParse>) {
  return ast.children.some((node) => {
    return (
      node.type === 1 && // ELEMENT
      (node.tag === 'script' || node.tag === 'template') &&
      node.props.some((prop) => prop.type === 6 && prop.name === 'vapor') // ATTRIBUTE
    )
  })
}

/** 节点是否已有 data-v-inspector */
function hasInspectorAttribute(node: any): boolean {
  return node.props.some((prop: any) => prop.type === 6 && prop.name === KEY_DATA)
}

/**
 * 遍历 template AST，给原生标签（及 Vapor 下组件）插入源码坐标属性
 * @returns 改写后的 code+map；无改动则 undefined
 */
export function compileTemplateFallback({
  code,
  id,
  vapor = false,
  onVaporDetected,
}: CompileTemplateFallbackOptions) {
  const ast = vueParse(code, { comments: true }) // 解析 SFC/模板
  const detectedVapor = vapor || hasVaporAttribute(ast)
  onVaporDetected?.(detectedVapor) // 通知插件记录 vapor SFC

  const s = new MagicString(code) // 按偏移改写源码
  const relativePath = normalizePath(path.relative(process.cwd(), id)) // 属性里写相对路径
  let hit = false // 是否至少注入一处

  vueTransform(ast, {
    nodeTransforms: [
      (node) => {
        if (node.type !== 1) return // 非元素节点
        if (EXCLUDE_TAG.includes(node.tag)) return // 跳过 template/script/style
        if (hasInspectorAttribute(node)) return // 已注入

        const isNative = node.tagType === 0 // 原生 HTML 标签
        const isComponent = node.tagType === 1 // 组件标签
        // 非 Vapor：只给原生标签；Vapor：组件也注入（无 VNode 插桩）
        if (!isNative && (!isComponent || detectedVapor)) return

        // 插入点：最后一个属性结束处，或标签名后
        const insertPosition = node.props.length
          ? Math.max(...node.props.map((prop: any) => prop.loc.end.offset))
          : node.loc.start.offset + node.tag.length + 1
        const { line, column } = node.loc.start // 标签起始行列

        hit = true
        s.prependLeft(insertPosition, ` ${KEY_DATA}="${relativePath}:${line}:${column}"`)
      },
    ],
  })

  if (!hit) return // 无需改写

  return {
    code: s.toString(),
    map: s.generateMap({
      hires: true,
      source: id,
      includeContent: true,
    }),
  }
}
