// Serves the play-test build on this computer and to phones on the same Wi-Fi. Run: node start.mjs  (stop: Ctrl+C)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist'), port = +(process.argv[2] ?? 4300);
const type = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', svg: 'image/svg+xml', webp: 'image/webp', woff2: 'font/woff2', mp3: 'audio/mpeg', ogg: 'audio/ogg', glb: 'model/gltf-binary' };
createServer(async (q, r) => {
  const f = path.normalize(path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html')));
  if (!f.startsWith(root + path.sep)) { r.writeHead(403).end(); return; }
  try { const b = await readFile(f); r.writeHead(200, { 'content-type': type[f.split('.').pop()] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(b); } catch { r.writeHead(404).end(); }
}).listen(port, () => {
  console.log(`\nRamp Rider play-test\n  This computer:  http://localhost:${port}/`);
  for (const a of Object.values(networkInterfaces()).flat()) if (a.family === 'IPv4' && !a.internal) console.log(`  Phone on Wi-Fi: http://${a.address}:${port}/`);
  console.log('\nKeep this window open while people play. Ctrl+C stops it.');
});
