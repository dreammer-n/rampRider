// Load profile: how fast a build gets to riding, and what it downloads first.
//   node scripts/load_profile.mjs [distDir=dist-loadtest] [runs=3] [profiles=desktop,fast4g]
// Serves the build itself with compression like a CDN (brotli when the browser offers it, else gzip; images, audio and
// fonts as they are), opens it in Chrome with an empty cache and reports the median of `runs` loads per profile:
//   - phases from the game's performance marks (debug/loadReport.ts): JS evaluated, Bridge ready, downloads and GLB
//     decode per model, physics (WASM) ready, track built, sky, shaders, warm frame, gameReady, first frame, riding (GO)
//   - first paint of the HTML shell, first input latency (a key pressed right at gameReady)
//   - main-thread CPU by kind (CPU profile): shader compile/link, texture upload, environment map (PMREM), GLB decode,
//     physics (WASM), other JS, GC
//   - the waterfall of every request before gameReady (first run): bytes on the wire and raw / gzip / brotli on disk
// Profiles: desktop = no throttling; fast4g = Chrome's "Fast 4G" preset (9 Mbit/s down, 1.5 up, 60 ms RTT) + 4× CPU.
// Chrome from the system (channel 'chrome'); headless GPU timings are slower than real hardware, compare builds with it.
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(here, '..', process.argv[2] ?? 'dist-loadtest');
const RUNS = +(process.argv[3] ?? 3);
const PROFILES = (process.argv[4] ?? 'desktop,fast4g').split(',');
const PORT = 4300 + Math.floor(Math.random() * 500);

// ---------------------------------------------------------------- compression server
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2',
  '.wasm': 'application/wasm', '.ktx2': 'image/ktx2' };
const PRECOMPRESSED = new Set(['.webp', '.png', '.jpg', '.mp3', '.woff2']);
const enc = new Map();
const sizes = (f) => {
  if (!enc.has(f)) {
    const raw = readFileSync(f);
    enc.set(f, { raw, gz: zlib.gzipSync(raw, { level: 9 }), br: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }) });
  }
  return enc.get(f);
};
let servedEncoding = '';
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(DIST, p);
  if (!f.startsWith(DIST) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end(); return; }
  const ext = path.extname(f), s = sizes(f), ae = req.headers['accept-encoding'] || '';
  let body = s.raw, ce = null;
  if (!PRECOMPRESSED.has(ext)) {
    if (/\bbr\b/.test(ae)) { body = s.br; ce = 'br'; } else if (/gzip/.test(ae)) { body = s.gz; ce = 'gzip'; }
  }
  if (ce) servedEncoding = ce;
  res.writeHead(200, { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'cache-control': 'no-store', ...(ce ? { 'content-encoding': ce } : {}) });
  res.end(body);
});
// compress every file once before any load (brotli q11 of a 4 MB file takes seconds: never inside a timed request)
import { readdirSync } from 'node:fs';
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
for (const f of walk(DIST)) sizes(f);
await new Promise((r) => server.listen(PORT, r));
const URL0 = `http://localhost:${PORT}/`;

// ---------------------------------------------------------------- one load
const CPU_KINDS = [
  ['shader compile/link', /^(getUniforms|getProgramParameter|getProgramInfoLog|getShaderInfoLog|linkProgram|compileShader|compileAsync|WebGLProgram|getAttributes|fetchAttributeLocations)$/],
  ['texture upload', /^(texImage2D|texSubImage2D|texStorage2D|compressedTexImage2D|uploadTexture|generateMipmap)$/],
  ['environment map (PMREM)', /^(fromEquirectangular|fromScene|fromCubemap|_fromTexture|_applyPMREM|_textureToCubemap|_blur)$/],
  ['GLB decode', /^(parseAsync|decodeGltfBuffer|decodeGltfBufferAsync|loadBufferView|loadMesh|loadTexture|createImageBitmap|decode)$/],
];
async function load(profile, keepWaterfall) {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (profile === 'fast4g') {
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: 9e6 / 8, uploadThroughput: 1.5e6 / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  const reqs = new Map();
  cdp.on('Network.requestWillBeSent', (e) => reqs.set(e.requestId, { url: e.request.url, t0: e.timestamp }));
  cdp.on('Network.loadingFinished', (e) => { const r = reqs.get(e.requestId); if (r) { r.t1 = e.timestamp; r.wire = e.encodedDataLength; } });
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 250 });
  await cdp.send('Profiler.start');
  await page.goto(URL0, { waitUntil: 'commit' });
  await page.waitForFunction(() => performance.getEntriesByName('rr:gameReady').length > 0, null, { timeout: 240000, polling: 20 });
  await page.keyboard.down('ArrowUp');       // first input, right at gameReady
  await page.waitForFunction(() => performance.getEntriesByName('rr:go').length > 0, null, { timeout: 60000, polling: 50 }).catch(() => {});
  await page.keyboard.up('ArrowUp');
  const { profile: cpu } = await cdp.send('Profiler.stop');
  const data = await page.evaluate(() => {
    const m = {};
    for (const e of performance.getEntriesByType('mark')) if (e.name.startsWith('rr:') && !(e.name.slice(3) in m)) m[e.name.slice(3)] = e.startTime;
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null;
    const fp = performance.getEntriesByName('first-paint')[0]?.startTime ?? null;
    return { m, fcp, fp, origin: performance.timeOrigin };
  });
  await browser.close();

  // main-thread CPU by kind, inside [0, gameReady]
  const byId = new Map(cpu.nodes.map((n) => [n.id, n])), parent = new Map();
  for (const n of cpu.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const kinds = {};
  let t = cpu.startTime;   // µs, same clock as samples
  const readyUs = (data.origin * 1000 + data.m.gameReady * 1000);
  // profiler timestamps are monotonic µs: align by the first sample and the page's own clock (start ≈ navigation)
  cpu.samples.forEach((id, i) => {
    t += cpu.timeDeltas[i] ?? 0;
    const ms = (cpu.timeDeltas[i] ?? 0) / 1000;
    const leaf = byId.get(id).callFrame;
    let kind = null;
    for (let cur = id; cur && !kind; cur = parent.get(cur)) {
      const f = byId.get(cur).callFrame;
      for (const [k, re] of CPU_KINDS) if (re.test(f.functionName)) { kind = k; break; }
    }
    if (!kind) {
      if (leaf.functionName === '(idle)') kind = 'idle (waiting: network, GPU, timers)';
      else if (leaf.functionName === '(garbage collector)') kind = 'GC';
      else if (leaf.functionName === '(program)') kind = 'browser (parse/compile/layout/paint)';
      else if (/^wasm-function|^js-to-wasm/.test(leaf.functionName) || /rapier/.test(leaf.url)) kind = 'physics (WASM + glue)';
      else kind = 'other JS';
    }
    kinds[kind] = (kinds[kind] ?? 0) + ms;
  });

  // waterfall up to gameReady
  const first = Math.min(...[...reqs.values()].map((r) => r.t0));
  const navStart = first;   // ≈ navigation (the document request)
  const before = [];
  let wire = 0;
  for (const r of reqs.values()) {
    if (!r.t1 || !/^http:\/\/localhost/.test(r.url)) continue;
    const endMs = (r.t1 - navStart) * 1000;
    if (endMs > data.m.gameReady + 30) continue;
    wire += r.wire;
    if (keepWaterfall) {
      let p = decodeURIComponent(new URL(r.url).pathname); if (p.endsWith('/')) p += 'index.html';
      const f = path.join(DIST, p), s = existsSync(f) ? sizes(f) : null;
      before.push({ file: p.slice(1), start: (r.t0 - navStart) * 1000, end: endMs, wire: r.wire, raw: s?.raw.length ?? 0, gz: s?.gz.length ?? 0, br: s?.br.length ?? 0 });
    }
  }
  // JS parse + evaluate: from the last script of the first wave arriving to the game module having run
  const jsEnd = Math.max(...[...reqs.values()].filter((r) => r.t1 && /\.js$/.test(r.url) && (r.t0 - navStart) * 1000 < data.m.jsEvaluated).map((r) => (r.t1 - navStart) * 1000));
  data.m.jsArrived = jsEnd;
  // the shell is a gradient (no text until Bridge is ready): its first paint is "first-paint", not FCP
  return { m: data.m, fcp: data.fp ?? data.fcp, kinds, wire, requests: before.length || null, waterfall: before };
}

// ---------------------------------------------------------------- run + report
const median = (a) => { const s = a.filter((x) => x != null && !Number.isNaN(x)).sort((x, y) => x - y); return s.length ? s[(s.length - 1) >> 1] : null; };
const f0 = (v) => (v == null ? '   -' : String(Math.round(v)).padStart(6));
const KB = (b) => (b / 1024).toFixed(0).padStart(6);
console.log(`load profile: ${path.relative(process.cwd(), DIST)}  ${RUNS} run(s) per profile`);
for (const profile of PROFILES) {
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await load(profile, i === 0));
  const M = (k) => median(runs.map((r) => r.m[k]));
  const D = (a, b) => median(runs.map((r) => (r.m[a] != null && r.m[b] != null ? r.m[a] - r.m[b] : null)));
  console.log(`\n=== ${profile}${profile === 'fast4g' ? ' (9 Mbit/s, 60 ms RTT, 4× CPU)' : ' (no throttling)'}  encoding served: ${servedEncoding || 'none'}  — medians of ${RUNS}, ms after navigation start`);
  const rows = [
    ['first paint (HTML shell)', median(runs.map((r) => r.fcp))],
    ['scripts downloaded', M('jsArrived')],
    ['JS evaluated (static imports parsed + run)', M('jsEvaluated')],
    ['Bridge ready', M('bridgeReady')],
    ['bike downloaded / decoded', M('downloaded:bike'), M('decoded:bike')],
    ['rider downloaded / decoded', M('downloaded:rider'), M('decoded:rider')],
    ['helmet downloaded / decoded', M('downloaded:helmet'), M('decoded:helmet')],
    ['physics (WASM) ready', M('physicsReady')],
    ['all assets loaded', M('assetsLoaded')],
    ['track built', M('trackBuilt')],
    ['sky ready', M('skyReady')],
    ['shaders compiled', M('shadersCompiled')],
    ['warm-up frame rendered', M('warmFrame')],
    ['gameReady', M('gameReady')],
    ['first game frame', M('firstFrame')],
    ['first input handled (key at gameReady)', M('firstInput')],
    ['RIDING (countdown over)', M('go')],
  ];
  for (const [n, a, b] of rows) console.log(`  ${n.padEnd(44)} ${f0(a)}${b !== undefined ? '  /' + f0(b) : ''}`);
  console.log(`  durations: JS parse+eval ${f0(D('jsEvaluated', 'jsArrived'))}  ·  decode bike ${f0(D('decoded:bike', 'downloaded:bike'))} rider ${f0(D('decoded:rider', 'downloaded:rider'))} helmet ${f0(D('decoded:helmet', 'downloaded:helmet'))}  ·  track build ${f0(D('trackBuilt', 'assetsLoaded'))}  ·  sky→shaders ${f0(D('shadersCompiled', 'skyReady'))}  ·  warm frame ${f0(D('warmFrame', 'shadersCompiled'))}  ·  input delay ${f0(D('firstInput', 'gameReady'))}  ·  countdown ${f0(D('go', 'gameReady'))}`);
  const kinds = {};
  for (const r of runs) for (const [k, v] of Object.entries(r.kinds)) (kinds[k] ??= []).push(v);
  console.log('  main-thread time until riding, by kind (median ms):');
  for (const [k, v] of Object.entries(kinds).sort((a, b) => median(b[1]) - median(a[1]))) console.log(`    ${f0(median(v))}  ${k}`);
  console.log(`  downloaded before gameReady (wire, median): ${KB(median(runs.map((r) => r.wire)))} KiB`);
  const w = runs[0].waterfall.sort((a, b) => b.br - a.br);
  console.log('  waterfall (run 1), sorted by brotli size:   start    end   wire KiB   raw KiB   gzip KiB  brotli KiB  file');
  const tot = { wire: 0, raw: 0, gz: 0, br: 0 };
  for (const r of w) {
    for (const k of Object.keys(tot)) tot[k] += r[k];
    console.log(`  ${''.padEnd(41)} ${f0(r.start)} ${f0(r.end)}   ${KB(r.wire)}    ${KB(r.raw)}     ${KB(r.gz)}      ${KB(r.br)}  ${r.file}`);
  }
  console.log(`  ${'TOTAL'.padEnd(55)}  ${KB(tot.wire)}    ${KB(tot.raw)}     ${KB(tot.gz)}      ${KB(tot.br)}  (${w.length} requests)`);
}
server.close();
