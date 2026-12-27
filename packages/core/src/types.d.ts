declare module 'virtual:vue-inspector-options' {
  const options: import('./index').VitePluginInspectorOptions & {
    base: string
  }
  export default options
}

/**
 * 运行时由插件 resolveId 重写到包内 src 的虚拟模块（client/*.ts）。
 * 打包期不解析，类型检查阶段按任意模块处理。
 */
declare module 'virtual:vue-inspector-path:*' {
  export function mountOverlay(): () => void
}
