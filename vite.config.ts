import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(({ command }) => {
  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      // Prevent vite-plugin-pwa's dev virtual module from calling import.meta.hot.send()
      // when Vite's HMR WebSocket cannot connect inside the preview iframe.
      {
        name: 'noop-pwa-dev-hmr-send',
        apply: 'serve',
        enforce: 'pre',
        resolveId(id) {
          if (
            id === '/@vite-plugin-pwa/pwa-entry-point-loaded' ||
            id.endsWith('pwa-entry-point-loaded')
          ) {
            return '\0noop-pwa-dev-entry';
          }
        },
        load(id) {
          if (id === '\0noop-pwa-dev-entry') {
            return 'export default function registerDevSW() {}';
          }
        },
      },
      VitePWA({
        registerType: 'prompt',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'offline.html'],
        manifest: {
          id: './',
          name: 'دفتر التاجر — Merchant Ledger',
          short_name: 'دفتر التاجر',
          description: 'دفتر التاجر لإدارة المبيعات والمخزون والديون اليومية — يعمل بدون إنترنت.',
          lang: 'ar',
          dir: 'rtl',
          theme_color: '#14532D',
          background_color: '#ffffff',
          display: 'standalone',
          start_url: './',
          scope: './',
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [/^\/__/, /^\/api\//],
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: ({url}) =>
                url.hostname.endsWith('.googleapis.com') ||
                url.hostname.endsWith('.firebaseio.com') ||
                url.hostname.endsWith('.cloudfunctions.net') ||
                url.hostname.endsWith('.run.app') ||
                url.hostname.endsWith('.firebaseapp.com') ||
                url.hostname === 'accounts.google.com' ||
                url.hostname === 'www.google.com' ||
                url.hostname === 'www.gstatic.com' ||
                url.pathname.startsWith('/api/'),
              handler: 'NetworkOnly',
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    ...(command === 'build'
      ? {
          define: {
            'process.env.NODE_ENV': JSON.stringify('production'),
          },
        }
      : {}),
    build: {
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (
              id.includes('node_modules/@firebase/firestore') ||
              id.includes('node_modules/firebase/firestore')
            ) {
              return 'firebase-firestore';
            }
            if (
              id.includes('node_modules/@firebase/auth') ||
              id.includes('node_modules/firebase/auth')
            ) {
              return 'firebase-auth';
            }
            if (
              id.includes('node_modules/@firebase/functions') ||
              id.includes('node_modules/firebase/functions')
            ) {
              return 'firebase-functions';
            }
            if (
              id.includes('node_modules/@firebase/app-check') ||
              id.includes('node_modules/firebase/app-check')
            ) {
              return 'firebase-app-check';
            }
            if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
              return 'firebase-core';
            }
            if (id.includes('node_modules/react-router')) {
              return 'router';
            }
            if (id.includes('node_modules/react-dom') || id.includes('node_modules/react/')) {
              return 'react-vendor';
            }
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
