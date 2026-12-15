// Shop and garage content (M8 phase 2): turns the item catalog, power-ups and the cash rewards into ItemScreen entries.
// No item-specific code: everything is driven by catalog.json + economyConfig.ts (one handler per item TYPE in flow.ts).
import {
  ITEMS, adOnly, adRoute, addAdView, buyWithCoins, equip, groupsOf, itemById, itemsInTab, ownsItem, priceOf, slotOf,
  type BundleParams, type CelebrationParams, type Item, type ItemType, type Tab,
} from '../gameplay/catalog';
import { POWERUP, REWARDED, type PowerupId } from '../gameplay/economyConfig';
import { buyPowerup, canTry, claimDaily, dailyStatus, freeCashLeft, markTried, msToNextDay, takeFreeCash } from '../gameplay/rewards';
import type { SaveData, Slot } from '../gameplay/save';
import { cashTag, type Choice, type Entry, type EntryView, type ItemHost } from '../ui/screens/ItemScreen';
import { uiSound } from '../ui/screens/Screen';
import { fmtInt } from '../ui/paint/paint';
import { ACCENT } from '../ui/theme';

export interface ShopCtx {
  save(): SaveData;
  /** save at once (purchases, unlocks) */
  saveNow(): void;
  rewardedSupported(): boolean;
  /** a rewarded ad through the flow (time stamp for the interstitial rule, analytics); true = reward earned */
  watch(placement: string): Promise<boolean>;
  /** live preview of an item (appearance / celebration on the turntable) */
  preview(it: Item): void;
  /** camera + rider pose for an item type */
  focus(type: ItemType | 'none'): void;
  turn(dRad: number): void;
  react(): void;
  /** "try for one run": used on the next ride */
  trial(it: Item): void;
  trialId(): string;
  nudge(): void;
  openShop(tab: string, group?: string, key?: string): void;
}

const NAVY = '#1b2a52', MINT = '#3fd8a0';
export const POWERUP_INFO: Record<PowerupId, { name: string; icon: string; note: string }> = {
  magnet: { name: 'CASH MAGNET', icon: 'magnet', note: 'PULLS CASH TO YOU · ONE RUN' },
  double: { name: 'DOUBLE CASH', icon: 'double', note: 'ALL CASH ×2 · ONE RUN' },
  revive: { name: 'REVIVE TOKEN', icon: 'revive', note: 'GET UP WHERE YOU CRASHED · BOOSTED RUN' },
  shield: { name: 'SHIELD', icon: 'shield', note: 'IGNORES ONE CRASH · BOOSTED RUN' },
  nitro: { name: 'NITRO START', icon: 'nitro', note: 'BOOST OFF THE LINE · BOOSTED RUN' },
};
export const POWERUP_IDS = Object.keys(POWERUP) as PowerupId[];

/** Swatch colours for an item (from its params; bundles from their parts). */
export function swatchOf(it: Item): [string, string] {
  const p = it.params as unknown as Record<string, string>;
  switch (it.type) {
    case 'celebration': return [NAVY, (it.params as CelebrationParams).kind === 'bike' ? ACCENT : MINT];
    case 'suit': return [p.main, p.trim];
    case 'helmet': return [p.base, p.stripe];
    case 'bike': return [p.paint, p.paint];
    case 'gloves': case 'boots': case 'rims': case 'trail': return p.color ? [p.color, p.color] : ['#2b2f36', '#6b7280'];
    case 'bundle': {
      const parts = (it.params as BundleParams).items.map((id) => itemById(id)).filter(Boolean) as Item[];
      const a = parts.find((x) => x.type === 'suit'), b = parts.find((x) => x.type === 'bike');
      return [a ? swatchOf(a)[0] : NAVY, b ? swatchOf(b)[0] : ACCENT];
    }
    default: return [NAVY, '#6b7280'];
  }
}
function glyphOf(it: Item): string | undefined {
  if (it.type === 'celebration') return (it.params as CelebrationParams).icon ?? 'fist';
  if (it.type === 'stuntpose') return 'pose';
  if (it.type === 'rider') return 'rider';
  if (it.type === 'bundle') return 'i:star';
  return undefined;
}
function kindOf(it: Item): string {
  if (it.soon) return 'COMING SOON';
  if (it.type === 'celebration') return (it.params as CelebrationParams).kind === 'bike' ? 'ON THE BIKE · FINISH LINE + BIG LANDINGS' : 'STANDING · RESULTS';
  if (it.type === 'bundle') return `SET · ${(it.params as BundleParams).items.length} ITEMS`;
  return '';
}
const equippedIn = (save: SaveData, it: Item): boolean => { const s = slotOf(it); return !!s && save.equipped[s] === it.id; };
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 'S'}`;
export function fmtWait(ms: number): string {
  const m = Math.max(1, Math.ceil(ms / 60000));
  return m >= 60 ? `${Math.floor(m / 60)}H ${m % 60}M` : `${m}M`;
}

/** Equip an item (a bundle equips every part). */
function equipAll(save: SaveData, it: Item): void {
  if (it.type === 'bundle') for (const id of (it.params as BundleParams).items) { const p = itemById(id); if (p) equip(save, p); }
  else equip(save, it);
}

// ------------------------------------------------------------------------------------------------ shop
const SHOP_TABS: Choice[] = [
  { value: 'riders', text: 'RIDERS' }, { value: 'outfits', text: 'OUTFITS' }, { value: 'bikes', text: 'BIKES' },
  { value: 'style', text: 'STYLE' }, { value: 'powerups', text: 'POWER-UPS' }, { value: 'cash', text: 'CASH' },
];

export function shopHost(c: ShopCtx): ItemHost {
  const catalogEntry = (it: Item): Entry => {
    const s = c.save(), own = ownsItem(s, it), p = priceOf(it);
    const tag = own || (p.coins === 0 && p.ads === 0) ? '' : it.soon ? 'SOON'
      : adOnly(it) ? `AD ${s.adProgress[it.id] ?? 0}/${p.ads}` : cashTag(p.coins);
    return { key: it.id, name: it.name, kind: kindOf(it), sw: swatchOf(it), glyph: glyphOf(it), locked: !own, eq: equippedIn(s, it), tag, isNew: !!it.featured && !own };
  };
  const catalogView = (it: Item): EntryView => {
    const s = c.save(), own = ownsItem(s, it), p = priceOf(it), rw = c.rewardedSupported();
    if (it.soon) return { state: 'COMING SOON', actions: [] };
    if (own) {
      if (it.type === 'bundle') return { state: 'OWNED', actions: [{ id: 'equip', label: 'EQUIP SET', primary: true }] };
      if (!slotOf(it)) return { state: 'OWNED', actions: [] };
      return equippedIn(s, it) ? { state: 'EQUIPPED', actions: [] } : { state: 'OWNED', actions: [{ id: 'equip', label: 'EQUIP', primary: true }] };
    }
    const done = s.adProgress[it.id] ?? 0;
    const acts: EntryView['actions'] = [];
    const parts: string[] = [];
    if (p.coins > 0) {
      parts.push(`$${fmtInt(p.coins)}`);
      acts.push({ id: 'buy', label: `BUY $${fmtInt(p.coins)}`, primary: true, dim: s.wallet < p.coins });
    }
    if (adRoute(it, rw)) {
      parts.push(p.coins > 0 ? `OR ${plural(p.ads, 'AD')}` : `UNLOCK WITH ${plural(p.ads, 'AD')}`);
      if (done) parts.push(`${done} OF ${p.ads} WATCHED`);
      acts.push({ id: 'ad', label: `UNLOCK ${done}/${p.ads}`, ad: true });
    } else if (adOnly(it)) parts.push('REWARD ITEM');
    if (c.trialId() === it.id) parts.push('ON TRIAL NEXT RUN');
    else if (rw && slotOf(it) && canTry(s, it)) acts.push({ id: 'try', label: 'TRY 1 RUN', ad: true });
    if (p.coins > 0 && s.wallet < p.coins) parts.push(`NEED $${fmtInt(p.coins - s.wallet)} MORE`);
    return { state: parts.join(' · '), actions: acts };
  };

  const powerEntry = (id: PowerupId): Entry => {
    const n = c.save().powerups[id] ?? 0, info = POWERUP_INFO[id];
    return { key: 'pu:' + id, name: info.name, kind: n ? `IN STOCK ${n}` : 'NONE IN STOCK', sw: [NAVY, POWERUP[id].boosted ? ACCENT : MINT], glyph: 'i:' + info.icon, tag: cashTag(POWERUP[id].coins) };
  };
  const powerView = (id: PowerupId): EntryView => {
    const s = c.save(), p = POWERUP[id];
    const acts: EntryView['actions'] = [{ id: 'buy', label: `BUY $${p.coins}`, primary: true, dim: s.wallet < p.coins }];
    if (c.rewardedSupported() && p.ads > 0) acts.push({ id: 'ad', label: 'GET 1 FREE', ad: true });
    return { state: POWERUP_INFO[id].note, actions: acts };
  };

  const cashEntries = (): Entry[] => {
    const s = c.save(), d = dailyStatus(s), out: Entry[] = [];
    out.push({ key: 'daily', name: 'DAILY REWARD', kind: `STREAK DAY ${d.day} OF 7`, sw: [NAVY, d.ready ? ACCENT : '#6b7280'], glyph: 'i:gift', tag: d.ready ? cashTag(d.cash) : fmtWait(msToNextDay()), isNew: d.ready });
    if (c.rewardedSupported()) {
      const left = freeCashLeft(s);
      out.push({ key: 'free', name: 'FREE CASH', kind: left > 0 ? `${left} LEFT TODAY` : 'BACK TOMORROW', sw: [NAVY, left > 0 ? MINT : '#6b7280'], glyph: 'i:play', tag: `+${cashTag(REWARDED.freeCash)}` });
    }
    return out;
  };
  const cashView = (key: string): EntryView => {
    const s = c.save();
    if (key === 'daily') {
      const d = dailyStatus(s);
      if (!d.ready) return { state: `CLAIMED TODAY · NEXT IN ${fmtWait(msToNextDay())}`, actions: [] };
      const acts: EntryView['actions'] = [{ id: 'claim', label: `CLAIM $${d.cash}`, primary: true }];
      if (c.rewardedSupported()) acts.push({ id: 'claim2', label: `CLAIM $${d.cash * 2}`, ad: true });
      return { state: `DAY ${d.day} OF 7${d.day < 7 ? ` · DAY 7 PAYS $300` : ' · BIG DAY'}`, actions: acts };
    }
    const left = freeCashLeft(s);
    return left > 0 ? { state: `+$${REWARDED.freeCash} PER AD · ${left} LEFT TODAY`, actions: [{ id: 'free', label: `GET $${REWARDED.freeCash}`, ad: true }] }
      : { state: 'BACK TOMORROW', actions: [] };
  };

  return {
    tabs: SHOP_TABS,
    coins: () => c.save().wallet,
    groups: (tab) => (tab === 'powerups' || tab === 'cash' ? [] : groupsOf(tab as Tab).map((g) => ({ value: g, text: g }))),
    entries: (tab, group) => {
      if (tab === 'powerups') return POWERUP_IDS.map(powerEntry);
      if (tab === 'cash') return cashEntries();
      return itemsInTab(tab as Tab).filter((i) => i.group === group).map(catalogEntry);
    },
    view: (e) => {
      if (e.key.startsWith('pu:')) return powerView(e.key.slice(3) as PowerupId);
      if (e.key === 'daily' || e.key === 'free') return cashView(e.key);
      return catalogView(itemById(e.key)!);
    },
    select: (e) => {
      const it = itemById(e.key);
      if (!it) { c.focus('none'); return; }
      c.focus(it.type);
      if (it.type === 'bundle') for (const id of (it.params as BundleParams).items) { const p = itemById(id); if (p) c.preview(p); }
      else c.preview(it);
    },
    act: async (e, a) => {
      const s = c.save();
      if (e.key.startsWith('pu:')) {
        const id = e.key.slice(3) as PowerupId;
        if (a === 'buy') { if (buyPowerup(s, id)) { c.saveNow(); uiSound.play('purchase'); } else { uiSound.play('error'); c.nudge(); } }
        else if (a === 'ad') { if (await c.watch('powerup')) { s.powerups[id]++; c.saveNow(); uiSound.play('unlock'); } }
        return;
      }
      if (e.key === 'daily') {
        const doubled = a === 'claim2';
        if (doubled && !(await c.watch('daily_double'))) return;
        if (claimDaily(s, doubled)) { c.saveNow(); uiSound.play('purchase'); }
        return;
      }
      if (e.key === 'free') {
        if (freeCashLeft(s) > 0 && (await c.watch('free_coins')) && takeFreeCash(s)) { c.saveNow(); uiSound.play('purchase'); }
        return;
      }
      const it = itemById(e.key)!;
      if (a === 'equip') { equipAll(s, it); c.saveNow(); return; }
      if (a === 'buy') {
        const r = buyWithCoins(s, it);
        if (r === 'ok') { equipAll(s, it); c.saveNow(); uiSound.play('purchase'); c.react(); }
        else { uiSound.play('error'); c.nudge(); }
        return;
      }
      if (a === 'ad') {
        if (!(await c.watch('unlock_item'))) return;
        const r = addAdView(s, it);
        c.saveNow();
        if (r.unlocked) { equipAll(s, it); c.saveNow(); uiSound.play('unlock'); c.react(); } else uiSound.play('purchase');
        return;
      }
      if (a === 'try') {
        if (!(await c.watch('try_item'))) return;
        markTried(s, it);
        c.saveNow();
        c.trial(it);
        uiSound.play('unlock');
      }
    },
    turn: (d) => c.turn(d),
  };
}

// ------------------------------------------------------------------------------------------------ garage (owned only)
const GARAGE_TABS: Choice[] = [{ value: 'outfit', text: 'OUTFIT' }, { value: 'bike', text: 'BIKE' }, { value: 'moves', text: 'MOVES' }];
const GARAGE_GROUPS: Record<string, Choice[]> = {
  outfit: [{ value: 'suit', text: 'SUIT' }, { value: 'helmet', text: 'HELMET' }, { value: 'gloves', text: 'GLOVES' }, { value: 'boots', text: 'BOOTS' }],
  bike: [{ value: 'bike', text: 'PAINT' }, { value: 'rims', text: 'RIMS' }, { value: 'trail', text: 'TRAIL' }],
  moves: [{ value: 'cel_bike', text: 'ON THE BIKE' }, { value: 'cel_stand', text: 'STANDING' }],
};
/** shop tab + group that sells a garage group */
const SHOP_FOR: Record<string, [string, string]> = {
  suit: ['outfits', 'SUITS'], helmet: ['outfits', 'HELMETS'], gloves: ['outfits', 'GLOVES'], boots: ['outfits', 'BOOTS'],
  bike: ['bikes', 'LIVERIES'], rims: ['bikes', 'RIMS'], trail: ['style', 'TRAILS'], cel_bike: ['style', 'ON THE BIKE'], cel_stand: ['style', 'STANDING'],
};

export function garageHost(c: ShopCtx): ItemHost {
  const ofGroup = (g: string): Item[] => {
    const s = c.save();
    return ITEMS.filter((i) => s.owned.includes(i.id) && !i.soon && slotOf(i) === (g as Slot));
  };
  return {
    tabs: GARAGE_TABS,
    coins: () => c.save().wallet,
    groups: (tab) => GARAGE_GROUPS[tab] ?? [],
    entries: (_tab, g) => ofGroup(g).map((it) => ({ key: it.id, name: it.name, kind: kindOf(it), sw: swatchOf(it), glyph: glyphOf(it), eq: equippedIn(c.save(), it) })),
    view: (e) => {
      const it = itemById(e.key)!;
      const shop = { id: 'shop', label: 'MORE IN SHOP' };
      return equippedIn(c.save(), it) ? { state: 'EQUIPPED', actions: [shop] } : { state: 'OWNED', actions: [shop, { id: 'equip', label: 'EQUIP', primary: true }] };
    },
    select: (e) => { const it = itemById(e.key); if (it) { c.focus(it.type); c.preview(it); } },
    act: async (e, a) => {
      const it = itemById(e.key)!, s = c.save();
      if (a === 'equip') { equip(s, it); c.saveNow(); uiSound.play('click'); return; }
      if (a === 'shop') { const g = slotOf(it) ?? 'suit'; const [t, grp] = SHOP_FOR[g]; c.openShop(t, grp); }
    },
    turn: (d) => c.turn(d),
  };
}

/** Title FEATURED: the first featured item the player doesn't own (null: hide). */
export function featuredItem(save: SaveData): Item | null {
  return ITEMS.find((i) => i.featured && !i.soon && !ownsItem(save, i)) ?? null;
}
