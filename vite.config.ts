import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  // 5173 被其他專案佔用，GearLog 固定用 5280（dev）/ 5281（preview）
  server: { port: 5280, strictPort: true },
  preview: { port: 5281, strictPort: true },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'icons/**/*.svg'],
      manifest: {
        name: 'GearLog 裝備誌',
        short_name: 'GearLog',
        description: '露營、攝錄影等多領域裝備管理（離線優先）',
        lang: 'zh-Hant-TW',
        theme_color: '#2f5d50',
        background_color: '#f6f5f1',
        display: 'standalone',
        start_url: '.',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
      workbox: {
        navigateFallbackDenylist: [/^\/privacy\.html$/, /^\/terms\.html$/],
        runtimeCaching: [
          {
            urlPattern: /\/recipes\/.*\.json/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'recipes-json',
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
});
