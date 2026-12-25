import { defineConfig, normalizePath, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import playgamaBridge from '@playgama/bridge/vite';
import pkg from './package.json' with { type: 'json' };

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

/**
 * Rapier (standard build, separate .wasm): its glue file `rapier_wasm3d.js` imports the .wasm as an ES module, which
 * browsers can't do. Replace that one file: the .wasm becomes a normal asset (own file, served compressed, safe name)
 * and `__rrLoadWasm()` fetches it with WebAssembly.instantiateStreaming, falling back to ArrayBuffer instantiation when
 * the server's MIME type is not application/wasm. Called once from physics/world.ts (started early in boot, awaited
 * before the first physics call). Rapier's own JS classes don't touch the .wasm until then.
 */
function rapierWasm(): Plugin {
  return {
    name: 'rr-rapier-wasm',
    enforce: 'pre',
    load(id) {
      // (the dev server adds a version query, ?v=…)
      if (!normalizePath(id).split('?')[0].endsWith('/@dimforge/rapier3d/rapier_wasm3d.js')) return null;
      return `
import * as bg from './rapier_wasm3d_bg.js';
import { __wbg_set_wasm } from './rapier_wasm3d_bg.js';
import wasmUrl from './rapier_wasm3d_bg.wasm?url';
export * from './rapier_wasm3d_bg.js';
let ready = null;
export function __rrLoadWasm() {
  return ready ??= (async () => {
    const imports = { './rapier_wasm3d_bg.js': bg };
    const res = await fetch(wasmUrl);
    if (!res.ok) throw new Error('physics: ' + res.status + ' ' + wasmUrl);
    let inst;
    try {
      inst = (await WebAssembly.instantiateStreaming(res.clone(), imports)).instance;
    } catch (e) {
      // wrong MIME type (not application/wasm) or no streaming support: instantiate from the bytes
      inst = (await WebAssembly.instantiate(await res.arrayBuffer(), imports)).instance;
    }
    __wbg_set_wasm(inst.exports);
  })();
}
`;
    },
  };
}

// Static build: index.html at the root of dist/, relative paths, safe file names [a-zA-Z0-9_.-].
const safe = (s: string) => s.replace(/[^a-zA-Z0-9_.-]/g, '_');

export default defineConfig(({ mode, command }) => ({
  base: './',
  // sent to Playgama with events and error reports: raise "version" in package.json for every upload
  define: { __GAME_VERSION__: JSON.stringify(pkg.version), __PIECES__: JSON.stringify(command === 'serve' && mode === 'development' || mode === 'pieces') },
  // Playgama Bridge, bundled locally (mode 'local': dist/playgama-bridge.js + a relative <script> first in <head>).
  // Build only: the dev server runs the plain web stand-in (src/platform/web.ts). public/ holds playgama-bridge-config.json.
  plugins: [rapierWasm(), watchSounds(), { ...playgamaBridge({ mode: 'local' }), apply: 'build' }],
  resolve: { alias: { '@assets': repoRoot + 'assets' } },
  server: { fs: { allow: [repoRoot] } }, // phone testing on the LAN: npm run dev -- --host
  assetsInclude: ['**/*.glb'],
  // pre-bundling would skip the rapier glue replacement above
  optimizeDeps: { exclude: ['@dimforge/rapier3d'] },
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
}));
