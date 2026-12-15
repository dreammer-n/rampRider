import CATALOG from './catalog.json';
import { PRICE, SHOW_COMING_SOON, type PriceTier } from './economyConfig';
import type { SaveData, Slot } from './save';
export type { Slot };

/**
 * Shop / garage catalog (catalog.json, M8). Everything is data: an item names its tab, sub-group, type (how it is
 * applied: one handler per type in app/flow.ts) and price tier (economyConfig.ts). A new suit, helmet, livery,
 * celebration, trail or bundle is a catalog row, no code.
 */
export type Tab = 'riders' | 'outfits' | 'bikes' | 'style';
export type ItemType = 'rider' | 'suit' | 'helmet' | 'gloves' | 'boots' | 'bike' | 'rims' | 'plate' | 'newbike'
  | 'celebration' | 'stuntpose' | 'trail' | 'bundle';
export interface SuitParams { main: string; trim: string; }
export interface HelmetParams { base: string; stripe: string; pattern: 'none' | 'stripe' | 'twin' | 'split'; gloss: number; }
export interface BikeParams { paint: string; }
/** gloves, boots, rims, trail: one colour ('' = as modelled / off) */
export interface ColorParams { color: string; }
/** clip: action name in the anims GLB. kind 'bike' = upper body on the bike (finish line), 'stand' = beside the bike
 *  (results). alt: optional clip variants by situation (e.g. standing on the pegs). voice: rider voice codes. */
export interface CelebrationParams { clip: string; kind: 'bike' | 'stand'; alt?: Record<string, string>; icon?: string; voice?: string[]; }
export interface BundleParams { items: string[]; }
type Params = SuitParams | HelmetParams | BikeParams | ColorParams | CelebrationParams | BundleParams | Record<string, never>;
export interface Item<P = Params> {
  id: string; tab: Tab; group: string; type: ItemType; name: string; tier: string; params: P;
  soon?: boolean; featured?: boolean;
}

export const ITEMS = (CATALOG.items as Item[]).filter((i) => SHOW_COMING_SOON || !i.soon);
const BY_ID = new Map((CATALOG.items as Item[]).map((i) => [i.id, i]));
export const itemById = (id: string): Item | undefined => BY_ID.get(id);
export const priceOf = (it: Item): PriceTier => PRICE[it.tier] ?? PRICE.free;
export const isFree = (it: Item): boolean => { const p = priceOf(it); return p.coins === 0 && p.ads === 0; };

/** The equip slot of an item, or null (bundles, COMING SOON types). */
export function slotOf(it: Item): Slot | null {
  switch (it.type) {
    case 'celebration': return (it.params as CelebrationParams).kind === 'bike' ? 'cel_bike' : 'cel_stand';
    case 'rider': case 'suit': case 'helmet': case 'gloves': case 'boots': case 'bike': case 'rims': case 'trail': return it.type;
    default: return null;
  }
}

export const owns = (save: SaveData, id: string): boolean => save.owned.includes(id);
/** A bundle counts as owned once every part is owned. */
export function ownsItem(save: SaveData, it: Item): boolean {
  if (it.type === 'bundle') return (it.params as BundleParams).items.every((id) => owns(save, id));
  return owns(save, it.id);
}

export const itemsInTab = (tab: Tab): Item[] => ITEMS.filter((i) => i.tab === tab);
/** Sub-groups of a tab in catalog order. */
export const groupsOf = (tab: Tab): string[] => [...new Set(itemsInTab(tab).map((i) => i.group))];
/** Owned, equippable items of a slot type (the garage). */
export const ownedOfType = (save: SaveData, type: ItemType): Item[] => ITEMS.filter((i) => i.type === type && owns(save, i.id));

/** Rewarded-ad unlock: can it be unlocked by ads here? */
export const adRoute = (it: Item, rewarded: boolean): boolean => rewarded && !it.soon && priceOf(it).ads > 0;
/** Ad-only: no cash price. */
export const adOnly = (it: Item): boolean => { const p = priceOf(it); return p.coins === 0 && p.ads > 0; };

export type BuyResult = 'ok' | 'owned' | 'poor' | 'adOnly' | 'soon';

function grantParts(save: SaveData, it: Item): void {
  const ids = it.type === 'bundle' ? (it.params as BundleParams).items : [it.id];
  for (const id of ids) if (!save.owned.includes(id)) save.owned.push(id);
  delete save.adProgress[it.id];
}

/** Buys with cash. Caller saves. */
export function buyWithCoins(save: SaveData, it: Item): BuyResult {
  if (it.soon) return 'soon';
  if (ownsItem(save, it)) return 'owned';
  const p = priceOf(it);
  if (p.coins <= 0) return 'adOnly';
  if (save.wallet < p.coins) return 'poor';
  save.wallet -= p.coins;
  grantParts(save, it);
  return 'ok';
}

/** One completed rewarded view toward an item: progress is saved; unlocks at the tier's ad count. */
export function addAdView(save: SaveData, it: Item): { views: number; need: number; unlocked: boolean } {
  const need = priceOf(it).ads;
  const views = Math.min(need, (save.adProgress[it.id] ?? 0) + 1);
  if (views >= need) { grantParts(save, it); return { views, need, unlocked: true }; }
  save.adProgress[it.id] = views;
  return { views, need, unlocked: false };
}

/** Grants an item for free (first-gold gift, try-a-celebration unlock). */
export function grant(save: SaveData, it: Item): void { grantParts(save, it); }

export function equip(save: SaveData, it: Item): boolean {
  const s = slotOf(it);
  if (!s || !owns(save, it.id)) return false;
  save.equipped[s] = it.id;
  return true;
}
