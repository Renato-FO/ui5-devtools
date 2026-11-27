import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'path'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base: './',
  plugins: [vue(), tailwindcss()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  build: {
    rollupOptions: {
      input: {
        // Suas entradas existentes
        main: resolve(__dirname, 'index.html'),
        devtools: resolve(__dirname, 'devtools.html'),
        popup: resolve(__dirname, 'popup.html'),

        // --- ADIÇÕES NECESSÁRIAS ---
        // Avisa ao Vite para processar o background script
        background: resolve(__dirname, 'background.js'),

        // Avisa ao Vite para processar o content script
        // ATENÇÃO: Verifique se o caminho 'src/scripts/content.js' está correto
        content: resolve(__dirname, 'src/scripts/content.js')
      },
      output: {
        // Gera os arquivos com nomes previsíveis na pasta dist
        // Ex: dist/background.js, dist/content.js
        entryFileNames: '[name].js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name].[ext]'
      }
    },
    outDir: 'dist',
    emptyOutDir: true
  }
})
