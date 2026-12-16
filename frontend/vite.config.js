import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// BRAND is a folder in brands/ with the name, icons and colours (see brands/README.md)
const brandId = process.env.BRAND || 'default';
const brandDir = fileURLToPath(new URL(`../brands/${brandId}`, import.meta.url));
if (!existsSync(`${brandDir}/brand.json`)) throw new Error(`Unknown BRAND "${brandId}": ${brandDir}/brand.json is missing`);
const { pdf, ...brand } = JSON.parse(readFileSync(`${brandDir}/brand.json`, 'utf8'));

export default defineConfig({
  publicDir: `${brandDir}/public`,
  resolve: { alias: { '@brand': brandDir } },
  define: { __BRAND__: JSON.stringify(brand) },
  plugins: [
    react(),
    {
      name: 'brand-html',
      transformIndexHtml: (html) => html.replaceAll('%BRAND_NAME%', brand.name)
        .replaceAll('%BRAND_SHORT%', brand.shortName).replaceAll('%BRAND_THEME%', brand.themeColor),
    },
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: brand.name,
        short_name: brand.shortName,
        description: `${brand.name}: garment inspections and PP samples`,
        theme_color: brand.themeColor,
        background_color: brand.backgroundColor,
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api/, /^\/uploads/],
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
            handler: 'NetworkOnly',
            method: 'GET'
          }
        ]
      }
    })
  ],
  server: {
    host: true,
    fs: { allow: ['.', brandDir] },
    proxy: {
      '/api': 'http://localhost:3000',
      '/uploads': 'http://localhost:3000'
    }
  },
  build: { outDir: 'dist', sourcemap: false }
});
