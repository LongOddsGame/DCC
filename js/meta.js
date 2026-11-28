// Things that last across every hero on this device: the Hall of Fame (every hero you've played, even
// deleted ones), records, unlocks for new heroes, and Daily Run scores. Kept in the browser only.
const KEY = 'longodds.hof';

function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY) || 'null'); if (d && d.heroes) return { flags: {}, seen: [], daily: {}, ...d }; } catch { /* storage blocked */ }
  return { heroes: {}, flags: {}, seen: [], daily: {} };
}
function store(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* storage full or blocked */ } }

let cache = null;
export function meta() { if (!cache) cache = load(); return cache; }
function commit() { store(meta()); }

// One line per hero, updated every time that hero saves. Daily Run heroes are kept apart.
export function recordHero(h) {
  const m = meta();
  const id = (h.daily ? 'd' : 'h') + h.seed;
  const old = m.heroes[id] || {};
  m.heroes[id] = {
    ...old, ...h,
    bestFloor: Math.max(old.bestFloor || 0, h.floor || 0),
    bestOdds: Math.min(old.bestOdds || 1e9, h.odds || 1e9),
    updated: Date.now(),
  };
  commit();
}
export function setFlag(k, v = true) { const m = meta(); if (m.flags[k] === v) return; m.flags[k] = v; commit(); }
export function heroes() { return Object.values(meta().heroes); }

// Totals across every hero, used by the unlocks.
export function totals() {
  const list = heroes();
  const sum = (k) => list.reduce((a, h) => a + (h[k] || 0), 0);
  return {
    kills: sum('kills'), boxes: sum('boxes'), quests: sum('quests'),
    bossKills: sum('bossKills'), cleared: Math.max(0, ...list.map((h) => h.cleared || 0)),
    flags: meta().flags,
  };
}

// Unlocks: do something once with any hero, and every new hero after that can start with it.
// The hero picks one of these "backers" when they are made.
export const BACKERS = [
  { id: 'none', name: 'No backer', desc: 'Start with the usual kit.', how: '', test: () => true },
  { id: 'kit', name: 'Starter Kit', desc: 'Start with 2 extra Healing Potions.', how: 'Beat 50 mobs (all heroes together).', test: (t) => t.kills >= 50 },
  { id: 'scout', name: 'Scout Pack', desc: 'Start with a Boss Compass Potion and a Mob Radar.', how: 'Open 25 loot boxes (all heroes together).', test: (t) => t.boxes >= 25 },
  { id: 'veteran', name: 'Seasoned', desc: 'Start at level 2.', how: 'Beat any boss.', test: (t) => t.bossKills >= 1 },
  { id: 'friend', name: "Doc's Friend", desc: 'Doc already likes you when you meet her.', how: 'Finish 10 quests (all heroes together).', test: (t) => t.quests >= 10 },
  { id: 'trustfund', name: 'Trust Fund', desc: 'Start with 150 extra tokens.', how: 'Clear Floor 2 with any hero.', test: (t) => t.cleared >= 2 },
  { id: 'highroller', name: 'High Roller', desc: 'Start with a gold loot box.', how: 'Win a Patron Bet (clear a floor with a bet on).', test: (t) => !!t.flags.betWin },
  { id: 'encore', name: 'Encore Star', desc: 'Earn 10% more XP from every fight.', how: 'Beat an Encore boss.', test: (t) => !!t.flags.encoreWin },
  { id: 'regular', name: 'Daily Regular', desc: 'Start with 3 bombs and a Big Mana Potion.', how: 'Score 500 points in a Daily Run.', test: (t) => !!t.flags.daily500 },
];
// Not a backer, always on once earned: more classes to pick from.
export const PICKY = { name: 'Bigger Class List', desc: 'New heroes pick from 12 classes instead of 8.', how: 'Clear Floor 1 with any hero.', test: (t) => t.cleared >= 1 };

export function unlocked() {
  const t = totals();
  return BACKERS.filter((b) => b.test(t)).map((b) => b.id).concat(PICKY.test(t) ? ['picky'] : []);
}
// Unlocks earned since the last check (so the game can announce them once).
export function newUnlocks() {
  const m = meta();
  const now = unlocked().filter((id) => id !== 'none');
  const fresh = now.filter((id) => !m.seen.includes(id));
  if (fresh.length) { m.seen.push(...fresh); commit(); }
  return fresh;
}

// ----- Daily Run -----
// Everyone gets the same floor and hero on the same day, with one life.
export function todayKey(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
export function dailySeed(day = todayKey()) {
  let h = 2166136261;
  for (const ch of 'longodds-daily-' + day) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
export function dailyBest(day = todayKey()) { return meta().daily[day] || null; }
export function recordDaily(day, entry) {
  const m = meta();
  const old = m.daily[day];
  if (!old || entry.score > old.score) m.daily[day] = { ...entry, tries: ((old && old.tries) || 0) + 1 };
  else old.tries = (old.tries || 0) + 1;
  // Keep the last 30 days.
  const days = Object.keys(m.daily).sort();
  while (days.length > 30) delete m.daily[days.shift()];
  commit();
}
export function dailyHistory() { return Object.entries(meta().daily).sort((a, b) => (a[0] < b[0] ? 1 : -1)); }
