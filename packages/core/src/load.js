/**
 * load.js — 客户端入口加载器
 * 注入后加载双箭头 entry（再按需挂 classic / box 遮罩）
 */
import inspectorOptions from 'virtual:vue-inspector-options'

function load() {
  if (typeof window === 'undefined') return
  const boot = () => void import('virtual:vue-inspector-path:client/entry.ts')
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true })
  } else {
    boot()
  }
}

if (inspectorOptions.lazyLoad) setTimeout(load, inspectorOptions.lazyLoad)
else load()
