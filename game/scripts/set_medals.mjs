// Sets medal times in src/levels/levels.json from the validator's runs (docs/reports/m4/validation.json):
// gold = clean autopilot run × 1.04, silver × 1.15, bronze × 1.35, rounded up to 0.5 s. A run with crashes / falls (the
// full-throttle autopilot can't time moving obstacles) uses its clean-line estimate: finish time minus the time lost to
// each crash (validator `cleanTime`). Unfinished levels are left unchanged. usage: node scripts/set_medals.mjs [validation.json]
import { readFileSync, writeFileSync } from 'node:fs';
const val = JSON.parse(readFileSync(process.argv[2] ?? '../docs/reports/m4/validation.json', 'utf8'));
const path = 'src/levels/levels.json';
let text = readFileSync(path, 'utf8');
const up = (t) => Math.ceil(t * 2) / 2;
for (const r of val) {
  if (!r.finished) { console.log(`level ${r.id}: not finished, medals unchanged`); continue; }
  const clean = r.crashAt.length || r.falls.length ? r.cleanTime : r.time;
  if (!clean) { console.log(`level ${r.id}: no clean-line estimate, medals unchanged`); continue; }
  const m = { gold: up(clean * 1.04), silver: up(clean * 1.15), bronze: up(clean * 1.35) };
  // plain string search (keeps the hand formatting of levels.json)
  const at = text.indexOf('"id": "' + r.id + '"');
  const m0 = text.indexOf('"medals": {', at), m1 = text.indexOf('}', m0);
  if (at < 0 || m0 < 0) { console.log('level ' + r.id + ': not found'); continue; }
  text = text.slice(0, m0) + '"medals": { "gold": ' + m.gold + ', "silver": ' + m.silver + ', "bronze": ' + m.bronze + ' ' + text.slice(m1);
  console.log(`level ${r.id}: autopilot ${clean}s${clean !== r.time ? ' (clean-line estimate, raw ' + r.time + 's)' : ''} → gold ${m.gold} silver ${m.silver} bronze ${m.bronze}`);
}
writeFileSync(path, text);
