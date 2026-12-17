import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import { devtools } from '@tanstack/devtools-vite'

import { tanstackRouter } from '@tanstack/router-plugin/vite'

import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/** Resolves absolute OG/Twitter URLs from VITE_SITE_URL or Vercel's production domain. */
const ogSiteUrl = (): Plugin => {
  const raw =
    process.env.VITE_SITE_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : '')
  const siteUrl = raw.replace(/\/+$/, '')

  return {
    name: 'og-site-url',
    transformIndexHtml(html) {
      const resolved = html.replaceAll('%SITE_URL%', siteUrl)
      if (!siteUrl) return resolved
      return {
        html: resolved,
        tags: [
          {
            tag: 'meta',
            attrs: { property: 'og:url', content: `${siteUrl}/` },
            injectTo: 'head',
          },
        ],
      }
    },
  }
}

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    ogSiteUrl(),
    devtools(),
    tailwindcss(),
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    viteReact(),
  ],
})

export default config
