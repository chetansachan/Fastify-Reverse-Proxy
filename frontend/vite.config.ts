import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const gateway = process.env.GATEWAY_URL ?? 'http://localhost:8080';

const proxyPaths = [
  '/admin',
  '/auth',
  '/users',
  '/orders',
  '/whoami',
  '/livez',
  '/readyz',
  '/health',
  '/metrics',
  '/nope',
];

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Editors that write through a temp directory inside the project can make
    // the file watcher crash on Windows (EBUSY). They are not app sources.
    watch: { ignored: ['**/.*.tmpdir/**', '**/node_modules/**'] },
    proxy: Object.fromEntries(
      proxyPaths.map((path) => [path, { target: gateway, changeOrigin: false, ws: false }]),
    ),
  },
  preview: {
    port: 4173,
  },
});
