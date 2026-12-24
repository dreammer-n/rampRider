// Network log: what each build asks for outside its own folder, per platform. Every outside request is logged and BLOCKED
// here (nothing leaves the PC). The game runs under a non-local host name: Bridge keeps its analytics quiet on localhost,
// so a log taken there would prove nothing. Beacons sent while leaving the page are recorded inside the page too.
// Fails when a build sends analytics it must not send (GAME_DESIGN decision 2026-12-23: off by default, load times only on
// Playgama's own platform).
// usage: node scripts/network_log.mjs <distDir> <platform[,platform]> [outFile] [--expect-analytics]
//   platforms: youtube, playgama, mock (any page Bridge does not know) … ; crazygames = the CrazyGames build (no Bridge)
import http from 'node:http';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--')), EXPECT = process.argv.includes('--expect-analytics');
const DIST = path.resolve(args[0] ?? 'dist'), PLATFORMS = (args[1] ?? 'youtube,playgama,mock').split(','), OUT = args[2];
const HOST = 'rr-test.example', TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json' };
const server = http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(DIST, p);
  if (!f.startsWith(DIST) || !existsSync(f) || !statSync(f).isFile()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); r.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://${HOST}:${server.address().port}`;
const browser = await chromium.launch({ channel: process.env.RR_BROWSER || 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11',
  `--host-resolver-rules=MAP ${HOST} 127.0.0.1`, `--unsafely-treat-insecure-origin-as-secure=${ORIGIN}`, '--disable-blink-features=AutomationControlled'] });
const lines = [], say = (s) => { lines.push(s); console.log(s); };
let fails = 0;
const ok = (c, m) => { say(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fails++; };
const isAnalytics = (u) => /analytics|\/events?\/|collect|telemetry|sentry|metrics/i.test(u);

/** YouTube puts its SDK (window.ytgame) on the page itself: a stand-in with the calls Bridge uses, so the game starts */
const YT = `window.ytgame = { IN_PLAYABLES_ENV: true, SDK_VERSION: 'stub', game: { firstFrameReady() {}, gameReady() {}, loadData: async () => '', saveData: async () => {} },
  system: { getLanguage: async () => 'en', isAudioEnabled: () => true, onAudioEnabledChange() {}, onPause() {}, onResume() {} },
  engagement: { sendScore: async () => {}, openYTContent: async () => {} }, ads: { requestInterstitialAd: async () => {}, requestRewardedAd: async () => false }, health: { logError() {}, logWarning() {} } };`;

for (const id of PLATFORMS) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await ctx.newPage(), out = [];
  await ctx.route('**/*', (r) => {
    const q = r.request(), u = q.url();
    if (u.startsWith(ORIGIN + '/') || /^(data|blob):/.test(u)) return r.continue();
    out.push({ how: `${q.method()} ${q.resourceType()}`, u, body: (q.postData() ?? '').slice(0, 300) });
    return r.abort();
  });
  await ctx.exposeBinding('__netBeacon', (_, u) => { out.push({ how: 'BEACON', u: String(u), body: '' }); });
  await page.addInitScript(() => { navigator.sendBeacon = (u) => { window.__netBeacon(String(u)); return true; }; });
  if (id === 'youtube') await page.addInitScript(YT);
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`${ORIGIN}/?debug${id === 'crazygames' ? '' : '&platform_id=' + id}`);
  const started = await page.waitForFunction(() => window.__rr?.flow && !document.getElementById('loading'), null, { timeout: 40000 }).then(() => true, () => false);
  const got = started ? await page.evaluate(() => window.bridge?.platform?.id ?? 'no Bridge') : '-';
  if (started) {
    // a short session: tap, ride, a crash, a finish, the title, then the page is hidden like a closed tab
    await page.mouse.click(5, 400);
    await page.evaluate(() => { const r = window.__rr; r.race.waitForGas = false; r.skipCountdown(); r.setAutopilot(true, 99); });
    await page.waitForTimeout(6000);
    await page.evaluate(() => { window.__rr.crash.crash('debug'); });
    await page.waitForTimeout(3000);
    await page.evaluate(() => {
      const r = window.__rr, H = r.loop.hooks; r.loop.stop();
      for (let i = 0; i < 60 * 200 && r.race.state !== 'finished'; i++) { H.step(1 / 60); if (i % 20 === 0) H.render(1, 1 / 3); if (r.revive.isOpen) document.querySelector('.revive [data-act=no]').click(); }
      r.loop.start();
    });
    await page.waitForTimeout(3500);
    await page.evaluate(() => window.__rr.flow.openTitle());
    await page.waitForTimeout(6000);   // Bridge sends its batches every few seconds
    await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); dispatchEvent(new PageTransitionEvent('pagehide')); });
    await page.waitForTimeout(1000);
  }
  const hits = out.filter((x) => isAnalytics(x.u)), group = new Map();
  for (const x of out) { const k = `${x.how}  ${x.u.split('?')[0]}`; group.set(k, (group.get(k) ?? 0) + 1); }
  say(`\n== ${id}: ${started ? `game started, Bridge platform "${got}"` : 'game did not start'}, ${out.length} outside requests`);
  for (const [k, n] of group) say(`   ${n} × ${k}${isAnalytics(k) ? '   <- analytics' : ''}`);
  ok(started, `${id}: the game starts and a whole session was played`);
  const may = EXPECT || id === 'playgama';
  if (may) ok(EXPECT ? hits.length > 0 : true, `${id}: analytics ${EXPECT ? 'seen (this control proves the test can see them)' : `allowed here (${hits.length} requests)`}`);
  else ok(hits.length === 0, `${id}: no analytics sent`);
  if (id === 'crazygames') ok(out.every((x) => /^https:\/\/sdk\.crazygames\.com\//.test(x.u)), 'crazygames: nothing but their own SDK script asked for');
  if (id === 'youtube') ok(out.length === 0, 'youtube: no outside request at all');
  if (errs.length) say(`   page errors: ${errs.slice(0, 3).join(' | ')}`);
  await ctx.close();
}
await browser.close(); server.close();
if (OUT) writeFileSync(OUT, lines.join('\n') + '\n');
process.exit(fails ? 1 : 0);
