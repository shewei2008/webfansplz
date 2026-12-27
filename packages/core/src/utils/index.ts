/**
 * utils/index.ts — Vite 模块 id / Vue query 解析工具
 */
/** Vite 对 .vue 请求的 query 字段 */
export interface VueQuery {
  vue?: boolean
  src?: boolean
  type?: 'script' | 'template' | 'style' | 'custom' // SFC 块类型
  index?: number
  lang?: string
  raw?: boolean
  vapor?: boolean // Vue Vapor 模式
  from?: string
  isJsx?: boolean
}

interface JSXIdentifier {
  type: 'JSXIdentifier'
  name: string
}

interface JSXMemberExpression {
  type: 'JSXMemberExpression'
  object: JSXMemberExpression | JSXIdentifier
  property: JSXIdentifier
}

/**
 * 拆分 Vite 模块 id：filename + query
 * 例：App.vue?vue&type=template → { filename, query }
 */
export function parseVueRequest(id: string) {
  const [filename] = id.split('?', 2) // 路径部分
  const url = new URL(id, 'http://domain.inspector') // 借 URL 解析 searchParams
  const query = Object.fromEntries(url.searchParams.entries()) as VueQuery
  if (query.vue != null) query.vue = true // 旗标型 query 转 boolean

  if (query.src != null) query.src = true

  if (query.index != null) query.index = Number(query.index)

  if (query.raw != null) query.raw = true

  if (query.vapor != null) query.vapor = true

  // lang.tsx / lang.jsx 出现在 search 键名上
  if (query.hasOwnProperty('lang.tsx') || query.hasOwnProperty('lang.jsx')) query.isJsx = true

  return {
    filename,
    query,
  }
}

/** JSX 名 → 字符串：Foo 或 Foo.Bar */
export function parseJSXIdentifier(name: JSXIdentifier | JSXMemberExpression): string {
  if (name.type === 'JSXIdentifier') return name.name
  else return `${parseJSXIdentifier(name.object)}.${parseJSXIdentifier(name.property)}`
}

const FS_PREFIX = '/@fs/' // Vite 绝对路径前缀
const IS_WINDOWS = process.platform === 'win32'
const queryRE = /\?.*$/s // 去掉 ?query
const hashRE = /#.*$/s // 去掉 #hash

/**
 * 模块 id → 本地文件系统路径
 * 处理 /@fs/、query、hash
 */
export function idToFile(id: string): string {
  // strip /@fs/ but keep leading / on non-windows
  if (id.startsWith(FS_PREFIX))
    // Win：整段去掉 /@fs/；Unix：留一个前导 /
    id = id = id.slice(IS_WINDOWS ? FS_PREFIX.length : FS_PREFIX.length - 1)

  // strip query and hash
  return id.replace(hashRE, '').replace(queryRE, '')
}
