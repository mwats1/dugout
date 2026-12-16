import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
export default defineConfig({
  root: fileURLToPath(new URL('./web/', import.meta.url)),
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rolldownOptions: {
      onwarn(warning, warn) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.id?.includes('lucide-react')) return
        warn(warning)
      },
    },
  },
})
