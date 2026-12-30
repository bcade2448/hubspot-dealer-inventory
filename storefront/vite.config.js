import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Dev (`vite`) serves index.html -> main.jsx (BrowserRouter, clean URLs).
// Build (`vite build`) bundles src/embed.jsx into ONE self-contained IIFE +
// one CSS file with stable names, ready to drop into a HubSpot theme.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5290, strictPort: true },
  build: {
    cssCodeSplit: false,
    rollupOptions: {
      input: 'src/embed.jsx',
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: 'inventory-search.js',
        assetFileNames: 'inventory-search.[ext]',
      },
    },
  },
})
