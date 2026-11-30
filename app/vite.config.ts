import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [svelte(), svelteTesting()],
  // Only a worker uses it, so the dev server would otherwise find it at the first MP3
  // export and reload the page, losing the song.
  optimizeDeps: { include: ['wasm-media-encoders'] },
  test: {
    environment: 'jsdom',
exclude: ['**/node_modules/**', 'e2e/**'],
  },
})
