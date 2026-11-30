import { defineConfig } from 'vite';
import { compressClientBundles } from './scripts/compress-client-bundles.mjs';
import path from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Vite resolves imported files to their physical path on Windows junctions.
const projectRoot = realpathSync.native(path.dirname(fileURLToPath(import.meta.url)));

// The dependency optimizer also keys esbuild outputs relative to process.cwd().
if (process.platform === 'win32' && realpathSync.native(process.cwd()) === projectRoot && process.cwd() !== projectRoot) {
  process.chdir(projectRoot);
}

export default defineConfig({
  root: projectRoot,
  publicDir: 'assets',
  plugins: [compressClientBundles()],
  server: {
    port: 5173,
    open: true,
    // 2026-09-11 跨机：监听所有网卡，同一局域网的其他机器可用 http://<你的IP>:5173 访问。
    host: true,
  },
  resolve: {
    alias: {
      '@': path.resolve(projectRoot, 'src'),
      '@data': path.resolve(projectRoot, 'src/data'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});