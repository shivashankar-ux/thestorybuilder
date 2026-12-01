import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Matches the /db rewrite and service worker header in vercel.json for local dev.
const consoleRoute = {
  name: 'console-route',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const [path, query] = req.url.split('?')
      if (path === '/db' || path === '/db/') {
        req.url = '/db/index.html' + (query ? '?' + query : '')
      } else if (path === '/db/sw.js') {
        res.setHeader('Service-Worker-Allowed', '/db')
      }
      next()
    })
  }
}

export default defineConfig({
  envPrefix: ['VITE_', 'ITE_', 'NEXT_PUBLIC_'],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('three') || id.includes('@react-three')) {
              return 'three-vendor';
            }
            if (id.includes('framer-motion') || id.includes('gsap')) {
              return 'animation-vendor';
            }
            if (id.includes('react') || id.includes('react-dom')) {
              return 'react-vendor';
            }
            return 'vendor';
          }
        }
      }
    },
    chunkSizeWarningLimit: 1000
  },
  server: {
    proxy: {
      '/api': 'http://localhost:5174'
    }
  },
  plugins: [react(), consoleRoute]
})

