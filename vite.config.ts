import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'

export default defineConfig({
  // Inject component styles from JavaScript so the plugin ships no separate stylesheet.
  plugins: [svelte({ compilerOptions: { css: 'injected' } })],
  build: {
    target: 'chrome130',
    lib: {
      entry: './src/index.ts',
      formats: ['es'],
      fileName: () => 'index.js',
    },
    rollupOptions: { external: [/^@duplicis\//, /^svelte(?:\/|$)/] },
  },
})
