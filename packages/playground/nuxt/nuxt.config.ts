import { defineNuxtConfig } from 'nuxt/config'
import Inspector from 'v3inspector'

export default defineNuxtConfig({
  vite: {
    plugins: [
      Inspector({
        toggleButtonVisibility: 'always',
        launchEditor: 'code',
        appendTo: /\/entry\.m?js$/,
      }),
    ],
  },
})
