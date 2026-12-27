/**
 * index.ts — v3inspector 插件入口
 * 返回两个 Vite 插件：
 * 1) fallback(pre)：template 注入 data-v-inspector
 * 2) main(post)：VNode 工厂插桩 + virtual 模块 + 注入 load.js + DevTools dock
 */
import type {} from '@vitejs/devtools-kit' // 启用 Plugin.devtools 类型
import type { PluginOption, ResolvedConfig } from 'vite'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { walk } from 'estree-walker' // 遍历 JS AST
import { bold, dim, green, yellow } from 'kolorist' // 终端彩色日志
import MagicString from 'magic-string'
import { SourceMapConsumer } from 'source-map-js' // generated → original 行列
import { normalizePath } from 'vite'
import { compileTemplateFallback } from './compiler/template'
import { PKG_NAME } from './pkg-name'
import { idToFile, parseVueRequest } from './utils'

/** 挂到 window.__VUE_INSPECTOR__ 的客户端控制面类型 */
export interface VueInspectorClient {
  enabled: boolean
  position: {
    x: number
    y: number
  }
  linkParams: {
    file: string
    line: number
    column: number
  }

  enable: () => void
  disable: () => void
  toggleEnabled: () => void
  onEnabled: () => void
  onDisabled: () => void

  openInEditor: (url: URL) => Promise<unknown>
  onUpdated: () => void
}

/** 插件用户配置 */
export interface VitePluginInspectorOptions {
  /**
   * Default enable state
   * @default false
   */
  enabled?: boolean

  /**
   * Define a combo key to toggle inspector
   * @default 'control-shift' on windows, 'meta-shift' on other os
   *
   * any number of modifiers `control` `shift` `alt` `meta` followed by zero or one regular key, separated by -
   * examples: control-shift, control-o, control-alt-s  meta-x control-meta
   * Some keys have native behavior (e.g. alt-s opens history menu on firefox).
   * To avoid conflicts or accidentally typing into inputs, modifier only combinations are recommended.
   * You can also disable it by setting `false`.
   */
  toggleComboKey?: string | false

  /**
   * Toggle button visibility
   * @default 'active'
   */
  toggleButtonVisibility?: 'always' | 'active' | 'never'

  /**
   * Toggle button display position
   * @default top-right
   */
  toggleButtonPos?: 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left'

  /**
   * append an import to the module id ending with `appendTo` instead of adding a script into body
   * useful for frameworks that do not support transformIndexHtml hook (e.g. Nuxt3)
   *
   * WARNING: only set this if you know exactly what it does.
   */
  appendTo?: string | RegExp

  /**
   * lazy load inspector times (ms)
   * @default false
   */
  lazyLoad?: number | false

  /**
   * disable inspector on editor open
   * @default false
   */
  disableInspectorOnEditorOpen?: boolean

  /**
   * Target editor when open in editor (v5.1.0+)
   *
   * @default process.env.LAUNCH_EDITOR ?? code (Visual Studio Code)
   */
  launchEditor?: string

  /**
   * Disable animation/transition, will auto disable when `prefers-reduced-motion` is set
   * @default false
   */
  reduceMotion?: boolean

  /**
   * Register Vue Inspector as a Vite DevTools dock action.
   *
   * @default true
   */
  viteDevtools?: boolean

  /**
   * iframe 嵌入时，「查看详情」postMessage 的 targetOrigin
   * @default '*'
   */
  hostTargetOrigin?: string
}

/** 终端打印快捷键时的友好名称 */
const toggleComboKeysMap: Record<string, string> = {
  control: process.platform === 'darwin' ? 'Control(^)' : 'Ctrl(^)',
  meta: 'Command(⌘)',
  shift: 'Shift(⇧)',
}

/** 需要外包 _vueInspectorRecord 的 VNode 工厂函数名 */
const vnodeFactoryNames = [
  'h',
  '_createElementVNode',
  '_createElementBlock',
  '_createBlock',
  '_createVNode',
  '_createStaticVNode',
]
/** 快速判断模块是否可能含上述调用 */
const vnodeFactoryRE = new RegExp(`\\b(?:${vnodeFactoryNames.join('|')})\\(`)
/** 插桩 import 的 virtual 路径 */
const recordImport = 'virtual:vue-inspector-path:client/record.ts'

/** 插件包目录：dist 构建时回退到 src，便于读 client 源文件 */
function getInspectorPath() {
  const pluginPath = normalizePath(path.dirname(fileURLToPath(import.meta.url)))
  return pluginPath.replace(/\/dist$/, '/src')
}

/** control-shift → Ctrl(^)+Shift(⇧) 这类展示串 */
function normalizeComboKeyPrint(toggleComboKey: string) {
  return toggleComboKey
    .split('-')
    .map((key) => toggleComboKeysMap[key] || key[0].toUpperCase() + key.slice(1))
    .join(dim('+'))
}

/** 默认配置 */
export const DEFAULT_INSPECTOR_OPTIONS: VitePluginInspectorOptions = {
  enabled: false,
  toggleComboKey: process.platform === 'darwin' ? 'meta-shift' : 'control-shift',
  toggleButtonVisibility: 'always',
  toggleButtonPos: 'top-right',
  appendTo: '',
  lazyLoad: false,
  launchEditor: process.env.LAUNCH_EDITOR ?? 'code',
  reduceMotion: true,
  viteDevtools: true,
  hostTargetOrigin: '*',
} as const

/**
 * 工厂函数：返回 [fallback 插件, 主插件]
 */
function VitePluginInspector(
  options: VitePluginInspectorOptions = DEFAULT_INSPECTOR_OPTIONS,
): PluginOption {
  const inspectorPath = getInspectorPath() // client 源码根路径
  const normalizedOptions = {
    ...DEFAULT_INSPECTOR_OPTIONS,
    ...options,
  }
  let config: ResolvedConfig // configResolved 后赋值
  const vaporSFCs = new Set<string>() // 已识别的 Vapor SFC 文件名
  const { appendTo } = normalizedOptions

  // 影响 Vite / launch-editor 选编辑器
  if (normalizedOptions.launchEditor) process.env.LAUNCH_EDITOR = normalizedOptions.launchEditor

  return [
    // ========== 插件 1：template 兜底（pre）==========
    {
      name: `${PKG_NAME}:fallback`,
      enforce: 'pre', // 尽量早于 vue 插件处理
      apply(_, { command }) {
        // 仅开发 serve，测试环境关闭
        return command === 'serve' && process.env.NODE_ENV !== 'test'
      },
      transform(code, id) {
        const { filename, query } = parseVueRequest(id)
        const isVue = filename.endsWith('.vue')
        const isVueMain = isVue && !query.type && !query.raw // 整份 SFC
        const isVueTemplate = isVue && query.type === 'template' && !query.raw // template 块

        if (!isVueMain && !isVueTemplate) return

        return compileTemplateFallback({
          code,
          id: filename,
          vapor: query.vapor || vaporSFCs.has(filename),
          onVaporDetected: isVueMain
            ? (vapor) => {
                // 主 SFC 检测结果写入集合，供 template 块与后置插桩共用
                if (vapor) vaporSFCs.add(filename)
                else vaporSFCs.delete(filename)
              }
            : undefined,
        })
      },
    },
    // ========== 插件 2：VNode 插桩 + 资源注入（post）==========
    {
      name: PKG_NAME,
      enforce: 'post', // 在 vue 编译出 render 之后改 JS
      apply(_, { command }) {
        return command === 'serve' && process.env.NODE_ENV !== 'test'
      },
      async resolveId(importee: string) {
        // virtual:vue-inspector-options → 原样（由 load 提供内容）
        if (importee.startsWith('virtual:vue-inspector-options')) {
          return importee
        } else if (importee.startsWith('virtual:vue-inspector-path:')) {
          // virtual:vue-inspector-path:xxx → 真实 src/xxx
          return importee.replace('virtual:vue-inspector-path:', `${inspectorPath}/`)
        }
      },
      async load(id) {
        if (id === 'virtual:vue-inspector-options') {
          // 把合并后的 options（含 base）序列化成 ESM
          return `export default ${JSON.stringify({ ...normalizedOptions, base: config.base })}`
        } else if (id.startsWith(inspectorPath)) {
          const { query } = parseVueRequest(id)
          if (query.type) return // 带 type query 的不当文件读
          const file = idToFile(id)
          if (fs.existsSync(file)) return await fs.promises.readFile(file, 'utf-8')
          else
            console.error(`failed to find file for vue-inspector: ${file}, referenced by id ${id}.`)
        }
      },
      transform(code, id) {
        const { filename, query } = parseVueRequest(id)
        let resultCode = code
        let resultMap: any

        // 同步 vapor 标记
        const isVueMain = filename.endsWith('.vue') && !query.type && !query.raw
        if (isVueMain) {
          if (query.vapor) vaporSFCs.add(filename)
          else vaporSFCs.delete(filename)
        }

        // Nuxt 等：往指定入口追加 load.js import
        if (
          appendTo &&
          ((typeof appendTo === 'string' && filename.endsWith(appendTo)) ||
            (appendTo instanceof RegExp && appendTo.test(filename)))
        ) {
          resultCode = `${resultCode}\nimport 'virtual:vue-inspector-path:load.js'`
        }

        // SSR / 非 client environment：只做 appendTo，不插桩
        if ((this as any).environment?.name && (this as any).environment.name !== 'client')
          return resultCode === code ? undefined : { code: resultCode }

        // Vapor：无经典 VNode 工厂，跳过插桩（靠 template 属性）
        if (vaporSFCs.has(filename)) return resultCode === code ? undefined : { code: resultCode }

        // 快速过滤：无 render / 无工厂调用
        if (!code.includes('_sfc_render(') || !vnodeFactoryRE.test(code))
          return resultCode === code ? undefined : { code: resultCode }

        // 已插桩过则跳过
        if (code.includes('_vueInspectorRecord('))
          return resultCode === code ? undefined : { code: resultCode }

        /** 生成代码偏移 → 行/列（1-based line，0-based column 风格与 sourcemap 一致） */
        function offsetToPos(index: number): { line: number; column: number } {
          const lines = code.slice(0, index).split('\n')
          return {
            line: lines.length,
            column: lines.at(-1)!.length,
          }
        }

        const map = this.getCombinedSourcemap() // 当前模块合成 sourcemap
        const consumer = new SourceMapConsumer(map as any)
        const s = new MagicString(code)
        const ast = this.parse(code) // Vite 内置 parser
        let hit = false

        // 遍历 AST：给每个 VNode 工厂调用包一层 record
        walk(ast as any, {
          enter(node) {
            if (node.type !== 'CallExpression' || node.callee.type !== 'Identifier') return
            if (!vnodeFactoryNames.includes(node.callee.name)) return

            const { start, end } = node as any as { start: number; end: number }
            const generated = offsetToPos(start)
            const original = consumer.originalPositionFor(generated) // 映射回 .vue 源位置
            if (original.source == null || original.line == null || original.column == null) return

            hit = true
            // _createVNode(...) → _vueInspectorRecord(line,col,_createVNode(...))
            s.appendLeft(start, `_vueInspectorRecord(${original.line},${original.column},`)
            s.appendRight(end, ')')
          },
        })

        if (hit) {
          const relativeFile = normalizePath(path.relative(process.cwd(), filename))
          // 注入 recordPosition import
          s.prepend(
            `import { recordPosition as _vueInspectorRecordPosition } from ${JSON.stringify(recordImport)}\n`,
          )
          // 本地包装：补上文件路径参数
          s.append(
            `\nfunction _vueInspectorRecord(line, column, vnode) { return _vueInspectorRecordPosition(${JSON.stringify(relativeFile)}, line, column, vnode) }\n`,
          )
          // 若前面已改过 code（appendTo），则在 resultCode 里替换原片段
          resultCode = resultCode === code ? s.toString() : resultCode.replace(code, s.toString())
          resultMap = s.generateMap({ hires: true })
        }

        if (resultCode !== code) {
          return {
            code: resultCode,
            map: resultMap,
          }
        }
      },
      configureServer(server) {
        const _printUrls = server.printUrls.bind(server)
        const { toggleComboKey } = normalizedOptions

        // 在 Vite 打印 Local URL 后追加 Inspector 快捷键提示
        if (toggleComboKey) {
          server.printUrls = () => {
            const keys = normalizeComboKeyPrint(toggleComboKey)
            _printUrls()
            console.log(
              `  ${green('➜')}  ${bold('Vue Inspector')}: ${green(`Press ${yellow(keys)} in App to toggle the Inspector`)}\n`,
            )
          }
        }
      },
      transformIndexHtml(html) {
        if (appendTo) return // 用 appendTo 时不往 HTML 插 script
        return {
          html,
          tags: [
            {
              tag: 'script',
              injectTo: 'head',
              attrs: {
                type: 'module',
                // 通过 @id 加载 virtual load.js → 再动态 import overlay
                src: `${config.base || '/'}@id/virtual:vue-inspector-path:load.js`,
              },
            },
          ],
        }
      },
      configResolved(resolvedConfig) {
        config = resolvedConfig // load virtual options 需要 base
      },
      // 可选：注册 Vite DevTools dock action
      ...(normalizedOptions.viteDevtools
        ? {
            devtools: {
              setup(ctx) {
                ctx.docks.register({
                  id: 'vue-inspector',
                  title: 'Vue Inspector',
                  icon: 'ph:cursor-click-duotone',
                  type: 'action',
                  action: {
                    importFrom: `${PKG_NAME}/client/vite-devtools`,
                    importName: 'default',
                  },
                })
              },
            },
          }
        : {}),
    },
  ]
}

export default VitePluginInspector
