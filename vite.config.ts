import { readFileSync } from 'fs'
import { resolve } from 'path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8')) as {
  version: string
}

/** A recarga automática usa ws://localhost só no desenvolvimento: sai da CSP do site publicado. */
const publishedCsp: Plugin = {
  name: 'csp-do-site-publicado',
  apply: 'build',
  transformIndexHtml: (html) => html.replace(' ws://localhost:*', '')
}

/**
 * App web (PWA). O código da tela fica em src/renderer; o build vai para dist/,
 * que é publicado no Cloudflare Pages. As chaves VITE_* vêm do .env.local na raiz.
 */
export default defineConfig({
  root: resolve(import.meta.dirname, 'src/renderer'),
  envDir: import.meta.dirname,
  plugins: [react(), publishedCsp],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: {
    alias: {
      '@shared': resolve(import.meta.dirname, 'src/shared'),
      '@renderer': resolve(import.meta.dirname, 'src/renderer/src')
    }
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: {
    outDir: resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Bibliotecas grandes em arquivos próprios: o navegador guarda e não baixa de novo a cada versão.
        manualChunks: (id) =>
          id.includes('@supabase')
            ? 'supabase'
            : /node_modules[/\\](react|react-dom|react-router|scheduler)[/\\]/.test(id)
              ? 'react'
              : undefined
      }
    }
  }
})
