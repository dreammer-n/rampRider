import { defineConfig, normalizePath, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import playgamaBridge from '@playgama/bridge/vite';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const samplesTs = normalizePath(fileURLToPath(new URL('./src/audio/samples.ts', import.meta.url)));

/**
 * Dev server: the provided sound folders sit outside game/, so Vite does not see files added to them. Watch them and,
 * when a sound is added or removed, re-run samples.ts (its import.meta.glob) and reload the page.
 */
function watchSounds(): Plugin {
  const dirs = [repoRoot + 'assets/sounds', repoRoot + 'audio/elevenlabs'].map(normalizePath);
  return {
    name: 'rr-watch-sounds',
    configureServer(server) {
      server.watcher.add(dirs);
      const changed = (file: string) => {
        const f = normalizePath(file);
        if (!dirs.some((d) => f.startsWith(d + '/'))) return;
        for (const m of server.moduleGraph.getModulesByFile(samplesTs) ?? []) server.moduleGraph.invalidateModule(m);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', changed);
      server.watcher.on('unlink', changed);
    },
  };
}

// Static build: index.html at the root of dist/, relative paths, safe file names [a-zA-Z0-9_.-].
const safe = (s: string) => s.replace(/[^a-zA-Z0-9_.-]/g, '_');

export default defineConfig({
  base: './',
  // Playgama Bridge, bundled locally (mode 'local': dist/playgama-bridge.js + a relative <script> first in <head>).
  // Build only: the dev server runs the plain web stand-in (src/platform/web.ts). public/ holds playgama-bridge-config.json.
  plugins: [watchSounds(), { ...playgamaBridge({ mode: 'local' }), apply: 'build' }],
  resolve: { alias: { '@assets': repoRoot + 'assets' } },
  server: { fs: { allow: [repoRoot] } }, // phone testing on the LAN: npm run dev -- --host
  assetsInclude: ['**/*.glb'],
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsDir: 'assets',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 5000,
    sourcemap: false,
    rollupOptions: {
      output: {
        entryFileNames: (c) => `assets/${safe(c.name)}-[hash].js`,
        chunkFileNames: (c) => `assets/${safe(c.name)}-[hash].js`,
        assetFileNames: (a) => `assets/${safe((a.names?.[0] ?? 'asset').replace(/\.[^.]+$/, ''))}-[hash][extname]`,
        manualChunks(id) {
          if (id.includes('rapier3d')) return 'rapier';
          if (id.includes('node_modules/three')) return 'three';
          return undefined;
        },
      },
    },
  },
});
