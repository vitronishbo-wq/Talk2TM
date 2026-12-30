import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { applySwBuildStamp } from './src/utils/build-info';

function createBuildVersionId(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  const ss = String(now.getUTCSeconds()).padStart(2, '0');
  const gitSha = (process.env.GITHUB_SHA || process.env.RENDER_GIT_COMMIT || '').trim();
  const shortCommit = gitSha
    ? gitSha.slice(0, 7).toLowerCase()
    : crypto
        .createHash('sha256')
        .update(`${now.toISOString()}:${process.pid}:${Math.random()}`)
        .digest('hex')
        .slice(0, 7);
  return `${y}${m}${d}-${hh}${mm}${ss}-${shortCommit}`;
}

function talk2tmSwAutoVersionPlugin(buildId: string): Plugin {
  return {
    name: 'talk2tm-sw-auto-version',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url || '').split('?')[0];
        if (cleanUrl === '/sw.js') {
          try {
            const swPath = path.resolve(__dirname, 'public/sw.js');
            const template = fs.readFileSync(swPath, 'utf8');
            const stamped = applySwBuildStamp(template, buildId);
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.end(stamped);
            return;
          } catch {
            // fallback para middleware estático
          }
        }
        next();
      });
    },
    closeBundle() {
      const distSwPath = path.resolve(__dirname, 'dist/sw.js');
      const publicSwPath = path.resolve(__dirname, 'public/sw.js');
      const sourcePath = fs.existsSync(distSwPath) ? distSwPath : publicSwPath;
      if (!fs.existsSync(sourcePath)) return;
      const template = fs.readFileSync(sourcePath, 'utf8');
      const stamped = applySwBuildStamp(template, buildId);
      fs.mkdirSync(path.dirname(distSwPath), { recursive: true });
      fs.writeFileSync(distSwPath, stamped, 'utf8');
    },
  };
}

export default defineConfig(() => {
  const buildId = createBuildVersionId();

  return {
    define: {
      __APP_BUILD_ID__: JSON.stringify(buildId),
    },
    plugins: [react(), tailwindcss(), talk2tmSwAutoVersionPlugin(buildId)],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      chunkSizeWarningLimit: 650,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/firebase/') || id.includes('/@firebase/')) {
              return 'vendor-firebase';
            }
            if (id.includes('/@sentry/')) {
              return 'vendor-sentry';
            }
            if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) {
              return 'vendor-react';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
