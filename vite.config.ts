import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages: https://lalune210.github.io/luna-chat/ → base '/luna-chat/'
// โฮสต์ที่โดเมนราก (เช่น server/ หรือ Cloudflare Pages): BASE_PATH=/ npm run build
export default defineConfig(({ command, isPreview }) => {
  const base = process.env.BASE_PATH ?? (command === 'build' || isPreview ? '/luna-chat/' : '/')
  return {
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png', 'characters/*'],
      manifest: {
        name: 'Luna Chat — ห้องคุยหลายบทบาท',
        short_name: 'Luna Chat',
        description: 'แชทกับตัวละคร AI หลายบทบาท แยกห้องคุย สรุปบันทึกอัตโนมัติ ซิงค์ข้ามอุปกรณ์',
        lang: 'th',
        id: base,
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#f6f4fb',
        theme_color: '#6d4aff',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2}'],
        navigateFallback: base + 'index.html',
      },
    }),
  ],
  // รองรับ iPadOS 17 (Safari 17) และ Chrome บน Android 9 (Chrome 7x–1xx)
  build: { chunkSizeWarningLimit: 900, target: ['es2019', 'safari14', 'chrome80'], cssTarget: ['safari13', 'chrome80'] },
  server: { host: true, port: 5173 },
  }
})
