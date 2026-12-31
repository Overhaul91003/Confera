import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Inlined data: fonts would be blocked by the Content Security Policy.
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 800 },
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:3000' } },
});
