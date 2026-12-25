import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        // The libraries change rarely. In a file of their own they stay in the browser's cache when the app is updated.
        codeSplitting: { groups: [{ name: 'vendor', test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@tanstack|axios|i18next|react-i18next|i18next-browser-languagedetector|react-toastify|tailwind-merge|zustand)[\\/].*\.[cm]?js$/ }] },
      },
    },
  },
  server: {
    host: '0.0.0.0',
    allowedHosts: ['emr.skfbapps.com'],
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:9000',
        changeOrigin: true,
        ws: true,
      },
    },
  },
})
