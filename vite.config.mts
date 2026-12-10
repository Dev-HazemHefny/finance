import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const fromProject = (directory: string) => fileURLToPath(new URL(directory, import.meta.url));
const port = Number(process.env.ACCOUNTING_DEV_PORT ?? 5173);

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    {
      name: 'development-content-security-policy',
      apply: 'serve',
      transformIndexHtml(html) {
        return html.replace("script-src 'self'", "script-src 'self' 'nonce-local-vite-development'")
          .replace("style-src 'self'", "style-src 'self' 'nonce-local-vite-development'")
          .replace("connect-src 'self'", `connect-src 'self' ws://127.0.0.1:${port}`);
      },
    },
  ],
  root: 'src/renderer',
  base: './',
  publicDir: false,
  html: command === 'serve' ? { cspNonce: 'local-vite-development' } : undefined,
  build: {
    outDir: fromProject('./dist/renderer'),
    emptyOutDir: true,
  },
  server: {
    host: '127.0.0.1',
    port,
    strictPort: true,
    fs: { allow: [fromProject('./src')] },
  },
  resolve: {
    alias: {
      '@shared': fromProject('./src/shared'),
      '@renderer': fromProject('./src/renderer'),
    },
  },
}));
