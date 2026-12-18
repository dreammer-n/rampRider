// Subsets the UI fonts (SIL OFL 1.1, from @fontsource) to the characters the game shows: printable ASCII plus the
// few typographic marks in the UI strings (· – × …). Writes woff2 files to assets/fonts, which src/ui/fonts.ts
// loads. Re-run after adding text with other characters (e.g. a translation):
//   node scripts/subset_fonts.mjs
import subsetFont from 'subset-font';
import { mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets/fonts');
mkdirSync(out, { recursive: true });

let text = '';
for (let c = 0x20; c <= 0x7e; c++) text += String.fromCharCode(c);
text += '·–×…';

const FONTS = [
  ['@fontsource/saira-condensed/files/saira-condensed-latin-500-normal.woff2', 'saira-condensed-500.woff2'],
  ['@fontsource/saira-condensed/files/saira-condensed-latin-700-normal.woff2', 'saira-condensed-700.woff2'],
  ['@fontsource/saira-condensed/files/saira-condensed-latin-900-normal.woff2', 'saira-condensed-900.woff2'],
  ['@fontsource/saira-stencil-one/files/saira-stencil-one-latin-400-normal.woff2', 'saira-stencil-one-400.woff2'],
];
for (const [src, name] of FONTS) {
  const file = require.resolve(src);
  const sub = await subsetFont(readFileSync(file), text, { targetFormat: 'woff2' });
  writeFileSync(path.join(out, name), sub);
  console.log(`${(statSync(file).size / 1024).toFixed(1).padStart(6)} KiB  →  ${(sub.length / 1024).toFixed(1).padStart(5)} KiB  assets/fonts/${name}`);
}
