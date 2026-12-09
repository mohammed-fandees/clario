import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { devServerBridge } from './dev/dev-server-bridge.ts';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), devServerBridge()],
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2023' },
});
