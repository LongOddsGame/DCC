// BOOKIE's Wheel: every race and class card you are offered comes with a random "twist".
// A twist is a bonus (and sometimes a catch) rolled for that card, so the same Orc or Hex-slinger
// plays a little differently each run. Twists are picked to fit the card: a bonus boosts what the
// race or class is already good at, and a catch hits something it does not lean on.
import { R } from './rng.js?v=__BUILD_VERSION__';

// How rare each tier is (weights add to 100) and what it gives.
// odds is added to the card's odds (each point is +20 on BOOKIE's starting odds board).
export const TIERS = {
  plain: { name: 'Plain', color: '#c9c3da', weight: 44, odds: 0, blurb: 'No twist. What you see is what you get.' },
  lucky: { name: 'Lucky', color: '#6bbf59', weight: 30, odds: -1, blurb: 'A small free bonus.' },
  wild: { name: 'Wild', color: '#ff8a3a', weight: 19, odds: 4, blurb: 'A big bonus with a catch.' },
  jackpot: { name: 'Jackpot', color: '#f5c542', weight: 7, odds: -3, blurb: 'A big bonus and a small one. No catch.' },
};
export const TIER_ORDER = ['jackpot', 'wild', 'lucky', 'plain'];

// Bonus names per stat: [small name, small amount, big name, big amount].
const BOON = {
  maxHp: ['Thick Neck', 6, 'Built Like a Fridge', 14],
  maxMp: ['Bright Idea', 4, 'Mana Battery', 10],
  atk: ['Heavy Hands', 1, 'Knuckle Dragger', 3],
  def: ['Callused', 1, 'Hide Like Leather', 3],
  mag: ['Spark', 1, 'Arcane Blood', 3],
  spd: ['Light Step', 1, 'Greased Lightning', 3],
  luck: ['Four-Leaf', 2, 'Born Lucky', 5],
  cha: ['Nice Smile', 2, 'Star Power', 5],
};
// Catches (only on Wild cards).
const BANE = {
  maxHp: ['Glass Bones', -6],
  maxMp: ['Foggy Head', -5],
  atk: ['Noodle Arms', -2],
  def: ['Paper Skin', -2],
  mag: ['Spell Blind', -2],
  spd: ['Heavy Feet', -2],
  luck: ['Black Cat', -3],
  cha: ['Off-Putting', -3],
};
const STATS = Object.keys(BOON);

// What a card is good at: its biggest bonuses (spell users always count magic and MP).
function focusOf(card) {
  const m = card.mods || {};
  const f = Object.entries(m).filter(([k, v]) => v > 0 && BOON[k]).sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 2);
  if (card.magic) for (const k of ['mag', 'maxMp']) if (!f.includes(k)) f.push(k);
  return f.length ? f : ['maxHp', 'atk'];
}
// What a card does not rely on, so a catch there hurts but makes sense.
function dumpOf(card) {
  const m = card.mods || {};
  const focus = focusOf(card);
  let d = STATS.filter((k) => !focus.includes(k) && !(m[k] > 0));
  // Fragile cards never get a health catch on top.
  if ((m.maxHp || 0) < 0) d = d.filter((k) => k !== 'maxHp');
  // Fighters keep their punch, spell users keep their magic.
  if (card.magic || focus.includes('mag') || focus.includes('maxMp')) d = d.filter((k) => k !== 'mag' && k !== 'maxMp');
  return d.length ? d : ['cha'];
}
function rollTier(minTier) {
  if (minTier === 'wild') return R.chance(0.6) ? 'wild' : 'jackpot';
  let roll = R.next() * 100;
  for (const t of ['plain', 'lucky', 'wild', 'jackpot']) { roll -= TIERS[t].weight; if (roll <= 0) return t; }
  return 'plain';
}
const part = (s, name, n) => ({ s, name, n });

// Rolls a twist for one race or class card. minTier 'wild' is used for the mystery card.
export function rollTwist(card, minTier) {
  const tier = rollTier(minTier);
  const focus = focusOf(card);
  const parts = [];
  // 1 in 4 bonuses go to a fresh stat instead, so cards can surprise you.
  const boonStat = () => (R.chance(0.25) ? R.pick(STATS) : R.pick(focus));
  if (tier === 'lucky') { const s = boonStat(); parts.push(part(s, BOON[s][0], BOON[s][1])); }
  if (tier === 'wild' || tier === 'jackpot') { const s = boonStat(); parts.push(part(s, BOON[s][2], BOON[s][3])); }
  if (tier === 'jackpot') {
    const s = R.pick(STATS.filter((k) => k !== parts[0].s));
    parts.push(part(s, BOON[s][0], BOON[s][1]));
  }
  if (tier === 'wild') {
    const opts = dumpOf(card).filter((k) => k !== parts[0].s);
    const s = R.pick(opts.length ? opts : STATS.filter((k) => k !== parts[0].s && k !== 'maxHp'));
    parts.push(part(s, BANE[s][0], BANE[s][1]));
  }
  return { tier, parts };
}

// Stat changes from a twist, in the same shape as race and class mods.
export function twistMods(t) {
  const m = {};
  if (t && t.parts) for (const p of t.parts) if (BOON[p.s]) m[p.s] = (m[p.s] || 0) + p.n;
  return m;
}
export function twistOdds(t) { return (t && TIERS[t.tier] && TIERS[t.tier].odds) || 0; }
export function twistName(t) { return t && t.parts && t.parts.length ? t.parts.map((p) => p.name).join(' + ') : ''; }

// Deals a hand of cards from a list, avoiding the ones you saw last time.
// keep: an id already picked that stays in the hand. Returns [{ id, twist, mystery? }].
export function dealHand(list, n, lastKey, keep) {
  let last = [];
  try { last = JSON.parse(localStorage.getItem(lastKey) || '[]'); } catch { /* storage blocked */ }
  const pool = list.filter((c) => c.id !== (keep && keep.id));
  const order = [...R.shuffle(pool.filter((c) => !last.includes(c.id))), ...R.shuffle(pool.filter((c) => last.includes(c.id)))];
  const hand = order.slice(0, keep ? n - 1 : n).map((c) => ({ id: c.id, twist: rollTwist(c) }));
  if (keep) hand.unshift(keep);
  // The mystery card: a face-down card from the rest of the list with a guaranteed Wild or Jackpot twist.
  const rest = list.filter((c) => !hand.some((h) => h.id === c.id));
  const m = R.pick(rest.length ? rest : list);
  hand.push({ id: m.id, twist: rollTwist(m, 'wild'), mystery: true });
  try { localStorage.setItem(lastKey, JSON.stringify(hand.map((h) => h.id))); } catch { /* storage blocked */ }
  return hand;
}
