// Long Odds prototype. Game state, map, battles, bag, safe room and screens.
import { R, makeRng, newSeed } from './rng.js?v=__BUILD_VERSION__';
import { BASE_STATS, JOBS, PERKS, RACES, CLASSES, ITEMS, LOOT, BOX_TOKENS, RARITY, RARITY_ORDER, SIDE_EFFECTS, MOBS, BOSSES, ATTACKS, MOVES, TRAITS, ACHIEVEMENTS, BOOKIE, GEAR_SLOTS, GEAR_TYPES, SLOT_NAMES, STAT_NAMES, RARITY_PRICE, SHOP_TIERS, FLOORS, LAST_FLOOR, CLASS_SWAP_FLOORS, MINIONS, floorDef, floorSize, baseId, RECIPES, SCHOOL_NAMES, ENCHANTS, KITS, kitFxText } from './data.js?v=__BUILD_VERSION__';
import { generateFloor, tutorialFloor, roomAt, makeGroup, isEasyStart, FIRST_SECTION_COLS, walkable, tileAt, stageAt, T, key } from './dungeon.js?v=__BUILD_VERSION__';
import { sprite, tileArt, tileVariant, heroSprite, flipped, docSprite, npcSprite, boxSprite, mobSprite, itemIcon, slotIcon } from './sprites.js?v=__BUILD_VERSION__';
import { randomHeroName } from './names.js?v=__BUILD_VERSION__';
import { QUESTS, QUEST_BY_ID, QUEST_NPCS, QUEST_ACHIEVEMENTS } from './quests.js?v=__BUILD_VERSION__';
import { SLOT_COUNT, readSlot, writeSlot, deleteSlot, listSlots, exportCode, importCode } from './save.js?v=__BUILD_VERSION__';
import { VERSION, checkForUpdate, installUpdate } from './version.js?v=__BUILD_VERSION__';
import { SUGGEST_KEY, COUNTER_CODE } from './config.js?v=__BUILD_VERSION__';
import { TIERS, rollTwist, twistMods, twistOdds, twistName, dealHand } from './fate.js?v=__BUILD_VERSION__';
import { meta, recordHero, setFlag, heroes as hofHeroes, totals as hofTotals, BACKERS, PICKY, unlocked, newUnlocks, todayKey, dailySeed, dailyBest, recordDaily, dailyHistory } from './meta.js?v=__BUILD_VERSION__';
import { trackPlay, flushStats, statsOn, setStatsOn, playerName, setPlayerName } from './stats.js?v=__BUILD_VERSION__';

Object.assign(ACHIEVEMENTS, QUEST_ACHIEVEMENTS);
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const PX = 4; // screen pixels per game pixel (64x64 hero art needs 4)
ctx.imageSmoothingEnabled = false;
// The game view is 240 game pixels wide. On the map it grows taller to fill the screen (VH rows); battles keep 240x160.
let VH = 160;
const overlay = $('overlay');
const controls = $('controls');
const textbox = $('textbox');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const byId = (list, id) => list.find((x) => x.id === id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- State ----------
let G = null;        // the saved game state
let FL = null;       // the current floor (rebuilt from the seed)
let mobsLive = [];   // mob groups on the map right now
let mode = 'title';  // title | map | battle
let B = null;        // the current battle
let prompt = null;   // choices shown in place of the controls
let logLines = [];
let heroDraw = { x: 0, y: 0 };
let moveHeld = null;
let lastStep = 0;
// Grid walking: each step slides at an even speed from one tile to the next, and the
// next step starts the moment the last one ends, so holding a direction never stutters.
let walk = null;      // { fx, fy, tx, ty, t0, dur }
let face = 'down';
let keysDown = [];    // held arrow keys, newest last
function stepDur() { return Math.round((hasPerk('quickfeet') ? 135 : 165) * (sneaking ? 1.6 : 1)); }
// Sneak mode (owner, 2026-11-29: more chances to sneak past mobs). Slower steps, mobs need you much closer to notice.
let sneaking = false;
function walking(now = performance.now()) { return walk && now < walk.t0 + walk.dur; }
let SEEN = null;     // fog of war: 1 = tile discovered
let objIndex = new Map();
let FX = { proj: null, pops: [], bursts: [], heroFlash: 0 };
const icon = (id) => itemIcon(id, ITEMS[id].type, ITEMS[id].rarity, ITEMS[id].tint);
const isGear = (id) => !!ITEMS[id] && GEAR_TYPES.includes(ITEMS[id].type);
// The floor you are on sets the danger, prices and rewards (see FLOORS in data.js).
function fd() { return floorDef(G && G.floor); }
function fsize() { return floorSize(G ? G.floor : 1); }
// New gear found on Floor 2 and below is floor tagged ("w_pipe@2"), with bigger stats.
function tierId(id) { return G && G.floor >= 2 && isGear(id) && !ITEMS[id].tier ? `${baseId(id)}@${G.floor}` : id; }
const slotType = (sl) => (sl === 'ring1' || sl === 'ring2' ? 'ring' : sl);

function race() { return byId(RACES, G.race); }
function cls() { return byId(CLASSES, G.cls); }
function job() { return byId(JOBS, G.job) || JOBS[0]; }
// Charisma: 5 is average. Each point above it makes the crowd, shops and people warmer.
function chaBonus() { return Math.max(-5, Math.min(15, stats().cha - 5)); }
function chaMult() { return 1 + chaBonus() * 0.03; }
// Some classes can't learn whole schools of spells.
function canLearn(scrollId) { const mv = MOVES[ITEMS[scrollId].teaches]; if (mv && mv.cls) return mv.cls === G.cls; return !mv || !(cls().cannot || []).includes(mv.school); }
// Class kits (owner, 2026-11-29): 5 items per class. kit() lists your class's item ids, kitPick() rolls one for loot.
function kit(c = G && G.cls) { return KITS[c] || []; }
const KIT_RANK = { rusty: 1, silver: 2, gold: 3, patron: 4 };
function kitPick(maxRarity, rng = R) {
  const top = KIT_RANK[maxRarity] || 1;
  const pool = kit().filter((id) => KIT_RANK[ITEMS[id].rarity] <= top && !(ITEMS[id].type === 'scroll' && (knownScroll(id) || count(id) > 0)));
  if (!pool.length) return null;
  // Items at the box's own rarity show up a bit more often than cheaper ones.
  const w = pool.map((id) => (KIT_RANK[ITEMS[id].rarity] === top ? 2 : 1));
  let roll = rng.next() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) { roll -= w[i]; if (roll <= 0) return pool[i]; }
  return pool[0];
}
// A race power. New races borrow an older race's power with "like" (see RACES in data.js).
function isR(id) { if (!G) return false; const r = race(); return G.race === id || (!!r && r.like === id); }
function rMsg(def) { const r = race(); return (r && r.pmsg) || def; }
function hasPerk(id) { return !!G && (G.perks || []).includes(id); }
const LEGACY_PERK = { nurse: 'medic', mechanic: 'tinkerer', cook: 'chef', driver: 'quickfeet', bartender: 'charmer', unemployed: 'pity' };

function stats() {
  const s = { ...BASE_STATS };
  const tw = G.twists || {};
  for (const m of [race().mods, cls().mods, twistMods(tw.race), twistMods(tw.cls), ...(G.perks || []).map((p) => PERKS[p].mods || {})]) for (const k in m) s[k] += m[k];
  const l = G.lvl - 1;
  s.maxHp += l * 6; s.maxMp += l * 3; s.atk += l; s.def += Math.floor(l / 2); s.mag += l;
  for (const slot of GEAR_SLOTS) {
    // gearStats includes upgrade table bonuses (+1 to +5).
    const gs = gearStats(G.equip[slot]);
    for (const k in gs) s[k] += gs[k];
  }
  // Penny's Gym: stats bought with tokens.
  for (const k in (G.train || {})) s[k] += G.train[k] * TRAIN[k].gain;
  s.maxHp = Math.max(10, s.maxHp);
  return s;
}

// ---------- Text box ----------
function say(html, cls2 = '') {
  logLines.push({ html, cls: cls2 });
  if (logLines.length > 30) logLines.shift();
  renderLog();
}
function bookie(line) { say('<span class="who">BOOKIE:</span> ' + esc(line)); }
function docSay(line) { say('<span class="doc">Doc:</span> ' + esc(line)); }
function renderLog() {
  const recent = logLines.slice(-3);
  textbox.innerHTML = recent.map((l, i) => `<p class="${l.cls} ${i < recent.length - 2 ? 'old' : ''}">${l.html}</p>`).join('');
  textbox.scrollTop = textbox.scrollHeight;
  // On the full-screen map, messages fade away after 6 seconds so they don't cover the dungeon.
  textbox.classList.remove('faded');
  clearTimeout(renderLog.t);
  renderLog.t = setTimeout(() => textbox.classList.add('faded'), 6000);
}
function clearLog() { logLines = []; renderLog(); }

// ---------- Inventory ----------
function addItem(id, n = 1, quiet = false) {
  if (!ITEMS[id] || n <= 0) return;
  G.inv[id] = (G.inv[id] || 0) + n;
  G.order = G.order.filter((x) => x !== id);
  G.order.push(id);
  if (!quiet) say(`Got <span class="loot">${esc(ITEMS[id].name)}${n > 1 ? ' x' + n : ''}</span>`);
}
// Items that came out of a box bought in Penny's shop are "shop-bound": they can be used, crafted with,
// upgraded or broken down, but never sold. This stops the buy box, open, sell, repeat money loop.
// G.bound[id] counts how many of your copies are bound. Using items spends bound copies first.
function boundCount(id) { return Math.min(count(id), (G.bound && G.bound[id]) || 0); }
function addBound(id, n) { G.bound = G.bound || {}; G.bound[id] = boundCount(id) + n; }
function sellableCount(id) { return ITEMS[id].nosell ? 0 : Math.max(0, Math.min(junkCount(id), count(id) - boundCount(id))); }
function removeItem(id, n = 1, sale = false) {
  if (!sale && G.bound && G.bound[id]) G.bound[id] = Math.max(0, G.bound[id] - n);
  G.inv[id] = (G.inv[id] || 0) - n;
  if (G.bound && G.bound[id] > Math.max(0, G.inv[id])) G.bound[id] = Math.max(0, G.inv[id]);
  if (G.inv[id] <= 0) { delete G.inv[id]; G.order = G.order.filter((x) => x !== id); }
  // You cannot wear more copies than you own.
  for (const sl of GEAR_SLOTS.slice().reverse()) if (G.equip[sl] === id && equippedCount(id) > count(id)) G.equip[sl] = null;
}
function count(id) { return G.inv[id] || 0; }

function rollLoot(boxId) {
  const table = LOOT[boxId];
  const picks = boxId === 'box_rusty' ? 2 : 3;
  const got = [];
  for (let i = 0; i < picks; i++) {
    const total = table.reduce((a, r) => a + r[1], 0);
    let roll = R.next() * total;
    for (const [id, w, mn, mx] of table) {
      roll -= w;
      if (roll <= 0) { got.push([id, R.int(mn, mx)]); break; }
    }
  }
  const tier = { box_gold: 'gold', box_patron: 'patron' }[boxId];
  if (tier && !got.some(([id]) => isGear(id) && ITEMS[id].rarity === tier)) {
    const gear = table.filter(([id]) => isGear(id) && ITEMS[id].rarity === tier);
    if (gear.length) got[0] = [R.pick(gear)[0], 1];
  }
  // Class kit items: a box has a chance to hold one of your class's own items, up to the box's rarity.
  const kc = { box_rusty: 0.3, box_silver: 0.4, box_gold: 0.55, box_patron: 0.8 }[boxId];
  if (G && kc && R.chance(kc)) { const k = kitPick({ box_rusty: 'rusty', box_silver: 'silver', box_gold: 'gold', box_patron: 'patron' }[boxId]); if (k) got.push([k, 1]); }
  const [a, b] = BOX_TOKENS[boxId];
  return { items: got.map(([id, n]) => [tierId(id), n]), tokens: Math.round(R.int(a, b) * fsize()) };
}

// ---------- Hype, odds, achievements, people ----------
function addHype(n) {
  if (n <= 0) return;
  let mult = 1;
  if (isR('human')) mult *= 1.5;
  if (cls().hypeUp) mult *= 1.5;
  mult *= chaMult();
  if (hasPerk('ham')) mult *= 1.25;
  if (FL && FL.rule.id === 'hypefest') mult *= 2;
  G.hype += n * mult;
  // Crowd gifts need more hype on deeper floors (5 on Floor 1, 10 on Floor 2, 15 on Floor 3...).
  const need = hypeNeed();
  while (G.hype >= need) {
    G.hype -= need;
    shiftOdds(0.995);
    bookie(R.pick(BOOKIE.hype));
    addItem(hypeGiftBox());
  }
  updateHud();
}
// Crowd gifts grow with you, so the best gear still feels special later on.
function hypeNeed() { return 5 * Math.max(1, (G && G.floor) || 1); }
// They go by floor, not level: hype gear made level 10+ players drown in Patron boxes (302 boxes on Floor 2).
function hypeGiftBox() {
  const f = G.floor || 1;
  if (f >= 7) return R.chance(0.3) ? 'box_patron' : 'box_gold';
  if (f >= 4) return 'box_gold';
  if (f === 3) return R.chance(0.25) ? 'box_gold' : 'box_silver';
  if (f === 2) return 'box_silver';
  return G.lvl >= 3 ? 'box_silver' : 'box_rusty';
}
function oddsText() { return Math.max(1, Math.round(G.odds)) + ' to 1'; }
// BOOKIE's odds start around 1000 to 1 (owner) and shrink slowly, so they stay long for the whole run.
// Each floor has a floor the odds can't drop under (500 on Floor 1, 250 on Floor 2, 125 on Floor 3...).
function oddsStart(raceOdds, clsOdds) { return 600 + (raceOdds + clsOdds) * 20; }
function minOdds() { return Math.max(2, Math.round(1000 * Math.pow(0.5, Math.max(1, G.floor || 1)))); }
function shiftOdds(m) { G.odds = Math.min(5000, Math.max(minOdds(), G.odds * m)); }

function achieve(id) {
  if (G.ach[id] || !ACHIEVEMENTS[id]) return;
  G.ach[id] = true;
  const a = ACHIEVEMENTS[id];
  say(`<span class="good">Achievement: ${esc(a.name)}!</span> ${esc(a.text)}`);
  addItem(a.reward);
}

// Doc Vance's values decide how each kind of action changes how she feels about you.
const DOC_VALUES = {
  cruel: { trust: -5, fear: 4 },
  generous: { trust: 10, owed: 1 },
  greedy: { trust: -6 },
  brave: { respect: 6 },
  creepy: { fear: 2 },
};
const TAG_RUMORS = {
  cruel: 'Word is you finished off something that was begging. People talk, you know.',
  generous: 'Jules is walking again because of you. I won\'t forget that.',
  greedy: 'You let Jules bleed to keep a potion. I remember faces.',
  brave: 'They say you went toe to toe with something nasty and won.',
  creepy: 'Someone said they saw you... eating something. Please tell me that\'s not true.',
};
function tag(t) {
  const d = G.doc;
  const v = DOC_VALUES[t];
  if (!v) return;
  for (const k in v) d[k] += k === 'trust' && v[k] > 0 ? Math.round(v[k] * chaMult()) : v[k];
  d.memory.push(t);
  d.heardLast = false;
  if (d.memory.length > 6) d.memory.shift();
}
function docMood() {
  const d = G.doc;
  if (d.trust >= 15) return 'friend';
  if (d.trust >= 5) return 'warm';
  if (d.trust > -5) return 'neutral';
  return d.fear >= 10 ? 'scared' : 'hostile';
}

// ---------- New game, loading, saving ----------
function newGame(slot, name, jobId, raceId, clsId, tutorial = false, perks = [], sex = 'm', backer = 'none', opts = {}) {
  const seed = opts.seed != null ? opts.seed : newSeed();
  G = {
    v: 3, lay: 2, kitV: 1, slot, name, sex, job: jobId, perks: perks.slice(), race: raceId, cls: clsId, seed, floor: tutorial ? 0 : 1,
    lvl: 1, xp: 0, hp: 0, mp: 0, tokens: 5,
    inv: {}, order: [], favs: {}, equip: emptyEquip(),
    pos: null, moves: [], radar: 0, respawnT: 0, spawnCount: 0, tutSeen: {}, seen: '', shopBought: {},
    odds: oddsStart(byId(RACES, raceId).odds + twistOdds(opts.twists && opts.twists.race), byId(CLASSES, clsId).odds + twistOdds(opts.twists && opts.twists.cls)), hype: 0, oddsV: 2,
    opened: [], killed: [], bossesDead: [], cleared: false,
    doc: { trust: 0, fear: 0, respect: 0, owed: 0, met: false, eventDone: false, gift: false, memory: [] },
    q: { a: {}, d: [], ann: {} },
    sideFx: {}, ach: {}, boxesOpened: 0, deaths: 0, kills: 0, spared: 0, steps: 0, playTime: 0, buff: null,
  };
  // Twists rolled on the race and class cards you picked (see fate.js). Old saves have none.
  if (opts.twists) G.twists = { race: opts.twists.race || null, cls: opts.twists.cls || null };
  if (hasPerk('charmer')) G.doc.trust += 10;
  if (hasPerk('stash')) { addItem('box_rusty', 2, true); G.tokens += 20; }
  if (hasPerk('piggy')) G.tokens += 60;
  if (raceId === 'goblin') G.doc.trust -= 5;
  if (raceId === 'ghoul') G.doc.fear += 10;
  G.upgV = 2;
  const s = stats();
  G.hp = s.maxHp; G.mp = s.maxMp;
  addItem('potion_heal', 2, true);
  addItem('food_pretzel', 1, true);
  if (hasPerk('medkit')) addItem('potion_heal', 3, true);
  if (hasPerk('snacks')) addItem('food_pretzel', 4, true);
  addItem('potion_invis', 1, true); // one Invisibility Potion to try sneaking with (owner ask)
  addItem('potion_safe', 1, true); // the tutorial is gone, so new heroes get a way to find the first safe room
  addItem('w_pipe', 1, true);
  G.equip.weapon = 'w_pipe';
  if (clsId === 'scrapper') addItem('bomb', 3, true);
  if (kit()[0]) addItem(kit()[0], 1, true); // every class starts with its own starter kit item
  if (byId(CLASSES, clsId).magic) addItem('potion_mana', 2, true);
  applyBacker(backer);
  if (opts.daily) G.daily = opts.daily;
  buildFloor();
  G.pos = { ...FL.start };
  if (!G.daily && G.floor === 1) firstMinute();
  save();
  enterMap(true);
}

// Playtest round 3, build 1 (a better first minute): new heroes wake up in the first safe room next to Marv
// with Mop Duty already taken, and one lone easy mob waits in the room you start next to.
function firstMinute() {
  const r = FL.safeRoom;
  const giver = (FL.questGivers || []).find((q) => q.stage === 0 && !q.board);
  if (r) {
    let best = null, bd = 1e9;
    for (let yy = r.y; yy < r.y + r.h; yy++) for (let xx = r.x; xx < r.x + r.w; xx++) {
      if (tileAt(FL, xx, yy) !== T.SAFE || objectAt(xx, yy)) continue;
      const d = giver ? Math.abs(xx - giver.x) + Math.abs(yy - giver.y) : 0;
      if (d < bd) { bd = d; best = { x: xx, y: yy }; }
    }
    if (best) G.pos = best;
  }
  const q = QUEST_BY_ID.f1q01;
  if (q) acceptQuest(q);
  G.firstMob = firstMobSpot() || { x: FL.start.x, y: FL.start.y };
  addFirstMob();
}
// A few steps outside the safe room door, so the first fight comes within the first minute.
function firstMobSpot() {
  const W = FL.w, dist = new Map([[key(G.pos), 0]]), q = [G.pos];
  let firstOut = -1;
  for (let i = 0; i < q.length; i++) {
    const p = q[i], d = dist.get(key(p));
    const t = tileAt(FL, p.x, p.y);
    if (t === T.FLOOR) {
      if (firstOut < 0) firstOut = d;
      if (d >= firstOut + 3 && stageAt(FL, p.x) === 0 && !objectAt(p.x, p.y) && !mobAt(p.x, p.y)) return { x: p.x, y: p.y };
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = { x: p.x + dx, y: p.y + dy };
      if (n.x < 0 || n.y < 0 || n.x >= W || n.y >= FL.h || dist.has(key(n))) continue;
      const nt = tileAt(FL, n.x, n.y);
      if (nt !== T.FLOOR && nt !== T.SAFE) continue;
      dist.set(key(n), d + 1); q.push(n);
    }
  }
  return null;
}
function addFirstMob() {
  if (G.floor !== 1 || !G.firstMob || G.firstMobDone || mobsLive.some((m) => m.id === 'e0')) return;
  mobsLive.push({ id: 'e0', x: G.firstMob.x, y: G.firstMob.y, depth: 0, elite: false, stun: 0, members: [{ type: 'slime', traits: [], elite: false }] });
}

// A backer is a starting bonus the hero picks from the unlocks (see BACKERS in meta.js).
function applyBacker(id) {
  if (!id || id === 'none' || !unlocked().includes(id)) return;
  G.backer = id;
  if (id === 'kit') addItem('potion_heal', 2, true);
  if (id === 'scout') { addItem('potion_path', 1, true); addItem('potion_radar', 1, true); }
  if (id === 'veteran') { G.lvl = 2; const s = stats(); G.hp = s.maxHp; G.mp = s.maxMp; }
  if (id === 'friend') G.doc.trust += 8;
  if (id === 'trustfund') G.tokens += 150;
  if (id === 'highroller') addItem('box_gold', 1, true);
  if (id === 'regular') { addItem('bomb', 3, true); addItem('potion_mana_big', 1, true); }
}
// The strongest backer you have unlocked (Quick Start uses it).
function bestSponsor() {
  const order = ['veteran', 'kit', 'scout', 'trustfund', 'highroller', 'regular', 'encore', 'friend'];
  const have = unlocked();
  return order.find((id) => have.includes(id)) || 'none';
}
function emptyEquip() { const e = {}; for (const sl of GEAR_SLOTS) e[sl] = null; return e; }

// About 3 in 10 mob groups start the floor asleep (zzz). They don't move and only wake if you walk right
// next to them without sneaking. Picked from the seed so a reload puts the same mobs to sleep.
function napping(id) {
  let h = (G.seed | 0) ^ (G.floor * 2654435761);
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 100) < 30;
}
function buildFloor() {
  FL = G.floor === 0 ? tutorialFloor() : generateFloor(G.seed, G.floor, { extraChest: hasPerk('pity'), lay: G.lay || 1 });
  mobsLive = FL.mobs.filter((m) => !G.killed.includes(m.id)).map((m) => ({ ...m, stun: m.still ? 1e9 : 0, sus: 0, sleep: !m.still && napping(m.id) }));
  SEEN = decodeSeen(G.seen, FL.w * FL.h);
  indexObjects();
  addFirstMob();
}

// Save right after the screen has updated, so the save never holds up the box reveal.
let saveTimer = 0;
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { if (G) save(); }, 250); }
function save() {
  clearTimeout(saveTimer);
  if (SEEN) G.seen = encodeSeen(SEEN);
  if (G.daily) G.dScoreLast = dailyScore();
  writeSlot(G.slot, JSON.parse(JSON.stringify(G)));
  recordHof();
}
// The Hall of Fame keeps a line for every hero, and new unlocks get announced once.
function recordHof() {
  try {
    recordHero({
      seed: G.seed, daily: G.daily || '', name: G.name, sex: G.sex, race: race().name, cls: cls().name, lvl: G.lvl, floor: G.floor,
      kills: G.kills, deaths: G.deaths, boxes: G.boxesOpened, quests: (G.q && G.q.d ? G.q.d.length : 0),
      bossKills: Object.keys(BOSSES).filter((b) => G.ach[b]).length + (G.encoreWins || 0),
      ach: Object.keys(G.ach || {}), cleared: G.cleared ? G.floor : G.floor - 1, odds: Math.round(G.odds), playTime: Math.round(G.playTime), score: G.daily ? dailyScore() : 0,
    });
    for (const id of newUnlocks()) {
      const b = id === 'picky' ? PICKY : BACKERS.find((x) => x.id === id);
      if (b) unlockNotes.push(`<span class="good">NEW UNLOCK for your next heroes: ${esc(b.name)}!</span> ${esc(b.desc)} (See the Hall of Fame.)`);
    }
    if (mode === 'map' || mode === 'battle') flushUnlockNotes();
  } catch (err) { if (window.__loErr) window.__loErr(err); }
}
let unlockNotes = [];
function flushUnlockNotes() { for (const n of unlockNotes) say(n); unlockNotes = []; }
// Heroes saved before the Hall of Fame existed get added the first time the title screen shows them.
function seedHofFromSlots() {
  try {
    listSlots().forEach((sl) => {
      if (!sl || !sl.seed) return;
      const r = byId(RACES, sl.race), c = byId(CLASSES, sl.cls);
      recordHero({ seed: sl.seed, daily: '', name: sl.name, sex: sl.sex, race: r ? r.name : sl.race, cls: c ? c.name : sl.cls, lvl: sl.lvl, floor: sl.floor,
        kills: sl.kills || 0, deaths: sl.deaths || 0, boxes: sl.boxesOpened || 0, quests: sl.q && sl.q.d ? sl.q.d.length : 0,
        bossKills: Object.keys(BOSSES).filter((b) => sl.ach && sl.ach[b]).length + (sl.encoreWins || 0), ach: Object.keys(sl.ach || {}),
        cleared: sl.cleared ? sl.floor : sl.floor - 1, odds: Math.round(sl.odds || 0), playTime: Math.round(sl.playTime || 0), score: 0 });
    });
  } catch { /* the Hall of Fame is optional */ }
}

function loadSlot(i) {
  const data = readSlot(i);
  if (!data) return false;
  G = data;
  G.slot = i;
  // Bring older saves up to date.
  G.equip = { ...emptyEquip(), ...(G.equip || {}) };
  G.moves = G.moves || [];
  G.sex = G.sex || 'm';
  if (!byId(CLASSES, G.cls)) G.cls = 'brawler';
  // Class kits update: heroes from before it get their class's starter item once.
  if (!G.kitV) { G.kitV = 1; if (kit()[0]) addItem(kit()[0], 1, true); }
  if (!byId(RACES, G.race)) G.race = 'human';
  if (!G.perks) G.perks = LEGACY_PERK[G.job] ? [LEGACY_PERK[G.job]] : [];
  G.radar = G.radar || 0;
  G.invis = G.invis || 0;
  G.guide = G.guide || 0; guidePath = null;
  G.safeGuide = G.safeGuide || 0; safePath = null;
  G.respawnT = G.respawnT || 0;
  G.spawnCount = G.spawnCount || 0;
  G.tutSeen = G.tutSeen || {};
  G.shopBought = G.shopBought || {};
  if (!G.bossesDead) G.bossesDead = G.bossDead ? ['b1'] : [];
  // Version 3 floors are built in stages, so older floors start fresh (your hero and items stay).
  const oldWorld = (G.v || 1) < 3;
  if (oldWorld) { G.opened = []; G.killed = []; G.seen = ''; G.bossesDead = []; G.cleared = false; G.v = 3; }
  delete G.timeLeft; delete G.timerWarn; delete G.bossDead;
  // The practice floor is gone (owner: quests teach the game now). Heroes saved there start Floor 1.
  if (G.floor === 0) { G.floor = 1; G.opened = []; G.killed = []; G.seen = ''; G.respawnT = 0; G.pos = null; }
  questState();
  buildFloor();
  if (oldWorld || !G.pos || !walkable(FL, G.pos.x, G.pos.y)) G.pos = { ...FL.start };
  if ((G.upgV || 1) < 2) refundOverCap();
  seedQuestHist();
  // Odds used to start near 20 to 1 and hit 1 to 1 by Floor 2. Move old saves onto the new 1000 to 1 scale.
  if ((G.oddsV || 1) < 2) {
    const start = oddsStart((byId(RACES, G.race) || { odds: 10 }).odds, (byId(CLASSES, G.cls) || { odds: 5 }).odds);
    G.odds = Math.max(minOdds(), Math.round(start * Math.pow(0.65, Math.max(0, (G.floor || 1) - 1 + (G.cleared ? 1 : 0)))));
    G.oddsV = 2;
  }
  return true;
}

// ---------- HUD ----------
function flashHp() {
  const bar = $('hp-fill').parentElement;
  bar.classList.remove('hit'); void bar.offsetWidth; bar.classList.add('hit');
  // Whole screen flashes red when you get hit.
  const h = $('hurt');
  if (h) { h.classList.remove('flash'); void h.offsetWidth; h.classList.add('flash'); }
  lowHpPulse();
}
// Red edge that pulses when HP is low (under 35%), blinking faster the lower it gets.
function lowHpPulse() {
  const h = $('hurt');
  if (!h) return;
  const max = G ? stats().maxHp : 1, pct = G && G.hp > 0 ? G.hp / max : 1;
  const low = !!G && (mode === 'map' || mode === 'battle') && G.hp > 0 && pct < 0.35;
  h.classList.toggle('low', low);
  if (low) h.style.setProperty('--pulse', (0.35 + (pct / 0.35) * 0.95).toFixed(2) + 's');
}
// In a safe room with unopened boxes, an Open Boxes button pops up at the top of the game screen.
function updateBoxPop() {
  const btn = $('boxpop');
  if (!btn) return;
  const n = G && FL && mode === 'map' && overlay.hidden && !FL.tutorial && inSafe() ? boxCount() : 0;
  btn.hidden = !n;
  if (n) btn.textContent = `OPEN ${n} BOX${n > 1 ? 'ES' : ''}`;
}
$('boxpop').addEventListener('click', (e) => { e.stopPropagation(); if (canAct() && inSafe()) { moveHeld = null; openAllBoxes(); updateBoxPop(); } });
['pointerdown', 'touchstart'].forEach((ev) => $('boxpop').addEventListener(ev, (e) => e.stopPropagation(), { passive: true }));
function updateHud() {
  lowHpPulse();
  updateBoxPop();
  if (!G) return;
  const s = stats();
  // First time HP drops below half in a fight, show how to heal (playtest: new players died with potions in the bag).
  if (mode === 'battle' && !G.healTip && G.hp > 0 && G.hp < s.maxHp / 2 && (G.inv.potion_heal || G.inv.potion_big)) {
    G.healTip = true;
    say('<b>Tip:</b> your HP is under half. Tap <b>ITEM</b>, then <b>Health Potion</b> to heal.');
  }
  $('hud-floor').textContent = G.floor === 0 ? 'TUTORIAL' : 'F' + G.floor + ' ' + fd().name.toUpperCase();
  const tEl = $('hud-timer');
  if (G.invis > 0) { tEl.textContent = 'INVISIBLE ' + Math.ceil(G.invis) + 's'; tEl.classList.toggle('warn', G.invis <= 5); }
  else if (G.radar > 0) { tEl.textContent = 'RADAR ' + Math.ceil(G.radar) + 's'; tEl.classList.toggle('warn', G.radar <= 10); }
  else if (G.guide > 0) { tEl.textContent = 'COMPASS ' + Math.ceil(G.guide) + 's'; tEl.classList.toggle('warn', G.guide <= 10); }
  else if (G.safeGuide > 0) { tEl.textContent = 'SAFE ROOM ' + Math.ceil(G.safeGuide) + 's'; tEl.classList.toggle('warn', G.safeGuide <= 10); }
  else { tEl.textContent = FL && !FL.tutorial ? (FL.stages && stageAt(FL, G.pos.x) < FL.stages.length - 1 ? 'STAGE ' + (stageAt(FL, G.pos.x) + 1) + '/' + FL.stages.length : G.encore ? (G.encoreBossDead ? 'ENCORE DONE' : 'ENCORE') : 'BOSS ' + G.bossesDead.length + '/2') : ''; tEl.classList.remove('warn'); }
  $('hud-odds').textContent = Math.max(1, Math.round(G.odds)) + ' TO 1';
  $('hp-fill').style.width = clamp((G.hp / s.maxHp) * 100, 0, 100) + '%';
  $('mp-fill').style.width = clamp((G.mp / s.maxMp) * 100, 0, 100) + '%';
  $('hp-text').textContent = Math.max(0, Math.round(G.hp));
  $('mp-text').textContent = Math.round(G.mp);
  $('hud-lvl').textContent = G.lvl;
  const need = xpNeed(G.lvl);
  $('xp-fill').style.width = clamp((G.xp / need) * 100, 0, 100) + '%';
  $('xp-text').textContent = G.xp + '/' + need;
  const h = Math.max(0, Math.min(5, Math.floor((G.hype / hypeNeed()) * 5)));
  $('hud-hype').textContent = '▮'.repeat(h) + '▯'.repeat(5 - h);
  $('hud-tokens').textContent = G.tokens;
  questCheck();
  updateNextStep();
}

// ---------- NEXT STEP guide bar (playtest: new players had nothing telling them where to go) ----------
// One line under the HUD with an arrow: heal up, go to the safe room, pick up or turn in quests, the current
// quest's goal, then the Gatekeeper, the bosses and the stairs. Tap it for the quest's tip.
const ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
function arrowTo(p) {
  if (!p || !G.pos) return '';
  const dx = p.x - G.pos.x, dy = p.y - G.pos.y;
  if (Math.abs(dx) + Math.abs(dy) <= 1) return '•';
  return ARROWS[(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8];
}
function nearestOf(list) { return list.slice().sort((a, b) => Math.abs(a.x - G.pos.x) + Math.abs(a.y - G.pos.y) - (Math.abs(b.x - G.pos.x) + Math.abs(b.y - G.pos.y)))[0] || null; }
function nearestSafe() {
  const stg = stageAt(FL, G.pos.x);
  const r = nearestOf((FL.safeRooms || []).filter((x) => x.stage <= stg).map((x) => ({ x: x.cx, y: x.cy, r: x })));
  return r;
}
function nextStep() {
  if (!G || !FL || FL.tutorial || !G.pos || !FL.stages) return null;
  const stg = stageAt(FL, G.pos.x), s = stats();
  const here = roomAt(FL, G.pos.x, G.pos.y);
  const givers = (FL.questGivers || []).filter((g) => g.stage <= stg);
  const giverHere = givers.find((g) => roomAt(FL, g.x, g.y) === here);
  const npc = (g) => ((QUEST_NPCS[G.floor] || [])[g.stage] || { name: 'the quest giver' });
  if (G.hp < s.maxHp * 0.35 && !inSafe()) {
    const heal = G.order.find((id) => count(id) > 0 && ITEMS[id].type === 'potion' && (ITEMS[id].heal || ITEMS[id].healPct));
    return { t: heal ? 'Low HP! Open your Bag and drink a Health Potion' : 'Low HP! Get to a safe room and sleep in the bed', p: heal ? null : nearestSafe() };
  }
  const ready = readyQuests();
  if (ready.length) {
    const g = giverHere || nearestOf(givers);
    return { t: `Quest done: ${ready[0].name}. Turn it in with ${g ? npc(g).name : 'a quest giver'}`, p: g };
  }
  const offer = offeredBy(stg);
  if (offer.length && givers.length) {
    const g = giverHere || nearestOf(givers.filter((x) => x.stage === stg)) || nearestOf(givers);
    return { t: `New quests: talk to ${npc(g).name} (gold !) in the safe room`, p: g };
  }
  const act = activeQuests().filter((q) => q.floor === G.floor && !questReady(q)).sort((a, b) => a.ch - b.ch || floorQuests().indexOf(a) - floorQuests().indexOf(b));
  if (act.length && act[0].ch <= stg + 1) {
    const q = act[0];
    const inRoom = ['sleep', 'craft', 'open', 'learn', 'buy', 'sell', 'upgrade', 'enchant', 'salvage'].includes(q.ev) || q.st === 'worn';
    const b = q.st === 'boss' ? FL.bosses.find((x) => x.id === q.boss) : null;
    const mob = q.ev === 'kill' ? nearestOf(mobsLive.filter((m) => !m.still && stageAt(FL, m.x) === stg && (!q.mob || m.members.some((x) => x.type === q.mob)))) : null;
    return { t: `${q.name}: ${q.goal} (${questProg(q)}/${q.n})`, p: b || mob || (inRoom && !inSafe() ? nearestSafe() : null), tip: q.tip };
  }
  const gate = (FL.gates || []).find((g) => g.stage === stg && !G.killed.includes(g.keeper));
  if (gate) return { t: `Beat the Gatekeeper to open Stage ${stg + 2}`, p: { x: gate.x - 1, y: gate.y } };
  if (stg < FL.stages.length - 1) return { t: `The gate is open. On to Stage ${stg + 2}`, p: FL.stages[stg + 1].entry && { x: FL.stages[stg + 1].entry.cx, y: FL.stages[stg + 1].entry.cy } };
  const boss = nearestOf(FL.bosses.filter((b) => !G.bossesDead.includes(b.id)));
  if (boss) return { t: `Beat ${BOSSES[boss.type].name}`, p: boss };
  return { t: 'Both bosses are down. Take the stairs!', p: FL.stairs };
}
let nextTip = '';
function updateNextStep() {
  const el = $('hud-next');
  if (!el) return;
  const n = mode === 'map' ? nextStep() : null;
  el.hidden = !n;
  if (!n) return;
  const a = arrowTo(n.p);
  const html = `<span class="nx-label">NEXT</span>${a ? `<span class="nx-arrow">${a}</span>` : ''}<span class="nx-text">${esc(n.t)}</span>`;
  if (el.innerHTML !== html) el.innerHTML = html;
  nextTip = n.tip || '';
}

// ---------- Screens (overlay) ----------
// keep: a screen name. Redrawing the same screen (a tap on a button, tab or fold) keeps your place in the list
// instead of jumping back to the top. A different screen, or none, starts at the top.
function showOverlay(html, keep = '') {
  if (typeof stickEnd === 'function' && stickId !== null) stickEnd();
  const scroll = keep && !overlay.hidden && overlay.dataset.keep === keep ? overlay.scrollTop : 0;
  overlay.innerHTML = html;
  overlay.hidden = false;
  overlay.dataset.keep = keep;
  $('boxpop').hidden = true;
  overlay.scrollTop = scroll;
}
// A note pinned just above the screen's bottom button, so it shows wherever you are in the list.
function toastHtml(extra) { return extra ? `<div class="shop-toast">${extra}</div>` : ''; }
function hideOverlay() { overlay.hidden = true; overlay.innerHTML = ''; overlay.dataset.keep = ''; if (typeof updateBoxPop === 'function') updateBoxPop(); }

const TRASH = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"></path></svg>';

let titleState = { confirm: -1, updateMsg: '', update: null };
function showTitle() {
  mode = 'title'; lowHpPulse();
  G = null; FL = null; B = null; prompt = null;
  $('hud').hidden = true;
  clearLog();
  controls.innerHTML = '';
  seedHofFromSlots();
  const slots = listSlots();
  const used = slots.filter(Boolean).length;
  const rows = slots.map((s, i) => {
    if (!s) return `<button class="slot-empty" data-act="new" data-i="${i}"><span>${i + 1}. Empty slot</span><span>+ New hero</span></button>`;
    const r = byId(RACES, s.race) || RACES[0], c = byId(CLASSES, s.cls) || CLASSES[0];
    const img = heroSprite(r, c, 'down', 0, s.sex).toDataURL();
    const when = s.savedAt ? new Date(s.savedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    const del = titleState.confirm === i
      ? `<button class="del-confirm" data-act="del" data-i="${i}">Delete?</button>`
      : `<button class="icon-btn" data-act="askdel" data-i="${i}" aria-label="Delete save ${i + 1}">${TRASH}</button>`;
    return `<div class="slot"><img src="${img}" alt="">
      <button class="info" data-act="load" data-i="${i}"><span class="nm">${i + 1}. ${esc(s.name)} (${esc(r.name)} ${esc(c.name)})</span>
      <span class="dt">${s.floor === 0 ? 'Tutorial' : 'Floor ' + s.floor}${s.cleared ? ' cleared' : ''} · Level ${s.lvl} · ${esc(when)}</span>
      <span class="od">Odds ${Math.max(1, Math.round(s.odds))} to 1</span></button>${del}</div>`;
  }).join('');
  const upd = titleState.update
    ? `<button class="btn gold" data-act="install">Install update ${esc(titleState.update)}</button>`
    : `<button class="btn" data-act="update">CHECK FOR UPDATES</button>`;
  const sugBtn = `<button class="btn purple" data-act="suggest">SUGGESTIONS BOX</button>`;
  showOverlay(`
    <div style="padding-top:14px; display:flex; flex-direction:column; gap:10px; align-items:center">
      <img src="${sprite('bookie').toDataURL()}" alt="" style="width:64px;height:64px;image-rendering:pixelated">
      <h1>LONG<br>ODDS</h1>
      <p class="tagline">The world ends soon. Place your bets.</p>
    </div>
    <div class="row-between"><h2>SAVE SLOTS</h2><span class="muted" style="font-size:14px">${used} of ${SLOT_COUNT} used</span></div>
    <div class="stack">${rows}</div>
    <div class="foot">
      ${dailyTitleHtml()}
      <button class="btn gold" data-act="hof">HALL OF FAME</button>
      ${upd}
      <span class="muted" style="font-size:14px; min-height:18px">${esc(titleState.updateMsg)}</span>
      <button class="btn" data-act="transfer">MOVE A SAVE TO ANOTHER DEVICE</button>
      ${sugBtn}
      <button class="btn grey" data-act="settings">SETTINGS</button>
      <span class="muted" style="font-size:13px; text-align:center">${statsOn() ? 'Play stats (hero names, progress and play time) and an anonymous visit count are sent to the developer. You can turn this off in Settings.' : 'Play stats are off.'}</span>
      <span class="version">Build ${esc(VERSION)}</span>
    </div>`);
}

overlay.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const act = b.dataset.act;
  const i = Number(b.dataset.i);
  const h = overlayHandlers[act];
  if (h) h(i, b);
});

const overlayHandlers = {
  new: (i) => { titleState.confirm = -1; countEvent('new-hero'); startCreate(i); },
  load: (i) => {
    titleState.confirm = -1;
    if (!loadSlot(i)) return showTitle();
    countEvent('continue');
    if (G.cleared) return showFloorClear();
    enterMap(false);
  },
  askdel: (i) => { titleState.confirm = i; showTitle(); },
  del: (i) => { deleteSlot(i); titleState.confirm = -1; showTitle(); },
  update: async () => {
    titleState.updateMsg = 'Checking...'; showTitle();
    try {
      const r = await checkForUpdate();
      if (r.hasUpdate) { titleState.update = r.latest; titleState.updateMsg = 'A new version is ready. Your saves are kept.'; }
      else titleState.updateMsg = VERSION === '1.0.0.dev' ? 'This is a test build, so there is nothing to update.' : 'You have the newest version.';
    } catch { titleState.updateMsg = 'Could not check right now. Try again later.'; }
    if (mode === 'title') showTitle();
  },
  install: () => installUpdate(titleState.update),
  transfer: async () => {
    // Codes are made up front so the Copy tap can write to the clipboard right away (iPhone needs that).
    xfer = { code: '', from: -1, msg: '', codes: [] };
    showTransfer();
    for (let i = 0; i < SLOT_COUNT; i++) { try { xfer.codes[i] = await exportCode(i); } catch { xfer.codes[i] = null; } }
  },
  xfercopy: async (i) => {
    let code = xfer.codes && xfer.codes[i];
    if (!code) { try { code = await exportCode(i); } catch { code = null; } }
    if (!code) { xfer.msg = 'Could not make a code on this device.'; return showTransfer(); }
    xfer.code = code; xfer.from = i;
    try { await navigator.clipboard.writeText(code); xfer.msg = 'Code copied! On your other device, open Move a save and paste it under Load on this device.'; }
    catch { xfer.msg = 'Copy the code in the box below and paste it on your other device.'; }
    showTransfer();
  },
  xferload: async () => {
    const box = $('xfer-in'), code = box ? box.value : '';
    const slot = listSlots().findIndex((x) => !x);
    if (slot < 0) { xfer.msg = 'All save slots are full. Delete one first, then load the code.'; return showTransfer(code); }
    try {
      const data = await importCode(code);
      data.slot = slot;
      if (!writeSlot(slot, data)) throw new Error('Could not save on this device. Storage might be full or blocked.');
      xfer = { code: '', from: -1, msg: '', codes: [] };
      titleState.updateMsg = `${data.name} was loaded into slot ${slot + 1}.`;
      showTitle();
    } catch (err) { xfer.msg = (err && err.message) || 'That code did not work.'; showTransfer(code); }
  },
  xferback: () => showTitle(),
};

// Move a save between devices with a copy and paste code (no account or server needed).
let xfer = { code: '', from: -1, msg: '', codes: [] };
function showTransfer(pasted = '') {
  const slots = listSlots();
  const rows = slots.map((s, i) => s ? `<div class="item"><div class="txt"><span class="nm">${i + 1}. ${esc(s.name)}</span><span class="ds">${s.floor === 0 ? 'Tutorial' : 'Floor ' + s.floor} · Level ${s.lvl}</span></div><button class="act" data-act="xfercopy" data-i="${i}">Copy code</button></div>` : '').join('') || '<p class="muted">No saves on this device yet.</p>';
  const free = slots.filter((x) => !x).length;
  showOverlay(`
    <h2>MOVE A SAVE</h2>
    ${xfer.msg ? `<p class="note">${esc(xfer.msg)}</p>` : ''}
    <h3 class="sub">SEND FROM THIS DEVICE</h3>
    <p class="muted" style="font-size:14px; margin:0">Tap Copy code on a hero, then paste the code on your other device. Your hero stays here too.</p>
    <div class="items">${rows}</div>
    ${xfer.code ? `<textarea class="xfer-code" readonly rows="4" onfocus="this.select()">${esc(xfer.code)}</textarea>` : ''}
    <h3 class="sub">LOAD ON THIS DEVICE</h3>
    <p class="muted" style="font-size:14px; margin:0">Paste a code from your other device. It goes into the first empty slot (${free} free).</p>
    <textarea id="xfer-in" class="xfer-code" rows="4" placeholder="Paste a code here" autocomplete="off" autocapitalize="off" spellcheck="false">${esc(pasted)}</textarea>
    <button class="btn gold" data-act="xferload">LOAD CODE</button>
    <button class="btn grey" data-act="xferback" style="position:sticky; bottom:0">BACK</button>`);
}

// ---------- Character creation ----------
let cr = null;
const CREATE_STEPS = ['who', 'job', 'intro', 'race', 'class', 'confirm'];
// Every new save rolls 8 old jobs (each with 4 random enhancements) and 8 classes (from 39) to pick from.
function rollJobOffers() {
  const all = Object.keys(PERKS);
  return R.shuffle(JOBS).slice(0, 8).map((j) => {
    const own = R.shuffle(j.perks).slice(0, 2);
    const extra = R.shuffle(all.filter((p) => !own.includes(p))).slice(0, 2);
    return { job: j.id, perks: R.shuffle([...own, ...extra]) };
  });
}
// BOOKIE's Wheel: each new hero is dealt a hand of races and a hand of classes, each card with a random
// twist (see fate.js), plus one face-down mystery card. Cards seen last time are dealt last.
const RACE_HAND = 5, SPINS = 2;
function classHandSize() { return unlocked().includes('picky') ? 12 : 8; }
function dealRaces(keep) { return dealHand(RACES, RACE_HAND, 'lo_lastRaces', keep); }
function dealClasses(keep) { return dealHand(CLASSES, classHandSize(), 'lo_lastClasses', keep); }
function startCreate(slot) {
  const raceHand = dealRaces(), clsHand = dealClasses();
  cr = { slot, step: 'who', name: '', sex: 'm', offers: rollJobOffers(), job: null, perks: [], raceHand, clsHand, race: raceHand[0].id, cls: clsHand[0].id, spins: SPINS, sponsor: bestSponsor() };
  renderCreate();
}
function handCard(kind) { return (kind === 'race' ? cr.raceHand : cr.clsHand).find((h) => h.id === (kind === 'race' ? cr.race : cr.cls)); }
function crTwists() { const r = handCard('race'), c = handCard('cls'); return { race: r ? r.twist : null, cls: c ? c.twist : null }; }
// One line for a twist: "Knuckle Dragger +3 ATK, Paper Skin -2 DEF".
function twistText(t) { return t && t.parts && t.parts.length ? t.parts.map((p) => `${p.name} ${p.n > 0 ? '+' : ''}${p.n} ${STAT_NAMES[p.s]}`).join(', ') : TIERS.plain.blurb; }
function tierTag(t) { const T = TIERS[(t && t.tier) || 'plain']; return `<span class="tier" style="color:${T.color}">${T.name.toUpperCase()}</span>`; }
function twistLineHtml(label, t) {
  if (!t || t.tier === 'plain') return '';
  return `<p style="font-size:14px"><b style="color:${TIERS[t.tier].color}">${esc(label)} twist (${TIERS[t.tier].name}):</b> ${esc(twistText(t))}</p>`;
}
// Tapping a card picks it. Tapping the mystery card flips it over first.
function pickCard(kind, id) {
  const hand = kind === 'race' ? cr.raceHand : cr.clsHand;
  const h = hand.find((x) => x.id === id);
  if (!h) return;
  if (h.mystery === true) {
    h.mystery = 'open';
    countEvent('mystery-' + h.twist.tier);
  }
  if (kind === 'race') cr.race = id; else cr.cls = id;
  renderCreate();
}
// A hand of cards for the race or class step.
function handHtml(kind) {
  const hand = kind === 'race' ? cr.raceHand : cr.clsHand;
  const picked = kind === 'race' ? cr.race : cr.cls;
  const sch = (x) => x.cannot && x.cannot.length ? `No ${x.cannot.map((k) => SCHOOL_NAMES[k]).join(', ')}` : 'Any spell';
  return `<div class="cards">${hand.map((h) => {
    if (h.mystery === true) {
      return `<button class="card mystery" data-act="${kind}" data-id="${h.id}"><span class="nm">❓ MYSTERY CARD</span><span class="ds">Face down. Always a Wild or Jackpot twist. Tap to flip it.</span></button>`;
    }
    const x = byId(kind === 'race' ? RACES : CLASSES, h.id), t = h.twist, sel = picked === h.id;
    const sub = kind === 'race' ? `Odds +${(x.odds + twistOdds(t)) * 20}` : `${esc(x.skill.name)} · ${esc(sch(x))}`;
    return `<button class="card tw-${t.tier} ${sel ? 'sel' : ''}" data-act="${kind}" data-id="${h.id}"><span class="nm">${sel ? '✓ ' : ''}${esc(x.name)} ${tierTag(t)}</span><span class="ds">${sub}</span>${t.tier !== 'plain' ? `<span class="ds tw">${esc(twistText(t))}</span>` : ''}</button>`;
  }).join('')}</div>`;
}
function wheelHtml() {
  const odds = ['plain', 'lucky', 'wild', 'jackpot'].map((k) => `<span style="color:${TIERS[k].color}">${TIERS[k].name} ${TIERS[k].weight}%</span>`).join(' · ');
  return `<p class="muted" style="font-size:13px; margin:0">Every card rolls a twist: ${odds}. Lucky = small bonus. Wild = big bonus with a catch. Jackpot = big bonus, no catch.</p>
    <button class="btn purple" data-act="respin" ${cr.spins > 0 ? '' : 'disabled'}>🎲 RE-SPIN THIS HAND (${cr.spins} left)</button>
    <p class="muted" style="font-size:13px; margin:-4px 0 0; text-align:center">A re-spin deals new cards and twists. The card you picked stays.</p>`;
}
function bookieHandLine(kind) {
  const hand = kind === 'race' ? cr.raceHand : cr.clsHand;
  const shown = hand.filter((h) => h.mystery !== true);
  if (shown.some((h) => h.twist.tier === 'jackpot')) return 'A JACKPOT card! The Patrons are sweating. Somebody stop this kid.';
  if (shown.filter((h) => h.twist.tier === 'wild').length >= 2) return 'Lots of Wild cards. Big upside, big catch. The Patrons love a gamble.';
  return kind === 'race' ? 'Pick a body. Any body. The mystery card is a gamble, but they always come with a big twist.' : 'Now pick what you do for a living. Down here, I mean.';
}
// Random names come from names.js (tens of thousands of combos, recent picks avoided).
function randomName(sex) {
  const taken = listSlots().filter(Boolean).map((s) => s.name || (s.hero && s.hero.name)).filter(Boolean);
  return randomHeroName(sex, taken);
}
function createReady() { return cr.name.trim() && cr.job && cr.perks.length === 2; }
function offerFor(jobId) { return cr.offers.find((o) => o.job === jobId); }
function modsText(m) { return Object.entries(m).map(([k, v]) => (v > 0 ? '+' : '') + v + ' ' + STAT_NAMES[k]).join(', '); }
function cannotText(c) { return c.cannot && c.cannot.length ? `Can't learn ${c.cannot.map((x) => SCHOOL_NAMES[x]).join(', ')} spells.` : 'Can learn every spell.'; }
function renderCreate() {
  const r = byId(RACES, cr.race), c = byId(CLASSES, cr.cls);
  const { race: rt, cls: ct } = crTwists();
  const preview = heroSprite(r, c, 'down', 0, cr.sex).toDataURL();
  if (cr.step === 'who') {
    showOverlay(`
      <button class="btn gold" data-act="quick">⚡ QUICK START</button>
      <p class="muted" style="font-size:14px; margin-top:-4px; text-align:center">Skip setup. BOOKIE picks a good hero for you and you go straight in.</p>
      <h2>WHO WERE YOU?</h2>
      <p class="muted">Before the world started ending, you were just a regular person.</p>
      <div class="preview"><img src="${preview}" alt=""><div style="flex:1">
        <label for="nm">Your name</label>
        <input id="nm" type="text" maxlength="14" autocomplete="off" value="${esc(cr.name)}" placeholder="Type a name">
        <button class="btn grey" data-act="randname" style="margin-top:6px; width:100%">🎲 RANDOM NAME</button></div></div>
      <div class="grid2"><button class="btn ${cr.sex === 'm' ? 'gold' : 'grey'}" data-act="sex" data-id="m">♂ MALE</button><button class="btn ${cr.sex === 'f' ? 'gold' : 'grey'}" data-act="sex" data-id="f">♀ FEMALE</button></div>
      <div class="grid2"><button class="btn grey" data-act="back">BACK</button><button class="btn green" data-act="next" ${cr.name.trim() ? '' : 'disabled'}>NEXT</button></div>`);
    const input = $('nm');
    input.addEventListener('input', () => {
      cr.name = input.value;
      overlay.querySelector('[data-act=next]').disabled = !cr.name.trim();
    });
  } else if (cr.step === 'job') {
    const pick = cr.job && offerFor(cr.job);
    showOverlay(`
      <h2>YOUR OLD JOB</h2>
      <p class="muted">BOOKIE pulled 8 files that could be yours. Pick one, then keep 2 of its enhancements.</p>
      <div class="cards">${cr.offers.map((o) => { const j = byId(JOBS, o.job); return `<button class="card ${cr.job === o.job ? 'sel' : ''}" data-act="job" data-id="${o.job}"><span class="nm">${cr.job === o.job ? '✓ ' : ''}${esc(j.name)}</span><span class="ds">${esc(j.flavor)}</span></button>`; }).join('')}</div>
      ${pick ? `<div class="row-between"><h2>PICK 2 ENHANCEMENTS</h2><span class="muted" style="font-size:14px">${cr.perks.length} of 2</span></div>
      <div class="cards">${pick.perks.map((pid) => `<button class="card ${cr.perks.includes(pid) ? 'sel' : ''}" data-act="perk" data-id="${pid}"><span class="nm">${cr.perks.includes(pid) ? '✓ ' : ''}${esc(PERKS[pid].name)}</span><span class="ds">${esc(PERKS[pid].desc)}</span></button>`).join('')}</div>` : ''}
      <div class="grid2"><button class="btn grey" data-act="back">BACK</button><button class="btn green" data-act="next" ${createReady() ? '' : 'disabled'}>NEXT</button></div>`);
  } else if (cr.step === 'intro') {
    showOverlay(`
      <h2>THE END OF THE WORLD</h2>
      <div class="job-card"><span class="nm">THE GOAL</span><span class="ds">Beat the 2 bosses on each floor, take the stairs down, and reach the bottom to win.</span></div>
      <div class="story">
        <p>The world is ending. The ultra rich escaped to sky arks and now bet on regular people crawling a dungeon on live TV. Make it to the bottom and you get a seat on an ark.</p>
      </div>
      <div class="bookie"><img src="${sprite('bookie').toDataURL()}" alt=""><p><b style="color:var(--pink)">BOOKIE:</b> Welcome to LONG ODDS, ${esc(cr.name.trim())}! Step through the door and become something more... marketable.</p></div>
      <button class="btn red" data-act="next">STEP THROUGH THE DOOR</button>`);
  } else if (cr.step === 'race') {
    showOverlay(`
      <h2>THE DUNGEON DOOR: PICK A RACE</h2>
      <div class="bookie"><img src="${sprite('bookie').toDataURL()}" alt=""><p><b style="color:var(--pink)">BOOKIE:</b> ${esc(bookieHandLine('race'))}</p></div>
      <div class="preview"><img src="${preview}" alt=""><div><p><b>${esc(r.name)}</b> ${tierTag(rt)}</p><p class="muted" style="font-size:15px">${esc(r.desc)}</p><p class="muted" style="font-size:14px">${esc(modsText(r.mods))}</p>${twistLineHtml('Race', rt)}</div></div>
      ${handHtml('race')}
      ${wheelHtml()}
      <div class="grid2"><button class="btn grey" data-act="back">BACK</button><button class="btn green" data-act="next">NEXT</button></div>`, 'cr-race');
  } else if (cr.step === 'class') {
    showOverlay(`
      <h2>PICK A CLASS</h2>
      <div class="bookie"><img src="${sprite('bookie').toDataURL()}" alt=""><p><b style="color:var(--pink)">BOOKIE:</b> ${esc(bookieHandLine('cls'))}</p></div>
      <div class="preview"><img src="${preview}" alt=""><div><p><b>${esc(r.name)} ${esc(c.name)}</b> ${tierTag(ct)}</p><p class="muted" style="font-size:15px">${esc(c.desc)}</p>
        <p style="font-size:15px"><b style="color:var(--gold)">${esc(c.skill.name)}</b> (${c.skill.mp} MP): ${esc(c.skill.desc)}</p>
        <p style="font-size:14px;color:#ff8a8a">${esc(cannotText(c))}</p>
        <p class="muted" style="font-size:14px">${esc(modsText(c.mods))}</p>${twistLineHtml('Class', ct)}</div></div>
      ${handHtml('cls')}
      ${wheelHtml()}
      <div class="grid2"><button class="btn grey" data-act="back">BACK</button><button class="btn green" data-act="next">NEXT</button></div>`, 'cr-cls');
  } else if (cr.step === 'confirm') {
    const j = byId(JOBS, cr.job);
    showOverlay(`
      <h2>READY?</h2>
      <div class="preview"><img src="${preview}" alt=""><div>
        <p><b>${esc(cr.name.trim())}</b></p>
        <p class="muted" style="font-size:15px">${cr.sex === 'f' ? 'Female' : 'Male'} ${esc(r.name)} ${esc(c.name)}, former ${esc(j.name.toLowerCase())}</p>
        <p class="muted" style="font-size:14px">${cr.perks.map((p) => esc(PERKS[p].name)).join(' + ')}</p>
        ${twistLineHtml('Race', rt)}${twistLineHtml('Class', ct)}
        <p style="color:var(--gold); font-size:15px">Starting odds ${oddsStart(r.odds + twistOdds(rt), c.odds + twistOdds(ct))} to 1</p></div></div>
      ${backerPickHtml()}
      <div class="bookie"><img src="${sprite('bookie').toDataURL()}" alt=""><p><b style="color:var(--pink)">BOOKIE:</b> ${r.odds + c.odds + twistOdds(rt) + twistOdds(ct) >= 20 ? 'A long shot! The Patrons love a long shot. Mostly to watch it fail.' : 'A safe pick. Boring, but the Patrons respect a sure thing.'}</p></div>
      <div class="grid2"><button class="btn grey" data-act="back">BACK</button><button class="btn red" data-act="begin">ENTER FLOOR 1</button></div>`);
  }
}
// Unlocked starting bonuses. Locked ones show what to do to earn them.
function backerPickHtml() {
  const have = unlocked();
  const open = BACKERS.filter((b) => have.includes(b.id));
  const locked = BACKERS.filter((b) => !have.includes(b.id));
  return `<div class="row-between"><h2>PICK A BACKER</h2><span class="muted" style="font-size:14px">${open.length - 1} of ${BACKERS.length - 1} unlocked</span></div>
    <div class="cards">${open.map((b) => `<button class="card ${cr.sponsor === b.id ? 'sel' : ''}" data-act="backer" data-id="${b.id}"><span class="nm">${cr.sponsor === b.id ? '✓ ' : ''}${esc(b.name)}</span><span class="ds">${esc(b.desc)}</span></button>`).join('')}
    ${locked.map((b) => `<div class="card locked"><span class="nm">🔒 ${esc(b.name)}</span><span class="ds">${esc(b.how)}</span></div>`).join('')}</div>`;
}
Object.assign(overlayHandlers, {
  backer: (_, b) => { cr.sponsor = b.dataset.id; renderCreate(); },
  perk: (_, b) => {
    const id = b.dataset.id;
    if (cr.perks.includes(id)) cr.perks = cr.perks.filter((x) => x !== id);
    else { cr.perks.push(id); if (cr.perks.length > 2) cr.perks.shift(); }
    renderCreate();
  },
  job: (_, b) => { if (cr.job !== b.dataset.id) { cr.job = b.dataset.id; cr.perks = []; } renderCreate(); },
  sex: (_, b) => { cr.sex = b.dataset.id; renderCreate(); },
  randname: () => { cr.name = randomName(cr.sex); renderCreate(); },
  race: (_, b) => pickCard('race', b.dataset.id),
  cls: (_, b) => pickCard('cls', b.dataset.id),
  // Re-spin: a new hand and new twists, but the card you picked stays.
  respin: () => {
    if (cr.spins <= 0) return;
    cr.spins--;
    const kind = cr.step === 'race' ? 'race' : 'cls';
    const keep = handCard(kind);
    const hand = kind === 'race' ? dealRaces(keep && { ...keep, mystery: keep.mystery ? 'open' : undefined }) : dealClasses(keep && { ...keep, mystery: keep.mystery ? 'open' : undefined });
    if (kind === 'race') cr.raceHand = hand; else cr.clsHand = hand;
    countEvent('respin');
    renderCreate();
  },
  next: () => { cr.step = CREATE_STEPS[CREATE_STEPS.indexOf(cr.step) + 1]; renderCreate(); },
  back: () => {
    const at = CREATE_STEPS.indexOf(cr.step);
    if (at === 0) return showTitle();
    // Going back from the race step skips the story screen.
    cr.step = CREATE_STEPS[cr.step === 'race' ? 1 : at - 1]; renderCreate();
  },
  begin: () => newGame(cr.slot, cr.name.trim().slice(0, 14), cr.job, cr.race, cr.cls, false, cr.perks, cr.sex, cr.sponsor, { twists: crTwists() }),
  // Quick Start: random name (unless you typed one), job, enhancements, and a beginner friendly race and class.
  quick: () => {
    const input = $('nm');
    if (input) cr.name = input.value;
    if (!cr.name.trim()) cr.name = randomName(cr.sex);
    const o = R.pick(cr.offers);
    cr.job = o.job; cr.perks = R.shuffle(o.perks).slice(0, 2);
    // Safer picks from the hand you were dealt: the shortest odds are the sturdiest. Mystery cards are skipped.
    const safest = (hand, list) => hand.filter((h) => h.mystery !== true).map((h) => byId(list, h.id)).sort((a, b) => a.odds - b.odds);
    const rs = safest(cr.raceHand, RACES);
    cr.race = R.pick(rs.filter((x) => x.odds <= 10).length ? rs.filter((x) => x.odds <= 10) : rs.slice(0, 1)).id;
    const offered = safest(cr.clsHand, CLASSES);
    cr.cls = R.pick(offered.slice(0, Math.max(1, Math.ceil(offered.length / 2)))).id;
    cr.sponsor = bestSponsor();
    countEvent('quick-start');
    overlayHandlers.begin();
  },
});

// ---------- Hints and BOOKIE's camera booths ----------
function compass(dx, dy) {
  const ns = dy < -Math.abs(dx) / 2 ? 'north' : dy > Math.abs(dx) / 2 ? 'south' : '';
  const ew = dx > Math.abs(dy) / 2 ? 'east' : dx < -Math.abs(dy) / 2 ? 'west' : '';
  return (ns && ew ? ns + '-' + ew : ns || ew) || 'right here';
}
function whereIs(p) {
  const dx = p.x - G.pos.x, dy = p.y - G.pos.y;
  return `about ${Math.max(1, Math.round(Math.hypot(dx, dy)))} steps ${compass(dx, dy)}`;
}
// Reveals a target on your map and says which way to go.
function pointToBoss(out) {
  const left = FL.bosses.filter((b) => !G.bossesDead.includes(b.id));
  if (FL.tutorial || !left.length) {
    if (!FL.tutorial) { markRect(FL.stairs.x - 3, FL.stairs.y - 3, 7, 7); out(`Both bosses are down. The stairs are ${whereIs(FL.stairs)}. I marked them on your map.`); }
    else out('No bosses in practice. Head right to the exit.');
    return;
  }
  const b = left.slice().sort((a, c) => Math.hypot(a.x - G.pos.x, a.y - G.pos.y) - Math.hypot(c.x - G.pos.x, c.y - G.pos.y))[0];
  const room = roomAt(FL, b.x, b.y);
  if (room) markRect(room.x - 1, room.y - 1, room.w + 2, room.h + 2); else markRect(b.x - 3, b.y - 3, 7, 7);
  out(`${BOSSES[b.type].name} is ${whereIs(b)}. It is marked on your map now.`);
}
function pointToLoot(out) {
  const near = FL.chests.filter((c) => !G.opened.includes(c.id)).map((c) => [c, Math.hypot(c.x - G.pos.x, c.y - G.pos.y)]).sort((a, b) => a[1] - b[1]).slice(0, 3);
  if (!near.length) return out('Picked clean. Not a single chest left on this floor.');
  for (const [c] of near) markRect(c.x - 2, c.y - 2, 5, 5);
  out(`${near.length} chest${near.length > 1 ? 's' : ''} marked on your map. The closest is ${whereIs(near[0][0])}.`);
}
// Useful next steps based on what the player has right now.
function adviceLines() {
  const s = stats();
  const tips = [];
  if (G.hp < s.maxHp * 0.4) tips.push('You look rough. Drink a potion or get healed before your next fight.');
  const boxes = boxCount();
  if (boxes) tips.push(`You are carrying ${boxes} loot box${boxes > 1 ? 'es' : ''}. You can open them right here: Bag, then Open all.`);
  const scrolls = G.order.filter((id) => ITEMS[id].type === 'scroll' && count(id) > 0 && !knownScroll(id));
  if (scrolls.length) tips.push(`You have ${scrolls.length} scroll${scrolls.length > 1 ? 's' : ''} you have not learned. Learn them here in the safe room.`);
  const ups = upgradeCount();
  if (ups) tips.push(`You have better gear sitting in your bag. Tap Gear, then Equip best.`);
  const craftable = RECIPES.filter(canCraft).length;
  if (craftable) tips.push(`The bench here can make ${craftable} thing${craftable > 1 ? 's' : ''} from your materials right now.`);
  const junk = junkList().reduce((a, id) => a + sellableCount(id) * sellPrice(id), 0);
  if (junk >= 10) tips.push(`You have gear that is worse than what you wear. Penny will pay ${junk} tokens for it.`);
  if (!FL.tutorial) {
    const left = FL.bosses.filter((b) => !G.bossesDead.includes(b.id)).length;
    tips.push(left ? `${left} boss${left > 1 ? 'es' : ''} still stand between you and the stairs.` : 'Both bosses are down. Find the stairs.');
  }
  return tips;
}
// ---------- Talking panels: Doc and BOOKIE booths ----------
// Both open as a full screen panel: who you are talking to, what they just said,
// and big option cards that say what each choice does.
let talk = null; // { kind, at, lines, opts, extra }
function renderTalk() {
  const isDoc = talk.kind === 'doc';
  const portrait = (isDoc ? docSprite() : sprite('bookie')).toDataURL();
  const sub = isDoc ? docMoodText() : 'Your game was saved here';
  const lines = talk.lines.slice(-3).map((l) => `<p>${l}</p>`).join('');
  const opts = talk.opts.map((o, i) => `<button class="talk-opt ${o.color || ''}" data-act="talk" data-i="${i}" ${o.disabled ? 'disabled' : ''}>
    <span class="nm">${esc(o.label)}</span>${o.sub ? `<span class="ds">${esc(o.sub)}</span>` : ''}</button>`).join('');
  showOverlay(`
    <div class="talk-head"><img src="${portrait}" alt=""><div class="who"><h2>${isDoc ? 'DOC VANCE' : 'BOOKIE BOOTH'}</h2><span class="muted">${esc(sub)}</span></div><span class="tok">${G.tokens} tokens</span></div>
    <div class="speech">${lines}</div>
    ${talk.extra || ''}
    <div class="talk-opts">${opts}</div>
    <button class="btn grey" data-act="talkleave" style="position:sticky; bottom:0">LEAVE</button>`);
}
overlayHandlers.talk = (i) => { const o = talk && talk.opts[i]; if (o && !o.disabled) o.fn(); };
overlayHandlers.talkleave = () => { save(); talk = null; hideOverlay(); renderControls(); };

// ----- Doc -----
function docLine(t) { talk.lines.push(`<b class="who-doc">Doc:</b> ${esc(t)}`); }
function docMoodText() {
  return { friend: 'Trusts you a lot', warm: 'Likes you', neutral: 'Not sure about you yet', scared: 'Scared of you', hostile: 'Does not like you' }[docMood()];
}
function talkDoc() {
  moveHeld = null;
  talk = { kind: 'doc', lines: [], opts: [] };
  const d = G.doc;
  if (!d.met) {
    d.met = true;
    docLine('Name\'s Marisol Vance. Everyone calls me Doc. I was an ER nurse back when hospitals were a thing.');
  }
  if (!d.eventDone) {
    docLine('Quick, this crawler, Jules, is bleeding out and I\'m out of potions. Can you spare a Health Potion?');
    const has = count('potion_heal') > 0;
    talk.opts = [
      { label: 'Give Jules a Health Potion', sub: has ? `You have ${count('potion_heal')}. Doc will remember this.` : 'You do not have one.', color: 'green', disabled: !has, fn: () => {
        d.eventDone = true;
        removeItem('potion_heal'); tag('generous');
        docLine('Thank you. Really. Jules owes you one, and so do I.');
        bookie('Aww. The Patrons hate this. The viewers love it.');
        addHype(1);
        save();
        docPanel();
      } },
      { label: 'Keep it for yourself', sub: 'Doc will remember this too.', color: 'red', fn: () => {
        d.eventDone = true;
        tag('greedy');
        docLine('Right. I see what kind of crawler you are.');
        bookie('Cold! The Patrons approve. Jules does not.');
        save();
        docPanel();
      } },
    ];
    return renderTalk();
  }
  docGreeting();
  docPanel();
}
function docGreeting() {
  const d = G.doc;
  const last = d.memory[d.memory.length - 1];
  if (last && !d.heardLast) { d.heardLast = true; docLine(TAG_RUMORS[last]); }
  if (d.trust >= 20 && !d.gift) {
    d.gift = true;
    docLine('Here. I\'ve been saving this for someone who deserves it.');
    addItem('box_silver');
  }
  docLine({
    friend: 'There\'s my favorite crawler. Sit down, I\'ll patch you up for free.',
    warm: 'You\'re doing alright out there. Need patching up?',
    neutral: 'Another one. Fine. Healing\'s 10 tokens.',
    scared: 'D-don\'t come any closer. Take what you need and go.',
    hostile: 'I don\'t help people like you. Buy something or get out.',
  }[docMood()]);
}
function healPrice() { const p = { friend: 0, warm: 5, neutral: 10, scared: 0, hostile: null }[docMood()]; return p == null ? p : Math.round(p * fsize()); }
function potionPrice() {
  const base = { friend: 5, warm: 7, neutral: 8, scared: 8, hostile: 16 }[docMood()];
  return Math.round((cls().haggle ? Math.max(3, base - 2) : base) * fsize());
}
function docPanel() {
  const d = G.doc;
  const hp = healPrice(), pp = potionPrice(), s = stats();
  const full = G.hp >= s.maxHp && G.mp >= s.maxMp;
  talk.opts = [
    { label: hp === null ? 'Heal me' : hp === 0 ? 'Heal me (free)' : `Heal me (${hp} tokens)`, color: 'green',
      sub: hp === null ? 'She refuses to treat you.' : full ? 'You are already at full HP and MP.' : `Refills HP and MP. You are at ${Math.round(G.hp)} of ${s.maxHp} HP.`,
      disabled: hp === null || full || G.tokens < (hp || 0), fn: () => {
        G.tokens -= hp; G.hp = s.maxHp; G.mp = s.maxMp;
        docLine(docMood() === 'scared' ? 'There. Done. Please leave.' : 'Good as new. Try not to undo my work.');
        updateHud(); docPanel();
      } },
    { label: `Buy a Health Potion (${pp} tokens)`, sub: `Heals 25. You have ${count('potion_heal')}.`, disabled: G.tokens < pp, fn: () => {
      G.tokens -= pp; addItem('potion_heal', 1, true); docLine('Here. Don\'t drink it all at once.'); updateHud(); docPanel();
    } },
    { label: 'What should I do next?', sub: 'She looks over your bag and gear.', color: 'purple', fn: () => {
      const tips = adviceLines();
      if (!tips.length) docLine('Honestly? You\'re in decent shape. Go find those bosses.');
      for (const t of tips.slice(0, 3)) docLine(t);
      docPanel();
    } },
    { label: 'Where are the bosses?', sub: 'Marks the nearest boss on your map.', color: 'red', fn: () => { pointToBoss(docLine); docPanel(); } },
    ...(d.taught ? [] : [{ label: 'Teach me something', sub: d.trust >= 5 ? (canLearn('scroll_mend') ? 'She has a healing spell to share.' : 'She has something to help you heal.') : 'She needs to trust you more first. Kindness helps.', disabled: d.trust < 5, fn: () => {
      d.taught = true;
      if (canLearn('scroll_mend')) { docLine('Fine. Here\'s how I keep people alive down here. Learn it in a safe room, like this one.'); addItem('scroll_mend', 1, true); }
      else { docLine(`Healing magic won't stick to a ${cls().name}. Take these instead, and don't waste them.`); addItem('potion_big', 2, true); }
      docPanel();
    } }]),
    { label: 'Ask about the show', sub: 'Gossip about the Patrons and BOOKIE.', fn: () => {
      docLine(R.pick([
        'The Patrons bet on everything. How long you last, who you kill, who you save. Don\'t give them a good show for free.',
        'BOOKIE runs the cameras and the odds. Lately it\'s been... editorializing. I don\'t think it\'s supposed to do that.',
        'Nobody has ever come back up to tell us if the ark seats are real.',
        'The sponsor booths? Rich people pay to put their names on them. The gifts are real, though. Take them.',
      ]));
      docPanel();
    } },
  ];
  renderTalk();
}

// ----- BOOKIE camera booths -----
// Fictional billionaire Patrons who pay to put their name on a booth.
const SPONSORS = ['Chester Vandermoolah', 'Bitsy Goldwater-Prym', 'Lord Reginald Upsworth', 'Tamsin Yachtley', 'Duncan Moneybags III', 'Ophelia Trustfund', 'Baron Lars Offshore', 'Mimi Hedgefund'];
function boothSponsor(at) { let h = 0; for (const ch of G.seed + at) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return SPONSORS[h % SPONSORS.length]; }
function sponsorPool() {
  if (G.lvl >= 6) return 'a Gold Box (sometimes), a Silver Box, or supplies';
  if (G.lvl >= 3) return 'a Silver Box (sometimes), a Rusty Box, or supplies';
  return 'a Rusty Box, potions or a bomb. Better gifts start at level 3';
}
function rollSponsorGift() {
  if (G.lvl >= 6 && R.chance(0.25)) return 'box_gold';
  if (G.lvl >= 3 && R.chance(0.35)) return 'box_silver';
  return R.pick(['box_rusty', 'box_rusty', 'potion_heal', 'potion_radar', 'potion_mana', 'bomb']);
}
function boothLine(t) { talk.lines.push(`<b class="who-bk">BOOKIE:</b> ${esc(t)}`); }
function boothMenu(at, fresh) {
  moveHeld = null;
  if (fresh || !talk) {
    save();
    talk = { kind: 'booth', at, lines: [], opts: [] };
    boothLine(R.pick(['You found a camera booth! Game saved. Now, what can BOOKIE do for its favorite asset?', 'Booth time! Saved your progress. Ask me anything. Some answers are even true.', 'Saved! Lean in close, the Patrons like a confessional.']));
  }
  G.boothGifts = G.boothGifts || [];
  const giftKey = G.floor + ':' + at;
  const gifted = G.boothGifts.includes(giftKey);
  const sponsor = boothSponsor(at);
  talk.extra = `<div class="sponsor">
    <div class="row-between"><b>SPONSOR GIFT</b><span class="${gifted ? 'muted' : 'ready'}">${gifted ? 'Claimed' : '1 gift ready'}</span></div>
    <p>This booth is sponsored by <b>${esc(sponsor)}</b>, one of the Patrons: the ultra rich who watch the show and bet on crawlers. Sponsors pay to put their name on booths, and each booth gives every crawler one free gift.</p>
    <p class="muted">At level ${G.lvl} you can get ${esc(sponsorPool())}.</p>
    ${gifted ? '' : '<button class="btn green" data-act="sponsor">CLAIM YOUR GIFT</button>'}
  </div>`;
  talk.opts = [
    { label: 'Find a boss', sub: 'Marks the nearest boss on your map.', color: 'red', fn: () => { pointToBoss(boothLine); boothMenu(at); } },
    { label: 'Find loot', sub: 'Marks the 3 closest chests.', color: 'gold', fn: () => { pointToLoot(boothLine); boothMenu(at); } },
    { label: 'What should I do next?', sub: 'Tips based on your bag and gear.', color: 'purple', fn: () => {
      const tips = adviceLines();
      if (!tips.length) boothLine('Go punch something on camera. That is always the answer.');
      for (const t of tips.slice(0, 3)) boothLine(t);
      boothMenu(at);
    } },
    { label: 'How are my odds?', sub: `Now ${oddsText()}. Learn what moves them.`, fn: () => {
      boothLine(`You are at ${oddsText()}. ${G.odds > 15 ? 'Long shot. Win flashy fights to bring that down.' : G.odds > 6 ? 'Respectable. The Patrons are paying attention.' : 'A favorite! Do not let it go to your head.'}`);
      boothLine('Hype fills when you win big, win fast or nearly die. Fill the hype bar and a Patron sends you a Patron\'s Pick box.');
      boothMenu(at);
    } },
  ];
  renderTalk();
}
overlayHandlers.sponsor = () => {
  if (!talk || talk.kind !== 'booth') return;
  const key2 = G.floor + ':' + talk.at;
  G.boothGifts = G.boothGifts || [];
  if (G.boothGifts.includes(key2)) return;
  G.boothGifts.push(key2);
  const gift = rollSponsorGift();
  addItem(gift, 1, true);
  boothLine(`${boothSponsor(talk.at)} sends you a ${ITEMS[gift].name}! ${R.pick(['Smile for the logo.', 'Say thank you to the nice rich person.', 'They expect a good show in return.'])}`);
  save();
  boothMenu(talk.at);
};

// ---------- Gear: six slots, stat compare, equip best ----------
function equippedCount(id) { return GEAR_SLOTS.filter((sl) => G.equip[sl] === id).length; }
function isEquipped(id) { return equippedCount(id) > 0; }
function spareCopies(id) { return count(id) - equippedCount(id); }
// The slot a new item would go in: for rings, an empty ring slot or the weaker ring.
function compareSlot(id) {
  const t = ITEMS[id].type;
  if (t !== 'ring') return t;
  if (!G.equip.ring1) return 'ring1';
  if (!G.equip.ring2) return 'ring2';
  return gearScore(G.equip.ring1) <= gearScore(G.equip.ring2) ? 'ring1' : 'ring2';
}
function gearStats(id) {
  const it = id && ITEMS[id];
  const o = {};
  if (it) for (const k in STAT_NAMES) if (it[k]) o[k] = it[k] + upgBonus(id, k, upgLevel(id));
  const en = it && enchOf(id);
  if (en) for (const [k, v] of Object.entries(enchStats(en))) o[k] = (o[k] || 0) + v;
  return o;
}
// ----- Enchanting: one enchantment per item (every copy, like upgrades), saved as G.ench[id] = { e, f } -----
function enchOf(id) { const x = G && G.ench && G.ench[id]; return x && ENCHANTS[x.e] ? x : null; }
function enchStats(x) {
  const d = ENCHANTS[x.e], m = floorSize(x.f || 1), o = {};
  for (const [k, v] of Object.entries(d.stats)) o[k] = k === 'xpPct' || k === 'cha' ? v : Math.round(v * m);
  return o;
}
function enchDesc(x) {
  const d = ENCHANTS[x.e];
  const parts = Object.entries(enchStats(x)).map(([k, v]) => '+' + v + ' ' + STAT_NAMES[k]);
  if (d.leech) parts.push('melee heals ' + Math.round(d.leech * 100) + '%');
  return parts.join(', ');
}
function enchCost() { const f = Math.max(1, G.floor || 1); return { dust: 1 + f, tokens: Math.round(10 * fsize()) }; }
function canEnchant() { const c = enchCost(); return count('j_dust') >= c.dust && G.tokens >= c.tokens; }
function enchantsHere() { return Object.entries(ENCHANTS).filter(([, d]) => d.floor <= Math.max(1, G.floor || 1)); }
function wornEnchants() { return GEAR_SLOTS.filter((sl) => G.equip[sl] && enchOf(G.equip[sl])); }
function leechShare() { return wornEnchants().reduce((a, sl) => a + (ENCHANTS[enchOf(G.equip[sl]).e].leech || 0), 0); }
// ----- Upgrade table: raise a piece of gear up to +5 -----
const UPG_MAX = 5;
// Each floor caps how far you can upgrade (owner maxed everything on Floor 1): +2 on Floor 1, +3 on Floor 2...
function upgCap() { return Math.min(UPG_MAX, fd().upgCap || UPG_MAX); }
const UPG_MAT = { weapon: 'j_wire', wrist: 'j_wire', ring: 'j_wire', head: 'j_token', armor: 'j_token', neck: 'j_token', shirt: 'j_feather', shoes: 'j_feather', legs: 'j_feather', back: 'j_feather' };
function upgLevel(id) { return (G && G.upg && G.upg[id]) || 0; }
// Each upgrade level adds 10% of every stat on the item (+5 = +50%). The item's main stat always gains
// at least +1 every two levels, so small items still grow a little. (It used to be at least +1 per level,
// which made a +1 stat worth +6 at +5.)
const MAIN_WEIGHT = { atk: 1, def: 1, mag: 1, spd: 0.8, maxHp: 0.25, maxMp: 0.3 };
function mainStat(it) { let best = null, bw = 0; for (const k in MAIN_WEIGHT) { const w = (it[k] || 0) * MAIN_WEIGHT[k]; if (w > bw) { bw = w; best = k; } } return best; }
function upgBonus(id, k, lvl) {
  const it = ITEMS[id], base = it[k] || 0;
  if (base <= 0 || !lvl) return 0;
  let b = Math.round(base * 0.1 * lvl);
  if (k === mainStat(it)) b = Math.max(b, Math.ceil(lvl / 2));
  return b;
}
function upgCost(id) {
  const n = upgLevel(id) + 1;
  const need = { [UPG_MAT[ITEMS[id].type]]: n };
  if (n >= 2) need.j_jelly = n - 1;
  return { need, tokens: Math.round(((RARITY_PRICE[ITEMS[id].rarity] || 6) / 3) * n * floorSize(ITEMS[id].tier || 1)) };
}
// Scrap (from breaking gear down) covers missing upgrade materials one for one, but only up to half of them.
function scrapNeeded(c) { return Object.entries(c.need).reduce((a, [m, n]) => a + Math.max(0, n - count(m)), 0); }
function scrapLimit(c) { return Math.floor(Object.values(c.need).reduce((a, n) => a + n, 0) / 2); }
function canUpgrade(id) {
  if (upgLevel(id) >= upgCap()) return false;
  const c = upgCost(id);
  const sn = scrapNeeded(c);
  return G.tokens >= c.tokens && sn <= count('j_scrap') && sn <= scrapLimit(c);
}
// Old saves: gear upgraded past this floor's cap (under the old, stronger rules) drops to the cap, and you
// get back the Scrap and tokens those extra levels cost.
function refundOverCap() {
  if (!G.upg || G.floor < 1) return;
  const cap = upgCap();
  let tokens = 0, scrap = 0, items = 0;
  for (const id of Object.keys(G.upg)) {
    const l = G.upg[id];
    if (!ITEMS[id] || l <= cap) continue;
    for (let n = cap + 1; n <= l; n++) { tokens += Math.round(((RARITY_PRICE[ITEMS[id].rarity] || 6) / 3) * n); scrap += n + Math.max(0, n - 2); }
    G.upg[id] = cap; items++;
  }
  G.upgV = 2;
  if (!items) return;
  G.tokens += tokens;
  addItem('j_scrap', scrap, true);
  const s = stats(); G.hp = Math.min(G.hp, s.maxHp); G.mp = Math.min(G.mp, s.maxMp);
  G.upgNote = `New upgrade rules! Gear can go up to +${cap} on Floor ${G.floor}. ${items} item${items > 1 ? 's were' : ' was'} lowered to +${cap}, and you got back ${tokens} tokens and ${scrap} Scrap.`;
}
// Breaking down gear gives Scrap by rarity. Equipped copies are never broken down.
const SCRAP_YIELD = { common: 1, rusty: 2, silver: 3, gold: 5, patron: 8 };
function scrapFor(id) { return (SCRAP_YIELD[ITEMS[id].rarity] || 1) + upgLevel(id); }
const DUST_YIELD = { silver: 1, gold: 2, patron: 3 };
// Move upgrades (owner request): when better gear replaces an upgraded piece, break the old piece down and its
// upgrade level (and enchantment) moves onto the new piece of the same slot. Upgrades belong to every copy
// of an item, so this is only offered when none of the old copies are being worn, and it breaks them all.
function canMoveFrom(id) { return isGear(id) && count(id) > 0 && !isEquipped(id) && (upgLevel(id) > 0 || !!enchOf(id)); }
function moveTargets(from) {
  const t = ITEMS[from].type, lvl = Math.min(upgLevel(from), upgCap());
  return G.order.filter((id) => id !== from && isGear(id) && count(id) > 0 && ITEMS[id].type === t && (upgLevel(id) < lvl || (enchOf(from) && !enchOf(id))))
    .sort((a, b) => (isEquipped(b) - isEquipped(a)) || gearScore(b) - gearScore(a));
}
// What moving would do: the new level, whether the enchantment comes along, and the Scrap you still get.
function movePlan(from, to) {
  const lvl = Math.min(upgLevel(from), upgCap()), old = upgLevel(to);
  const newLvl = Math.max(old, lvl);
  const ench = !!enchOf(from) && !enchOf(to);
  const n = count(from);
  // The old piece still breaks down for its base Scrap and Dust. Levels that move don't also turn into Scrap;
  // levels that can't move (the new piece already had them) give 1 Scrap each, like a normal break down.
  const scrap = (SCRAP_YIELD[ITEMS[from].rarity] || 1) * n + Math.max(0, upgLevel(from) - (newLvl - old));
  const dust = (DUST_YIELD[ITEMS[from].rarity] || 0) * n;
  return { lvl: newLvl, gain: newLvl - old, ench, n, scrap, dust };
}
function moveUpgrades(from, to) {
  if (!canMoveFrom(from) || !moveTargets(from).includes(to)) return null;
  const p = movePlan(from, to);
  const before = stats();
  G.upg = G.upg || {};
  if (p.gain > 0) G.upg[to] = p.lvl;
  if (p.ench) { G.ench = G.ench || {}; G.ench[to] = { ...G.ench[from] }; }
  delete G.upg[from];
  if (G.ench) delete G.ench[from];
  removeItem(from, p.n);
  if (p.scrap) addItem('j_scrap', p.scrap, true);
  if (p.dust) addItem('j_dust', p.dust, true);
  questEvent('salvage', p.n);
  const s2 = stats();
  G.hp = Math.min(s2.maxHp, G.hp + Math.max(0, s2.maxHp - before.maxHp));
  G.mp = Math.min(s2.maxMp, G.mp + Math.max(0, s2.maxMp - before.maxMp));
  return p;
}
function itemName(id) { const l = isGear(id) ? upgLevel(id) : 0; return ITEMS[id].name + (l ? ' +' + l : ''); }
function statText(id) {
  const parts = Object.entries(gearStats(id)).map(([k, v]) => (v > 0 ? '+' : '') + v + ' ' + STAT_NAMES[k]);
  if (ITEMS[id].hype) parts.push('earns hype');
  const en = enchOf(id);
  if (en) parts.push('✦' + ENCHANTS[en.e].name + (ENCHANTS[en.e].leech ? ' (melee heals)' : ''));
  return parts.join(', ');
}
// The change to each stat if you swapped this in for what you wear now.
function gearDelta(id) {
  const a = gearStats(G.equip[compareSlot(id)]), b = gearStats(id);
  const d = {};
  for (const k in STAT_NAMES) { const v = (b[k] || 0) - (a[k] || 0); if (v) d[k] = v; }
  return d;
}
const STAT_WEIGHT = { cha: 0.5, atk: 2, def: 2, mag: 1.5, spd: 1, luck: 0.6, maxHp: 0.35, maxMp: 0.25, xpPct: 0.2 };
function gearScore(id) {
  if (!id) return 0;
  let t = 0;
  for (const [k, v] of Object.entries(gearStats(id))) t += v * STAT_WEIGHT[k] * (k === 'mag' && cls().magic ? 1.5 : 1);
  return t + (ITEMS[id].hype ? 1 : 0);
}
function ownedFor(slot) { const t = slotType(slot); return G.order.filter((x) => ITEMS[x].type === t && count(x) > 0); }
function isUpgrade(id) { return isGear(id) && spareCopies(id) > 0 && gearScore(id) > gearScore(G.equip[compareSlot(id)]); }
function upgradeCount() { return GEAR_TYPES.filter((t) => ownedFor(t).some(isUpgrade)).length; }
function deltaHtml(id) {
  if (isEquipped(id) && spareCopies(id) <= 0) return '<span class="delta same">Wearing it now</span>';
  const d = gearDelta(id);
  const ks = Object.keys(d);
  if (!ks.length) return '<span class="delta same">Same as now</span>';
  return ks.map((k) => `<span class="delta ${d[k] > 0 ? 'up' : 'down'}">${d[k] > 0 ? '▲+' : '▼'}${d[k]} ${STAT_NAMES[k]}</span>`).join(' ');
}
function gearDescHtml(id) { return `${esc(SLOT_NAMES[ITEMS[id].type])}: ${esc(statText(id))}<br>${deltaHtml(id)}`; }

function equipItem(id, slot) {
  const before = stats();
  const old = G.equip[slot];
  G.equip[slot] = id;
  const s = stats();
  G.hp = Math.min(s.maxHp, G.hp + Math.max(0, s.maxHp - before.maxHp));
  G.mp = Math.min(s.maxMp, G.mp + Math.max(0, s.maxMp - before.maxMp));
  if (id) say(`Equipped <span class="loot">${esc(ITEMS[id].name)}</span>.`);
  if (id && old && old !== id && canMoveFrom(old) && moveTargets(old).includes(id)) say(`Tip: your old ${esc(itemName(old))} can pass its upgrades to this. Workbench, Break down tab, Move.`);
  updateHud();
}
function equipBest() {
  let n = 0;
  for (const sl of GEAR_SLOTS) {
    if (sl === 'ring1' || sl === 'ring2') continue;
    const best = ownedFor(sl).sort((a, b) => gearScore(b) - gearScore(a))[0];
    if (best && gearScore(best) > gearScore(G.equip[sl])) { equipItem(best, sl); n++; }
  }
  // Rings: wear the two best copies you own.
  const copies = ownedFor('ring').flatMap((id) => Array(count(id)).fill(id)).sort((a, b) => gearScore(b) - gearScore(a));
  const want = [copies[0] || null, copies[1] || null];
  const have = [G.equip.ring1, G.equip.ring2];
  if (gearScore(want[0]) + gearScore(want[1]) > gearScore(have[0]) + gearScore(have[1])) {
    G.equip.ring1 = null; G.equip.ring2 = null;
    if (want[0]) equipItem(want[0], 'ring1');
    if (want[1]) equipItem(want[1], 'ring2');
    n++;
  }
  return n;
}

let gearState = { slot: null, from: 'map' };
function openGear(from = 'map') {
  if (from === 'map' && !canAct()) return;
  moveHeld = null;
  gearState = { slot: null, from };
  renderGear();
}
function renderGear(extra = '') {
  if (gearState.slot) return renderGearPicker(extra);
  const s = stats();
  const ups = upgradeCount();
  const rows = GEAR_SLOTS.map((sl) => {
    const id = G.equip[sl];
    const up = ownedFor(sl).some(isUpgrade);
    const owned = ownedFor(sl).length;
    return `<button class="gear-slot" data-act="gslot" data-id="${sl}">
      <img src="${id ? icon(id) : slotIcon(sl)}" alt="">
      <span class="txt"><span class="sl">${SLOT_NAMES[sl].toUpperCase()}${up ? ' <span class="delta up">▲ UPGRADE</span>' : ''}</span>
      <span class="nm" style="color:${id ? RARITY[ITEMS[id].rarity].color : 'var(--muted)'}">${id ? esc(itemName(id)) : 'Empty'}</span>
      <span class="ds">${id ? esc(statText(id)) : owned ? owned + ' to choose from' : 'Find gear in loot boxes, the shop or the bench'}</span></span>
      <span class="chev">▶</span></button>`;
  }).join('');
  showOverlay(`
    <div class="row-between"><h2>GEAR</h2><span class="muted" style="font-size:14px">Tap a slot to change it</span></div>
    ${extra}
    <div class="preview"><img src="${heroSprite(race(), cls(), 'down', 0, G.sex).toDataURL()}" alt=""><div class="stat-list" style="flex:1">
      <span>HP <b>${s.maxHp}</b></span><span>MP <b>${s.maxMp}</b></span><span>ATK <b>${s.atk}</b></span><span>DEF <b>${s.def}</b></span>
      <span>MAG <b>${s.mag}</b></span><span>SPD <b>${s.spd}</b></span><span>LUCK <b>${s.luck}</b></span><span>CHA <b>${s.cha}</b></span>${s.xpPct ? `<span>BONUS XP <b>+${s.xpPct}%</b></span>` : ''}</div></div>
    <button class="btn" data-act="gsheet">FULL CHARACTER SHEET</button>
    ${ups ? `<button class="btn gold" data-act="gbest">EQUIP BEST GEAR (${ups} UPGRADE${ups > 1 ? 'S' : ''})</button>` : ''}
    <div class="stack">${rows}</div>
    <button class="btn grey" data-act="gclose" style="position:sticky; bottom:0">${gearState.from === 'bag' ? 'BACK TO BAG' : 'CLOSE'}</button>`);
}
function renderGearPicker(extra = '') {
  const sl = gearState.slot;
  const cur = G.equip[sl];
  const ids = ownedFor(sl).filter((id) => id === cur || spareCopies(id) > 0).sort((a, b) => gearScore(b) - gearScore(a));
  const rows = ids.map((id) => {
    const it = ITEMS[id];
    const eq = cur === id;
    return `<div class="item ${eq ? 'on' : ''}"><img src="${icon(id)}" alt="">
      <div class="txt"><span class="nm" style="color:${RARITY[it.rarity].color}">${esc(itemName(id))}${count(id) > 1 ? ' x' + count(id) : ''}</span>
      <span class="ds">${esc(statText(id))}. ${esc(it.desc)}<br>${deltaHtml(id)}</span></div>
      <button class="act ${eq ? 'grey' : 'green'}" data-act="${eq ? 'gunequip' : 'gequip'}" data-id="${id}">${eq ? 'Take off' : 'Equip'}</button></div>`;
  }).join('') || `<p class="muted">You have no ${SLOT_NAMES[sl].toLowerCase()} gear yet. Loot boxes, Penny's shop and the crafting bench all have some.</p>`;
  showOverlay(`
    <div class="row-between"><h2>${SLOT_NAMES[sl].toUpperCase()}</h2><span class="muted" style="font-size:14px">Best first</span></div>
    ${extra}
    <p class="muted" style="font-size:15px">Wearing: ${cur ? `<b style="color:${RARITY[ITEMS[cur].rarity].color}">${esc(ITEMS[cur].name)}</b> (${esc(statText(cur))})` : 'nothing'}. Green arrows are better than what you wear now, red are worse.</p>
    <div class="items">${rows}</div>
    <button class="btn grey" data-act="gback" style="position:sticky; bottom:0">BACK TO ALL SLOTS</button>`);
}
Object.assign(overlayHandlers, {
  gear: () => openGear('bag'),
  gslot: (_, b) => { gearState.slot = b.dataset.id; renderGear(); },
  gequip: (_, b) => { const id = b.dataset.id; equipItem(id, gearState.slot || compareSlot(id)); gearState.slot = null; renderGear(`<p class="note good">Equipped ${esc(ITEMS[id].name)}.</p>`); },
  gunequip: (_, b) => { equipItem(null, gearState.slot || ITEMS[b.dataset.id].type); renderGear(); },
  gbest: () => { const n = equipBest(); renderGear(`<p class="note good">Equipped ${n} upgrade${n > 1 ? 's' : ''}.</p>`); },
  gback: () => { gearState.slot = null; renderGear(); },
  gclose: () => { if (gearState.from === 'bag') renderBag(); else if (gearState.from === 'shop') renderShop(); else if (gearState.from === 'bench') renderBench(); else { hideOverlay(); renderControls(); } },
  // "Equip it now" shortcut after buying or crafting something better.
  gquick: (_, b) => { const id = b.dataset.id; equipItem(id, compareSlot(id)); const back = b.dataset.back; (back === 'bench' ? renderBench : renderShop)(`<p class="note good">Equipped ${esc(ITEMS[id].name)}.</p>`); },
});
function equipNowHtml(id, back) {
  if (!isUpgrade(id)) return '';
  return `<div class="item"><img src="${icon(id)}" alt=""><div class="txt"><span class="nm" style="color:${RARITY[ITEMS[id].rarity].color}">${esc(ITEMS[id].name)} is an upgrade!</span><span class="ds">${deltaHtml(id)}</span></div>
    <button class="act green" data-act="gquick" data-back="${back}" data-id="${id}">Equip</button></div>`;
}

// ---------- Penny's shop: stock gets better as you level up ----------
// Junk: gear worse than what you wear in that slot that no recipe needs. Never materials.
const RECIPE_INPUTS = new Set(RECIPES.flatMap((r) => Object.keys(r.need)));
// A scroll that's no use to you: already learned, or a school your class can't learn.
function knownScroll(id) { return ITEMS[id].type === 'scroll' && (G.moves.includes(ITEMS[id].teaches) || !canLearn(id)); }
function isJunk(id) {
  if (knownScroll(id)) return true;
  if (!isGear(id) || spareCopies(id) <= 0) return false;
  // Weaker than what you wear in that slot, or a spare copy of something you already wear (rings allow two).
  if (gearScore(id) < gearScore(G.equip[compareSlot(id)])) return true;
  return isEquipped(id) && (ITEMS[id].type !== 'ring' || equippedCount(id) >= 2);
}
function junkCount(id) { return isGear(id) ? spareCopies(id) : count(id); }
function junkList() { return G.order.filter((id) => count(id) > 0 && isJunk(id)); }
// Would buying this make you stronger? Better than any gear you own for that slot, or a move you lack.
function worthBuying(id) {
  const it = ITEMS[id];
  if (it.type === 'scroll') return !knownScroll(id) && !count(id);
  if (!isGear(id)) return false;
  const spare = ownedFor(it.type).filter((x) => spareCopies(x) > 0).map(gearScore);
  return gearScore(id) > Math.max(gearScore(G.equip[compareSlot(id)]), ...spare);
}
// Something in your bag you can use to get stronger right now.
// The best piece you own for a slot, if it beats what you wear. Only that one is flagged.
function bestUpgrade(id) { return isUpgrade(id) && gearScore(id) >= Math.max(...ownedFor(ITEMS[id].type).filter((x) => spareCopies(x) > 0).map(gearScore)); }
function actionable(id) {
  const it = ITEMS[id];
  if (bestUpgrade(id)) return true;
  if (it.type === 'scroll' && !knownScroll(id)) return true;
  if (it.type === 'box' && inSafe()) return true;
  return false;
}
function badgeHtml(id) {
  if (bestUpgrade(id)) return ' <span class="badge up">UPGRADE</span>';
  if (ITEMS[id].type === 'scroll' && !knownScroll(id)) return ' <span class="badge new">NEW MOVE</span>';
  if (isJunk(id)) return ' <span class="junk-tag">JUNK</span>';
  return '';
}
// Penny's shelves unlock by floor (and level): silver on Floor 2, gold on Floor 4. Patron boxes are never sold.
function shopTier() { let t = 0; SHOP_TIERS.forEach((x, i) => { if (G.lvl >= x.lvl && G.floor >= (x.floor || 1)) t = i; }); return t; }
function priceOf(id) {
  const it = ITEMS[id];
  // Prices raised 60% after playtesting (owner: shop prices were too low).
  // Prices grow with the floor (floor tagged gear already has its floor in its price).
  let p = Math.round((it.price || RARITY_PRICE[it.rarity] || 6) * 1.6 * (it.tier ? 1 : fsize()));
  if (FL && FL.rule && FL.rule.id === 'happyhour') p = Math.round(p * 0.75);
  if (isGear(id) || it.type === 'scroll') p = Math.round(p * 1.25);
  if (cls().haggle) p = Math.max(1, Math.round(p * 0.8));
  if (chaBonus()) p = Math.max(1, Math.round(p * (1 - Math.max(-0.1, Math.min(0.25, chaBonus() * 0.02)))));
  if (hasPerk('haggler')) p = Math.max(1, Math.round(p * 0.85));
  return p;
}
function sellPrice(id) {
  const it = ITEMS[id];
  const v = it.value || Math.max(1, Math.floor((it.price || RARITY_PRICE[it.rarity] || 6) / 2));
  return hasPerk('salesman') ? Math.ceil(v * 1.5) : v;
}
function stockKey() { return G.floor + ':' + G.lvl + (G.restock && G.restock.key === G.floor + ':' + G.lvl ? ':r' + G.restock.n : ''); }
// Pay Penny to restock right now. Each restock before your next level costs more.
function restockCost() { const n = G.restock && G.restock.key === G.floor + ':' + G.lvl ? G.restock.n : 0; return Math.round(40 * fsize() * (1 + n)); }

// Penny's Gym: a token sink (owner banked 13,751 tokens by the end of Floor 2). Each session makes you a
// little stronger for good and costs 40% more than the last. Deeper floors allow more sessions per stat.
const TRAIN = {
  atk: { name: 'Heavy Bag', gain: 1, desc: '+1 attack' },
  def: { name: 'Sparring Pads', gain: 1, desc: '+1 defense' },
  mag: { name: 'Meditation Mat', gain: 1, desc: '+1 magic' },
  spd: { name: 'Jump Rope', gain: 1, desc: '+1 speed' },
  maxHp: { name: 'Stair Climber', gain: 6, desc: '+6 max HP' },
  maxMp: { name: 'Brain Teasers', gain: 3, desc: '+3 max MP' },
};
function trainCap() { return 2 * Math.max(1, G.floor || 1); }
function trainCost(k) { return Math.round(80 * fsize() * Math.pow(1.4, (G.train && G.train[k]) || 0)); }
function shopStock() {
  const t = shopTier();
  const rs = G.restock && G.restock.key === G.floor + ':' + G.lvl ? G.restock.n : 0;
  const rng = makeRng(((G.seed ^ (G.floor * 7919) ^ (G.lvl * 104729) ^ (rs * 15485863)) >>> 0) || 1);
  const basics = [], scrolls = [];
  for (let i = 0; i <= t; i++) { basics.push(...SHOP_TIERS[i].basics); scrolls.push(...SHOP_TIERS[i].scrolls.filter((sc) => !knownScroll(sc))); }
  basics.push(...(fd().shop || []));
  // Gear odds go by floor: mostly rusty on Floor 1, silver from Floor 2, gold from Floor 4. Never Patron gear.
  const L = Math.min(G.lvl, fd().lvl[1] + 2), F = G.floor;
  const weights = { rusty: Math.max(1, 10 - 2 * L), silver: F >= 2 || L >= 3 ? Math.min(10, 2 * L) : 0, gold: F >= 4 ? (L - 3) * 2 : F >= 2 ? 2 : 0, patron: 0 };
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  const pool = Object.keys(ITEMS).filter((id) => isGear(id) && weights[ITEMS[id].rarity]);
  let specials = [];
  for (let tries = 0; specials.length < Math.min(9, 4 + Math.floor(L / 2)) && tries < 80; tries++) {
    let roll = rng.next() * total, rar = 'rusty';
    for (const [r, w] of Object.entries(weights)) { roll -= w; if (roll <= 0) { rar = r; break; } }
    const pick = rng.pick(pool.filter((id) => ITEMS[id].rarity === rar && !specials.includes(id)));
    if (pick) specials.push(pick);
  }
  specials = specials.map(tierId);
  specials = specials.concat(rng.shuffle(scrolls).slice(0, 2));
  // Class supplies: your class's own kit. Rusty items from the start, silver from the silver shelf, gold from the gold one.
  // The class scroll sits on the silver shelf as a one-of-a-kind item until you learn it.
  const kitTop = t + 1;
  for (const id of kit().slice().reverse()) {
    if (KIT_RANK[ITEMS[id].rarity] > kitTop || ITEMS[id].rarity === 'patron') continue;
    if (ITEMS[id].type === 'scroll') { if (!knownScroll(id)) specials.push(id); } else basics.unshift(id);
  }
  return { basics, specials };
}
function pennyLine() {
  if (!G.pennyMet) { G.pennyMet = true; return 'Name\'s Penny Ante. I sold phone cases at the mall until the mall fell into a hole. I buy junk, I sell less junk.'; }
  const last = G.doc.memory[G.doc.memory.length - 1];
  if (last === 'cruel' && R.chance(0.5)) return 'Word travels down here, killer. Cash up front.';
  if (last === 'generous' && R.chance(0.5)) return 'Heard you saved Jules. Sweet. Prices are still prices, though.';
  if (last === 'creepy' && R.chance(0.5)) return 'Please do not eat anything you have not paid for.';
  if (G.tokens < 10) return 'Window shopping? Bold.';
  return R.pick([
    'Go deeper and I unlock the good shelf. The Patrons ship fancier stuff to deeper floors.',
    'Everything is final sale. Also everything might be final, period.',
    'Sell me your junk. I will sell it back to someone dumber. Not you. Probably.',
  ]);
}
// Fold-open sections (shop, quests). Tap a header to fold it shut or open it. Saved with the hero in G.folds.
// shutByDefault: sections that start folded until the player opens them once.
function foldSec(key, title, n, inner, { sub = '', color = '', shutByDefault = false, screen = '' } = {}) {
  const f = (G.folds = G.folds || {});
  const shut = key in f ? f[key] : shutByDefault;
  return `<div class="fold"><button class="fold-head ${color}" data-act="fold" data-id="${key}" data-def="${shutByDefault ? 1 : 0}" data-r="${screen}">
    <span class="fh-arrow">${shut ? '▶' : '▼'}</span><span class="fh-title">${title}${sub ? `<span class="fh-sub">${sub}</span>` : ''}</span><span class="fh-cnt">${n}</span></button>
    ${shut ? '' : `<div class="fold-body">${inner}</div>`}</div>`;
}
const foldRedraw = { shop: () => renderShop(), qlog: () => renderQuestLog(), qgiver: () => renderQuestGiver() };
Object.assign(overlayHandlers, {
  fold: (_, b) => {
    const f = (G.folds = G.folds || {});
    const k = b.dataset.id;
    f[k] = !(k in f ? f[k] : b.dataset.def === '1');
    saveSoon();
    (foldRedraw[b.dataset.r] || (() => {}))();
  },
});

let shopState = { tab: 'buy', line: '' };
function openShop() { shopState = { tab: 'buy', line: pennyLine() }; renderShop(); }
function shopRow(id, special, bought) {
  const it = ITEMS[id];
  const p = priceOf(id);
  const gone = special && bought.includes(id);
  const worth = !gone && worthBuying(id);
  const info = `<img src="${icon(id)}" alt="">
    <div class="txt"><span class="nm" style="color:${RARITY[it.rarity].color}">${esc(it.name)}${worth ? (isGear(id) ? ' <span class="badge up">UPGRADE</span>' : ' <span class="badge new">NEW MOVE</span>') : ''}${count(id) ? ` <span class="have">have ${count(id)}</span>` : ''}</span>
    <span class="ds">${isGear(id) ? gearDescHtml(id) : esc(it.desc)}${it.type === 'box' ? ` <b style="color:var(--gold)">${boxLeft(id)} left until Penny restocks.</b>` : ''}</span></div>`;
  if (special) return `<div class="item srow one ${worth ? 'worth' : ''}">${info}
    <button class="act gold" data-act="buy" data-id="${id}" data-sp="1" ${gone || G.tokens < p ? 'disabled' : ''}>${gone ? 'Sold out' : p + ' tokens'}</button></div>`;
  const max = Math.min(Math.floor(G.tokens / p), boxLeft(id));
  return `<div class="item srow">${info}<div class="sbtns">
      <button class="act gold" data-act="buy" data-id="${id}" data-n="1" ${max < 1 ? 'disabled' : ''}>Buy 1 · ${p}</button>
      <button class="act gold" data-act="buy" data-id="${id}" data-n="5" ${max < 5 ? 'disabled' : ''}>Buy 5 · ${p * 5}</button>
      <button class="act gold" data-act="buy" data-id="${id}" data-n="max" ${max < 2 ? 'disabled' : ''}>Max${max >= 2 ? ' · ' + max : ''}</button></div></div>`;
}
// Penny's shelves, in the order they show. Each one folds open and shut.
const SHOP_CATS = [
  ['kit', 'Class supplies', (it) => !!it.kit],
  ['heal', 'Healing and food', (it) => it.type === 'food' || (it.type === 'potion' && (it.heal || it.healPct))],
  ['mana', 'Mana', (it) => it.type === 'potion' && it.mana],
  ['potion', 'Other potions', (it) => it.type === 'potion'],
  ['bomb', 'Bombs', (it) => it.type === 'bomb'],
  ['box', 'Loot boxes', (it) => it.type === 'box'],
  ['mat', 'Materials', (it) => !isGear(it.id) && !['scroll', 'potion', 'food', 'bomb', 'box'].includes(it.type)],
  ['gear', 'Gear: one of each', (it) => isGear(it.id)],
  ['scroll', 'Move scrolls: one of each', (it) => it.type === 'scroll'],
];
function shopCat(id) { const it = { ...ITEMS[id], id }; return SHOP_CATS.find(([, , f]) => f(it))[0]; }
// Buying or selling keeps your place in the list; the result shows as a note pinned above LEAVE SHOP.
// Penny only has 3 of each loot box per restock (she restocks on level up or a new floor).
const BOX_STOCK = 3;
function boxLeft(id) {
  if (ITEMS[id].type !== 'box') return Infinity;
  const k = stockKey() + ':' + id;
  return Math.max(0, BOX_STOCK - ((G.boxBuys && G.boxBuys[k]) || 0));
}
function renderShop(extra = '', keepScroll = true) {
  const scroll = keepScroll ? overlay.scrollTop : 0;
  const t = shopTier();
  const next = SHOP_TIERS[t + 1];
  const F = (key, title, n, inner, o = {}) => foldSec('shop_' + key, title, n, inner, { ...o, screen: 'shop' });
  let body;
  if (shopState.tab === 'buy') {
    const st = shopStock();
    const bought = G.shopBought[stockKey()] || [];
    const worth = st.specials.filter((id) => !bought.includes(id) && worthBuying(id)).sort((a, b) => gearScore(b) - gearScore(a));
    const rows = [...st.basics.map((id) => [id, false]), ...st.specials.filter((id) => !worth.includes(id)).map((id) => [id, true])];
    body = F('worth', 'Upgrades for you', worth.length,
      worth.length ? worth.map((id) => shopRow(id, true, bought)).join('') : '<p class="note-sm">Nothing here beats the gear and moves you already have.</p>',
      { color: 'gold', sub: 'Stronger than what you have' })
      + SHOP_CATS.map(([key, title]) => {
        const list = rows.filter(([id]) => shopCat(id) === key);
        if (!list.length) return '';
        return F(key, key === 'kit' ? esc(cls().name) + ' supplies' : title, list.length, list.map(([id, sp]) => shopRow(id, sp, bought)).join(''), { shutByDefault: !['heal', 'mana', 'kit'].includes(key), sub: key === 'kit' ? 'Made for your class' : '' });
      }).join('')
      + `<button class="btn gold" data-act="restock" ${G.tokens < restockCost() ? 'disabled' : ''}>RESTOCK GEAR AND SCROLLS · ${restockCost()} TOKENS</button>`;
  } else if (shopState.tab === 'gym') {
    const cap = trainCap();
    body = `<p class="shop-info">Penny's cousin runs a gym in the back. Every session makes you stronger for good. Each one costs more than the last. On Floor ${G.floor} you can do up to ${cap} sessions of each.</p>
      <div class="items">${Object.entries(TRAIN).map(([k, t]) => {
        const n = (G.train && G.train[k]) || 0, c = trainCost(k), full = n >= cap;
        return `<div class="item srow one"><div class="txt"><span class="nm" style="color:var(--gold)">${esc(t.name)} <span class="have">${n}/${cap}</span></span><span class="ds">${esc(t.desc)} for good. You have +${n * t.gain} ${STAT_NAMES[k]} from training.</span></div>
          <button class="act gold" data-act="train" data-id="${k}" ${full || G.tokens < c ? 'disabled' : ''}>${full ? 'Max for now' : c + ' tokens'}</button></div>`;
      }).join('')}</div>`;
  } else {
    const ids = G.order.filter((id) => sellableCount(id) > 0);
    const junk = junkList().filter((id) => sellableCount(id) > 0);
    const jv = junk.reduce((a, id) => a + sellableCount(id) * sellPrice(id), 0);
    const boundIds = G.order.filter((id) => boundCount(id) > 0 && !ITEMS[id].nosell);
    const sellRow = (id) => {
      const it = ITEMS[id];
      return `<div class="item srow"><img src="${icon(id)}" alt="">
        <div class="txt"><span class="nm" style="color:${RARITY[it.rarity].color}">${esc(it.name)} x${count(id)}${junk.includes(id) ? ' <span class="junk-tag">JUNK</span>' : ''}</span><span class="ds">${isGear(id) ? esc(SLOT_NAMES[it.type] + ': ' + statText(id)) : esc(it.desc)}${boundCount(id) ? ` <b style="color:var(--pink)">${boundCount(id)} from shop boxes can't be sold.</b>` : ''}</span></div>
        <div class="sbtns"><button class="act" data-act="sell" data-id="${id}" data-n="1">Sell 1 · ${sellPrice(id)}</button>${sellableCount(id) > 1 ? `<button class="act" data-act="sell" data-id="${id}" data-n="all">Sell all ${sellableCount(id)} · ${sellPrice(id) * sellableCount(id)}</button>` : ''}</div></div>`;
    };
    // Same groups as the Bag, so things are where you expect them. Junk comes first.
    const order = [10, 0.5, ...GROUPS.map((_, i) => i).filter((i) => i !== 10 && i !== 11)];
    const groups = order.map((g) => {
      const list = ids.filter((id) => itemGroup(id) === g);
      if (!list.length) return '';
      return F('sell' + g, groupName(g), list.length, list.map(sellRow).join(''), { color: g === 10 ? 'gold' : '', shutByDefault: g !== 10 });
    }).join('');
    body = `${junk.length ? `<button class="btn gold" data-act="selljunk">SELL ALL JUNK: ${junk.reduce((a, id) => a + sellableCount(id), 0)} ITEMS FOR ${jv} TOKENS</button>` : ''}
      <p class="shop-info">Junk is gear weaker than what you wear in that slot, spare copies of gear you wear, and scrolls for moves you know. Crafting materials are never junk. Gear you are wearing is not listed.${boundIds.length ? ` <b style="color:var(--pink)">Penny won't buy back the ${boundIds.reduce((a, id) => a + boundCount(id), 0)} items that came out of her own boxes.</b> Use them, craft with them, or break gear down into Scrap at the bench.` : ''}</p>
      ${groups || '<p class="muted">Nothing to sell.</p>'}`;
  }
  showOverlay(`
    <div class="row-between"><h2>PENNY'S PAWN</h2><span class="tok">${G.tokens} tokens</span></div>
    <div class="penny-mini"><img src="${sprite('shop').toDataURL()}" alt=""><p><b style="color:var(--gold)">PENNY:</b> ${esc(shopState.line)}</p></div>
    <div class="tabs"><button class="tab ${shopState.tab === 'buy' ? 'on' : ''}" data-act="shoptab" data-id="buy">Buy</button><button class="tab ${shopState.tab === 'sell' ? 'on' : ''}" data-act="shoptab" data-id="sell">Sell</button><button class="tab ${shopState.tab === 'gym' ? 'on' : ''}" data-act="shoptab" data-id="gym">Gym</button><button class="tab" data-act="shopgear">My gear</button></div>
    ${shopState.tab === 'buy' ? `<p class="shop-info">Penny restocks when you level up or reach a new floor. ${next ? `More supplies and scrolls unlock on Floor ${next.floor} at level ${next.lvl}.` : 'Every shelf is open.'} Tap a shelf to open it.</p>` : ''}
    ${body}
    ${extra ? `<div class="shop-toast">${extra}</div>` : ''}
    <button class="btn grey" data-act="shopclose" style="position:sticky; bottom:0">LEAVE SHOP</button>`);
  overlay.scrollTop = scroll;
}
Object.assign(overlayHandlers, {
  shoptab: (_, b) => { shopState.tab = b.dataset.id; renderShop('', false); },
  shopgear: () => { gearState = { slot: null, from: 'shop' }; renderGear(); },
  buy: (_, b) => {
    const id = b.dataset.id;
    const p = priceOf(id);
    const special = b.dataset.sp === '1';
    const afford = Math.floor(G.tokens / p);
    const n = special ? 1 : Math.min(afford, boxLeft(id), b.dataset.n === 'max' ? afford : Number(b.dataset.n) || 1);
    if (n < 1) return;
    if (ITEMS[id].type === 'box') { G.boxBuys = G.boxBuys || {}; const k = stockKey() + ':' + id; G.boxBuys[k] = (G.boxBuys[k] || 0) + n; }
    G.tokens -= p * n;
    addItem(id, n, true);
    if (ITEMS[id].type === 'box') addBound(id, n);
    if (special) (G.shopBought[stockKey()] = G.shopBought[stockKey()] || []).push(id);
    questEvent('buy', n);
    updateHud();
    renderShop(equipNowHtml(id, 'shop') || `<p class="note good">Bought ${esc(ITEMS[id].name)}${n > 1 ? ' x' + n : ''} for ${p * n} tokens.</p>`);
  },
  sell: (_, b) => {
    const id = b.dataset.id;
    const spare = sellableCount(id);
    if (spare <= 0) return;
    const n = b.dataset.n === 'all' ? spare : 1;
    const price = sellPrice(id);
    G.tokens += price * n;
    removeItem(id, n, true);
    questEvent('sell', n);
    updateHud();
    renderShop(`<p class="note good">Sold ${esc(ITEMS[id].name)}${n > 1 ? ' x' + n : ''} for ${price * n} tokens.</p>`);
  },
  selljunk: () => {
    let v = 0;
    let sold = 0;
    for (const id of junkList()) { const n = sellableCount(id); if (n > 0) { v += n * sellPrice(id); sold += n; removeItem(id, n, true); } }
    G.tokens += v;
    if (sold) questEvent('sell', sold);
    updateHud();
    renderShop(`<p class="note good">Sold all junk for ${v} tokens.</p>`);
  },
  shopclose: () => { save(); hideOverlay(); renderControls(); },
  buyback: () => {
    let v = 0;
    for (const id of junkList()) { const n = sellableCount(id); if (n > 0) { v += n * sellPrice(id); removeItem(id, n, true); } }
    G.tokens += v;
    save();
    showFloorClear(`Sold your junk to the Patrons for ${v} tokens. You have ${G.tokens} tokens.`);
  },
  downstairs: () => goDownstairs(),
  restock: () => {
    const c = restockCost();
    if (G.tokens < c) return;
    G.tokens -= c;
    const k = G.floor + ':' + G.lvl;
    G.restock = { key: k, n: G.restock && G.restock.key === k ? G.restock.n + 1 : 1 };
    updateHud();
    renderShop(`<p class="note good">Penny wheels out a fresh cart. That cost ${c} tokens.</p>`);
  },
  train: (_, b) => {
    const k = b.dataset.id, c = trainCost(k);
    if (!TRAIN[k] || G.tokens < c || ((G.train && G.train[k]) || 0) >= trainCap()) return;
    const before = stats();
    G.tokens -= c;
    G.train = G.train || {};
    G.train[k] = (G.train[k] || 0) + 1;
    questEvent('train');
    if (k === 'maxHp') G.hp = Math.min(stats().maxHp, G.hp + TRAIN[k].gain);
    if (k === 'maxMp') G.mp = Math.min(stats().maxMp, G.mp + TRAIN[k].gain);
    updateHud();
    renderShop(`<p class="note good">${esc(TRAIN[k].name)} done: ${STAT_NAMES[k]} ${before[k]} → ${stats()[k]}. That cost ${c} tokens.</p>`);
    save();
  },
});

// ---------- Crafting bench: recipes unlock as you level up ----------
function recipeNeed(r) {
  const need = { ...r.need };
  if (hasPerk('tinkerer')) {
    const junkKeys = Object.keys(need).filter((k) => ITEMS[k].type === 'junk').sort((a, b) => need[b] - need[a]);
    const total = Object.values(need).reduce((a, b) => a + b, 0);
    if (junkKeys.length && total > 1) { need[junkKeys[0]]--; if (!need[junkKeys[0]]) delete need[junkKeys[0]]; }
  }
  return need;
}
function canCraft(r) {
  if (G.lvl < r.lvl || G.tokens < (r.tokens || 0)) return false;
  return Object.entries(recipeNeed(r)).every(([id, n]) => count(id) >= n);
}
// How many times you can make this recipe with what you have right now.
function maxCraft(r) {
  if (G.lvl < r.lvl) return 0;
  let n = r.tokens ? Math.floor(G.tokens / r.tokens) : Infinity;
  for (const [id, k] of Object.entries(recipeNeed(r))) n = Math.min(n, Math.floor(count(id) / k));
  return n === Infinity ? 0 : n;
}
function craftTimes(r, times) {
  for (let i = 0; i < times && canCraft(r); i++) {
    for (const [id, n] of Object.entries(recipeNeed(r))) removeItem(id, n);
    G.tokens -= r.tokens || 0;
    addItem(r.out, 1, true);
    if (!G.crafted) { G.crafted = 0; bookie('Arts and crafts on a death show. The Patrons find it adorable.'); }
    G.crafted++;
    questEvent('craft', 1, { ctype: recipeType(r) });
  }
}
let benchTab = 'craft';
// Crafting recipes are grouped by what they make. Food sits with potions since both heal.
const CRAFT_TYPES = [{ id: 'potion', name: 'Potions' }, { id: 'bomb', name: 'Bombs' }, { id: 'gear', name: 'Gear' }];
function recipeType(r) {
  const t = ITEMS[r.out].type;
  if (t === 'bomb') return 'bomb';
  if (isGear(r.out)) return 'gear';
  return 'potion';
}
let craftType = 'all';
function openBench() { moveHeld = null; renderBench(); }
function benchTabs() {
  return `<div class="tabs"><button class="tab ${benchTab === 'craft' ? 'on' : ''}" data-act="benchtab" data-id="craft">Crafting</button><button class="tab ${benchTab === 'upgrade' ? 'on' : ''}" data-act="benchtab" data-id="upgrade">Upgrade</button><button class="tab ${benchTab === 'enchant' ? 'on' : ''}" data-act="benchtab" data-id="enchant">Enchant</button><button class="tab ${benchTab === 'salvage' ? 'on' : ''}" data-act="benchtab" data-id="salvage">Break down</button></div>`;
}
function renderUpgrade(extra = '') {
  const ids = G.order.filter((id) => isGear(id) && count(id) > 0).sort((a, b) => (isEquipped(b) - isEquipped(a)) || gearScore(b) - gearScore(a));
  const rows = ids.map((id) => {
    const it = ITEMS[id];
    const lvl = upgLevel(id);
    const maxed = lvl >= upgCap();
    let body;
    if (maxed) body = `<span class="need"><span class="ok">${lvl >= UPG_MAX ? 'Fully upgraded' : `Max for Floor ${G.floor} (+${upgCap()}). Deeper floors allow more.`}</span></span>`;
    else {
      const c = upgCost(id);
      const gains = Object.keys(STAT_NAMES).filter((k) => (it[k] || 0) > 0).map((k) => `<span class="delta up">▲+${upgBonus(id, k, lvl + 1) - upgBonus(id, k, lvl)} ${STAT_NAMES[k]}</span>`).join(' ');
      const need = Object.entries(c.need).map(([m, n]) => `<span class="${count(m) >= n ? 'ok' : 'no'}">${esc(ITEMS[m].name)} ${Math.min(count(m), n)}/${n}</span>`);
      const sn = scrapNeeded(c);
      if (sn) need.push(sn > scrapLimit(c) ? `<span class="no">Scrap can cover only ${scrapLimit(c)} of these</span>` : `<span class="${count('j_scrap') >= sn ? 'ok' : 'no'}">or Scrap ${Math.min(count('j_scrap'), sn)}/${sn}</span>`);
      need.push(`<span class="${G.tokens >= c.tokens ? 'ok' : 'no'}">${c.tokens} tokens</span>`);
      body = `<span class="ds">Next: ${gains}</span><span class="need">Needs: ${need.join(', ')}</span>`;
    }
    return `<div class="item ${isEquipped(id) ? 'on' : ''}"><img src="${icon(id)}" alt="">
      <div class="txt"><span class="nm" style="color:${RARITY[it.rarity].color}">${esc(itemName(id))}${isEquipped(id) ? ' <span class="equipped">EQUIPPED</span>' : ''}</span>
      <span class="ds">${esc(SLOT_NAMES[it.type])}: ${esc(statText(id))} · <span class="pips">${'■'.repeat(lvl)}${'□'.repeat(Math.max(0, upgCap() - lvl))}</span></span>${body}</div>
      <button class="act gold" data-act="upgrade" data-id="${id}" ${canUpgrade(id) ? '' : 'disabled'}>${maxed ? 'MAX' : '+' + (lvl + 1)}</button></div>`;
  }).join('') || '<p class="muted">You have no gear to upgrade yet.</p>';
  showOverlay(`
    <div class="row-between"><h2>WORKBENCH</h2><span class="tok">${G.tokens} tokens</span></div>
    ${benchTabs()}
    <p class="muted" style="font-size:15px">Make your gear stronger. Each upgrade adds 10% to every stat on the item. On Floor ${G.floor} you can go up to +${upgCap()}; deeper floors allow more, up to +${UPG_MAX}. Scrap can fill in for up to half the materials. Upgrades apply to every copy of that item you own.</p>
    <div class="items">${rows}</div>
    ${toastHtml(extra)}
    <button class="btn grey" data-act="benchclose" style="position:sticky; bottom:0">LEAVE BENCH</button>`, 'bench');
}
// Enchant tab: pick a piece of gear, then pick an enchantment. A new one replaces the old one.
let enchPick = null;
function renderEnchant(extra = '') {
  const c = enchCost();
  const costHtml = `<span class="${count('j_dust') >= c.dust ? 'ok' : 'no'}">Glow Dust ${Math.min(count('j_dust'), c.dust)}/${c.dust}</span>, <span class="${G.tokens >= c.tokens ? 'ok' : 'no'}">${c.tokens} tokens</span>`;
  let body;
  if (enchPick && isGear(enchPick) && count(enchPick) > 0) {
    const id = enchPick, it = ITEMS[id], cur = enchOf(id);
    const opts = enchantsHere().map(([eid, d]) => {
      const x = { e: eid, f: Math.max(1, G.floor || 1) };
      const same = cur && cur.e === eid && (cur.f || 1) >= x.f;
      return `<div class="item"><div class="txt"><span class="nm" style="color:var(--cyan)">✦ ${esc(d.name)}</span><span class="ds">${esc(enchDesc(x))}</span></div>
        <button class="act purple" data-act="enchant" data-id="${eid}" ${!same && canEnchant() ? '' : 'disabled'}>${same ? 'Has it' : 'Enchant'}</button></div>`;
    }).join('');
    const later = Object.values(ENCHANTS).filter((d) => d.floor > Math.max(1, G.floor || 1));
    body = `<div class="item on"><img src="${icon(id)}" alt=""><div class="txt"><span class="nm" style="color:${RARITY[it.rarity].color}">${esc(itemName(id))}</span>
      <span class="ds">${esc(SLOT_NAMES[it.type])}: ${esc(statText(id))}</span>
      <span class="need">${cur ? `Now: <span class="ok">✦ ${esc(ENCHANTS[cur.e].name)} (${esc(enchDesc(cur))})</span>. A new enchantment replaces it.` : 'No enchantment yet.'}</span></div></div>
      <p class="muted" style="font-size:14px;margin:0">Each costs ${costHtml}.</p>
      <div class="items">${opts}</div>
      ${later.length ? `<p class="muted" style="font-size:14px">Deeper floors unlock: ${later.map((d) => `${esc(d.name)} (Floor ${d.floor})`).join(', ')}.</p>` : ''}
      <button class="btn grey" data-act="enchback">PICK ANOTHER ITEM</button>`;
  } else {
    enchPick = null;
    const ids = G.order.filter((id) => isGear(id) && count(id) > 0).sort((a, b) => (isEquipped(b) - isEquipped(a)) || gearScore(b) - gearScore(a));
    body = `<div class="items">${ids.map((id) => {
      const it = ITEMS[id], cur = enchOf(id);
      return `<div class="item ${isEquipped(id) ? 'on' : ''}"><img src="${icon(id)}" alt="">
        <div class="txt"><span class="nm" style="color:${RARITY[it.rarity].color}">${esc(itemName(id))}${isEquipped(id) ? ' <span class="equipped">EQUIPPED</span>' : ''}</span>
        <span class="need">${cur ? `<span class="ok">✦ ${esc(ENCHANTS[cur.e].name)}: ${esc(enchDesc(cur))}</span>` : '<span class="muted">No enchantment</span>'}</span></div>
        <button class="act purple" data-act="enchpick" data-id="${id}">${cur ? 'Change' : 'Choose'}</button></div>`;
    }).join('') || '<p class="muted">You have no gear to enchant yet.</p>'}</div>`;
  }
  showOverlay(`
    <div class="row-between"><h2>WORKBENCH</h2><span class="tok">${count('j_dust')} Dust · ${G.tokens} tokens</span></div>
    ${benchTabs()}
    <p class="muted" style="font-size:15px">Enchant your gear with <b style="color:var(--cyan)">Glow Dust</b> (mobs, boxes, Penny, and breaking down silver or better gear). Each piece holds one enchantment, on every copy you own. Enchantments are stronger on deeper floors, so re-enchant as you go down.</p>
    ${body}
    ${toastHtml(extra)}
    <button class="btn grey" data-act="benchclose" style="position:sticky; bottom:0">LEAVE BENCH</button>`, 'bench');
}
Object.assign(overlayHandlers, {
  enchpick: (_, b) => { enchPick = b.dataset.id; renderEnchant(); overlay.scrollTop = 0; },
  enchback: () => { enchPick = null; renderEnchant(); overlay.scrollTop = 0; },
  enchant: (_, b) => {
    const id = enchPick, eid = b.dataset.id;
    if (!id || !ENCHANTS[eid] || ENCHANTS[eid].floor > Math.max(1, G.floor || 1) || !canEnchant()) return;
    const c = enchCost();
    const before = stats();
    removeItem('j_dust', c.dust);
    G.tokens -= c.tokens;
    G.ench = G.ench || {};
    G.ench[id] = { e: eid, f: Math.max(1, G.floor || 1) };
    const s2 = stats();
    G.hp = Math.min(s2.maxHp, G.hp + Math.max(0, s2.maxHp - before.maxHp));
    G.mp = Math.min(s2.maxMp, G.mp + Math.max(0, s2.maxMp - before.maxMp));
    say(`Enchanted <span class="loot">${esc(itemName(id))}</span> with <b>${esc(ENCHANTS[eid].name)}</b>!`);
    bookie(R.pick(['Sparkly! The Patrons love a little glitter.', 'Magic on a budget. Very on brand.', 'That thing is glowing now. Probably safe.']));
    questEvent('enchant');
    updateHud();
    save();
    renderEnchant(`<div class="reveal"><p class="note good">${esc(itemName(id))} is now ✦ ${esc(ENCHANTS[eid].name)}: ${esc(enchDesc(G.ench[id]))}.</p></div>`);
  },
});
// Break down: turn spare gear (including shop-box gear you can't sell) into Scrap for upgrades.
let movePick = null;
function renderMovePick(extra = '') {
  const from = movePick, it = ITEMS[from], cur = enchOf(from);
  const rows = moveTargets(from).map((id) => {
    const p = movePlan(from, id), t = ITEMS[id];
    const what = [p.gain > 0 ? `<span class="ok">${upgLevel(id) ? `+${upgLevel(id)} ➜ ` : ''}+${p.lvl}</span>` : '', p.ench ? `<span class="ok">✦ ${esc(ENCHANTS[cur.e].name)}</span>` : ''].filter(Boolean).join(' and ');
    return `<div class="item ${isEquipped(id) ? 'on' : ''}"><img src="${icon(id)}" alt="">
      <div class="txt"><span class="nm" style="color:${RARITY[t.rarity].color}">${esc(itemName(id))}${isEquipped(id) ? ' <span class="equipped">EQUIPPED</span>' : ''}</span>
      <span class="ds">${esc(statText(id))}</span>
      <span class="need">Gets ${what}</span></div>
      <button class="act gold" data-act="movego" data-id="${id}">Move</button></div>`;
  }).join('') || `<p class="muted">You have no other ${esc(SLOT_NAMES[it.type]).toLowerCase()} gear that would gain from this.</p>`;
  const p0 = movePlan(from, from);
  showOverlay(`
    <div class="row-between"><h2>WORKBENCH</h2><span class="tok">${count('j_scrap')} Scrap</span></div>
    ${benchTabs()}
    <div class="item on"><img src="${icon(from)}" alt=""><div class="txt"><span class="nm" style="color:${RARITY[it.rarity].color}">${esc(itemName(from))}${count(from) > 1 ? ' x' + count(from) : ''}</span>
      <span class="ds">${esc(SLOT_NAMES[it.type])}: ${esc(statText(from))}</span></div></div>
    <p class="muted" style="font-size:15px">Pick the gear that gets this item's upgrades${cur ? ' and enchantment' : ''}. ${count(from) > 1 ? `All ${count(from)} copies` : 'The old piece'} will be broken down for ${p0.n * (SCRAP_YIELD[it.rarity] || 1)} Scrap${p0.dust ? ` and ${p0.dust} Glow Dust` : ''}. Upgrades go up to +${upgCap()} on Floor ${G.floor}. An enchantment only moves to gear that has none.</p>
    <div class="items">${rows}</div>
    ${extra ? `<div class="shop-toast">${extra}</div>` : ''}
    <button class="btn grey" data-act="moveback">BACK</button>
    <button class="btn grey" data-act="benchclose" style="position:sticky; bottom:0">LEAVE BENCH</button>`, 'benchmove');
}
function renderSalvage(extra = '') {
  if (movePick && canMoveFrom(movePick)) return renderMovePick(extra);
  movePick = null;
  const ids = G.order.filter((id) => isGear(id) && spareCopies(id) > 0).sort((a, b) => (boundCount(b) > 0) - (boundCount(a) > 0) || isJunk(b) - isJunk(a) || gearScore(a) - gearScore(b));
  const rows = ids.map((id) => {
    const it = ITEMS[id], n = spareCopies(id), y = scrapFor(id);
    return `<div class="item"><img src="${icon(id)}" alt="">
      <div class="txt"><span class="nm" style="color:${RARITY[it.rarity].color}">${esc(itemName(id))} x${n}${isJunk(id) ? ' <span class="junk-tag">JUNK</span>' : ''}</span>
      <span class="ds">${esc(SLOT_NAMES[it.type])}: ${esc(statText(id))}${boundCount(id) ? ` <b style="color:var(--pink)">${Math.min(n, boundCount(id))} from shop boxes</b>` : ''}</span>
      <span class="need">Gives <span class="ok">${y} Scrap</span> each${canMoveFrom(id) && moveTargets(id).length ? ` · or <span class="ok">move its ${[upgLevel(id) ? '+' + upgLevel(id) : '', enchOf(id) ? 'enchantment' : ''].filter(Boolean).join(' and ')}</span> to newer gear` : ''}</span></div>
      <div class="craft-btns">${canMoveFrom(id) && moveTargets(id).length ? `<button class="act gold" data-act="movepick" data-id="${id}">Move ${upgLevel(id) ? '+' + upgLevel(id) : '✦'}</button>` : ''}<button class="act purple" data-act="salvage" data-id="${id}" data-n="1">Break 1</button>
      ${n > 1 ? `<button class="act purple" data-act="salvage" data-id="${id}" data-n="all">All ${n} · ${y * n}</button>` : ''}</div></div>`;
  }).join('') || '<p class="muted">No spare gear to break down. Gear you are wearing is never listed.</p>';
  showOverlay(`
    <div class="row-between"><h2>WORKBENCH</h2><span class="tok">${count('j_scrap')} Scrap</span></div>
    ${benchTabs()}
    <p class="muted" style="font-size:15px">Break spare gear down into <b style="color:var(--gold)">Scrap</b>. On the Upgrade tab, Scrap fills in for up to half of the materials an upgrade needs. Rarer gear gives more: common 1, rusty 2, silver 3, gold 5, patron 8, plus 1 per upgrade level. Silver and better gear also gives <b style="color:var(--cyan)">Glow Dust</b> for enchanting. Replaced an upgraded piece? Tap <b style="color:var(--gold)">Move</b> to break it down and pass its upgrades and enchantment to your new gear of the same kind.</p>
    <div class="items">${rows}</div>
    ${extra ? `<div class="shop-toast">${extra}</div>` : ''}
    <button class="btn grey" data-act="benchclose" style="position:sticky; bottom:0">LEAVE BENCH</button>`, 'bench');
}
function renderBench(extra = '') {
  if (benchTab === 'upgrade') return renderUpgrade(extra);
  if (benchTab === 'enchant') return renderEnchant(extra);
  if (benchTab === 'salvage') return renderSalvage(extra);
  const sorted = RECIPES.slice().sort((a, b) => (canCraft(b) - canCraft(a)) || ((G.lvl >= b.lvl) - (G.lvl >= a.lvl)) || a.lvl - b.lvl);
  const inType = (t) => sorted.filter((r) => recipeType(r) === t);
  const typeTabs = `<div class="tabs grid4">${['all', ...CRAFT_TYPES.map((t) => t.id)].map((t) => {
    const list = t === 'all' ? sorted : inType(t);
    const n = list.filter(canCraft).length;
    const label = t === 'all' ? 'All' : CRAFT_TYPES.find((x) => x.id === t).name;
    return `<button class="tab ${craftType === t ? 'on' : ''}" data-act="crafttype" data-id="${t}">${label}${n ? ` <span class="ok">${n}</span>` : ''}</button>`;
  }).join('')}</div>`;
  // All shows every type under its own heading; a type tab shows just that type.
  const order = craftType === 'all' ? CRAFT_TYPES.flatMap((t) => inType(t.id).map((r, i) => ({ r, head: i === 0 ? t.name : '' }))) : inType(craftType).map((r) => ({ r, head: '' }));
  const rows = order.map(({ r, head }) => {
    const it = ITEMS[r.out];
    const locked = G.lvl < r.lvl;
    const need = Object.entries(recipeNeed(r)).map(([id, n]) => `<span class="${count(id) >= n ? 'ok' : 'no'}">${esc(ITEMS[id].name)} ${Math.min(count(id), n)}/${n}</span>`);
    if (r.tokens) need.push(`<span class="${G.tokens >= r.tokens ? 'ok' : 'no'}">${r.tokens} tokens</span>`);
    return `${head ? `<div class="item-group">${head}</div>` : ''}<div class="item ${locked ? 'locked' : ''}"><img src="${icon(r.out)}" alt="">
      <div class="txt"><span class="nm" style="color:${RARITY[it.rarity].color}">${esc(it.name)}</span>
      <span class="ds">${isGear(r.out) ? gearDescHtml(r.out) : esc(it.desc)}</span>
      <span class="need">${locked ? `Unlocks at level ${r.lvl}` : 'Needs: ' + need.join(', ')}</span></div>
      <div class="craft-btns"><button class="act purple" data-act="craft" data-id="${RECIPES.indexOf(r)}" ${canCraft(r) ? '' : 'disabled'}>${locked ? 'Lv ' + r.lvl : 'Craft'}</button>
      ${maxCraft(r) > 1 ? `<button class="act gold" data-act="craftmax" data-id="${RECIPES.indexOf(r)}">Max x${maxCraft(r)}</button>` : ''}</div></div>`;
  }).join('');
  const ready = RECIPES.filter(canCraft).length;
  showOverlay(`
    <div class="row-between"><h2>WORKBENCH</h2><span class="muted" style="font-size:14px">${ready} ready to make</span></div>
    ${benchTabs()}
    ${typeTabs}
    <p class="muted" style="font-size:15px">Mobs drop crafting materials. Bash them together into gear, potions and bombs. New recipes unlock as you level up.${hasPerk('tinkerer') ? ' Tinkerer: every recipe needs one less material.' : ''}</p>
    <div class="items">${rows || '<p class="muted">No recipes of this type yet.</p>'}</div>
    ${toastHtml(extra)}
    <button class="btn grey" data-act="benchclose" style="position:sticky; bottom:0">LEAVE BENCH</button>`, 'bench');
}
Object.assign(overlayHandlers, {
  craft: (_, b) => {
    const r = RECIPES[Number(b.dataset.id)];
    if (!r || !canCraft(r)) return;
    craftTimes(r, 1);
    say(`Made <span class="loot">${esc(ITEMS[r.out].name)}</span>`);
    updateHud();
    renderBench(`<div class="reveal">${equipNowHtml(r.out, 'bench') || `<p class="note good">You made ${esc(ITEMS[r.out].name)}!</p>`}</div>`);
  },
  movepick: (_, b) => { if (canMoveFrom(b.dataset.id)) { movePick = b.dataset.id; renderSalvage(); } },
  moveback: () => { movePick = null; renderSalvage(); },
  movego: (_, b) => {
    const from = movePick, to = b.dataset.id;
    const oldName = from && itemName(from);
    const p = from && moveUpgrades(from, to);
    if (!p) return;
    movePick = null;
    say(`Broke down ${esc(oldName)} and moved its ${[p.gain > 0 ? 'upgrades' : '', p.ench ? 'enchantment' : ''].filter(Boolean).join(' and ')} to <span class="loot">${esc(itemName(to))}</span>.`);
    bookie(R.pick(['Out with the old, in with the shiny. Recycling is so in this season.', 'Hand-me-down power! The Patrons love a thrifty crawler.', 'Nothing wasted. Except maybe your dignity.']));
    updateHud();
    save();
    renderSalvage(`<p class="note good">${esc(itemName(to))}: ${esc(statText(to))}${p.scrap ? ` · +${p.scrap} Scrap` : ''}${p.dust ? ` · +${p.dust} Glow Dust` : ''}</p>`);
  },
  benchtab: (_, b) => { benchTab = b.dataset.id; enchPick = null; movePick = null; renderBench(); },
  crafttype: (_, b) => { craftType = b.dataset.id; renderBench(); },
  salvage: (_, b) => {
    const id = b.dataset.id;
    const spare = spareCopies(id);
    if (!isGear(id) || spare <= 0) return;
    const n = b.dataset.n === 'all' ? spare : 1;
    const y = scrapFor(id) * n;
    const dust = (DUST_YIELD[ITEMS[id].rarity] || 0) * n;
    removeItem(id, n);
    addItem('j_scrap', y, true);
    if (dust) addItem('j_dust', dust, true);
    questEvent('salvage', n);
    say(`Broke down ${esc(ITEMS[id].name)}${n > 1 ? ' x' + n : ''} into <span class="loot">${y} Scrap${dust ? ` and ${dust} Glow Dust` : ''}</span>.`);
    renderSalvage(`<p class="note good">+${y} Scrap (you have ${count('j_scrap')}).</p>`);
  },
  upgrade: (_, b) => {
    const id = b.dataset.id;
    if (!canUpgrade(id)) return;
    const c = upgCost(id);
    const scrap = scrapNeeded(c);
    for (const [m, n] of Object.entries(c.need)) { const have = Math.min(count(m), n); if (have) removeItem(m, have); }
    if (scrap) removeItem('j_scrap', scrap);
    G.tokens -= c.tokens;
    const before = stats();
    G.upg = G.upg || {};
    G.upg[id] = upgLevel(id) + 1;
    questEvent('upgrade');
    const s2 = stats();
    G.hp = Math.min(s2.maxHp, G.hp + Math.max(0, s2.maxHp - before.maxHp));
    G.mp = Math.min(s2.maxMp, G.mp + Math.max(0, s2.maxMp - before.maxMp));
    say(`Upgraded <span class="loot">${esc(itemName(id))}</span>!`);
    if (G.upg[id] === upgCap()) bookie(upgCap() >= UPG_MAX ? 'Maxed out! The Patrons respect a crawler who does their homework.' : `That's as far as it goes on this floor. Find better gear deeper down.`);
    updateHud();
    renderBench(`<div class="reveal"><p class="note good">${esc(itemName(id))}: ${esc(statText(id))}</p></div>`);
  },
  craftmax: (_, b) => {
    const r = RECIPES[Number(b.dataset.id)];
    const n = r ? maxCraft(r) : 0;
    if (!n) return;
    craftTimes(r, n);
    say(`Made <span class="loot">${esc(ITEMS[r.out].name)} x${n}</span>`);
    updateHud();
    renderBench(`<div class="reveal">${equipNowHtml(r.out, 'bench') || `<p class="note good">You made ${n} ${esc(ITEMS[r.out].name)}!</p>`}</div>`);
  },
  benchclose: () => { save(); hideOverlay(); renderControls(); },
});

// ---------- Map ----------
const TUT_LINES = {
  start: 'Welcome to practice! Use the arrows to walk. The little map in the corner only shows places you have found. Brown boxes on it are safe rooms.',
  chest: 'See that chest? Walk into it to grab the loot box inside.',
  gotbox: 'Loot boxes can only be opened in a safe room. Keep heading right.',
  mob: 'That Training Rat is a mob. Walk into it to fight. Mobs throw things at you, so watch the screen.',
  battle: 'Your buttons say exactly what you will do. Tap SWING or PUNCH to attack. Hurt mobs may beg: sparing or finishing them changes how people treat you.',
  safe: 'A safe room! Mobs cannot come in and your game saves here. Open your Bag: tap Open all for your boxes, then Learn the scroll. Tap Gear to wear what you find. The striped cart is Penny\'s shop, the bench is for crafting, and the bed heals you for free.',
  stairs: 'Real floors are huge and have two bosses. Beat both to unlock the stairs. This exit is free. Walk onto it when you are ready!',
};
function tut(step) {
  if (!FL || !FL.tutorial || G.tutSeen[step]) return;
  G.tutSeen[step] = true;
  bookie(TUT_LINES[step]);
}

function enterMap(fresh) {
  mode = 'map';
  B = null; prompt = null;
  hideOverlay();
  $('hud').hidden = false;
  heroDraw = { x: G.pos.x * 16, y: G.pos.y * 16 };
  walk = null; keysDown = []; moveHeld = null;
  clearLog();
  reveal();
  if (FL.tutorial) {
    tut('start');
  } else if (fresh) {
    bookie(G.floor >= 2 ? `Welcome to Floor ${G.floor}: ${fd().name.toUpperCase()}! New mobs, new bosses, same terrible odds.` : R.pick(BOOKIE.welcome));
    say(`<b>Floor rule: ${esc(FL.rule.name).toUpperCase()}.</b> ${esc(FL.rule.text)}`);
    if (G.floor >= 2) say('4 stages, left to right. Beat each Gatekeeper to open the next stage. Both bosses and the stairs are in Stage 4.');
  } else {
    bookie('Welcome back, ' + G.name + '. The cameras never stopped rolling.');
  }
  if (G.upgNote) { say(`<b>${esc(G.upgNote)}</b>`); G.upgNote = ''; }
  flushUnlockNotes();
  // Playtest: new heroes got 5 messages at once. The NEXT STEP bar at the top now does the pointing,
  // and the skull tip waits until the first mob spots you.
  if (!FL.tutorial && !questState().intro) G.q.intro = true;
  updateHud();
  renderControls();
  // A class swap waits until it is picked, even if the game is closed on the swap screen.
  if (G.classChangeOffer && !FL.tutorial) offerClassChange();
}

// ---------- Class and race swap (start of Floor 3) ----------
// The hero can pick any class and any race, or keep what they have. Level, gear, spells and bag all stay.
// A new class move starts over at Lv 1. Odds and how people first felt about you don't change.
let swapPick = null, swapRace = null;
function offerClassChange() { swapPick = null; swapRace = null; showClassSwap(); }
function showClassSwap() {
  const cur = cls(), curR = race();
  const c = byId(CLASSES, swapPick) || cur;
  const r = byId(RACES, swapRace) || curR;
  const changed = c.id !== cur.id || r.id !== curR.id;
  const sch = (x) => x.cannot && x.cannot.length ? `No ${x.cannot.map((k) => SCHOOL_NAMES[k]).join(', ')}` : 'Any spell';
  const list = [cur, ...CLASSES.filter((x) => x.id !== cur.id).sort((x, y) => x.name.localeCompare(y.name))];
  const rlist = [curR, ...RACES.filter((x) => x.id !== curR.id).sort((x, y) => x.name.localeCompare(y.name))];
  const scroll = overlay.scrollTop;
  showOverlay(`
    <h2>NEW FLOOR, NEW YOU?</h2>
    <div class="bookie"><img src="${sprite('bookie').toDataURL()}" alt=""><p><b style="color:var(--pink)">BOOKIE:</b> The Patrons voted. You get ONE chance to change your class, your race, or both. Or stay a ${esc(curR.name)} ${esc(cur.name)}.</p></div>
    <div class="preview"><img src="${heroSprite(r, c, 'down', 0, G.sex).toDataURL()}" alt=""><div><p><b>${esc(r.name)} ${esc(c.name)}</b>${changed ? '' : ' <span class="muted">(current)</span>'}</p>
      <p class="muted" style="font-size:15px">${esc(c.desc)}</p>
      <p style="font-size:15px"><b style="color:var(--gold)">${esc(c.skill.name)}</b> (${c.skill.mp} MP): ${esc(c.skill.desc)}</p>
      <p style="font-size:14px;color:#ff8a8a">${esc(cannotText(c))}</p>
      <p class="muted" style="font-size:14px">${esc(modsText(c.mods))}</p>
      <p style="font-size:15px"><b style="color:var(--gold)">${esc(r.name)}:</b> ${esc(r.desc)}</p>
      <p class="muted" style="font-size:14px">${esc(modsText(r.mods))}</p></div></div>
    <p class="muted" style="font-size:14px">You keep your level, gear, spells and bag.${G.twists && (G.twists.race || G.twists.cls) ? ' A twist stays with the card it came on, so changing that class or race loses its twist.' : ''} A new class move starts at Lv 1. Spells you already know stay, even ones the new class can't learn.</p>
    <h2>CLASS</h2>
    <div class="cards">${list.map((x) => `<button class="card ${c.id === x.id ? 'sel' : ''}" data-act="swappick" data-id="${x.id}"><span class="nm">${esc(x.name)}${x.id === cur.id ? ' ★' : ''}</span><span class="ds">${esc(x.skill.name)} · ${esc(sch(x))}</span></button>`).join('')}</div>
    <h2>RACE</h2>
    <div class="cards">${rlist.map((x) => `<button class="card ${r.id === x.id ? 'sel' : ''}" data-act="swaprace" data-id="${x.id}"><span class="nm">${esc(x.name)}${x.id === curR.id ? ' ★' : ''}</span><span class="ds">${esc(modsText(x.mods))}</span></button>`).join('')}</div>
    <div class="grid2" style="position:sticky; bottom:0; background:var(--night); padding:8px 0"><button class="btn grey" data-act="swapkeep">KEEP ${esc(curR.name.toUpperCase())} ${esc(cur.name.toUpperCase())}</button>${changed ? `<button class="btn green" data-act="swapgo">BECOME ${esc(r.name.toUpperCase())} ${esc(c.name.toUpperCase())}</button>` : '<button class="btn" disabled>TAP A CLASS OR RACE</button>'}</div>`);
  overlay.scrollTop = scroll;
}
function finishClassSwap(id, raceId) {
  const old = cls(), oldR = race();
  const newCls = id && id !== old.id && byId(CLASSES, id);
  const newRace = raceId && raceId !== oldR.id && byId(RACES, raceId);
  if (newCls) {
    G.cls = id;
    if (G.twists) G.twists.cls = null; // a twist belongs to the card it was rolled on
    G.moveXp = G.moveXp || {};
    G.moveXp.class = 0;
    say(`<b>You are now a ${esc(cls().name)}!</b> New move: ${esc(cls().skill.name)}.`);
  }
  if (newRace) {
    G.race = raceId;
    if (G.twists) G.twists.race = null;
    say(`<b>You are now a ${esc(race().name)}!</b> ${esc(race().desc)}`);
  }
  if (newCls || newRace) {
    const s = stats();
    G.hp = Math.min(G.hp, s.maxHp); G.mp = Math.min(G.mp, s.maxMp);
    bookie(`From ${oldR.name} ${old.name} to ${race().name} ${cls().name}. The odds board just lit up.`);
  } else {
    say(`You stay a <b>${esc(oldR.name)} ${esc(old.name)}</b>.`);
  }
  G.classChangeOffer = false; G.classChanged = true; swapPick = null; swapRace = null;
  hideOverlay();
  updateHud();
  renderControls();
  save();
}
Object.assign(overlayHandlers, {
  swappick: (_, b) => { swapPick = b.dataset.id; showClassSwap(); },
  swaprace: (_, b) => { swapRace = b.dataset.id; showClassSwap(); },
  swapkeep: () => finishClassSwap(null, null),
  swapgo: () => finishClassSwap(swapPick, swapRace),
});

function renderControls() {
  if (prompt) {
    controls.innerHTML = `<div class="stack opts">${prompt.choices.map((c, i) => `<button class="btn ${c.color || ''} text" data-p="${i}" ${c.disabled ? 'disabled' : ''}>${esc(c.label)}</button>`).join('')}</div>`;
    // Re-fit the view so the message log moves out from over the choice buttons.
    fitView();
    textbox.scrollTop = textbox.scrollHeight;
    return;
  }
  if (mode === 'map') {
    controls.innerHTML = `<div class="small-row map-bar"><button class="chip" data-k="bag">Bag</button><button class="chip" data-k="gear">Gear</button><button class="chip${sneaking ? ' on' : ''}" data-k="sneak">${sneaking ? 'Sneaking' : 'Sneak'}</button><button class="chip" data-k="map">Map</button><button class="chip" data-k="quests">Quests${G && G.q && readyQuests().length ? `<b class="qbadge">${readyQuests().length}</b>` : ''}</button><button class="chip" data-k="menu">Pause</button></div>`;
  } else if (mode === 'battle') renderBattleControls();
  fitView();
}

function ask(text, choices) {
  if (text) say(text);
  prompt = { choices };
  renderControls();
}

controls.addEventListener('click', (e) => {
  const p = e.target.closest('[data-p]');
  if (p && prompt) {
    const c = prompt.choices[Number(p.dataset.p)];
    prompt = null;
    renderControls();
    c.fn && c.fn();
    return;
  }
  const k = e.target.closest('[data-k]');
  if (k && mode === 'map' && overlay.hidden) {
    if (k.dataset.k === 'bag') openBag();
    if (k.dataset.k === 'gear') openGear('map');
    if (k.dataset.k === 'menu') openMenu();
    if (k.dataset.k === 'map') openFullMap();
    if (k.dataset.k === 'sneak') setSneak(!sneaking);
    if (k.dataset.k === 'quests') openQuestLog();
  }
  const bb = e.target.closest('[data-b]');
  if (bb && mode === 'battle' && !bb.disabled) battleInput(bb.dataset.b, bb.dataset.arg);
});

// Tapping the NEXT STEP bar explains how to do the current quest.
$('hud-next').addEventListener('click', () => { if (nextTip) say('<b>How:</b> ' + esc(nextTip)); else bookie('Just follow the arrow, crawler.'); });
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
controls.addEventListener('pointerdown', (e) => {
  const d = e.target.closest('[data-dir]');
  if (!d) return;
  e.preventDefault();
  controls.querySelectorAll('.held').forEach((x) => x.classList.remove('held'));
  d.classList.add('held');
  moveHeld = d.dataset.dir;
  try { d.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
});
// Floating movement stick: on the map, touch anywhere on the lower part of the game screen and drag.
// The see-through stick appears under your thumb; let go and it fades back to its resting spot.
const stageEl = $('stage');
const fstick = document.createElement('div');
fstick.id = 'fstick';
fstick.innerHTML = '<div class="stick-ring"><span class="arw u">▲</span><span class="arw d">▼</span><span class="arw l">◀</span><span class="arw r">▶</span><div class="knob"></div></div>';
stageEl.appendChild(fstick);
let stickId = null;
function stickMove(e) {
  const st = fstick.firstChild;
  const r = st.getBoundingClientRect();
  let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const max = r.width * 0.32, len = Math.hypot(dx, dy);
  const k = len > max ? max / len : 1;
  st.querySelector('.knob').style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  moveHeld = len < r.width * 0.12 ? null : Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
  st.dataset.dir = moveHeld || '';
}
function stickEnd() {
  stickId = null; moveHeld = null;
  const st = fstick.firstChild;
  st.querySelector('.knob').style.transform = ''; st.dataset.dir = '';
  fstick.classList.remove('active');
  fstick.style.left = ''; fstick.style.top = '';
}
stageEl.addEventListener('pointerdown', (e) => {
  // A stick left over from a touch whose lift was missed (iPhone can drop it when a menu opens under the
  // finger) used to block every new touch, so the hero could never move again. A new touch takes over.
  if (stickId !== null && e.pointerId !== stickId) stickEnd();
  if (!$('app').classList.contains('fullview') || !canAct() || stickId !== null) return;
  const r = stageEl.getBoundingClientRect();
  if (e.clientY - r.top < r.height * 0.4) return; // the top of the screen is for the mini map and messages
  e.preventDefault();
  stickId = e.pointerId;
  try { stageEl.setPointerCapture(e.pointerId); } catch { /* fine */ }
  // Keep the whole stick on screen.
  const half = fstick.offsetWidth / 2;
  fstick.style.left = clamp(e.clientX - r.left, half, r.width - half) + 'px';
  fstick.style.top = clamp(e.clientY - r.top, half, r.height - half) + 'px';
  fstick.classList.add('active');
  stickMove(e);
});
stageEl.addEventListener('pointermove', (e) => { if (stickId !== null && e.pointerId === stickId) stickMove(e); });
// Listen on the whole window too, so a lift over a menu or outside the game screen still lets go of the stick.
['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => window.addEventListener(ev, (e) => { if (e.pointerId === stickId) stickEnd(); }, true));
window.addEventListener('touchend', (e) => { if (stickId !== null && e.touches.length === 0) stickEnd(); }, true);
window.addEventListener('touchcancel', () => { if (stickId !== null) stickEnd(); }, true);
stageEl.addEventListener('touchstart', (e) => { if ($('app').classList.contains('fullview')) e.preventDefault(); }, { passive: false });
// Sliding your thumb onto another arrow changes direction without lifting it.
controls.addEventListener('pointerover', (e) => {
  if (!moveHeld || !(e.buttons & 1) && e.pointerType === 'mouse') return;
  const d = e.target.closest('[data-dir]');
  if (!d || d.dataset.dir === moveHeld) return;
  controls.querySelectorAll('.held').forEach((x) => x.classList.remove('held'));
  d.classList.add('held');
  moveHeld = d.dataset.dir;
});
// iPhone Safari: holding a button must never start a text selection, magnifier or Copy menu.
const inField = (t) => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
controls.addEventListener('touchstart', (e) => { if (e.target.closest('[data-dir]')) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', (e) => { if (!inField(e.target)) e.preventDefault(); });
document.addEventListener('selectstart', (e) => { if (!inField(e.target)) e.preventDefault(); });
document.addEventListener('gesturestart', (e) => e.preventDefault());
const release = () => { moveHeld = null; controls.querySelectorAll('.held').forEach((x) => x.classList.remove('held')); };
window.addEventListener('pointerup', release);
window.addEventListener('pointercancel', release);

const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right' };
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (KEYS[e.key] && mode === 'map') {
    e.preventDefault();
    if (e.repeat) return;
    keysDown = keysDown.filter((k) => k !== KEYS[e.key]).concat(KEYS[e.key]);
    moveHeld = KEYS[e.key];
  }
  if ((e.key === ' ' || e.key === 'Enter') && canAct()) { interactAdjacent(); e.preventDefault(); }
  if (e.key === 'b' && canAct()) openBag();
  if (e.key === 'm' && canAct()) openFullMap();
  if (e.key === 'c' && canAct()) setSneak(!sneaking);
  if (e.key === 'Escape' && mode === 'map') { if (!overlay.hidden) { hideOverlay(); renderControls(); } else if (canAct()) openMenu(); }
});
window.addEventListener('keyup', (e) => {
  if (!KEYS[e.key]) return;
  keysDown = keysDown.filter((k) => k !== KEYS[e.key]);
  moveHeld = keysDown[keysDown.length - 1] || null;
});
window.addEventListener('blur', () => { keysDown = []; moveHeld = null; });
// Leaving the app pauses the game.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  recordPlay();
  flushStats();
  if (canAct()) openMenu();
});
// Play stats snapshot of the current hero (see stats.js).
function recordPlay() {
  if (!G || !FL) return;
  const add = statsAcc; statsAcc = 0;
  trackPlay(G, add, () => ({
    name: G.name, sex: G.sex, race: race().name, cls: cls().name, job: job().name, lvl: G.lvl,
    where: (G.daily ? `DAILY RUN ${G.daily} (score ${dailyScore()}) · ` : '') + (G.encore ? 'ENCORE · ' : '') + ((G.bets || []).length ? `${G.bets.length} bets · ` : '') + (G.floor === 0 ? 'Tutorial' : `Floor ${G.floor}${FL.stages && G.pos ? ', stage ' + (stageAt(FL, G.pos.x) + 1) + ' of ' + FL.stages.length : ''}${G.cleared ? ' (cleared)' : ''}`),
    deaths: G.deaths, kills: G.kills, spared: G.spared, boxes: G.boxesOpened, tokens: G.tokens, floor: G.floor,
    hp: Math.round(G.hp), maxHp: stats().maxHp, odds: oddsText(), cleared: !!G.cleared,
    status: G.hp <= 0 ? 'Down (reloading)' : mode === 'battle' || B ? 'In a fight' : FL.tutorial ? 'In the tutorial' : 'Exploring',
    bosses: `${G.bossesDead.length} of ${FL.bosses ? FL.bosses.length : 0} bosses beaten on this floor`,
    ach: Object.keys(G.ach || {}).map((k) => (ACHIEVEMENTS[k] ? ACHIEVEMENTS[k].name : k)),
  }));
}

// Size the game view. On the map the game fills the screen: the canvas gets as many rows of pixels
// as the screen's shape allows, the text box floats over the top of it, and only a small button bar sits below.
// Battles and menus keep the classic 240x160 view with the text box and buttons underneath.
function fitView() {
  const full = mode === 'map' && !prompt && !!G && !!FL;
  $('app').classList.toggle('fullview', full);
  if (!full && stickId !== null) stickEnd();
  let want = 160;
  // iPhone Safari does not always re-apply the CSS aspect ratio when leaving the full-screen map,
  // so the classic view gets an explicit height here: exactly 3:2, never stretched.
  if (!full) {
    const bw = stageEl.offsetWidth - stageEl.clientWidth;
    stageEl.style.height = Math.round(((stageEl.clientWidth || 240) * 160) / 240 + bw) + 'px';
  } else stageEl.style.height = '';
  if (full) {
    const w = stageEl.clientWidth || 240, h = stageEl.clientHeight || 160;
    want = clamp(Math.round((240 * h) / w), 160, 520);
    // Messages sit along the bottom of the game screen, below you, and fade out after a few seconds.
    const app = $('app');
    textbox.style.bottom = (app.clientHeight - (stageEl.offsetTop + stageEl.offsetHeight) + stageEl.clientTop + 6) + 'px';
  } else textbox.style.bottom = '';
  // The canvas has PX real pixels for every game pixel (sharper art); the game still thinks in 240 wide.
  if (canvas.height !== want * PX || canvas.width !== 240 * PX) { canvas.width = 240 * PX; canvas.height = want * PX; }
  ctx.setTransform(PX, 0, 0, PX, 0, 0); ctx.imageSmoothingEnabled = false;
  VH = want;
}
addEventListener('resize', () => fitView());

// Mobs notice you when they can see you: a clear line with no wall in the way, and close enough.
// Awake mobs see 6 tiles, or 3 while you sneak. Sleeping mobs only wake if you walk right next to them
// without sneaking. Nobody sees you while you're invisible. A mob that sees you first gets suspicious (?)
// and only charges (!) once it has watched you for a moment, so you can duck back out of sight.
let spotted = null, spotGrace = 0;
function sightRange(m) { return m.sleep ? (sneaking ? 0 : 1) : sneaking ? 3 : 6; }
function canSee(m, p) {
  const r = sightRange(m);
  if (r <= 0 || G.invis > 0) return false;
  if (Math.max(Math.abs(m.x - p.x), Math.abs(m.y - p.y)) > r) return false;
  return clearLine(m, p);
}
function checkSpotted(dt) {
  if (spotted) {
    spotted.t -= dt;
    if (spotted.t <= 0) { const m = spotted.m; spotted = null; if (mobsLive.includes(m) && canAct()) startBattle(m); }
    return;
  }
  const quiet = spotGrace > 0 || G.calm > 0 || FL.tutorial || inSafe() || G.invis > 0;
  if (spotGrace > 0) spotGrace -= dt;
  let m = null;
  for (const x of mobsLive) {
    if (x.still || x.stun > 0) { x.sus = 0; continue; }
    if (quiet || !canSee(x, G.pos)) { x.sus = Math.max(0, (x.sus || 0) - dt * 0.6); continue; }
    if (x.sleep) {
      x.sleep = false; x.sus = 0.5;
      say(`<b>${esc(MOBS[x.members[0].type].name)}</b> wakes up! ${sneaking ? '' : 'Tap <b>Sneak</b> to tiptoe past sleeping mobs.'}`);
      continue;
    }
    // Close up they notice fast. Sneaking makes them take much longer to be sure.
    const close = Math.abs(x.x - G.pos.x) + Math.abs(x.y - G.pos.y) <= 2;
    x.sus = (x.sus || 0) + dt * (sneaking ? 0.55 : close ? 3 : 1.5);
    if (!G.sneakTip && x.sus > 0.2) {
      G.sneakTip = true;
      say('<b>Tip:</b> a <b style="color:#f5c542">?</b> over a mob means it has seen something. Step out of its sight, or tap <b>Sneak</b>, and it may lose you.');
    }
    if (x.sus >= 1 && !m) m = x;
  }
  if (!m) return;
  spotted = { m, t: 0.6 };
  moveHeld = null;
  say(`<b>${esc(MOBS[m.members[0].type].name)}</b> spotted you! Here it comes!`);
  if (!G.skullTip) {
    G.skullTip = true;
    say('<b>Tip:</b> the skull over a mob shows the danger. <span style="color:#6bbf59">Green</span> easy, <span style="color:#f5c542">yellow</span> risky, <span style="color:#ff4f5e">red</span> heal first or stay away.');
  }
}

// True when nothing but open floor lies on the straight line from a to b (walls and furniture block the view).
function clearLine(a, b) {
  let x = a.x, y = a.y;
  const dx = Math.abs(b.x - x), dy = -Math.abs(b.y - y), sx = Math.sign(b.x - x), sy = Math.sign(b.y - y);
  let err = dx + dy;
  for (let i = 0; i < 64; i++) {
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
    if (x === b.x && y === b.y) return true;
    if (tileAt(FL, x, y) === T.WALL || objectAt(x, y)) return false;
  }
  return false;
}

function setSneak(on) {
  sneaking = on;
  say(on ? '<b>Sneaking.</b> You move slower, and mobs have to be much closer to notice you. Sleeping mobs stay asleep. Walk into a mob that hasn\'t seen you for a <b>sneak attack</b>: it loses its first turn.' : 'You stop sneaking.');
  renderControls();
}

function canAct() { return mode === 'map' && overlay.hidden && !prompt; }

// ----- Discovery (fog of war) -----
function markRect(x0, y0, w, h) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (x >= 0 && y >= 0 && x < FL.w && y < FL.h) SEEN[y * FL.w + x] = 1;
}
function reveal() {
  const { x, y } = G.pos;
  const r = roomAt(FL, x, y);
  if (r) markRect(r.x - 1, r.y - 1, r.w + 2, r.h + 2);
  markRect(x - 2, y - 2, 5, 5);
}
function seen(x, y) { return x >= 0 && y >= 0 && x < FL.w && y < FL.h && SEEN[y * FL.w + x] === 1; }
function encodeSeen(a) {
  // Run-length: counts of alternating 0s and 1s, base 36.
  const out = [];
  let cur = 0, n = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === cur) n++;
    else { out.push(n.toString(36)); cur = a[i]; n = 1; }
  }
  out.push(n.toString(36));
  return out.join(',');
}
function decodeSeen(str, size) {
  const a = new Uint8Array(size);
  if (!str) return a;
  let i = 0, cur = 0;
  for (const part of str.split(',')) {
    const n = parseInt(part, 36) || 0;
    if (cur) a.fill(1, i, Math.min(size, i + n));
    i += n; cur ^= 1;
  }
  return a;
}

// ----- Objects on the map -----
function indexObjects() {
  objIndex = new Map();
  if (FL.doc.x >= 0) objIndex.set(key(FL.doc), 'doc');
  for (const b of FL.booths) objIndex.set(key(b), 'booth');
  for (const b of FL.benches) objIndex.set(key(b), 'bench');
  for (const b of FL.shops || []) objIndex.set(key(b), 'shop');
  for (const b of FL.beds || []) objIndex.set(key(b), 'bed');
  for (const g of FL.questGivers || []) objIndex.set(key(g), { qgiver: g });
  for (const b of FL.bosses) if (!G.bossesDead.includes(b.id)) objIndex.set(key(b), b);
  if (G.encore && G.encoreBoss && !G.encoreBossDead) objIndex.set(key(G.encoreBoss), G.encoreBoss);
  indexExtras();
  for (const c of FL.chests) if (!G.opened.includes(c.id)) objIndex.set(key(c), c);
  for (const g of FL.gates || []) if (!G.killed.includes(g.keeper)) objIndex.set(key(g), g);
}
let lastObjAt = '';
function objectAt(x, y) { const o = objIndex.get(x + ',' + y) || null; if (o) lastObjAt = x + ',' + y; return o; }
function mobAt(x, y) { return mobsLive.find((m) => m.x === x && m.y === y); }
function inSafe() { return tileAt(FL, G.pos.x, G.pos.y) === T.SAFE; }

function tryStep(dir) {
  const [dx, dy] = DIRS[dir];
  face = dir;
  const nx = G.pos.x + dx, ny = G.pos.y + dy;
  if (!walkable(FL, nx, ny)) return;
  const obj = objectAt(nx, ny);
  if (obj) return interact(obj);
  const mob = mobAt(nx, ny);
  if (mob) return startBattle(mob, !mob.still && (mob.sus || 0) < 1 && (mob.sleep || sneaking || G.invis > 0));
  const wasSafe = inSafe();
  walk = { fx: G.pos.x * 16, fy: G.pos.y * 16, tx: nx * 16, ty: ny * 16, t0: performance.now(), dur: stepDur() };
  G.pos = { x: nx, y: ny };
  G.steps++;
  reveal();
  if (isR('troll') && G.steps % 4 === 0) G.hp = Math.min(stats().maxHp, G.hp + 1);
  const t = tileAt(FL, nx, ny);
  if (t !== T.SAFE && wasSafe) updateBoxPop();
  if (t === T.SAFE && !wasSafe) {
    updateBoxPop();
    save();
    if (FL.tutorial) tut('safe');
    else bookie(G.doc.met || !(FL.doc.x >= 0 && roomAt(FL, nx, ny) === FL.safeRoom) ? 'Safe room. Mobs can\'t come in here. Game saved.' : 'A safe room! Mobs can\'t come in. Your game just saved. Go say hi to the medic, and talk to anyone with a ! over their head for quests.');
  }
  if (FL.tutorial) {
    const c = FL.chests[0];
    if (!G.opened.includes(c.id) && Math.abs(c.x - nx) + Math.abs(c.y - ny) <= 4) tut('chest');
    const m = mobsLive[0];
    if (m && Math.abs(m.x - nx) + Math.abs(m.y - ny) <= 4) tut('mob');
    if (nx >= 22) tut('stairs');
  }
  if (t === T.STAIRS) return useStairs();
  moveMobs();
  updateHud();
}

function useStairs() {
  if (FL.tutorial) return finishTutorial();
  const left = FL.bosses.filter((b) => !G.bossesDead.includes(b.id)).length;
  if (left > 0) {
    bookie(left === 2 ? 'The stairs are locked. Two bosses on this floor still hold the keys. Go find them.' : 'Locked! One boss is still out there with the other key.');
    return;
  }
  G.cleared = true;
  payBets();
  if (G.daily && G.floor >= LAST_FLOOR) { save(); return endDaily('You cleared every floor there is!', true); }
  save();
  showFloorClear();
}

function finishTutorial() {
  G.floor = 1;
  G.opened = []; G.killed = []; G.seen = ''; G.respawnT = 0;
  buildFloor();
  G.pos = { ...FL.start };
  save();
  bookie('Practice is over. Welcome to the real thing.');
  enterMap(true);
}

function moveMobs() {
  if (G.calm > 0) return;
  const hero = G.pos;
  for (const m of mobsLive) {
    const dx = hero.x - m.x, dy = hero.y - m.y;
    const dist = Math.abs(dx) + Math.abs(dy);
    if (dist > 24 || m.still) continue;
    if (m.stun > 0) { m.stun--; continue; }
    if (m.sleep) continue;
    const fast = m.members.some((x) => x.traits.includes('fast') || MOBS[x.type].spd >= 7);
    if (!fast && G.steps % 2) continue;
    let opts = [];
    // Only mobs that have noticed you (a ? or !) come after you. The rest wander, so you can slip past.
    const hunting = G.invis <= 0 && ((m.sus || 0) > 0.25 || (spotted && spotted.m === m));
    if (dist <= 6 && hunting) {
      const sx = [Math.sign(dx), 0], sy = [0, Math.sign(dy)];
      opts = Math.abs(dx) >= Math.abs(dy) ? [sx, sy] : [sy, sx];
    } else if (R.chance(0.35)) {
      opts = [R.pick([[1, 0], [-1, 0], [0, 1], [0, -1]])];
    }
    for (const [ox, oy] of opts) {
      if (!ox && !oy) continue;
      const nx = m.x + ox, ny = m.y + oy;
      if (nx === hero.x && ny === hero.y) { if (G.invis > 0) continue; if (!spotted && spotGrace <= 0) { spotted = { m, t: 0.8 }; moveHeld = null; say(`<b>${esc(MOBS[m.members[0].type].name)}</b> jumps you!`); } return; }
      const t = tileAt(FL, nx, ny);
      if (t === T.WALL || t === T.SAFE || t === T.STAIRS || objectAt(nx, ny) || mobAt(nx, ny)) continue;
      m.x = nx; m.y = ny;
      break;
    }
  }
}

// New mob groups wander in every so often. Bosses never come back.
function respawnMobs() {
  // Playtest round 3, build 2 (shorter floors): on Floors 1 and 2 the refills come half as often (80s, set in frameStep),
  // two groups at most, and stop once the floor holds 60% of its starting mobs. About half of all fights were refills.
  const early = FL.floor <= 2;
  const cap = early ? Math.ceil(FL.mobs.length * 0.6) : FL.mobs.length;
  if (mobsLive.length >= cap) return;
  const hero = G.pos;
  const rooms = FL.rooms.filter((r) => {
    const d = Math.abs(r.cx - hero.x) + Math.abs(r.cy - hero.y);
    return d > 14 && d < 60 && !FL.safeRooms.includes(r);
  });
  let made = 0;
  for (let tries = 0; tries < 20 && made < (early ? 2 : 3) && rooms.length; tries++) {
    const r = R.pick(rooms);
    const easy = isEasyStart(FL.floor, r);
    // Floor 1 stage 1 refills at half the rate, one small group at a time.
    if (easy && (made > 0 || R.chance(0.5))) continue;
    const p = { x: R.int(r.x, r.x + r.w - 1), y: R.int(r.y, r.y + r.h - 1) };
    if (tileAt(FL, p.x, p.y) !== T.FLOOR || objectAt(p.x, p.y) || mobAt(p.x, p.y)) continue;
    const depth = r.depth != null ? r.depth : Math.min(1, (FL.dist ? FL.dist[r.cy * FL.w + r.cx] : 0) / FL.far);
    const grp = makeGroup(R, FL.mobTypes || fd().mobs, Object.keys(TRAITS), Math.max(0, depth), !easy && R.chance(0.04), easy);
    mobsLive.push({ id: 'r' + (G.spawnCount++), x: p.x, y: p.y, stun: 0, depth, respawn: true, ...grp });
    made++;
  }
  if (made) bookie(R.pick(['Fresh mobs just wandered onto the floor. The Patrons demanded more content.', 'New mobs incoming! Somebody up top paid for a refill.']));
}

function interactAdjacent() {
  if (!canAct()) return;
  for (const [dx, dy] of Object.values(DIRS)) {
    const obj = objectAt(G.pos.x + dx, G.pos.y + dy);
    if (obj) return interact(obj);
  }
  bookie(R.pick(['Nothing here but dust and despair.', 'You poke the air. Riveting.', 'Try walking into things. That is how this show works.']));
}

// Safe room bed: a free full restore of HP and MP.
function sleepInBed() {
  const s = stats();
  if (G.hp >= s.maxHp && G.mp >= s.maxMp) return say('You lie down for a second. You are not tired. HP and MP are already full.');
  G.hp = s.maxHp; G.mp = s.maxMp;
  questEvent('sleep');
  say('<span class="good">You nap in the safe room bed. HP and MP fully restored!</span>');
  bookie(R.pick(['A nap on live TV. The Patrons are paying to watch you snore.', 'Rise and shine, crawler. The mobs did not nap.']));
  updateHud(); save();
}
function interact(obj) {
  if (obj === 'doc') return talkDoc();
  if (obj === 'booth') return boothMenu(lastObjAt, true);
  if (obj === 'bench') return openBench();
  if (obj === 'shop') return betOn('noshop') ? bookie('Penny\'s shop is shuttered. You bet on Shop Closed, remember? The Patrons are watching you starve.') : openShop();
  if (obj === 'bed') return betOn('nobed') ? bookie('The bed is gone. Someone bet on No Naps. That someone was you.') : sleepInBed();
  if (obj.qgiver) return openQuestGiver(obj.qgiver);
  if (obj.surprise) return openSurprise(obj.surprise);
  if (obj.rival) return meetRival(obj.rival);
  if (obj.type && BOSSES[obj.type]) {
    const d = BOSSES[obj.type];
    return ask(`${d.name} blocks your way. ${d.intro}`, [
      { label: 'Fight ' + d.name, color: 'red', fn: () => startBossBattle(obj) },
      { label: 'Back away', color: 'grey' },
    ]);
  }
  if (obj.tier) return openChest(obj);
  if (obj.keeper) return bookie(`Locked! Beat the Gatekeeper standing guard here to open the way to Stage ${obj.stage + 2}.`);
}

function openChest(ch) {
  G.opened.push(ch.id);
  objIndex.delete(key(ch));
  bookie(R.pick(BOOKIE.chest));
  const n = FL.rule.id === 'doubleloot' ? 2 : 1;
  addItem(ch.tier, n);
  if (isR('elf')) {
    const extra = rollLoot('box_rusty').items[0];
    if (extra) { say(rMsg('Your sharp elf eyes spot something tucked behind it.')); addItem(extra[0], extra[1]); }
  }
  if (FL.tutorial) { addItem('scroll_iron'); addItem('potion_radar'); tut('gotbox'); }
  else say('Open loot boxes from your Bag in a safe room.');
  updateHud();
}

// ----- Full map -----
function openFullMap() {
  if (!canAct()) return;
  const N = FL.w, H = FL.h;
  const big = document.createElement('canvas');
  big.width = N; big.height = H;
  const g = big.getContext('2d');
  const img = g.createImageData(N, H);
  const px = (i, r, gg, b) => { img.data[i * 4] = r; img.data[i * 4 + 1] = gg; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255; };
  for (let i = 0; i < N * H; i++) {
    const t = FL.tiles[i];
    if (SEEN[i] && t !== T.WALL) { if (t === T.SAFE) px(i, 184, 105, 58); else if (t === T.STAIRS) px(i, 245, 197, 66); else px(i, 139, 132, 163); }
    else px(i, 15, 11, 26);
  }
  g.putImageData(img, 0, 0);
  // Safe rooms are always marked, even before you find them.
  g.fillStyle = '#b8693a';
  for (const r of FL.safeRooms) if (!seen(r.cx, r.cy)) g.fillRect(r.x, r.y, r.w, r.h);
  for (const b of FL.bosses) if (!G.bossesDead.includes(b.id) && seen(b.x, b.y)) { g.fillStyle = '#c8334a'; g.fillRect(b.x - 2, b.y - 2, 5, 5); }
  if (G.radar > 0) { g.fillStyle = '#ff5fa2'; for (const m of mobsLive) g.fillRect(m.x - 1, m.y - 1, 3, 3); }
  if (safePath) { g.fillStyle = '#fff6e0'; for (const i of safePath) g.fillRect(i % FL.w, (i / FL.w) | 0, 1, 1); }
  if (guidePath) {
    g.fillStyle = '#b8e05a';
    for (const i of guidePath) g.fillRect(i % FL.w, (i / FL.w) | 0, 1, 1);
    const gb = guideBoss();
    if (gb) { g.fillStyle = '#c8334a'; g.fillRect(gb.x - 2, gb.y - 2, 5, 5); }
  }
  for (const gt of FL.gates || []) if (!G.killed.includes(gt.keeper)) { g.fillStyle = '#c8334a'; g.fillRect(gt.x, gt.y - 2, 1, 5); }
  g.fillStyle = '#4fd8e8'; g.fillRect(G.pos.x - 3, G.pos.y - 3, 7, 7);
  g.fillStyle = '#fff6e0'; g.fillRect(G.pos.x - 1, G.pos.y - 1, 3, 3);
  // The stage you are in, drawn big. Older or practice floors show a close-up around you instead.
  const st = FL.stages ? FL.stages[stageAt(FL, G.pos.x)] : null;
  const area = st ? { x: st.x - 1, y: st.y - 1, w: st.w + 2, h: st.h + 2 } : { x: G.pos.x - 60, y: G.pos.y - 40, w: 120, h: 80 };
  const zs = 4;
  const zc = document.createElement('canvas');
  zc.width = area.w * zs; zc.height = area.h * zs;
  const zg = zc.getContext('2d');
  zg.imageSmoothingEnabled = false;
  zg.drawImage(big, area.x, area.y, area.w, area.h, 0, 0, area.w * zs, area.h * zs);
  const stageNote = st ? (st.i < FL.stages.length - 1
    ? (G.killed.includes(FL.gates[st.i].keeper) ? 'The gate on the right is open. Head east to the next stage.' : 'Goal: reach the gate on the far right (red line) and beat its Gatekeeper.')
    : 'Final stage: beat both bosses, then take the stairs (gold).') : '';
  const found = FL.safeRooms.filter((r) => seen(r.cx, r.cy)).length;
  showOverlay(`
    <div class="row-between"><h2>MAP</h2><span class="muted" style="font-size:14px">${FL.tutorial ? 'Practice room' : FL.w + ' x ' + FL.h + ' tiles'}</span></div>
 <p style="font-size:15px">${st ? `<b style="color:var(--gold)">STAGE ${st.i + 1} OF ${FL.stages.length}.</b> ${stageNote}` : 'Close-up around you'}</p>
    <img src="${zc.toDataURL()}" alt="Map of this stage" style="width:100%; image-rendering:pixelated; border:3px solid var(--edge)">
    <p class="muted" style="font-size:15px">Whole floor${st ? ': 4 stages, left to right' : ''}</p>
    <img src="${big.toDataURL()}" alt="Whole floor map" style="width:100%; image-rendering:pixelated; border:3px solid var(--edge)">
    <p style="font-size:15px"><span style="color:#4fd8e8">■</span> You · <span style="color:#b8693a">■</span> Safe rooms (${found} of ${FL.safeRooms.length} visited) · <span style="color:#c8334a">■</span> Bosses you found · <span style="color:#f5c542">■</span> Stairs${FL.gates ? ' · <span style="color:#c8334a">|</span> Locked gates' : ''}${G.radar > 0 ? ' · <span style="color:#ff5fa2">■</span> Mobs (radar)' : ''}${guidePath ? ' · <span style="color:#b8e05a">■</span> Way to the boss' : ''}${safePath ? ' · <span style="color:#fff6e0">■</span> Way to a safe room' : ''}</p>
    <button class="btn grey" data-act="closebag" style="position:sticky; bottom:0">CLOSE</button>`);
}

// ---------- Boss Compass ----------
// A walking path from you to the nearest living boss, found with a breadth-first search.
let guidePath = null, guideTarget = null, guideFrom = -1, guideT = 0;
function guideBoss() { return guideTarget && !G.bossesDead.includes(guideTarget.id) ? guideTarget : null; }
function findBossPath() {
  const W = FL.w, N = W * FL.h;
  const goal = new Map();
  for (const b of FL.bosses) if (!G.bossesDead.includes(b.id)) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) if (walkable(FL, b.x + dx, b.y + dy)) goal.set((b.y + dy) * W + b.x + dx, b);
  if (!goal.size) return null;
  const prev = new Int32Array(N).fill(-1);
  const q = new Int32Array(N);
  const start = G.pos.y * W + G.pos.x;
  let h = 0, t = 0;
  q[t++] = start; prev[start] = start;
  while (h < t) {
    const c = q[h++];
    if (goal.has(c)) {
      const path = [];
      for (let p = c; p !== start; p = prev[p]) path.push(p);
      return { path, boss: goal.get(c) };
    }
    const x = c % W, y = (c / W) | 0;
    for (const n of [c - 1, c + 1, c - W, c + W]) {
      if (n < 0 || n >= N || prev[n] !== -1) continue;
      if ((n === c - 1 && x === 0) || (n === c + 1 && x === W - 1)) continue;
      if (FL.tiles[n] === T.WALL) continue;
      prev[n] = c; q[t++] = n;
    }
  }
  return null;
}
// Safe Room Compass: a trail to the nearest safe room you haven't been in (or the nearest one if you've seen them all).
let safePath = null, safeFrom = -1, safeT = 0;
function findSafePath() {
  const W = FL.w, N = W * FL.h;
  const unseen = FL.safeRooms.filter((r) => !seen(r.cx, r.cy) && !(G.pos.x >= r.x && G.pos.x < r.x + r.w && G.pos.y >= r.y && G.pos.y < r.y + r.h));
  const rooms = unseen.length ? unseen : FL.safeRooms;
  const goal = new Set();
  for (const r of rooms) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) goal.add(y * W + x);
  const start = G.pos.y * W + G.pos.x;
  if (goal.has(start)) return [];
  const prev = new Int32Array(N).fill(-1), q = new Int32Array(N);
  let h = 0, t = 0;
  q[t++] = start; prev[start] = start;
  while (h < t) {
    const c = q[h++];
    if (goal.has(c)) { const path = []; for (let p = c; p !== start; p = prev[p]) path.push(p); return path; }
    const x = c % W;
    for (const n of [c - 1, c + 1, c - W, c + W]) {
      if (n < 0 || n >= N || prev[n] !== -1) continue;
      if ((n === c - 1 && x === 0) || (n === c + 1 && x === W - 1)) continue;
      if (FL.tiles[n] === T.WALL) continue;
      prev[n] = c; q[t++] = n;
    }
  }
  return null;
}
function updateSafeGuide(force = false) {
  if (!(G.safeGuide > 0) || FL.tutorial) { safePath = null; return; }
  const here = G.pos.y * FL.w + G.pos.x;
  safeT -= 1 / 60;
  if (!force && (here === safeFrom || safeT > 0)) return;
  safeT = 0.5; safeFrom = here;
  safePath = findSafePath();
}
// Recomputes the trail when you move (at most twice a second).
function updateGuide(force = false) {
  if (!(G.guide > 0) || FL.tutorial) { guidePath = null; return; }
  const here = G.pos.y * FL.w + G.pos.x;
  guideT -= 1 / 60;
  if (!force && (here === guideFrom || guideT > 0)) return;
  guideT = 0.5; guideFrom = here;
  const r = findBossPath();
  guidePath = r ? r.path : null; guideTarget = r ? r.boss : null;
  if (!r) { G.guide = 0; say('No bosses left. Your Boss Compass fades.'); updateHud(); }
}

// ---------- Bag ----------
let bagState = { tab: 'all', sort: 'useful' };
const TABS = [['all', 'All'], ['potion', 'Potions'], ['food', 'Food'], ['bomb', 'Bombs'], ['scroll', 'Scrolls'], ['gear', 'Gear'], ['box', 'Boxes'], ['junk', 'Materials']];

function openBag() {
  if (!canAct()) return;
  renderBag();
}
function sortedItems() {
  let ids = G.order.filter((id) => count(id) > 0);
  const t = bagState.tab;
  if (t !== 'all') ids = ids.filter((id) => (t === 'gear' ? isGear(id) : ITEMS[id].type === t));
  if (bagState.sort === 'useful') {
    // Grouped by type (healing first, junk last), strongest first inside each group.
    return ids.slice().sort((a, b) => (G.favs[b] ? 1 : 0) - (G.favs[a] ? 1 : 0) || itemGroup(a) - itemGroup(b) || itemPower(b) - itemPower(a) || ITEMS[a].name.localeCompare(ITEMS[b].name));
  }
  if (bagState.sort === 'new') ids = ids.slice().reverse();
  if (bagState.sort === 'rarity') ids = ids.slice().sort((a, b) => RARITY_ORDER.indexOf(ITEMS[a].rarity) - RARITY_ORDER.indexOf(ITEMS[b].rarity));
  if (bagState.sort === 'name') ids = ids.slice().sort((a, b) => ITEMS[a].name.localeCompare(ITEMS[b].name));
  // Things you can use to get stronger now go first, junk goes last, favorites stay on top.
  const rank = (id) => (G.favs[id] ? 0 : actionable(id) ? 1 : isJunk(id) ? 3 : 2);
  return ids.sort((a, b) => rank(a) - rank(b));
}
// Bag groups for the Useful sort, in the order they are listed.
const GROUPS = ['Favorites', 'Healing', 'Mana', 'Bombs', 'Other potions', 'Loot boxes', 'Scrolls', 'Gear upgrades', 'Gear', 'Crafting materials', 'Junk to sell', 'Class kit'];
function groupName(g) { return g === 0.5 ? esc(cls().name) + ' kit' : GROUPS[g]; }
function itemGroup(id) {
  const it = ITEMS[id];
  if (G.favs[id]) return 0;
  if (isJunk(id)) return 10;
  if (it.kit && it.type !== 'scroll') return 0.5;
  if (it.type === 'food' || (it.type === 'potion' && it.heal)) return 1;
  if (it.type === 'potion' && it.mana) return 2;
  if (it.type === 'bomb') return 3;
  if (it.type === 'potion') return 4;
  if (it.type === 'box') return 5;
  if (it.type === 'scroll') return 6;
  if (isGear(id)) return bestUpgrade(id) ? 7 : 8;
  return 9;
}
function itemPower(id) {
  const it = ITEMS[id];
  if (isGear(id)) return gearScore(id);
  return (it.heal || 0) + (it.mana || 0) + (it.dmg || 0) + (5 - RARITY_ORDER.indexOf(it.rarity)) * 0.1;
}
// Returns [label, enabled, note]
function itemAction(id) {
  const it = ITEMS[id];
  const safe = inSafe();
  if (it.type === 'box') return safe ? ['Open', true] : ['Open', false, 'Safe room only'];
  if (it.type === 'scroll') {
    // Useless scrolls that came out of shop boxes can't be sold, so they can be shredded into Scrap instead.
    if (knownScroll(id) && boundCount(id) > 0) return ['Shred', true, `${boundCount(id) > 1 ? boundCount(id) + ' are' : 'It is'} from a shop box, so Penny won't buy ${boundCount(id) > 1 ? 'them' : 'it'}. Shred for 1 Scrap each.`];
    if (G.moves.includes(it.teaches)) return [null, false, 'Already known. Sell it to Penny as junk.'];
    if (!canLearn(id)) return [null, false, MOVES[it.teaches].cls ? `Only a ${byId(CLASSES, MOVES[it.teaches].cls).name} can learn this. Sell it.` : `${cls().name}s can't learn ${SCHOOL_NAMES[MOVES[it.teaches].school]} spells. Sell it.`];
    return safe ? ['Learn', true] : ['Learn', false, 'Safe room only'];
  }
  if (it.type === 'potion' || it.type === 'food') { const w = potionWait(id); return w ? ['Use', false, w] : ['Use', true]; }
  if (isGear(id)) return [spareCopies(id) > 0 ? 'Equip' : 'Unequip', true];
  if (it.type === 'junk' && it.edible) return noNeed(id) ? ['Eat', false, 'HP full'] : ['Eat', true];
  if (it.type === 'bomb' || it.type === 'throw') return [null, false, 'Throw it in a fight (Attack > Item moves)'];
  return [null, false];
}
function boxCount() { return G.order.filter((id) => ITEMS[id].type === 'box').reduce((a, id) => a + count(id), 0); }
function renderBag(extra = '') {
  const ids = sortedItems();
  const total = G.order.reduce((a, id) => a + count(id), 0);
  const grouped = bagState.sort === 'useful';
  let lastGroup = -1;
  const rows = ids.map((id) => {
    const it = ITEMS[id];
    const [act, ok, note] = itemAction(id);
    const grp = grouped ? itemGroup(id) : -1;
    const head = grouped && grp !== lastGroup ? `<div class="item-group">${groupName(grp)}</div>` : '';
    lastGroup = grp;
    const eq = isEquipped(id);
    const side = it.type === 'potion' && G.sideFx[id] !== undefined ? ' Side effect: ' + SIDE_EFFECTS[G.sideFx[id]].text : '';
    const bnd = boundCount(id) && !it.nosell && !knownScroll(id) ? ` ${boundCount(id)} from shop boxes: can't be sold.` : '';
    return `${head}<div class="item"><img src="${icon(id)}" alt="">
      <div class="txt"><span class="nm" style="color:${RARITY[it.rarity].color}">${esc(itemName(id))} x${count(id)} ${eq ? '<span class="equipped">EQUIPPED</span>' : ''}${badgeHtml(id)}</span><span class="ds">${isGear(id) ? gearDescHtml(id) : esc(it.desc + side + bnd)}${note ? ` <b style="color:var(--pink)" ${note.startsWith('Ready in') ? `data-potion-timer="${id}"` : ''}>${esc(note)}</b>` : ''}</span></div>
      <button class="star ${G.favs[id] ? 'on' : ''}" data-act="fav" data-id="${id}" aria-label="Favorite">★</button>
      ${act ? `<button class="act" data-act="use" data-id="${id}" ${ok ? '' : 'disabled'} ${note && note.startsWith('Ready in') ? 'data-potion-btn' : ''}>${act}</button>` : ''}</div>`;
  }).join('') || '<p class="muted">Nothing here yet.</p>';
  const boxes = boxCount();
  const openAll = boxes > 0
    ? (inSafe() ? `<button class="btn gold" data-act="openall">OPEN ${boxes} BOX${boxes > 1 ? 'ES' : ''}</button>` : '')
    : '';
  const boxNote = boxes > 0 && !inSafe() ? `<p class="muted" style="font-size:14px; margin:0">${boxes} loot box${boxes > 1 ? 'es' : ''} waiting. Open them in a safe room.</p>` : '';
  showOverlay(`
    <div class="row-between"><h2>BAG</h2><span class="muted" style="font-size:14px">${total} items · no limit</span></div>
    ${extra}
    <div class="bag-top">${openAll}<button class="btn" data-act="gear">GEAR${upgradeCount() ? ` (${upgradeCount()} UPGRADE${upgradeCount() > 1 ? 'S' : ''})` : ''}</button></div>${boxNote}
    <div class="tabs grid4">${TABS.map(([k, l]) => `<button class="tab ${bagState.tab === k ? 'on' : ''}" data-act="tab" data-id="${k}">${l}</button>`).join('')}</div>
    <div class="tabs"><span class="tabs-lbl">Sort</span>${[['useful', 'Useful'], ['new', 'Newest'], ['rarity', 'Rarity'], ['name', 'A to Z']].map(([k, l]) => `<button class="tab ${bagState.sort === k ? 'on' : ''}" data-act="sort" data-id="${k}">${l}</button>`).join('')}</div>
    <div class="items">${rows}</div>
    <button class="btn grey" data-act="closebag" style="position:sticky; bottom:0">CLOSE</button>`);
}
Object.assign(overlayHandlers, {
  tab: (_, b) => { bagState.tab = b.dataset.id; renderBag(); },
  sort: (_, b) => { bagState.sort = b.dataset.id; renderBag(); },
  fav: (_, b) => { const id = b.dataset.id; G.favs[id] = !G.favs[id]; renderBag(); },
  closebag: () => { hideOverlay(); renderControls(); },
  use: (_, b) => useItemFromBag(b.dataset.id),
  openall: () => openAllBoxes(),
});

function useItemFromBag(id) {
  const it = ITEMS[id];
  if (it.type === 'box') return openBox(id);
  if (it.type === 'scroll' && knownScroll(id) && boundCount(id) > 0) {
    const n = boundCount(id);
    removeItem(id, n);
    addItem('j_scrap', n, true);
    say(`You shred ${n > 1 ? n + ' scrolls' : 'the scroll'} into <span class="loot">${n} Scrap</span>.`);
    saveSoon();
    return renderBag();
  }
  if (it.type === 'scroll') return learnScroll(id);
  if (potionWait(id)) return renderBag();
  if (isGear(id)) {
    if (spareCopies(id) > 0) equipItem(id, compareSlot(id));
    else equipItem(null, GEAR_SLOTS.filter((sl) => G.equip[sl] === id).pop());
    return renderBag();
  }
  consume(id);
  updateHud();
  renderBag();
}

function learnScroll(id) {
  if (!inSafe()) return;
  const mv = ITEMS[id].teaches;
  if (G.moves.includes(mv) || !canLearn(id)) return renderBag();
  G.moves.push(mv);
  removeItem(id);
  questEvent('learn');
  say(`<span class="good">You learned ${esc(MOVES[mv].name)}!</span> ${esc(MOVES[mv].desc)}`);
  bookie(R.pick(['A new move! The Patrons love a training montage.', 'Studying in a safe room. Responsible. Boring. But responsible.']));
  save();
  renderBag(`<div class="bookie"><img src="${icon(id)}" alt=""><p><b style="color:var(--gold)">NEW MOVE: ${esc(MOVES[mv].name).toUpperCase()}</b><br>${esc(MOVES[mv].desc)} Costs ${MOVES[mv].mp} MP. Find it under Attack in battle.${MOVES[mv].cls ? ' Kit items that power up class moves power this one too.' : ''}</p></div>`);
}

// Drinking or eating an item.
function consume(id) {
  const it = ITEMS[id];
  if (it.heal || it.healPct || it.type === 'food') questEvent('heal');
  if (it.type === 'food' && it.buff) questEvent('buffFood');
  if (it.type === 'potion') questEvent('potion');
  if (it.guide) questEvent('compass');
  if (cooled(id)) G.potionCd = POTION_CD;
  const s = stats();
  removeItem(id);
  let heal = it.heal || 0;
  // Health potions heal a share of your max HP, so they stay useful on deeper floors.
  if (it.healPct) heal = Math.max(heal, Math.round(s.maxHp * it.healPct / 100));
  if (it.type === 'potion' && hasPerk('medic')) heal = Math.round(heal * 1.2);
  const raceBrew = it.type === 'potion' ? (isR('merfolk') ? 1.4 : isR('golem') ? 0.75 : 1) : 1;
  heal = Math.round(heal * raceBrew);
  if (it.type === 'food' && FL && FL.rule && FL.rule.id === 'allyoucaneat') heal *= 2;
  if (it.type === 'food' && hasPerk('chef')) heal *= 2;
  if (it.type === 'junk') {
    heal = it.edible * (isR('ogre') ? 2 : 1);
    if (!isR('ogre') && !isR('ghoul')) tag('creepy');
    say(`You eat the ${esc(it.name)}. ${isR('ogre') ? 'Delicious.' : 'Why would you do that?'}`);
  } else if (it.type === 'food') {
    if (isR('ogre')) heal *= 2;
    say(`You eat the ${esc(it.name)}.`);
    if (it.spoil && !isR('ogre') && !isR('ghoul') && !isR('mushroom') && R.chance(it.spoil)) {
      heal = 0;
      const pd = Math.round(3 * fsize());
      if (B) { B.poison = 3; B.poisonDmg = pd; B.burn = false; B.bleed = false; } else { G.hp = Math.max(1, G.hp - pd * 2); flashHp(); }
      say('<b>It was spoiled!</b> Your stomach turns. You are poisoned.');
    } else if (it.buff) {
      for (const [k, v] of Object.entries(it.buff)) setBuff(k, Math.round(v * fsize()));
      say(`<span class="good">${Object.entries(it.buff).map(([k, v]) => '+' + Math.round(v * fsize()) + ' ' + STAT_NAMES[k]).join(', ')}</span> ${B ? 'for this fight' : 'for your next fight'}.`);
    }
  } else say(`You drink the ${esc(it.name)}.`);
  if (it.mystery) {
    const r = R.int(0, 3);
    if (r === 0) { heal = 40; say('It tastes like cherries and regret.'); }
    if (r === 1) { G.mp = s.maxMp; say('Your head buzzes. MP fully restored!'); }
    if (r === 2) { setBuff('atk', 3); say('You feel STRONG. +3 attack for your next fight.'); }
    if (r === 3) { G.hp = Math.max(1, G.hp - 6); flashHp(); say('Ugh. It was mostly drain cleaner. -6 HP.'); }
  }
  if (it.guide) {
    if (FL.tutorial || !FL.bosses.some((b) => !G.bossesDead.includes(b.id))) say('The potion fizzes. There are no bosses left to find here.');
    else {
      G.guide = (G.guide > 0 ? G.guide : 0) + it.guide;
      updateGuide(true);
      const b = guideBoss();
      say(`<span class="good">Boss Compass on!</span> A green trail on your map leads to ${b ? esc(BOSSES[b.type].name) + ', ' + whereIs(b) : 'the nearest boss'}. Lasts ${Math.round(G.guide)} seconds of play.`);
    }
  }
  if (it.safeGuide) {
    if (FL.tutorial) say('The potion fizzes. The safe room is right over there.');
    else {
      G.safeGuide = (G.safeGuide > 0 ? G.safeGuide : 0) + it.safeGuide;
      updateSafeGuide(true);
      say(`<span class="good">Safe Room Compass on!</span> A white trail on your maps leads to the nearest safe room you haven't visited. Lasts ${Math.round(G.safeGuide)} seconds of play.`);
    }
  }
  if (it.invis) {
    G.invis = (G.invis > 0 ? G.invis : 0) + it.invis;
    spotted = null;
    for (const m of mobsLive) m.sus = 0;
    if (!B) say(`<span class="good">You're invisible!</span> Mobs can't see you or come after you for ${Math.round(G.invis)} seconds. Walk into one for a sneak attack, but that ends it.`);
  }
  if (it.radar) {
    G.radar = (G.radar > 0 ? G.radar : 0) + it.radar * (hasPerk('nerd') ? 2 : 1);
    say(`<span class="good">Mob Radar on!</span> Every mob shows on your map for ${Math.round(G.radar)} seconds. Pausing stops the clock.`);
  }
  if (it.fx) kitUse(it.fx, s);
  if (heal) { G.hp = Math.min(s.maxHp, G.hp + heal); say(`<span class="good">+${heal} HP</span>`); if (B) popHero('+' + heal, '#6bbf59'); }
  if (it.mana) { const mana = Math.round(it.mana * (isR('merfolk') && it.type === 'potion' ? 1.4 : 1)); G.mp = Math.min(s.maxMp, G.mp + mana); say(`<span class="good">+${mana} MP</span>`); }
  if (it.type === 'potion' && !it.kit) {
    if (G.sideFx[id] === undefined) {
      G.sideFx[id] = makeRng(G.seed + id.length * 31 + id.charCodeAt(7)).int(0, SIDE_EFFECTS.length - 1);
      say('<b>New side effect discovered!</b>');
    }
    const fx = SIDE_EFFECTS[G.sideFx[id]];
    say(esc(fx.text));
    if (fx.hype) addHype(fx.hype);
    if (fx.atkBuff) setBuff('atk', fx.atkBuff);
    if (fx.defBuff) setBuff('def', fx.defBuff);
    if (fx.spdBuff) setBuff('spd', fx.spdBuff);
  }
}
// Class kit potions (kits.js). Fight boosts used outside a fight wait for your next one (G.kitNext).
function kitUse(fx, s) {
  const z = fsize();
  if (fx.mpFull) { G.mp = s.maxMp; say('<span class="good">MP full!</span>'); }
  if (fx.cleanse && B && B.poison) { B.poison = 0; B.poisonDmg = 0; B.burn = false; B.bleed = false; say('<span class="good">Cured!</span> No more poison or bleeding.'); }
  if (fx.free) { G.freeCast = (G.freeCast || 0) + fx.free; say(`<span class="good">Your next ${fx.free > 1 ? fx.free + ' class moves cost' : 'class move costs'} no MP.</span>`); }
  if (fx.tokens) { const n = Math.round(R.int(fx.tokens[0], fx.tokens[1]) * z); G.tokens += n; say(n ? `<span class="loot">+${n} tokens</span>` : 'Nothing. Not a single token. Classic.'); }
  if (fx.hype) addHype(fx.hype);
  if (fx.invis) {
    G.invis = (G.invis > 0 ? G.invis : 0) + fx.invis; spotted = null;
    for (const m of mobsLive) m.sus = 0;
    if (!B) say(`<span class="good">You're invisible</span> for ${Math.round(G.invis)} seconds. Walk into a mob for a sneak attack.`);
  }
  if (fx.radar) { G.radar = (G.radar > 0 ? G.radar : 0) + fx.radar; say(`<span class="good">Mob Radar on</span> for ${Math.round(G.radar)} seconds.`); }
  if (fx.buff) {
    for (const [k, v] of Object.entries(fx.buff)) setBuff(k, Math.round(v * z));
    say(`<span class="good">${Object.entries(fx.buff).map(([k, v]) => '+' + Math.round(v * z) + ' ' + STAT_NAMES[k]).join(', ')}</span> ${B ? 'for this fight' : 'for your next fight'}.`);
  }
  const boost = { skillPow: fx.skillPow || 0, shield: Math.round((fx.shield || 0) * z), parry: fx.parry ? 1 : 0, regen: Math.round((fx.regen || 0) * z) };
  if (!boost.skillPow && !boost.shield && !boost.parry && !boost.regen) return;
  if (B) applyKitBoost(boost);
  else {
    const n = (G.kitNext = G.kitNext || {});
    for (const k in boost) n[k] = (n[k] || 0) + boost[k];
    say('It kicks in when your next fight starts.');
  }
}
function applyKitBoost(b) {
  if (b.skillPow) { B.skillPow = (B.skillPow || 0) + b.skillPow; say(`<span class="good">Class moves +${b.skillPow}% power</span> this fight.`); }
  if (b.shield) { B.shield = (B.shield || 0) + b.shield; popHero('+' + b.shield + ' SHIELD', '#e8dcc0'); say(`A shield soaks the next <b>${B.shield}</b> damage.`); }
  if (b.parry) { B.parry = 1; say('You ready a parry. The next hit on you is halved and you hit back.'); }
  if (b.regen) { B.regen = (B.regen || 0) + b.regen; say(`<span class="good">+${b.regen} HP every turn</span> this fight.`); }
}
// Potion cooldown: one clock of 15 real seconds, on the map, in the bag and in fights alike.
// Only the pause menu (or leaving the app) stops it. Screens that show it refresh every second.
// Mob Radar is not a drink for healing, so it has no cooldown.
const POTION_CD = 10;
function cooled(id) { return ITEMS[id].type === 'potion' && !ITEMS[id].radar && !ITEMS[id].guide && !ITEMS[id].safeGuide; }
// True when an item would only heal HP or MP you already have full (owner: don't let me eat at full HP).
function noNeed(id) {
  const it = ITEMS[id];
  if (!it || it.mystery || it.guide || it.radar || it.safeGuide || it.buff) return false;
  if (it.fx && Object.keys(it.fx).some((k) => !['heal', 'healPct', 'mana'].includes(k))) return false;
  const heals = !!(it.heal || (it.type === 'junk' && it.edible)), mana = !!it.mana;
  if (!heals && !mana) return false;
  const s = stats();
  return !(heals && G.hp < s.maxHp) && !(mana && G.mp < s.maxMp);
}
function potionWait(id) {
  if (B && ITEMS[id].type === 'potion' && betOn('nopotion') && B.enemies.some((e) => e.boss)) return 'Dry Bosses bet';
  if (noNeed(id)) return ITEMS[id].mana && !ITEMS[id].heal ? 'MP full' : 'HP full';
  if (!cooled(id)) return '';
  return G.potionCd > 0 ? `Ready in ${Math.ceil(G.potionCd)}s` : '';
}
// Keep the "Ready in Xs" labels honest while the bag or the battle item list is open.
function refreshPotionTimers() {
  if (B && B.phase === 'items') return renderBattleControls();
  // In the bag, update the labels in place so the list doesn't jump back to the top.
  const w = G.potionCd > 0 ? `Ready in ${Math.ceil(G.potionCd)}s` : '';
  overlay.querySelectorAll('[data-potion-timer]').forEach((el) => { el.textContent = w; });
  if (!w) overlay.querySelectorAll('[data-potion-btn]').forEach((el) => { el.disabled = false; el.removeAttribute('data-potion-btn'); });
}
function setBuff(stat, n) {
  if (B) { B.buff[stat] = (B.buff[stat] || 0) + n; }
  else { G.buff = G.buff || {}; G.buff[stat] = (G.buff[stat] || 0) + n; }
}

function openOneBox(id) {
  const bound = boundCount(id) > 0; // bound boxes are opened first
  removeItem(id);
  G.boxesOpened++;
  questEvent('open');
  const loot = rollLoot(id);
  if (bound) loot.tokens = 0; // a bought box never pays back tokens
  loot.bound = bound;
  for (const [iid, n] of loot.items) { addItem(iid, n, true); if (bound) addBound(iid, n); }
  G.tokens += loot.tokens;
  if (G.boxesOpened >= 5) achieve('boxaddict');
  return loot;
}
function lootRows(items) {
  const merged = {};
  for (const [iid, n] of items) merged[iid] = (merged[iid] || 0) + n;
  return Object.entries(merged).map(([iid, n]) => `<div class="item"><img src="${icon(iid)}" alt=""><div class="txt"><span class="nm" style="color:${RARITY[ITEMS[iid].rarity].color}">${esc(ITEMS[iid].name)} x${n}</span><span class="ds">${esc(ITEMS[iid].desc)}</span></div></div>`).join('');
}
function openBox(id) {
  if (!inSafe()) return;
  const loot = openOneBox(id);
  say(`Opened a <span class="loot">${esc(ITEMS[id].name)}</span>.`);
  updateHud();
  renderBag(`<div class="reveal"><div class="box-big"><img src="${icon(id)}" alt=""></div>
    <p class="banner gold">${esc(ITEMS[id].name).toUpperCase()}!</p>${lootRows(loot.items)}
    <div class="item"><div class="txt"><span class="nm" style="color:var(--gold)">${loot.tokens} tokens</span></div></div></div>`);
  saveSoon();
}
function openAllBoxes() {
  if (!inSafe()) return;
  const all = [];
  const start = boxCount(); // the number the button showed
  let tokens = 0, opened = 0;
  // Boxes can hold more boxes, so keep going until none are left.
  for (let guard = 0; guard < 200; guard++) {
    const id = G.order.find((x) => ITEMS[x].type === 'box' && count(x) > 0);
    if (!id) break;
    const loot = openOneBox(id);
    all.push(...loot.items.filter(([iid]) => ITEMS[iid].type !== 'box'));
    tokens += loot.tokens; opened++;
  }
  // Boxes found inside boxes (or won mid-unboxing) get opened too, so say so
  // instead of showing a bigger number than the button promised.
  const bonus = Math.max(0, opened - start);
  const bonusTxt = bonus ? ` Plus ${bonus} more found inside them!` : '';
  say(`Opened <span class="loot">${Math.min(opened, start)} loot box${start === 1 ? '' : 'es'}</span>!${bonusTxt}`);
  bookie(opened >= 5 ? 'Look at that haul. The Patrons are jealous, and they own islands.' : 'Unboxing on live TV. Classic content.');
  updateHud();
  renderBag(`<div class="reveal"><div class="box-big"><img src="${icon('box_gold')}" alt=""></div>
    <p class="banner gold">${Math.min(opened, start)} BOX${start === 1 ? '' : 'ES'} OPENED!</p>${bonus ? `<p class="muted" style="margin:0">+${bonus} bonus box${bonus > 1 ? 'es' : ''} found inside, opened too.</p>` : ''}${lootRows(all)}
    <div class="item"><div class="txt"><span class="nm" style="color:var(--gold)">${tokens} tokens</span></div></div></div>`);
  saveSoon();
}

// ---------- Pause menu ----------
function openMenu(force = false) {
  if (!force && !canAct()) return;
  moveHeld = null;
  const s = stats();
  const docWords = { friend: 'Doc trusts you a lot.', warm: 'Doc likes you.', neutral: 'Doc is not sure about you yet.', scared: 'Doc is scared of you.', hostile: 'Doc does not like you.' }[docMood()];
  const moves = [cls().skill.name + ' (class)', ...G.moves.map((m) => MOVES[m].name)].join(', ');
  const bossesLeft = FL.bosses.filter((b) => !G.bossesDead.includes(b.id)).length;
  showOverlay(`
    <p class="banner banner-paused" style="color:var(--cyan)">PAUSED</p>
    <p class="muted" style="text-align:center">The game is stopped${G.radar > 0 ? `, including your Mob Radar (${Math.ceil(G.radar)}s left)` : ''}.</p>
    <h2>${esc(G.name).toUpperCase()}</h2>
    <p class="muted">${G.sex === 'f' ? 'Female' : 'Male'} ${esc(race().name)} ${esc(cls().name)}, former ${esc(job().name.toLowerCase())}. Level ${G.lvl} (${G.xp} / ${xpNeed(G.lvl)} XP)</p>
    <div class="stat-list">
      <span>HP <b>${Math.round(G.hp)} / ${s.maxHp}</b></span><span>MP <b>${Math.round(G.mp)} / ${s.maxMp}</b></span>
      <span>Attack <b>${s.atk}</b></span><span>Defense <b>${s.def}</b></span>
      <span>Magic <b>${s.mag}</b></span><span>Speed <b>${s.spd}</b></span>
      <span>Charisma <b>${s.cha}</b></span><span>Luck <b>${s.luck}</b></span>
      <span>Odds <b>${oddsText()}</b></span><span>Deaths <b>${G.deaths}</b></span>
      <span>Kills <b>${G.kills}</b></span>
    </div>
    <button class="btn gold" data-act="sheet">CHARACTER SHEET (STR, INT, CHA...)</button>
    <p><b>Moves:</b> ${esc(moves)}</p>
    <p><b>Enhancements:</b> ${(G.perks || []).map((p) => `${esc(PERKS[p].name)} (${esc(PERKS[p].desc)})`).join(', ') || 'none'}</p>
    <p><b>${esc(race().name)}:</b> ${esc(race().desc)}</p>
    ${twistLineHtml('Race', G.twists && G.twists.race)}${twistLineHtml('Class', G.twists && G.twists.cls)}
    ${FL.tutorial ? '' : `<p>${FL.stages ? `<b>Stage:</b> ${stageAt(FL, G.pos.x) + 1} of ${FL.stages.length}. ` : ''}<b>Bosses left:</b> ${bossesLeft} of ${FL.bosses.length}. <b>Floor rule:</b> ${esc(FL.rule.name)}. ${esc(FL.rule.text)}</p>`}
    <p>${G.doc.met ? esc(docWords) : FL.tutorial ? 'You will meet people on the real floors.' : 'You have not met anyone yet. Doc works in the safe room closest to the start.'}</p>
    ${activeBetsHtml()}
    ${G.daily ? `<p><b>Daily Run ${esc(G.daily)}:</b> one life. Score so far <b style="color:var(--gold)">${dailyScore()}</b>.</p>` : ''}
    <p class="muted">The game saves after every fight you win and when you walk into a safe room.</p>
    <button class="btn green" data-act="closebag">RESUME</button>
    ${FL.tutorial ? '<button class="btn" data-act="skiptut">SKIP THE TUTORIAL</button>' : ''}
    <button class="btn purple" data-act="suggest">SUGGESTIONS BOX</button>
    <button class="btn grey" data-act="settings">SETTINGS</button>
    <button class="btn grey" data-act="quit">QUIT TO TITLE (LOSES PROGRESS SINCE LAST SAVE)</button>
    <span class="version" style="text-align:center">Build ${esc(VERSION)}</span>`);
}
// ---------- Character sheet ----------
const SHEET = [
  ['atk', 'Strength', 'ATK', 'Damage from punches, weapons and physical skills.'],
  ['def', 'Toughness', 'DEF', 'Takes damage off every hit you take.'],
  ['maxHp', 'Vitality', 'Max HP', 'How much damage you can take before you go down.'],
  ['mag', 'Intelligence', 'MAG', 'Power of spells, magic skills, poison and healing.'],
  ['maxMp', 'Focus', 'Max MP', 'Mana for class skills and spells.'],
  ['spd', 'Agility', 'SPD', 'Better odds of running away from fights.'],
  ['luck', 'Luck', 'LUCK', 'Critical hits and luckier gamble moves.'],
  ['cha', 'Charisma', 'CHA', 'Cheaper shops, more hype from the crowd, mobs beg sooner, and people trust you faster.'],
  ['xpPct', 'Fast Learner', 'XP%', 'Bonus experience from every fight.'],
];
function statSources() {
  const z = () => Object.fromEntries(Object.keys(BASE_STATS).map((k) => [k, 0]));
  const src = { base: { ...BASE_STATS }, race: z(), class: z(), level: z(), perks: z(), gear: z() };
  for (const k in race().mods) src.race[k] += race().mods[k];
  for (const k in cls().mods) src.class[k] += cls().mods[k];
  for (const p of G.perks || []) for (const k in PERKS[p].mods || {}) src.perks[k] += PERKS[p].mods[k];
  const l = G.lvl - 1;
  Object.assign(src.level, { maxHp: l * 6, maxMp: l * 3, atk: l, def: Math.floor(l / 2), mag: l });
  const total = stats();
  for (const k in total) src.gear[k] = total[k] - ['base', 'race', 'class', 'level', 'perks'].reduce((t, n) => t + (src[n][k] || 0), 0);
  return { src, total };
}
let sheetFrom = 'menu';
function openSheet(from = 'menu') {
  sheetFrom = from;
  const { src, total } = statSources();
  const names = { base: 'Base', race: race().name, class: cls().name, level: 'Level', perks: 'Enhancements', gear: 'Gear' };
  const rows = SHEET.map(([k, nm, short, what]) => {
    const parts = Object.keys(names).filter((n) => n !== 'base' && src[n][k]).map((n) => `<span class="${src[n][k] > 0 ? 'up' : 'down'}">${src[n][k] > 0 ? '+' : ''}${src[n][k]} ${esc(names[n])}</span>`);
    const val = k === 'xpPct' ? `+${total[k]}%` : total[k];
    return `<div class="sheet-row"><div class="sheet-top"><span class="sheet-nm">${nm} <small>${short}</small></span><span class="sheet-val">${val}</span></div>
      <div class="sheet-what">${what}</div><div class="sheet-src">${k === 'xpPct' ? '' : `${src.base[k]} base`}${parts.length ? (k === 'xpPct' ? '' : ' ') + parts.join(' ') : ''}</div></div>`;
  }).join('');
  const c = cls();
  showOverlay(`
    <div class="talk-head"><img src="${heroSprite(race(), c, 'down', 0, G.sex).toDataURL()}" alt=""><div class="who">
      <b style="font-size:18px">${esc(G.name)}</b>
      <span class="muted" style="font-size:14px">${G.sex === 'f' ? 'Female' : 'Male'} ${esc(race().name)} ${esc(c.name)}, former ${esc(job().name.toLowerCase())}</span>
      <span style="font-size:14px;color:var(--cyan)">Level ${G.lvl} · ${G.xp} / ${xpNeed(G.lvl)} XP</span></div></div>
    <h2>CHARACTER SHEET</h2>
    <div class="sheet">${rows}</div>
    <h3 class="sub">MOVES</h3>
    <p style="font-size:15px"><b style="color:var(--gold)">${G.equip.weapon ? 'Swing' : 'Punch'}</b> (no MP): ${esc(moveLvlNote('weapon'))}, +${Math.round((movePow('weapon') - 1) * 100)}% damage</p>
    <p style="font-size:15px"><b style="color:var(--gold)">Kick</b> (no MP): ${esc(moveLvlNote('kick'))}, +${Math.round((movePow('kick') - 1) * 100)}% damage</p>
    <p style="font-size:15px"><b style="color:var(--gold)">${esc(c.skill.name)}</b> (${moveMp('class', c.skill)} MP): ${esc(c.skill.desc)} <span style="color:var(--cyan)">${esc(moveLvlNote('class'))}</span></p>
    ${G.moves.map((m) => `<p style="font-size:15px"><b style="color:var(--gold)">${esc(MOVES[m].name)}</b> (${moveMp(m, MOVES[m])} MP): ${esc(MOVES[m].desc)} <span style="color:var(--cyan)">${esc(moveLvlNote(m))}</span></p>`).join('')}
    <p class="muted" style="font-size:14px">Moves level up the more you use them, with no max level. Each level needs more uses than the last. +10% power per level up to Lv 5, then +5% per level, and mana moves cost less MP now and then (never below half). Swing/Punch and Kick level up the same way.</p>
    <p style="font-size:14px;color:#ff8a8a">${esc(cannotText(c))}</p>
    <p class="muted" style="font-size:14px">Every level gives +6 HP, +3 MP, +1 STR, +1 INT, and +1 DEF every other level. Gear, enhancements, race and class add the rest.</p>
    <button class="btn grey" data-act="sheetback" style="position:sticky; bottom:0">BACK</button>`);
}
overlayHandlers.sheet = () => openSheet('menu');
overlayHandlers.gsheet = () => openSheet('gear');
overlayHandlers.sheetback = () => (sheetFrom === 'gear' ? renderGear() : openMenu(true));
overlayHandlers.quit = () => showTitle();
overlayHandlers.skiptut = () => finishTutorial();

// ---------- Battle ----------
function makeEnemy(member, i, depth = 0) {
  const base = MOBS[member.type];
  const e = { id: i, type: member.type, name: base.name, sprite: base.sprite, atkKey: base.sprite, hp: base.hp, atk: base.atk, def: base.def, spd: base.spd, xp: base.xp, tokens: base.tokens, drops: base.drops, traits: member.traits.slice(), elite: member.elite, alive: true, flash: 0, slash: 0, intent: 'attack', begged: false, poison: 0, frozen: 0 };
  if (e.traits.includes('armored')) e.def += 3;
  if (e.elite) { e.hp = Math.round(e.hp * 1.6); e.atk = e.atk * 1.15 + 1; e.xp *= 2; }
  // Danger comes from the floor and how deep into it you are (stage 1 to the bosses), never from your level.
  // So leveling up makes you stronger for real. Numbers per floor live in FLOORS (data.js).
  const f = fd(), lerp = ([a, b]) => a + (b - a) * Math.max(0, Math.min(1, depth));
  e.hp = Math.round(e.hp * lerp(f.hp)); e.atk = Math.round(e.atk * lerp(f.atk));
  // Floor 1 stage 1 mobs are softer: 25% less HP and attack at the very start, back to normal by the first gate.
  // The first section of stage 1 (where new heroes start) is softer still: 45% less HP and attack.
  if (G.floor === 1 && depth < 0.25) { const k = depth < FIRST_SECTION_COLS / 24 ? 0.55 : 0.75 + depth; e.hp = Math.max(1, Math.round(e.hp * k)); e.atk = Math.max(1, Math.round(e.atk * k)); }
  e.def = Math.round(e.def * fsize());
  e.xp = Math.round(e.xp * (1 + depth) * fsize());
  e.tokens = [Math.round(e.tokens[0] * fsize()), Math.round(e.tokens[1] * fsize())];
  e.healer = !!base.healer; e.poisonHit = base.poison || 0;
  e.rally = !!base.rally; e.bleedHit = base.bleed || 0; e.fineHit = base.fine || 0; e.stealHit = base.steal || 0;
  if (member.tutorial) { e.hp = 9; e.atk = 3; }
  const em = enemyMods();
  e.hp = Math.round(e.hp * em.hp); e.atk = Math.round(e.atk * em.atk);
  if (member.champ) { e.hp = Math.round(e.hp * 1.5); e.atk = Math.round(e.atk * 1.15); e.xp *= 2; }
  e.maxHp = e.hp;
  const label = e.traits.map((t) => TRAITS[t].name).join(' ');
  e.full = (member.champ && e.elite ? 'Champion ' : e.elite ? 'Elite ' : '') + (label ? label + ' ' : '') + e.name;
  return e;
}

let B_DEPTH = 0;
function startBattle(mob, ambush = false) {
  moveHeld = null;
  // Respawned mobs used to forget their depth and show up as weak as stage 1 mobs anywhere.
  const depth = mob.depth != null ? mob.depth : (roomAt(FL, mob.x, mob.y) || {}).depth || 0;
  const enemies = mob.members.map((m, i) => makeEnemy(m, i, depth));
  B_DEPTH = depth;
  if (mob.respawn) for (const e of enemies) e.respawn = true;
  beginBattle(enemies, mob);
  say(`<b>Fight!</b> ${esc(enemies.map((e) => e.full).join(', '))}`);
  if (ambush) {
    for (const e of enemies) e.frozen = Math.max(e.frozen || 0, 1);
    say(`<span class="good">Sneak attack!</span> ${mob.sleep ? 'You caught them napping.' : 'They never saw you coming.'} They lose their first turn.`);
    questEvent('sneak');
  }
  if (mob.champ) bookie('A PATRON\'S CHAMPION! Beat it in 6 turns or less and the Patron pays double.');
  else if (mob.goons) bookie(`${G.rival.name} hired some muscle. The Patrons love a grudge match.`);
  else if (mob.trap) bookie('It was a TRAP! The chest was bait. Win and the gold box is yours.');
  else if (mob.elite) bookie('An elite! Somebody up there just doubled their bet against you.');
  tut('battle');
}
function startBossBattle(b) {
  const d = BOSSES[b.type];
  // Bosses are built for their floor and don't grow with your level: about 10 to 14 turns, and you'll need to heal.
  const e = { id: 0, name: d.name, full: d.name, sprite: d.sprite, atkKey: b.type, bossId: b.id, bossType: b.type, hp: d.hp, atk: d.atk, def: d.def, spd: d.spd, xp: d.xp, tokens: d.tokens, drops: [], traits: [], boss: true, alive: true, flash: 0, slash: 0, intent: 'attack', begged: true, phase: 1, poison: 0, frozen: 0 };
  const em = enemyMods();
  e.hp = Math.round(e.hp * em.hp); e.atk = Math.round(e.atk * em.atk);
  // The Encore boss: the same boss, back for a rematch and much tougher.
  if (b.encore) { e.hp = Math.round(e.hp * 1.4); e.atk = Math.round(e.atk * 1.1); e.xp *= 2; e.name = 'Encore ' + d.name.replace(/^The /, ''); e.full = e.name; }
  // A rival you helped softened this boss up before you got here.
  if (G.rival && G.rival.assist === G.floor && !b.encore) { e.hp = Math.round(e.hp * 0.85); G.rival.assist = 0; say(`${esc(G.rival.name)} already hit it hard before you got here. It has 15% less HP!`); }
  e.maxHp = e.hp;
  beginBattle([e], null);
  bookie(d.announce);
  say(esc(d.intro));
}
function beginBattle(enemies, mob) {
  mode = 'battle';
  if (G.invis > 0) { G.invis = 0; say('You fade back into view.'); }
  prompt = null;
  FX = { proj: null, pops: [], bursts: [], heroFlash: 0 };
  B = { enemies, mob, depth: mob ? B_DEPTH : 1, phase: 'menu', turn: 0, buff: { ...(G.buff || {}) }, poison: 0, stolen: [], guard: false };
  G.buff = null;
  if (G.kitNext) { const k = G.kitNext; G.kitNext = null; applyKitBoost(k); }
  for (const e of B.enemies) rollIntent(e);
  if (FL.rule.id === 'cowards') for (const e of B.enemies) if (!e.boss && !e.traits.includes('cowardly')) e.traits.push('cowardly');
  renderControls();
  updateHud();
}

function rollIntent(e) {
  const r = R.next();
  if (e.boss) e.intent = r < 0.45 ? 'attack' : r < 0.75 ? 'heavy' : 'fare';
  else e.intent = r < 0.68 ? 'attack' : r < 0.88 ? 'heavy' : 'defend';
  // Floor 2 and below: some mobs patch up a badly hurt friend instead of attacking.
  if (!e.boss && (e.healer || fd().healers) && B && hurtFriend(e) && R.chance(e.healer ? 0.6 : 0.25)) e.intent = 'heal';
  // Floor 3: mobs blare an alarm so every friend hits 15% harder (up to 3 times a fight).
  else if (!e.boss && (e.rally || fd().rally) && B && (B.rallies || 0) < 3 && B.enemies.filter((x) => x.alive).length > 1 && R.chance(e.rally ? 0.4 : 0.1)) e.intent = 'rally';
}
function hurtFriend(e) { return B.enemies.filter((x) => x.alive && x !== e && x.hp < x.maxHp * 0.45).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0]; }
function intentText(e) {
  if (!e.alive) return 'Down';
  if (e.frozen > 0) return 'Frozen';
  const a = ATTACKS[e.atkKey] || ATTACKS.rat;
  if (e.intent === 'attack') return 'Next: ' + a.name;
  if (e.intent === 'heavy') return 'Winding up: ' + a.heavy;
  if (e.intent === 'defend') return 'Defending';
  if (e.intent === 'heal') return 'Next: Patch up a friend';
  if (e.intent === 'rally') return 'Next: Blare the alarm (friends hit harder)';
  return 'Next: ' + ((BOSSES[e.bossType] || {}).special || 'Special');
}

function alive() { return B.enemies.filter((e) => e.alive); }
function heroAtk() { return stats().atk + (B.buff.atk || 0); }
function heroDef() { return stats().def + (B.buff.def || 0) + (B.guard ? 4 : 0); }
function avgDef() { const a = alive(); return a.length ? a.reduce((s, e) => s + e.def, 0) / a.length : 0; }

// Rough damage for each move kind, so the Attack menu can show and sort by it.
// Returns { dmg } per target, plus all: true when it hits every mob, or util: text for non-damage moves.
// Magic power: magic stat scaled to sit level with physical attack, so spell users and fighters hit about as hard.
function magPow() { return stats().mag * 1.2 + 2; }
// Rough damage for each move kind, so the Attack menu can show and sort by it. Same formulas as castMove.
// Balance targets: single-target specials about 1.3-1.7x a basic hit, hit-all moves about 0.7x per mob,
// utility moves trade damage for an effect.
function moveEstimate(kind) {
  const s = stats(), P = heroAtk() + 2, d = avgDef(), M = magPow() + 1, m = s.mag;
  const hit = (n) => Math.max(1, n);
  const tick = 2 + Math.floor(m / 4);
  const T = {
    double: () => ({ dmg: hit(P * 1.5 - d) }),
    bolt: () => ({ dmg: M * 1.1 }),
    flashy: () => ({ dmg: hit(P * 1.3 - d) }),
    shrapnel: () => ({ dmg: hit(P * 0.35 + M * 0.35 - d / 2), all: true }),
    talk: () => ({ util: 'RATTLE' }),
    heal: () => ({ util: '+' + Math.round(15 + m * 1.2) + ' HP' }),
    stun: () => ({ dmg: hit(P * 0.9 - d) }),
    steal: () => ({ dmg: hit(P * 1.1 - d) }),
    burst: () => ({ dmg: hit(M * 0.7 - d / 2), all: true }),
    freeze: () => ({ dmg: M * 0.8 }),
    drain: () => ({ dmg: M * 0.8 }),
    poison: () => ({ dmg: M * 0.4 + 3 * tick }),
    multi: () => ({ dmg: 3 * hit(P * 0.5 - d) }),
    song: () => ({ util: '+3 ATK' }),
    rampage: () => ({ dmg: hit(P * 0.7 - d), all: true }),
    crit: () => ({ dmg: P * 1.4 }),
    guard: () => ({ util: '+5 DEF' }),
    blind: () => ({ util: 'STUN' }),
    curse: () => ({ dmg: M * 0.8 }),
    execute: () => ({ dmg: hit(P * 0.9 - d) }),
    shred: () => ({ dmg: P * 0.9 }),
    parry: () => ({ util: 'PARRY' }),
    gamble: () => ({ dmg: hit(P * 1.3 - d) }),
    audit: () => ({ dmg: M * 0.8 }),
    chain: () => ({ dmg: M * 0.5 * 3 / Math.max(1, alive().length), all: true }),
    reckless: () => ({ dmg: hit(P * 1.9 - d) }),
    bleed: () => ({ dmg: hit(P * 0.7 - d) + 3 * Math.round(P * 0.3) }),
    barrier: () => ({ util: '+' + Math.round(10 + m * 1.5) + ' SHIELD' }),
    mark: () => ({ dmg: hit(P * 0.6 - d) }),
    venom: () => ({ dmg: 3 * tick }),
    frost: () => ({ dmg: M * 0.8 }),
    leech: () => ({ dmg: M * 0.9 }),
    mend: () => ({ util: '+' + (25 + m) + ' HP' }),
    iron: () => ({ util: '+4 DEF' }),
    fireball: () => ({ dmg: hit(M * 0.8 - d / 2), all: true }),
    lightning: () => ({ dmg: M * 0.95, all: true }),
  };
  const r = (T[kind] || (() => ({ util: '' })))();
  if (r.dmg != null) r.dmg = Math.max(1, Math.round(r.dmg));
  return r;
}

// Everything you can do when you tap Attack. Free attacks come first, strongest on top,
// then mana moves, strongest on top, with heals and buffs at the bottom.
function fightOptions() {
  const w = G.equip.weapon && ITEMS[G.equip.weapon];
  const est = (n) => Math.max(1, Math.round(n));
  const n = Math.max(1, alive().length);
  const free = [], items = [], mana = [];
  // Regular moves level up with use too (owner request), same curve as mana moves but no MP.
  const lv = (id) => (moveLvl(id) > 1 ? ' Lv' + moveLvl(id) : '');
  free.push({ id: 'weapon', label: (w ? 'Swing ' + w.name : 'Punch') + lv('weapon'), type: w ? 'WEAPON' : 'PHYSICAL', info: 'Hits one mob. ' + moveLvlNote('weapon') + '.', dmg: est((heroAtk() + 1 - avgDef()) * movePow('weapon')), target: 'one' });
  free.push({ id: 'kick', label: 'Kick' + lv('kick'), type: 'PHYSICAL', info: 'Weaker, but stops a wind-up. ' + moveLvlNote('kick') + '.', dmg: est(((heroAtk() + 1) * 0.7 - avgDef()) * movePow('kick')), target: 'one' });
  for (const id of G.order) {
    if (count(id) > 0 && ITEMS[id].type === 'bomb') {
      const mult = (isR('gnome') ? 1.5 : 1) * (hasPerk('demo') ? 1.3 : 1);
      items.push({ id: 'bomb:' + id, label: `${ITEMS[id].name} x${count(id)}`, type: 'BOMB', info: 'Hits every mob. Uses one up.', dmg: Math.round(ITEMS[id].dmg * mult * fsize()), all: true, target: 'all', item: true });
    }
    if (count(id) > 0 && ITEMS[id].type === 'throw') {
      const fx = ITEMS[id].fx;
      items.push({ id: 'throw:' + id, label: `${ITEMS[id].name} x${count(id)}`, type: 'KIT', info: kitFxText(fx, 't') + ' Uses one up.', dmg: fx.dmg ? Math.round(fx.dmg * fsize()) : 0, util: fx.dmg ? null : 'STATUS', all: !!fx.all, target: fx.all ? 'all' : 'one', item: true });
    }
  }
  const sk = cls().skill;
  const add = (id, mid, def, type, kind) => {
    const e = moveEstimate(kind), l = moveLvl(mid);
    // Kit items can make class moves free (G.freeCast) or stronger this fight (B.skillPow).
    const classy = type === 'CLASS', pw = classy && B && B.skillPow ? 1 + B.skillPow / 100 : 1;
    mana.push({ id, label: def.name + (l > 1 ? ' Lv' + l : ''), type, info: def.desc + ' ' + moveLvlNote(mid) + '.', target: def.target, mp: moveMp(mid, def), free: classy && G.freeCast > 0, dmg: e.dmg ? Math.round(e.dmg * movePow(mid) * pw) : 0, all: e.all, util: e.util });
  };
  add('move:class', 'class', sk, 'CLASS', sk.kind);
  for (const m of G.moves) add('move:' + m, m, MOVES[m], MOVES[m].kind ? 'CLASS' : 'SPELL', MOVES[m].kind || m);
  const total = (o) => (o.dmg || 0) * (o.all ? n : 1);
  free.sort((x, y) => total(y) - total(x));
  items.sort((x, y) => total(y) - total(x));
  mana.sort((x, y) => total(y) - total(x));
  return [...mana, ...free, ...items];
}
function fightOptHtml(o) {
  const big = o.util != null && !o.dmg
    ? `<span class="fdmg util">${esc(o.util)}</span>`
    : `<span class="fdmg">${o.dmg}<small>${o.all ? 'EACH' : 'DMG'}</small></span>`;
  const tag = o.free ? '<span class="fmp">FREE</span>' : o.mp ? `<span class="fmp">${o.mp} MP</span>` : '';
  return `<button class="btn red text fight-opt ${o.mp ? 'mana' : ''}" data-b="act" data-arg="${o.id}" ${o.mp && !o.free && G.mp < o.mp ? 'disabled' : ''}>
    <span class="fmain"><span class="ftop"><b>${esc(o.label)}</b>${tag}${o.all ? '<span class="fall">ALL</span>' : ''}</span><span class="finfo">${esc(o.info)}</span></span>${big}</button>`;
}

function renderBattleControls() {
  const foes = `<div class="foes">${B.enemies.map((e) => `<div class="foe ${e.alive ? '' : 'dead'}"><span><span class="nm">${esc(e.full)}</span> <span class="muted">${Math.max(0, e.hp)}/${e.maxHp}</span> <span class="xpv">${xpFor(e)} XP</span>${e.traits.length ? `<br><span class="tr">${e.traits.map((t) => esc(TRAITS[t].desc)).join(' · ')}</span>` : ''}${e.poison ? ' <span class="tr" style="color:#b8e05a">Poisoned</span>' : ''}${e.bleed ? ' <span class="tr" style="color:#ff8a8a">Bleeding</span>' : ''}${e.marked ? ' <span class="tr" style="color:#f5c542">Wanted</span>' : ''}</span><span class="in">${esc(intentText(e))}</span></div>`).join('')}</div>`;
  let btns = '';
  if (B.phase === 'menu') {
    btns = `<div class="grid2">
      <button class="btn red" data-b="fight">ATTACK ▸</button>
      <button class="btn green" data-b="items">ITEM ▸</button>
      <button class="btn" data-b="guard">GUARD</button>
      <button class="btn grey" data-b="run" ${B.enemies.some((e) => e.boss) ? 'disabled' : ''}>RUN</button></div>`;
  } else if (B.phase === 'fight') {
    const opts = fightOptions();
    // Three sections, mana moves first (owner request): mana moves, free melee moves, and item moves that use something up.
    // Tap a section's header to fold it shut or open it again. The choice is saved with the hero.
    const melee = opts.filter((o) => !o.mp && !o.item), itemMoves = opts.filter((o) => o.item), mana = opts.filter((o) => o.mp);
    const shut = G.shutMoveSecs || {};
    const sec = (key, head, list, empty) => `<button class="opt-head" data-b="sec" data-arg="${key}"><span><span class="opt-arrow">${shut[key] ? '▶' : '▼'}</span> ${head}</span><span>${list.length}</span></button>`
      + (shut[key] ? '' : list.length ? list.map(fightOptHtml).join('') : empty ? `<p class="muted opt-empty">${empty}</p>` : '');
    btns = `<div class="stack opts">${sec('mana', `MANA MOVES · you have ${G.mp} MP`, mana, 'No mana moves yet.')}${sec('melee', 'FREE MOVES · no mana', melee, '')}${sec('item', 'ITEM MOVES · uses one up', itemMoves, 'No bombs or throwables in your bag.')}</div><button class="btn grey" data-b="back">BACK</button>`;
  } else if (B.phase === 'target') {
    btns = `<p class="muted" style="margin:0">Who gets the ${esc(B.pendingLabel)}?</p><div class="stack opts">${alive().map((e) => `<button class="btn red text" data-b="target" data-arg="${e.id}">${esc(e.full)} (${e.hp} HP)</button>`).join('')}</div><button class="btn grey" data-b="back">BACK</button>`;
  } else if (B.phase === 'items') {
    const usable = G.order.filter((id) => count(id) > 0 && ['potion', 'food'].includes(ITEMS[id].type)).sort((a, b) => itemGroup(a) - itemGroup(b) || itemPower(b) - itemPower(a));
    btns = `<div class="stack opts">${usable.map((id) => { const w = potionWait(id); return `<button class="btn green text" data-b="use" data-arg="${id}" ${w ? 'disabled' : ''}>${G.favs[id] ? '★ ' : ''}${ITEMS[id].type === 'food' ? 'EAT' : 'DRINK'} ${esc(ITEMS[id].name)} x${count(id)}${w ? ` (${w})` : ''}</button>`; }).join('') || '<p class="muted">No potions or food. Bombs are under Attack.</p>'}</div><button class="btn grey" data-b="back">BACK</button>`;
  } else if (B.phase === 'busy') {
    btns = '<div class="grid2"><button class="btn grey" disabled>...</button><button class="btn grey" disabled>...</button></div>';
  } else if (B.phase === 'end') {
    btns = '<button class="btn green" data-b="continue">CONTINUE</button>';
  }
  // The mob list only shows on the main menu screens, so action lists always have room.
  const showFoes = ['menu', 'busy', 'end'].includes(B.phase);
  // Folding a move group (or anything else that redraws the same list) keeps your place in the list.
  const oldOpts = controls.querySelector('.opts');
  const optScroll = oldOpts && controls.dataset.phase === B.phase ? oldOpts.scrollTop : 0;
  controls.innerHTML = (showFoes ? foes : '') + btns;
  controls.dataset.phase = B.phase;
  const newOpts = controls.querySelector('.opts');
  if (newOpts) newOpts.scrollTop = optScroll;
  // Picking a move hides the text box so more choices fit on screen.
  textbox.classList.toggle('picking', ['fight', 'target', 'items'].includes(B.phase));
}

function battleInput(cmd, arg) {
  if (!B) return;
  if (cmd === 'back') { B.phase = 'menu'; return renderBattleControls(); }
  if (cmd === 'continue') return endBattleReturn();
  if (B.phase === 'busy') return;
  if (cmd === 'fight') { B.phase = 'fight'; return renderBattleControls(); }
  if (cmd === 'items') { B.phase = 'items'; return renderBattleControls(); }
  if (cmd === 'sec') {
    G.shutMoveSecs = G.shutMoveSecs || {};
    G.shutMoveSecs[arg] = !G.shutMoveSecs[arg];
    save();
    return renderBattleControls();
  }
  if (cmd === 'act') {
    const o = fightOptions().find((x) => x.id === arg);
    if (!o) return;
    if (o.target === 'one') {
      B.pending = o.id; B.pendingLabel = o.label;
      if (alive().length === 1) return doPlayer(o.id, alive()[0].id);
      B.phase = 'target'; return renderBattleControls();
    }
    return doPlayer(o.id, null);
  }
  if (cmd === 'target') return doPlayer(B.pending, Number(arg));
  if (cmd === 'use') { if (potionWait(arg)) return; return doPlayer('use:' + arg, null); }
  if (cmd === 'guard') return doPlayer('guard', null);
  if (cmd === 'run') return doPlayer('run', null);
}

// ----- Battle effects -----
const HERO_C = { x: 52, y: 116 };
function enemyBox(e) {
  const idx = B.enemies.indexOf(e);
  const n = B.enemies.length;
  const pos = B.enemies[0].boss ? [[146, 18], [94, 50], [206, 50]] : n === 1 ? [[154, 38]] : n === 2 ? [[128, 40], [180, 36]] : [[112, 42], [154, 34], [196, 42]];
  const [x, y] = pos[idx] || pos[0];
  const size = e.boss ? 48 : 32;
  return { x, y, size, cx: x + size / 2, cy: y + size / 2 };
}
function fly(from, to, kind, color, dur = 380) {
  return new Promise((res) => {
    let done = false;
    const finish = () => { if (!done) { done = true; FX.proj = null; res(); } };
    FX.proj = { x0: from.x, y0: from.y, x1: to.x, y1: to.y, kind, color, t0: performance.now(), dur, finish };
    setTimeout(finish, dur + 150);
  });
}
function burst(x, y, kind, color) { FX.bursts.push({ x, y, kind, color, t0: performance.now() }); }
function pop(x, y, text, color) { FX.pops.push({ x, y, text, color, t0: performance.now() }); }
function popHero(text, color) { pop(HERO_C.x, HERO_C.y - 26, text, color); }

function hitEnemy(e, dmg, why = '') {
  // Bosses take 25% less from mana moves, so one big special can't melt them.
  if (e.boss && B && B.casting) dmg *= 0.75;
  if (B && B.casting && B.movePow) dmg *= B.movePow;
  if (e.marked) dmg *= 1.3;
  if (e.boss && hasPerk('bosshunter')) dmg *= 1.2;
  dmg = Math.max(1, Math.round(dmg));
  e.hp -= dmg;
  e.flash = 12;
  const b = enemyBox(e);
  pop(b.cx, b.y - 4, '-' + dmg, '#fff6e0');
  say(`${why}${esc(e.full)} takes <b>${dmg}</b> damage.`);
  if (e.hp <= 0) killEnemy(e);
  else if (e.boss && e.phase === 1 && e.hp <= e.maxHp / 2) {
    e.phase = 2; e.atk = Math.round(e.atk * 1.2);
    bookie(BOSSES[e.bossType].angry);
    if (e.bossType === 'buffet') splitBlob(e);
    if (e.bossType === 'metermaid') splitBlob(e, 'drone');
  }
}

// The Buffet Blob splits off two Leftover Blobs when it gets angry (phase 2).
function splitBlob(boss, kind = 'leftover') {
  const m = MINIONS[kind];
  for (let i = 0; i < 2 && B.enemies.length < 3; i++) {
    const e = { id: B.enemies.length, name: m.name, full: m.name, sprite: m.sprite, atkKey: m.atkKey, hp: m.hp, maxHp: m.hp, atk: m.atk, def: m.def, spd: m.spd, xp: m.xp, tokens: m.tokens, drops: kind === 'drone' ? ['j_wire'] : ['food_mystery'], traits: [], alive: true, flash: 0, slash: 0, intent: 'attack', begged: true, poison: 0, frozen: 0, minion: true };
    B.enemies.push(e);
  }
  say(kind === 'drone' ? `${esc(boss.full)} radios for backup! <b>Ticket Drones</b> join the fight.` : `${esc(boss.full)} splits! <b>Leftover Blobs</b> join the fight.`);
}
function killEnemy(e) {
  e.alive = false; e.hp = 0;
  G.kills++;
  say(`${esc(e.full)} is defeated!`);
  if (!FL.tutorial) achieve('firstblood');
  if (e.traits.includes('explosive')) {
    const d = Math.round(12 * fsize());
    G.hp -= d; flashHp();
    const b = enemyBox(e);
    burst(b.cx, b.cy, 'boom', '#f5c542');
    popHero('-' + d, '#ff5fa2');
    say(`It explodes! You take <b>${d}</b> damage.`);
  }
  if (e.traits.includes('famous')) { addHype(2); achieve('ratings'); }
  // Hype gear: +0.2 hype per kill for the first piece, +0.1 for each more, never more than +0.4.
  // (It used to be +0.5 per piece, so a full hype outfit opened a box every two kills.)
  const hypeGear = GEAR_SLOTS.filter((sl) => G.equip[sl] && ITEMS[G.equip[sl]].hype).length;
  if (hypeGear) addHype(Math.min(0.4, 0.1 + 0.1 * hypeGear));
  if (isR('kobold')) { G.tokens += 3; say('You pocket 3 shiny tokens off it.'); }
  if (isR('wisp')) { G.mp = Math.min(stats().maxMp, G.mp + 2); say('You drink its spark. +2 MP.'); }
  if (isR('ghoul')) { G.hp = Math.min(stats().maxHp, G.hp + 4); say(rMsg('You feed on it.') + ' +4 HP.'); }
}

async function doPlayer(action, targetId) {
  B.phase = 'busy';
  renderBattleControls();
  const s = stats();
  B.turn++;
  B.guard = false;
  const target = targetId === null ? null : B.enemies.find((x) => x.id === targetId && x.alive);
  const tb = target && enemyBox(target);
  if (action === 'weapon' || action === 'kick') {
    if (!target) { B.phase = 'menu'; return renderBattleControls(); }
    const w = G.equip.weapon && ITEMS[G.equip.weapon];
    const def = target.def + (target.intent === 'defend' ? 2 : 0);
    let dmg = heroAtk() + R.int(0, 2) - def;
    if (action === 'kick') {
      dmg = (heroAtk() + R.int(0, 2)) * 0.7 - def;
      say('You <b>kick</b>!');
      await fly(HERO_C, { x: tb.cx, y: tb.cy }, 'fist', '#f2b48a', 260);
      burst(tb.cx, tb.cy, 'star', '#fff6e0');
      if (target.intent === 'heavy') { target.intent = 'attack'; say(`You knock ${esc(target.full)} off balance. No wind-up!`); }
    } else {
      say(w ? `You swing your <b>${esc(w.name)}</b>!` : 'You <b>punch</b>!');
      if (w) { burst(tb.cx, tb.cy, 'slash', '#fff6e0'); await sleep(220); }
      else { await fly(HERO_C, { x: tb.cx, y: tb.cy }, 'fist', '#f2b48a', 260); burst(tb.cx, tb.cy, 'star', '#fff6e0'); }
    }
    if (isR('orc') && G.hp < s.maxHp / 3) { dmg *= 1.5; say(`${esc(race().name)} rage!`); }
    if (hasPerk('adrenaline') && G.hp < s.maxHp / 2) dmg *= 1.25;
    if (isR('minotaur') && action === 'weapon' && !B.charged) { B.charged = true; dmg *= 1.5; say(rMsg('You charge in horns first!')); }
    const crit = R.chance(0.05 + s.luck * 0.01);
    if (crit) dmg *= 1.5;
    const pow = movePow(action);
    hitEnemy(target, dmg * pow, crit ? 'Critical! ' : '');
    const leech = leechShare();
    if (leech > 0) { const h = Math.max(1, Math.round(Math.max(1, dmg * pow) * leech)); G.hp = Math.min(s.maxHp, G.hp + h); popHero('+' + h, '#6bbf59'); }
    if (action === 'weapon' && isR('werewolf') && target.alive && R.chance(0.2)) { await sleep(200); burst(tb.cx, tb.cy, 'slash', '#c8334a'); hitEnemy(target, (heroAtk() + R.int(0, 2) - def) * pow, rMsg('You lunge again!') + ' '); }
    if (isR('goblin') && R.chance(0.25)) { const t = R.int(1, 3); G.tokens += t; say(`You swipe ${t} tokens.`); }
    if (action === 'weapon' && isR('banshee') && target.alive && R.chance(0.15)) { target.frozen = 1; say(`${esc(rMsg('Your wail stuns'))} ${esc(target.full)}!`); }
    if (action === 'weapon' && isR('mushroom') && target.alive && !target.poison && R.chance(0.2)) { target.poison = 3; say(`${esc(rMsg('Your spores poison'))} ${esc(target.full)}!`); }
    gainMoveXp(action, { name: action === 'kick' ? 'Kick' : w ? 'Swing' : 'Punch', mp: 0 });
  } else if (action.startsWith('move:')) {
    await castMove(action.slice(5), target);
  } else if (action.startsWith('bomb:')) {
    const id = action.slice(5);
    const it = ITEMS[id];
    removeItem(id);
    questEvent('bomb');
    say(`You throw a <b>${esc(it.name)}</b>!`);
    const mid = { x: 160, y: 56 };
    await fly(HERO_C, mid, 'bomb', '#5a5373', 420);
    burst(mid.x, mid.y, 'boom', '#f5c542');
    const mult = (isR('gnome') ? 1.5 : 1) * (hasPerk('demo') ? 1.3 : 1);
    for (const e of alive()) hitEnemy(e, it.dmg * mult * fsize());
  } else if (action.startsWith('throw:')) {
    await throwKit(action.slice(6), target);
  } else if (action.startsWith('use:')) {
    const used = action.slice(4);
    consume(used);
    // Going invisible mid-fight is a sure way out, unless it's a boss (they can smell you).
    if (ITEMS[used].invis && !B.enemies.some((e) => e.boss)) {
      say('You vanish. The mobs swing at thin air while you tiptoe away.');
      if (B.mob) { B.mob.stun = 4; B.mob.sus = 0; }
      B.fled = true;
      B.phase = 'end';
      return renderBattleControls();
    }
  } else if (action === 'guard') {
    B.guard = true;
    G.mp = Math.min(s.maxMp, G.mp + 2);
    say('You <b>guard</b>. +4 defense this turn and +2 MP.');
    burst(HERO_C.x, HERO_C.y, 'shield', '#4fd8e8');
  } else if (action === 'run') {
    const a = alive();
    const avg = a.reduce((t, e) => t + e.spd, 0) / a.length;
    const p = clamp(0.5 + (s.spd + (B.buff.spd || 0) - avg) * 0.05 + (hasPerk('escape') ? 0.25 : 0), 0.2, hasPerk('escape') ? 0.97 : 0.9);
    if (isR('centaur') || R.chance(p)) {
      say(isR('centaur') ? rMsg('You gallop away!') : 'You got away!');
      bookie('Running away? Bold strategy. The Patrons are booing.');
      if (B.mob) B.mob.stun = 4;
      B.fled = true;
      B.phase = 'end';
      return renderBattleControls();
    }
    say('You could not get away!');
  }
  updateHud();
  renderBattleControls();
  B.phase = 'busy';
  await sleep(350);
  if (checkEnd()) return;
  await enemyTurn();
}

// Class kit throwables (kits.js): damage that grows with the floor plus a status effect.
// Bosses shrug off stuns from items and only lose a turn to a blinding item 30% of the time.
async function throwKit(id, target) {
  const it = ITEMS[id], fx = it.fx;
  if (!count(id)) return;
  const targets = fx.all ? alive() : target ? [target] : [];
  if (!targets.length) return;
  removeItem(id);
  questEvent('bomb');
  say(`You throw the <b>${esc(it.name)}</b>!`);
  const col = (it.tint && it.tint.r) || '#f5c542';
  if (fx.all) { const mid = { x: 160, y: 56 }; await fly(HERO_C, mid, 'bomb', col, 380); burst(mid.x, mid.y, 'boom', col); }
  else { const tb = enemyBox(target); await fly(HERO_C, { x: tb.cx, y: tb.cy }, 'junk', col, 320); burst(tb.cx, tb.cy, 'star', col); }
  let dealt = 0;
  for (const e of targets) {
    if (!e.alive) continue;
    if (fx.dmg) {
      let d = fx.dmg * fsize() * (isR('gnome') ? 1.2 : 1);
      const low = fx.execute && e.hp <= e.maxHp / 3;
      if (low) d *= 2;
      const before = e.hp;
      hitEnemy(e, d, low ? 'Finisher! ' : '');
      dealt += before - Math.max(0, e.hp);
    }
    if (!e.alive) continue;
    if (fx.stun) { if (e.boss) say(`${esc(e.full)} shrugs off the stun.`); else { e.frozen = Math.max(e.frozen || 0, fx.stun); say(`${esc(e.full)} is stunned!`); } }
    if (fx.blind) { if (R.chance(e.boss ? 0.3 : 0.6)) { e.frozen = Math.max(e.frozen || 0, 1); say(`${esc(e.full)} can't see!`); } else say(`${esc(e.full)} blinks it off.`); }
    if (fx.poison) { e.poison = Math.max(e.poison || 0, fx.poison); say(`${esc(e.full)} is poisoned!`); }
    if (fx.bleed) { e.bleed = Math.max(e.bleed || 0, fx.bleed); e.bleedDmg = Math.max(e.bleedDmg || 0, Math.round(3 * fsize())); say(`${esc(e.full)} is bleeding!`); }
    if (fx.mark && !e.marked) { e.marked = true; say(`${esc(e.full)} is marked. Your hits on it do 30% more.`); }
    if (fx.shred && e.def > 0) { e.def = Math.max(0, e.def - fx.shred); say(`${esc(e.full)} loses ${fx.shred} defense.`); }
    if (fx.weaken) { const w = Math.round(fx.weaken * fsize()); e.atk = Math.max(1, e.atk - w); say(`${esc(e.full)} hits ${w} weaker.`); }
  }
  if (fx.steal) { const t = Math.round(R.int(2, 5) * fsize()) * targets.length; G.tokens += t; say(`You swipe <b>${t}</b> tokens.`); }
  if (fx.drain && dealt > 0) { const h = Math.max(1, Math.round(dealt * fx.drain / 100)); G.hp = Math.min(stats().maxHp, G.hp + h); popHero('+' + h, '#6bbf59'); say(`<span class="good">+${h} HP</span>`); }
  if (fx.hype) addHype(fx.hype);
}

// Move levels (owner request): every use of a mana move earns that move 1 XP, with no max level.
// Uses needed keep growing: Lv 2 at 6 uses, Lv 3 at 18, Lv 4 at 36, Lv 5 at 60, then 90, 126, 168...
// Power: +10% per level up to Lv 5, then +5% per level. MP: 1 less at Lv 3, Lv 5 and every 5 levels
// after that, but never below half the move's base cost.
function moveNeed(l) { return 3 * (l - 1) * l; } // total uses to reach level l
function moveXp(id) { return (G.moveXp && G.moveXp[id]) || 0; }
function moveLvl(id) { const x = moveXp(id); let l = 1; while (x >= moveNeed(l + 1)) l++; return l; }
function movePow(id) { const l = moveLvl(id); return 1 + Math.min(l - 1, 4) * 0.1 + Math.max(0, l - 5) * 0.05; }
function mpCut(l) { return (l >= 3 ? 1 : 0) + (l >= 5 ? 1 : 0) + Math.max(0, Math.floor((l - 5) / 5)); }
function moveMp(id, def) { return Math.max(1, Math.max(1, Math.ceil(def.mp / 2), def.mp - mpCut(moveLvl(id))) - (isR('imp') ? 1 : 0) - (hasPerk('frugal') ? 1 : 0)); }
function moveLvlNote(id) {
  const l = moveLvl(id), left = moveNeed(l + 1) - moveXp(id);
  return `Lv ${l} · ${left} more use${left > 1 ? 's' : ''} to Lv ${l + 1}`;
}
function gainMoveXp(id, def) {
  const before = moveLvl(id);
  G.moveXp = G.moveXp || {};
  G.moveXp[id] = moveXp(id) + 1;
  const l = moveLvl(id);
  if (l > before) {
    if (B) popHero('MOVE LV ' + l + '!', '#4fd8e8');
    say(`<span class="good"><b>${esc(def.name)}</b> grew to Lv ${l}!</span> +${l <= 5 ? 10 : 5}% power${def.mp && mpCut(l) > mpCut(l - 1) ? ' and costs 1 less MP' : ''}.`);
    bookie(R.pick(['Practice makes perfect. Or at least more painful.', 'That move is getting a fan club.', 'Look at that. The crawler is learning.']));
  }
}
async function castMove(id, e) {
  const s = stats();
  const isClass = id === 'class';
  const def = isClass ? cls().skill : MOVES[id];
  const classy = isClass || !!def.kind;
  if (classy && G.freeCast > 0) { G.freeCast--; say(`<span class="good">Free cast!</span>${G.freeCast ? ` ${G.freeCast} left.` : ''}`); }
  else G.mp -= moveMp(id, def);
  B.casting = true;
  B.movePow = movePow(id) * (classy && B.skillPow ? 1 + B.skillPow / 100 : 1);
  try { await castMoveInner(id, e, s, isClass, def); } finally { B.casting = false; B.movePow = 1; }
  gainMoveXp(id, def);
  questEvent('cast');
  if (isClass) questEvent('castClass');
}
async function castMoveInner(id, e, s, isClass, def) {
  const eb = e && enemyBox(e);
  const bolt = async (color) => { if (e) { await fly(HERO_C, { x: eb.cx, y: eb.cy }, 'bolt', color, 320); burst(eb.cx, eb.cy, 'star', color); } };
  say(`You cast <b>${esc(def.name)}</b>!`);
  if (isClass || def.kind) {
    // Balanced power numbers shared with moveEstimate (see POW below): P is physical, M is magic.
    const a = () => heroAtk() + R.int(0, 2);
    const M = () => magPow() + R.int(0, 2);
    const fist = async (color = '#c8334a') => { await fly(HERO_C, { x: eb.cx, y: eb.cy }, 'fist', color, 240); burst(eb.cx, eb.cy, 'boom', color); };
    const allBoom = async (color, proj = 'junk') => { const mid = { x: 160, y: 56 }; await fly(HERO_C, mid, proj, color, 360); burst(mid.x, mid.y, 'boom', color); };
    const healMe = (h) => { h = Math.round(h * (B.movePow || 1)); G.hp = Math.min(s.maxHp, G.hp + h); burst(HERO_C.x, HERO_C.y, 'sparkle', '#6bbf59'); popHero('+' + h, '#6bbf59'); say(`<span class="good">+${h} HP</span>`); };
    switch (def.kind) {
      case 'double': await fist(); hitEnemy(e, (a() + 1) * 1.5 - e.def); break;
      case 'bolt': await bolt(def.color || '#c49af0'); hitEnemy(e, M() * 1.1); break;
      case 'flashy': burst(eb.cx, eb.cy, 'slash', '#f5c542'); await sleep(200); hitEnemy(e, (a() + 1) * 1.3 - e.def); addHype(2); break;
      case 'shrapnel': await allBoom('#b8693a'); for (const x of alive()) hitEnemy(x, ((a() + 1) * 0.35 + M() * 0.35) - x.def / 2); break;
      case 'talk': {
        // No more talking mobs into leaving (owner: no sparing). Now it rattles one mob:
        // it loses its next turn (bosses shrug that part off) and takes 30% more damage for the rest of the fight.
        burst(eb.cx, eb.cy, 'star', '#6aa0d8');
        if (!e.boss) { e.frozen = 1; say(`${esc(e.full)} is rattled and loses its next turn!`); }
        if (!e.marked) { e.marked = true; say(`${esc(e.full)} is shaken. Your hits on it do 30% more.`); }
        break;
      }
      case 'heal': healMe(15 + s.mag * 1.2); break;
      case 'stun': await fist('#8b84a3'); hitEnemy(e, (a() + 1) * 0.9 - e.def); if (e.alive) { e.frozen = 1; say(`${esc(e.full)} is stunned!`); } break;
      case 'steal': {
        burst(eb.cx, eb.cy, 'slash', '#6bbf59'); await sleep(200); hitEnemy(e, (a() + 1) * 1.1 - e.def);
        const t = R.int(1, 2 + Math.floor(G.lvl / 2)); G.tokens += t; say(`You lift <b>${t}</b> tokens from its pockets.`);
        break;
      }
      case 'burst': await allBoom(def.color || '#ff8a3a', 'bolt'); for (const x of alive()) hitEnemy(x, M() * 0.7 - x.def / 2); break;
      case 'freeze': await bolt('#4fd8e8'); hitEnemy(e, M() * 0.8); if (e.alive) { e.frozen = 1; say(`${esc(e.full)} is frozen solid!`); } break;
      case 'drain': { await bolt('#c8334a'); const d = Math.round(M() * 0.8); hitEnemy(e, d); healMe(d * 0.6); break; }
      case 'poison': await bolt('#b8e05a'); hitEnemy(e, M() * 0.4); if (e.alive) { e.poison = 3; say(`${esc(e.full)} is poisoned!`); } break;
      case 'multi':
        for (let i = 0; i < 3 && e.alive; i++) { burst(eb.cx + R.int(-6, 6), eb.cy + R.int(-6, 6), 'star', '#f5c542'); await sleep(140); hitEnemy(e, (a() + 1) * 0.5 - e.def); }
        break;
      case 'song': burst(HERO_C.x, HERO_C.y, 'sparkle', '#ff5fa2'); B.buff.atk = (B.buff.atk || 0) + 3; addHype(1); say('The crowd sings along. +3 attack for this fight.'); break;
      case 'rampage': for (const x of alive()) { const b = enemyBox(x); burst(b.cx, b.cy, 'slash', '#ff8a8a'); } await sleep(220); for (const x of alive()) hitEnemy(x, (a() + 1) * 0.7 - x.def); break;
      case 'crit': await bolt('#4fd8e8'); hitEnemy(e, (a() + 1) * 1.4, 'CRITICAL! '); break;
      case 'guard': burst(HERO_C.x, HERO_C.y, 'shield', '#8b84a3'); B.buff.def = (B.buff.def || 0) + 5; say('You plant your feet. +5 defense.'); healMe(8); break;
      case 'blind':
        for (const x of alive()) { const b = enemyBox(x); burst(b.cx, b.cy, 'star', '#e8dcc0'); }
        await sleep(220);
        for (const x of alive()) { if (R.chance(0.6)) { x.frozen = 1; say(`${esc(x.full)} can't see!`); } else say(`${esc(x.full)} blinks it off.`); }
        break;
      case 'curse': await bolt('#8a4fc9'); hitEnemy(e, M() * 0.8); if (e.alive) { e.atk = Math.max(1, e.atk - 3); say(`${esc(e.full)} feels weaker. Its hits do 3 less.`); } break;
      // ----- Move types added with the new classes -----
      case 'execute': {
        const low = e.hp <= e.maxHp / 3;
        await fist('#5a5373');
        hitEnemy(e, ((a() + 1) * 0.9 - e.def) * (low ? 2 : 1), low ? 'PAST DUE! ' : '');
        break;
      }
      case 'shred': await fist('#f5c542'); hitEnemy(e, (a() + 1) * 0.9); if (e.alive && e.def > 0) { e.def = Math.max(0, e.def - 2); say(`${esc(e.full)}'s armor cracks. -2 defense.`); } break;
      case 'parry': burst(HERO_C.x, HERO_C.y, 'shield', '#fff6e0'); B.parry = 1; say('You raise your guard. The next hit on you gets parried.'); break;
      case 'gamble': {
        const win = R.chance(Math.min(0.65, 0.5 + s.luck * 0.01));
        burst(eb.cx, eb.cy, 'star', win ? '#f5c542' : '#8b84a3'); await sleep(200);
        if (win) { addHype(1); hitEnemy(e, (a() + 1) * 2.2 - e.def, 'JACKPOT! '); } else hitEnemy(e, (a() + 1) * 0.4 - e.def, 'Bust. ');
        break;
      }
      case 'audit': { await bolt(def.color || '#6bbf59'); hitEnemy(e, M() * 0.8); const g = Math.min(2, s.maxMp - G.mp); if (g > 0) { G.mp += g; say(`You claw back <b>${g}</b> MP.`); } break; }
      case 'chain': {
        for (let i = 0; i < 3 && alive().length; i++) {
          const x = R.pick(alive()), b = enemyBox(x);
          await fly(i ? { x: b.cx + 30, y: b.cy - 10 } : HERO_C, { x: b.cx, y: b.cy }, 'bolt', '#ff5fa2', 200);
          burst(b.cx, b.cy, 'star', '#4fd8e8'); hitEnemy(x, M() * 0.5);
        }
        break;
      }
      case 'reckless': {
        const cost = Math.max(1, Math.round(s.maxHp * 0.08));
        G.hp = Math.max(1, G.hp - cost); flashHp(); popHero('-' + cost, '#ff5fa2');
        await fist('#f5c542'); hitEnemy(e, (a() + 1) * 1.9 - e.def);
        say(`The impact costs you <b>${cost}</b> HP.`);
        break;
      }
      case 'bleed': {
        burst(eb.cx, eb.cy, 'slash', '#c8334a'); await sleep(200); hitEnemy(e, (a() + 1) * 0.7 - e.def);
        if (e.alive) { e.bleed = 3; e.bleedDmg = Math.max(1, Math.round((heroAtk() + 1) * 0.3 * (B.movePow || 1))); say(`${esc(e.full)} is bleeding!`); }
        break;
      }
      case 'barrier': {
        const sh = Math.round((10 + s.mag * 1.5) * (B.movePow || 1));
        B.shield = Math.min((B.shield || 0) + sh, sh * 2); // stacks up to two casts
        burst(HERO_C.x, HERO_C.y, 'shield', '#e8dcc0'); popHero('+' + sh + ' SHIELD', '#e8dcc0');
        say(`You wrap up tight. Your shield soaks the next <b>${B.shield}</b> damage.`);
        break;
      }
      case 'mark': await bolt('#f5c542'); hitEnemy(e, (a() + 1) * 0.6 - e.def); if (e.alive && !e.marked) { e.marked = true; say(`${esc(e.full)} is WANTED. Your hits on it do 30% more.`); } break;
    }
    return;
  }
  if (id === 'venom') { await bolt('#b8e05a'); e.poison = 3; say(`${esc(e.full)} is poisoned!`); }
  const M = () => magPow() + R.int(0, 2);
  if (id === 'frost') { await bolt('#4fd8e8'); hitEnemy(e, M() * 0.8); if (e.alive) { e.frozen = 1; say(`${esc(e.full)} is frozen solid!`); } }
  if (id === 'leech') { await bolt('#c8334a'); const d = Math.round(M() * 0.9); hitEnemy(e, d); const h = Math.round((d / 2) * (B.movePow || 1)); G.hp = Math.min(s.maxHp, G.hp + h); popHero('+' + h, '#6bbf59'); }
  if (id === 'mend') { burst(HERO_C.x, HERO_C.y, 'sparkle', '#6bbf59'); const h = Math.round((25 + s.mag) * (B.movePow || 1)); G.hp = Math.min(s.maxHp, G.hp + h); popHero('+' + h, '#6bbf59'); say(`<span class="good">+${h} HP</span>`); }
  if (id === 'iron') { burst(HERO_C.x, HERO_C.y, 'shield', '#8b84a3'); B.buff.def = (B.buff.def || 0) + 4; say('Your skin turns to iron. +4 defense.'); }
  if (id === 'fireball') { const mid = { x: 160, y: 56 }; await fly(HERO_C, mid, 'bolt', '#ff8a3a', 380); burst(mid.x, mid.y, 'boom', '#ff8a3a'); for (const x of alive()) hitEnemy(x, M() * 0.8 - x.def / 2); }
  if (id === 'lightning') { for (const x of alive()) { const b = enemyBox(x); burst(b.cx, b.cy, 'zap', '#f5c542'); } await sleep(250); for (const x of alive()) hitEnemy(x, M() * 0.95); }
}

async function enemyTurn() {
  for (const e of alive()) {
    if (e.frozen > 0) { e.frozen--; say(`${esc(e.full)} is frozen and can't move!`); continue; }
    let acts = 1;
    if (e.traits.includes('fast') && R.chance(0.3)) acts = 2;
    if (FL.rule.id === 'rushhour' && !e.boss && R.chance(0.15)) acts = 2;
    // The Tow Truck Titan's engine roars in phase 2: it acts twice every other turn.
    if (e.bossType === 'towtruck' && e.phase === 2 && B.turn % 2 === 0) acts = 2;
    for (let a = 0; a < acts && e.alive && G.hp > 0; a++) {
      await sleep(180);
      await enemyAct(e);
      updateHud();
      renderBattleControls();
      if (G.hp <= 0) break;
    }
    if (G.hp <= 0) break;
  }
  if (B.poison > 0 && G.hp > 0) { const pd = B.poisonDmg || Math.round(2 * fsize()); G.hp -= pd; B.poison--; if (!B.poison) B.poisonDmg = 0; flashHp(); popHero('-' + pd, '#b8e05a'); say(`${B.burn ? 'The grease burns' : B.bleed ? 'You bleed' : 'Poison stings'}. <b>${pd}</b> damage.`); }
  if (B.regen && G.hp > 0 && G.hp < stats().maxHp) { const h = Math.min(B.regen, stats().maxHp - G.hp); G.hp += h; popHero('+' + h, '#6bbf59'); say(`<span class="good">+${h} HP</span> from your kit.`); }
  for (const e of alive()) if (e.poison > 0 && G.hp > 0) { e.poison--; hitEnemy(e, 2 + Math.floor(stats().mag / 4), 'Venom! '); }
  for (const e of alive()) if (e.bleed > 0 && G.hp > 0) { e.bleed--; hitEnemy(e, e.bleedDmg || 2, 'Bleed! '); }
  for (const e of alive()) rollIntent(e);
  updateHud();
  if (checkEnd()) return;
  if (B.noStun > 0) B.noStun--;
  // Hooked by the Tow Truck Titan: you lose this turn (and can't be hooked again for 2 turns).
  if (B.stun > 0) {
    B.stun = 0; B.noStun = 2; B.turn++;
    say('<b>You are hooked to the tow chain and can\'t act!</b>');
    await sleep(600);
    return enemyTurn();
  }
  // Hurt cowardly mobs beg for their lives. There is no sparing (owner request): it just cowers and loses a turn.
  const beggar = alive().find((e) => !e.begged && !e.boss && e.traits.includes('cowardly') && e.hp <= e.maxHp * (0.35 + Math.max(0, chaBonus()) * 0.01));
  if (beggar) {
    beggar.begged = true;
    beggar.frozen = Math.max(beggar.frozen || 0, 1);
    say(`${esc(beggar.full)} drops to the ground and begs for its life! Nobody is listening. It cowers and loses a turn.`);
  }
  B.phase = 'menu';
  renderBattleControls();
}

// Bubble Wrap shield (Warehouse Packer) soaks damage before it reaches your HP. Returns what is left.
function soakShield(dmg) {
  if (!B || !B.shield) return dmg;
  const s = Math.min(B.shield, dmg);
  B.shield -= s;
  burst(HERO_C.x, HERO_C.y, 'shield', '#e8dcc0');
  say(`Your shield soaks <b>${s}</b>${B.shield ? ` (${B.shield} left)` : ' and pops'}.`);
  return dmg - s;
}
async function enemyAct(e) {
  if (e.intent === 'defend') { say(`${esc(e.full)} braces itself.`); return; }
  const atk = ATTACKS[e.atkKey] || ATTACKS.rat;
  const eb = enemyBox(e);
  if (e.intent === 'heal') {
    const f = hurtFriend(e);
    if (f) {
      const h = Math.round(f.maxHp * 0.3);
      f.hp = Math.min(f.maxHp, f.hp + h);
      const fb = enemyBox(f);
      say(`${esc(e.full)} patches up ${esc(f.full)}. <b>+${h} HP</b>`);
      pop(fb.cx, fb.y - 4, '+' + h, '#6bbf59');
      return;
    }
  }
  if (e.intent === 'rally') {
    B.rallies = (B.rallies || 0) + 1;
    for (const x of alive()) x.atk = Math.round(x.atk * 1.15) + 1;
    burst(eb.cx, eb.cy, 'sparkle', '#ff5fa2');
    say(`${esc(e.full)} blares a <b>car alarm</b>! Every mob here hits harder.`);
    return;
  }
  if (e.intent === 'fare' && e.bossType === 'towtruck') {
    say(`${esc(e.full)} uses <b>Hook and Drag</b>!`);
    await fly({ x: eb.cx, y: eb.cy }, HERO_C, 'bar', '#8b84a3', 420);
    const d = soakShield(Math.max(1, Math.round(e.atk * 0.8 * fd().defK / (fd().defK + Math.max(0, heroDef())))));
    G.hp -= d; flashHp(); popHero('-' + d, '#ff5fa2');
    if (B.noStun > 0) say(`You take <b>${d}</b> damage, but you slip the hook.`);
    else { B.stun = 1; say(`You take <b>${d}</b> damage and get hooked! You lose your next turn.`); }
    return;
  }
  if (e.intent === 'fare' && e.bossType === 'metermaid') {
    say(`${esc(e.full)} uses <b>Boot Clamp</b>!`);
    await fly({ x: eb.cx, y: eb.cy }, HERO_C, 'tickets', '#4fd8e8', 380);
    const d = soakShield(Math.max(1, Math.round(e.atk * 0.5 * fd().defK / (fd().defK + Math.max(0, heroDef())))));
    G.hp -= d; flashHp(); popHero('-' + d, '#ff5fa2');
    const cut = Math.round(3 * fsize());
    B.buff.def = (B.buff.def || 0) - cut;
    const t = Math.min(G.tokens, Math.round(Math.min(250, G.tokens * 0.04)));
    G.tokens -= t;
    say(`You take <b>${d}</b> damage. The boot locks on: <b>-${cut} defense</b> for this fight.${t ? ` She writes you a ticket for <b>${t}</b> tokens.` : ''}`);
    return;
  }
  if (e.intent === 'fare' && e.bossType === 'frycook') {
    say(`${esc(e.full)} uses <b>Grease Fire</b>!`);
    await fly({ x: eb.cx, y: eb.cy }, HERO_C, 'blob', '#f5c542', 380);
    const d = soakShield(Math.max(1, Math.round(e.atk * 0.6 * fd().defK / (fd().defK + Math.max(0, heroDef())))));
    G.hp -= d; flashHp(); popHero('-' + d, '#ff8a3a');
    B.poison = 3; B.poisonDmg = Math.round(e.atk * 0.25); B.burn = true; B.bleed = false;
    say(`You take <b>${d}</b> damage and catch fire! You'll burn for 3 turns.`);
    return;
  }
  if (e.intent === 'fare' && e.bossType === 'buffet') {
    say(`${esc(e.full)} goes back for a <b>Second Helping</b>!`);
    const food = G.order.filter((id) => count(id) > 0 && ITEMS[id].type === 'food');
    if (food.length) { const id = R.pick(food); removeItem(id); B.stolen.push(id); say(`It slurps up your ${esc(ITEMS[id].name)}! Beat it to get it back.`); }
    const h = Math.round(e.maxHp * 0.05);
    e.hp = Math.min(e.maxHp, e.hp + h);
    pop(eb.cx, eb.y - 4, '+' + h, '#6bbf59');
    say(`It heals <b>${h}</b>.`);
    return;
  }
  if (e.intent === 'fare') {
    if (e.bossType === 'hoarder') {
      say(`${esc(e.full)} uses <b>Grabby Hands</b>!`);
      await fly({ x: eb.cx, y: eb.cy }, HERO_C, 'junk', '#b8693a', 360);
      const options = G.order.filter((id) => count(id) > 0 && ITEMS[id].type !== 'box' && !isEquipped(id));
      if (options.length) { const id = R.pick(options); removeItem(id); B.stolen.push(id); say(`It snatches your ${esc(ITEMS[id].name)}! Beat it to get it back.`); }
    } else {
      const t = Math.min(G.tokens, R.int(3, 8));
      G.tokens -= t;
      say(`<b>FARE CHECK!</b> The King takes ${t} tokens.`);
      await fly({ x: eb.cx, y: eb.cy }, HERO_C, 'tickets', '#f5c542', 340);
    }
  }
  if (isR('pixie') && alive().length > 1 && R.chance(0.15)) {
    const other = R.pick(alive().filter((x) => x !== e));
    const ob = enemyBox(other);
    say(`${esc(rMsg('Your glamour tricks'))} ${esc(e.full)} into hitting ${esc(other.full)}!`);
    await fly({ x: eb.cx, y: eb.cy }, { x: ob.cx, y: ob.cy }, atk.proj, atk.color);
    hitEnemy(other, e.atk);
    return;
  }
  const name = e.intent === 'heavy' ? atk.heavy : atk.name;
  say(`${esc(e.full)} uses <b>${esc(name)}</b>!`);
  await fly({ x: eb.cx, y: eb.cy }, HERO_C, atk.proj, atk.color, e.intent === 'heavy' ? 480 : 380);
  if (isR('fairy') && R.chance(0.15)) { popHero('MISS', '#4fd8e8'); say(rMsg('You flutter out of the way!')); return; }
  // Defense softens a hit (each point cuts a bit less) but never cancels it, so mobs stay a threat with good gear.
  const raw = e.atk + R.int(0, 2);
  const K = fd().defK;
  let dmg = raw * K / (K + Math.max(0, heroDef()));
  if (e.intent === 'heavy') dmg *= 1.6;
  if (isR('golem')) dmg *= 0.85;
  if (isR('gargoyle') && !B.stoned) { B.stoned = true; dmg *= 0.5; say('Your stone skin takes the first hit. Half damage!'); }
  dmg = Math.max(1, Math.round(dmg));
  if (B.parry) {
    B.parry = 0;
    dmg = Math.max(1, Math.round(dmg / 2));
    say(`<b>Parry!</b> You turn the blow and strike back.`);
    hitEnemy(e, dmg, 'Riposte! ');
  }
  dmg = soakShield(dmg);
  if (!dmg) return;
  G.hp -= dmg;
  flashHp();
  FX.heroFlash = 12;
  burst(HERO_C.x, HERO_C.y, e.intent === 'heavy' ? 'boom' : 'star', atk.color);
  popHero('-' + dmg, '#ff5fa2');
  say(`You take <b>${dmg}</b> damage.`);
  if (dmg >= stats().maxHp * 0.25) bookie(R.pick(BOOKIE.hurt));
  if ((e.traits.includes('toxic') && R.chance(0.35)) || (e.poisonHit && R.chance(e.poisonHit))) {
    if (isR('dwarf')) say(rMsg('Poison! Your dwarf gut shrugs it off.'));
    else { B.poison = 3; B.burn = false; B.bleed = false; say('You are poisoned!'); }
  }
  if (e.bleedHit && R.chance(e.bleedHit)) { B.poison = 3; B.poisonDmg = Math.round(e.atk * 0.2); B.burn = false; B.bleed = true; say('Spikes! You are bleeding.'); }
  const fineChance = e.fineHit || (FL.rule.id === 'nofreeparking' && !e.boss ? 0.12 : 0);
  if (fineChance && G.tokens > 0 && R.chance(fineChance)) {
    const t = Math.min(G.tokens, Math.round(R.int(4, 10) * fsize()));
    G.tokens -= t; B.fines = (B.fines || 0) + t;
    say(`<b>PARKING FINE!</b> ${esc(e.full)} takes ${t} tokens.`);
  }
  if (e.stealHit && R.chance(e.stealHit)) {
    const options = G.order.filter((id) => count(id) > 0 && ITEMS[id].type !== 'box' && !isEquipped(id));
    if (options.length) { const id = R.pick(options); removeItem(id); B.stolen.push(id); say(`${esc(e.full)} pockets your ${esc(ITEMS[id].name)}! Win to get it back.`); }
  }
  if (e.traits.includes('greedy') && R.chance(0.3)) {
    const options = G.order.filter((id) => count(id) > 0 && ITEMS[id].type !== 'box' && !isEquipped(id));
    if (options.length) {
      const id = R.pick(options);
      removeItem(id);
      B.stolen.push(id);
      say(`${esc(e.full)} steals your ${esc(ITEMS[id].name)}!`);
    }
  }
}

function checkEnd() {
  if (G.hp <= 0 && (isR('catfolk') || hasPerk('stubborn')) && G.catLife !== G.floor) {
    G.catLife = G.floor; G.hp = 1; B.poison = 0; updateHud();
    const cat = isR('catfolk');
    popHero(cat ? '9 LIVES' : 'NOT YET', '#f5c542');
    say(cat ? '<b>You land on your feet!</b> One of your nine lives is spent. 1 HP left. (Once per floor.)' : '<b>Too stubborn to fall!</b> You stay up with 1 HP. (Once per floor.)');
  }
  // Second Wind (new player help): the first knockout on Floor 1 gets you back up with half your HP.
  // Once per hero. Daily Runs are one life, so they don't get it.
  if (G.hp <= 0 && G.floor === 1 && !G.secondWind && !G.daily) {
    G.secondWind = true; G.hp = Math.round(stats().maxHp / 2); B.poison = 0; updateHud();
    popHero('SECOND WIND', '#6bbf59');
    say('<b>SECOND WIND!</b> You get back up with half your HP. (Once per hero, on Floor 1.)');
    bookie('Nobody stays down on their first night. The Patrons paid for a second take.');
  }
  if (G.hp <= 0) { G.hp = 0; updateHud(); const fight = B; if (!fight.down) { fight.down = true; setTimeout(() => { if (B === fight) die('You were knocked out on live TV.'); }, 700); } B.phase = 'busy'; renderBattleControls(); return true; }
  if (alive().length) return false;
  victory();
  return true;
}

// XP a mob is worth to you, with your XP bonuses.
function xpFor(e) {
  let x = e.xp;
  if (hasPerk('learner')) x *= 1.25;
  if (G.backer === 'encore') x *= 1.1;
  const p = stats().xpPct;
  if (p) x *= 1 + p / 100;
  return Math.round(x);
}
function victory() {
  const s = stats();
  let xp = 0, tokens = 0;
  const drops = [];
  // Grinding easy mobs pays less: half XP when you are 2+ levels past where this part of the floor expects
  // you to be, a quarter at 4+, a tenth at 6+. Respawned mobs also give half XP.
  // (Owner hit level 14 on Floor 2 where the plan expects 9, after PR #20 doubled the mobs.)
  const [l0, l1] = fd().lvl, expect = l0 + (l1 - l0) * (B.depth || 0);
  const over = G.lvl - expect;
  let xpMult = over >= 6 ? 0.1 : over >= 4 ? 0.25 : over >= 2 ? 0.5 : 1;
  // Encore and Patron Bets: tougher mobs pay more.
  if (G.encore) xpMult = Math.max(0.5, xpMult) * 1.25;
  xpMult *= 1 + 0.1 * (G.bets || []).length;
  if (FL.rule.id === 'rushhour') xpMult *= 1.25;
  const deep = G.floor >= 2 || G.lvl >= 5;
  for (const e of B.enemies) {
    const ex = e.xp * xpMult * (e.respawn ? 0.5 : 1);
    questEvent('kill', 1, { mob: e.type });
    xp += Math.max(1, Math.round(ex));
    tokens += R.int(e.tokens[0], e.tokens[1]);
    // Drops (cut again for the 10 floor plan: owner had too many leftover items and boxes).
    const scav = hasPerk('scavenger') ? 0.15 : 0;
    if (e.drops.length && R.chance(0.45 + scav)) drops.push(R.pick(e.drops));
    if (R.chance(0.05 + scav)) { const bonus = rollLoot(deep ? 'box_silver' : 'box_rusty').items[0]; if (bonus) for (let n = 0; n < bonus[1]; n++) drops.push(bonus[0]); }
    if (R.chance(0.03 + scav / 2)) drops.push(deep && R.chance(0.3) ? 'box_silver' : 'box_rusty');
    if (R.chance(0.35 + scav)) drops.push(R.pick(['j_wire', 'j_token', 'j_feather', 'j_jelly', 'j_tail', 'j_scrap', 'j_dust']));
    if (e.elite) { drops.push(deep ? 'box_gold' : 'box_silver', rollLoot(deep ? 'box_gold' : 'box_silver').items[0][0]); achieve('elite'); tag('brave'); }
    if (G.encore && !e.boss && R.chance(0.08)) drops.push(R.chance(0.25) ? 'box_gold' : 'box_silver');
    // Class kit items: mobs sometimes drop one of your class's own items. Bosses often drop a good one.
    const kd = e.boss ? (R.chance(0.6) && kitPick('gold')) : R.chance(0.04 + scav / 2) && kitPick(deep ? 'silver' : 'rusty');
    if (kd) drops.push(kd);
  }
  tokens = Math.round(tokens * (1 + 0.1 * (G.bets || []).length) * (G.encore ? 1.25 : 1));
  if (B.mob && B.mob.trap) { drops.push('box_gold'); G.opened.push(B.mob.trap); objIndex.delete(B.mob.x + ',' + B.mob.y); }
  if (B.mob && B.mob.goons) {
    const back = Math.round((B.mob.took || 0) * 1.5);
    tokens += back;
    G.rival.rel += 1; rivalMem('beatgoons');
    achieve('rivalfoe');
    say(`<span class="good">You beat ${esc(G.rival.name)}'s hired muscle!</span> You get back ${back} tokens.`);
  }
  // Surprise room champion: win fast for the big prize.
  if (B.mob && B.mob.champ) {
    const fast = B.turn <= 6;
    drops.push(fast ? 'box_gold' : 'box_silver');
    if (fast) { drops.push('box_gold'); addHype(2); }
    say(fast ? `<span class="good">Beaten in ${B.turn} turns! The Patron pays double: 2 gold boxes.</span>` : `Beaten in ${B.turn} turns. Too slow for the bonus, but here's a silver box.`);
  }
  const boss = B.enemies.find((e) => e.boss);
  say('<span class="good">Victory!</span>');
  if (boss && boss.bossId === 'eb') {
    G.encoreBossDead = true; G.encoreWins = (G.encoreWins || 0) + 1;
    objIndex.delete(key(G.encoreBoss));
    drops.push('box_gold', 'box_gold', tierId(BOSSES[boss.bossType].drop || 'box_silver'));
    shiftOdds(0.9); tag('brave'); achieve('encore'); setFlag('encoreWin');
    bookie('THE ENCORE IS OVER! The Patrons are throwing money at the screen.');
  } else if (boss) {
    G.bossesDead.push(boss.bossId);
    objIndex.delete(key(FL.bosses.find((b) => b.id === boss.bossId)));
    drops.push('box_gold', tierId(BOSSES[boss.bossType].drop || 'box_silver'));
    shiftOdds(0.95);
    tag('brave');
    achieve(boss.bossType);
    const left = FL.bosses.filter((b) => !G.bossesDead.includes(b.id)).length;
    bookie(left === 0 ? 'BOTH BOSSES DOWN! The stairs are unlocked. The Patrons are screaming.' : `${boss.name} is finished! One boss left before the stairs open.`);
  } else {
    shiftOdds(B.enemies.some((e) => e.elite) ? 0.99 : 0.998);
    bookie(G.hp < s.maxHp * 0.25 ? R.pick(BOOKIE.lowWin) : R.pick(BOOKIE.win));
  }
  if (G.hp < s.maxHp * 0.25) { addHype(1); shiftOdds(0.997); }
  if (B.turn <= 1) addHype(1);
  if (hasPerk('tipjar')) tokens += 3;
  // Parking fines: win and the meters spill half of what they took back to you.
  if (B.fines) { const back = Math.floor(B.fines / 2); tokens += back; if (back) say(`The meters pop open. You get <b>${back}</b> of your ${B.fines} fined tokens back.`); }
  if (hasPerk('learner')) xp = Math.round(xp * 1.25);
  if (G.backer === 'encore') xp = Math.round(xp * 1.1);
  if (s.xpPct) xp = Math.round(xp * (1 + s.xpPct / 100));
  if (hasPerk('firstaid') && G.hp > 0) G.hp = Math.min(s.maxHp, G.hp + 4);
  if (hasPerk('breathe')) G.mp = Math.min(s.maxMp, G.mp + 2);
  // The first win of a new hero always reaches level 2 (playtest: new players wanted to feel stronger fast).
  if (!G.firstWin && !FL.tutorial) { G.firstWin = true; if (G.lvl === 1) xp = Math.max(xp, xpNeed(1) - G.xp); }
  G.tokens += tokens;
  say(`+${xp} XP · +${tokens} tokens${hasPerk('firstaid') ? ' · +4 HP (First Aid)' : ''}${hasPerk('breathe') ? ' · +2 MP (Deep Breaths)' : ''}`);
  const merged = {};
  for (const d of drops) merged[d] = (merged[d] || 0) + 1;
  for (const [d, n] of Object.entries(merged)) addItem(d, n);
  const mats = Object.entries(merged).filter(([d]) => ITEMS[d].type === 'junk' && d !== 'j_scrap').reduce((a, [, n]) => a + n, 0);
  if (mats) questEvent('mat', mats);
  for (const id of B.stolen) { addItem(id, 1, true); say(`You got your ${esc(ITEMS[id].name)} back.`); }
  gainXp(xp);
  if (B.mob) {
    if ('mtgp'.includes(B.mob.id[0])) G.killed.push(B.mob.id);
    if (B.mob.id === 'e0') G.firstMobDone = true;
    if (B.mob.surprise) { G.opened.push(B.mob.surprise); objIndex.delete(B.mob.x + ',' + B.mob.y); }
    if (B.mob.gate !== undefined) {
      indexObjects();
      say(`<span class="good">The gate to Stage ${B.mob.gate + 2} swings open!</span>`);
      bookie(B.mob.gate + 2 === 4 ? 'Final stage! Both bosses and the stairs are through that gate.' : `Stage ${B.mob.gate + 2}, here we go. The Patrons just raised the stakes.`);
      save();
    }
    mobsLive = mobsLive.filter((m) => m !== B.mob);
  }
  updateHud();
  B.phase = 'end';
  renderBattleControls();
  // Save after every win (new player help), so a death only costs the fight you lost.
  if (!FL.tutorial) saveSoon();
}

// XP needed for the next level. Steeper than before (was level x 20): playtesters hit level 11 on floor 1.
// Levels 1 to 3 come quicker (new player help), so a new hero feels stronger in the first few minutes.
const EARLY_XP = { 1: 0.6, 2: 0.6, 3: 0.75 };
function xpNeed(lvl) { return Math.round(20 * Math.pow(lvl, 1.4) * (EARLY_XP[lvl] || 1)); }
function gainXp(n) {
  G.xp += n;
  while (G.xp >= xpNeed(G.lvl)) {
    G.xp -= xpNeed(G.lvl);
    G.lvl++;
    const s = stats();
    G.hp = Math.min(s.maxHp, G.hp + 10);
    G.mp = Math.min(s.maxMp, G.mp + 5);
    shiftOdds(0.995);
    say(`<span class="good">LEVEL UP! You are now level ${G.lvl}.</span>`);
  }
}

function endBattleReturn() {
  calmT = 0; regenAcc = 0; guideFrom = -1; safeFrom = -1; spotted = null; spotGrace = 5; // breathing room after a fight (playtest)
  textbox.classList.remove('picking');
  if (B && B.fled) G.buff = null;
  mode = 'map';
  B = null;
  renderControls();
  updateHud();
}

// ---------- Death and floor clear ----------
function die(reason) {
  if (G.daily) return endDaily(reason);
  mode = 'title'; lowHpPulse();
  B = null; prompt = null;
  textbox.classList.remove('picking');
  spotted = null; moveHeld = null; walk = null; keysDown = [];
  controls.innerHTML = '';
  showOverlay(`
    <p class="banner red" style="margin-top:40px">YOU DIED</p>
    <p style="text-align:center">${esc(reason)}</p>
    <div class="bookie"><img src="${sprite('bookie').toDataURL()}" alt=""><p><b style="color:var(--pink)">BOOKIE:</b> ${esc(R.pick(BOOKIE.death))}</p></div>
    <button class="btn red" data-act="reload">WAKE UP IN THE SAFE ROOM</button>
    <button class="btn grey" data-act="quit">BACK TO TITLE</button>`);
}
overlayHandlers.reload = () => {
  const slot = G.slot;
  let ok = false;
  try { ok = loadSlot(slot); } catch (err) { if (window.__loErr) window.__loErr(err); }
  if (!ok) return showTitle();
  spotGrace = 5; calmT = 0;
  G.deaths++;
  shiftOdds(1.1);
  // Playtest fix (1000 sim runs): reloading put you back next to the mobs that killed you with the low HP
  // you had after your last win, so about 1 in 3 reloads died again within 40 seconds. Now you wake up in the
  // nearest safe room you can reach, fully healed, and the Patrons keep 10% of your tokens as a fee.
  const stg = FL && FL.stages && G.pos ? stageAt(FL, G.pos.x) : 0;
  const fee = respawnInSafeRoom();
  enterMap(false);
  bookie(`${G.deaths === 1 ? 'And we are back!' : `Death number ${G.deaths}.`} Doc patched you up in the safe room. The Patrons took ${fee} tokens for the stretcher.`);
  // Rough patch help: 3 deaths in 5 minutes in the same stage and Doc hands you a Big Health Potion,
  // and the mobs leave you alone for 60 seconds.
  const now = G.playTime || 0;
  G.recentDeaths = (G.recentDeaths || []).filter((d) => d.stg === stg && now - d.t <= 300);
  G.recentDeaths.push({ t: now, stg });
  if (G.recentDeaths.length >= 3 && !FL.tutorial) {
    G.recentDeaths = [];
    addItem('potion_big', 1, true);
    G.calm = 60;
    say('<span class="good">Doc slips you a Big Health Potion.</span> "Rough day? The mobs are on break for a minute. Use it."');
  }
  if (!FL.tutorial) achieve('death');
  save();
};

// After a death: move to the nearest safe room in this stage (or an earlier one), full HP and MP, lose 10% of tokens.
function respawnInSafeRoom() {
  const s = stats();
  G.hp = s.maxHp; G.mp = s.maxMp;
  const fee = Math.floor(G.tokens * 0.1);
  G.tokens -= fee;
  if (!FL || FL.tutorial || !FL.safeRooms || !G.pos) return fee;
  const stg = stageAt(FL, G.pos.x);
  const d = (r) => Math.abs(r.cx - G.pos.x) + Math.abs(r.cy - G.pos.y);
  const rooms = FL.safeRooms.filter((r) => r.stage <= stg).sort((a, b) => (b.stage === stg) - (a.stage === stg) || d(a) - d(b));
  for (const r of rooms) {
    for (let yy = r.y; yy < r.y + r.h; yy++) for (let xx = r.x; xx < r.x + r.w; xx++) {
      if (tileAt(FL, xx, yy) === T.SAFE && !objectAt(xx, yy)) { G.pos = { x: xx, y: yy }; reveal(); return fee; }
    }
  }
  return fee;
}

function showFloorClear(note = '') {
  mode = 'title'; lowHpPulse();
  B = null; prompt = null;
  controls.innerHTML = '';
  const mood = docMood();
  const docEnd = {
    friend: `Doc packs her bag. "Floor ${G.floor + 1}? I'm coming with you. Someone has to keep you alive."`,
    warm: 'Doc waves from the safe room door. "Don\'t die down there. I mean it."',
    neutral: 'Doc shrugs. "Good luck, I guess."',
    scared: 'Doc locks the safe room door as you pass. She\'s telling the others to watch out for you.',
    hostile: 'Doc spits on the floor as you leave. She\'s telling everyone what you did.',
  }[mood];
  const mins = Math.floor(G.playTime / 60);
  showOverlay(`
    <p class="banner gold" style="margin-top:24px">FLOOR ${G.floor} CLEARED!</p>
    <div class="bookie"><img src="${sprite('bookie').toDataURL()}" alt=""><p><b style="color:var(--pink)">BOOKIE:</b> ${esc(G.name)} takes the stairs! Odds now ${oddsText()}. Somebody up there is getting rich.</p></div>
    <div class="stat-list">
      <span>Level <b>${G.lvl}</b></span><span>Time <b>${mins} min</b></span>
      <span>Kills <b>${G.kills}</b></span>
      <span>Boxes opened <b>${G.boxesOpened}</b></span><span>Deaths <b>${G.deaths}</b></span>
    </div>
    <p>${esc(G.doc.met ? docEnd : 'You never met Doc. Maybe next time.')}</p>
    ${G.rival && G.rival.met ? `<p>${esc(rivalEndLine())}</p>` : ''}
    ${G.betNote ? `<p class="note good">${G.betNote}</p>` : ''}
    ${buybackHtml(note)}
    ${encoreOfferHtml()}
    ${G.floor < LAST_FLOOR
    ? `<p>Next: <b style="color:var(--gold)">Floor ${G.floor + 1}, ${esc(floorDef(G.floor + 1).name)}</b>. New mobs, new bosses, and tougher everything. Your hero, items and tokens come with you.</p>
      ${betsPickHtml()}
      <button class="btn gold" data-act="downstairs">TAKE THE STAIRS TO FLOOR ${G.floor + 1}${(G.nextBets || []).length ? ` (${G.nextBets.length} BET${G.nextBets.length > 1 ? 'S' : ''})` : ''}</button>
      <button class="btn grey" data-act="quit">BACK TO TITLE</button>`
    : `<p class="muted">Floor ${G.floor + 1} is coming in a future build. Stay for an Encore, try the Daily Run, or start another hero to see a different floor, rule and Doc.</p>
      <button class="btn" data-act="quit">BACK TO TITLE</button>`}`, 'floorclear');
}
// The Patron buyback at the stairs: sell every piece of junk in one tap before going down.
function buybackHtml(note) {
  const list = junkList().filter((id) => sellableCount(id) > 0);
  const v = list.reduce((a, id) => a + sellableCount(id) * sellPrice(id), 0);
  if (note) return `<p class="note good">${note}</p>`;
  if (!v) return '';
  return `<div class="item"><div class="txt"><span class="nm" style="color:var(--gold)">PATRON BUYBACK</span>
    <span class="ds">BOOKIE will buy all your junk (${list.reduce((a, id) => a + sellableCount(id), 0)} items: weaker gear, spare copies, scrolls you know) for ${v} tokens before you go down.</span></div>
    <button class="act gold" data-act="buyback">Sell · ${v}</button></div>`;
}
// Go down to the next floor: a new map, mobs, bosses and rule. Your hero, bag, gear and tokens stay.
function goDownstairs() {
  if (G.floor >= LAST_FLOOR || !G.cleared) return;
  if (G.daily) G.dBank = (G.dBank || 0) + floorPts();
  G.floor++;
  G.lay = 2; // every new floor uses the wider-hallway layout, even for older heroes
  G.opened = []; G.killed = []; G.bossesDead = []; G.cleared = false; G.seen = '';
  G.encore = false; G.encoreBoss = null; G.encoreBossDead = false; G.betNote = '';
  G.bets = (G.nextBets || []).slice(); G.nextBets = []; G.betsPaid = false;
  G.respawnT = 0; G.spawnCount = 0; G.shopBought = {}; G.boxBuys = {};
  G.guide = 0; G.safeGuide = 0; G.radar = 0; guidePath = null; safePath = null;
  buildFloor();
  G.pos = { ...FL.start };
  // Owner: you can change your class at the start of Floor 3. enterMap shows the class change screen.
  if (CLASS_SWAP_FLOORS.includes(G.floor) && !G.classChanged) G.classChangeOffer = true;
  enterMap(true);
  achieve('floor' + G.floor);
  if (G.bets.length) bookie(`Your bets are on: ${G.bets.map((id) => BETS.find((b) => b.id === id).name).join(', ')}. Clear this floor and the Patrons pay out big.`);
  save();
}

// ---------- Patron Bets ----------
// Before each new floor you can take optional bets that make it harder. Each bet you take pays 10% more XP and
// tokens from every fight on that floor, and a gold box, tokens and better odds when you clear it.
const BETS = [
  { id: 'hardhit', name: 'Heavy Hitters', desc: 'Mobs and bosses hit 25% harder.' },
  { id: 'tough', name: 'Thick Skins', desc: 'Mobs and bosses have 30% more HP.' },
  { id: 'nopotion', name: 'Dry Bosses', desc: 'No potions in boss fights. Food still works.' },
  { id: 'noshop', name: 'Shop Closed', desc: "Penny's shop is closed on this floor." },
  { id: 'nobed', name: 'No Naps', desc: "Safe room beds don't work on this floor." },
];
function betOn(id) { return !!G && (G.bets || []).includes(id); }
function enemyMods() {
  return { hp: (betOn('tough') ? 1.3 : 1) * (G.encore ? 1.35 : 1), atk: (betOn('hardhit') ? 1.25 : 1) * (G.encore ? 1.2 : 1) };
}
function betsPickHtml() {
  const on = G.nextBets || [];
  return `<h3 class="sub">PATRON BETS FOR FLOOR ${G.floor + 1} (OPTIONAL)</h3>
    <p class="muted" style="font-size:14px; margin:0">Each bet makes the next floor harder. Each one pays <b>10% more XP and tokens</b> from every fight there, plus a <b>gold box, tokens and better odds</b> when you clear it.</p>
    <div class="stack">${BETS.map((b) => `<button class="bet ${on.includes(b.id) ? 'on' : ''}" data-act="bet" data-id="${b.id}"><span class="box">${on.includes(b.id) ? '☑' : '☐'}</span><span><span class="nm">${esc(b.name)}</span><span class="ds">${esc(b.desc)}</span></span></button>`).join('')}</div>`;
}
function activeBetsHtml() {
  const list = (G.bets || []).map((id) => BETS.find((b) => b.id === id)).filter(Boolean);
  const enc = G.encore ? '<p><b style="color:var(--pink)">ENCORE:</b> mobs have 35% more HP and hit 20% harder, and pay more. The Encore boss waits by the stairs.</p>' : '';
  return enc + (list.length ? `<p><b style="color:var(--pink)">Patron Bets on:</b> ${list.map((b) => `${esc(b.name)} (${esc(b.desc)})`).join(' ')}</p>` : '');
}
// Paid once, when you reach the stairs with both bosses down.
function payBets() {
  const n = (G.bets || []).length;
  if (!n || G.betsPaid) return;
  G.betsPaid = true;
  const t = Math.round(60 * fsize() * n);
  addItem('box_gold', n, true);
  G.tokens += t;
  shiftOdds(Math.pow(0.92, n));
  setFlag('betWin');
  G.betNote = `PATRON BETS PAID! You won ${n} bet${n > 1 ? 's' : ''}: +${n} gold box${n > 1 ? 'es' : ''}, +${t} tokens, and your odds got better.`;
}

// ---------- Encore ----------
// After both bosses are down you can stay on the floor for an Encore: every mob comes back tougher and pays more,
// and a much tougher Encore boss waits by the stairs. Take the stairs whenever you want.
function encoreOfferHtml() {
  if (G.encore) return G.encoreBossDead ? '<p class="muted">You already beat this floor\'s Encore boss.</p>' : '';
  return `<div class="item"><div class="txt"><span class="nm" style="color:var(--pink)">STAY FOR AN ENCORE</span>
    <span class="ds">Stay on this floor. Every mob comes back 35% tougher and pays more XP, tokens and boxes. A tougher Encore boss waits by the stairs with 2 gold boxes.</span></div>
    <button class="act gold" data-act="encore">Encore!</button></div>`;
}
function startEncore() {
  const b1 = FL.bosses[0];
  G.cleared = false; G.encore = true; G.encoreBossDead = false;
  G.encoreBoss = { id: 'eb', type: R.pick(fd().bosses), x: b1.x, y: b1.y, encore: true };
  // Room mobs come back. Gatekeepers stay beaten so the gates stay open.
  G.killed = G.killed.filter((id) => id[0] === 'g');
  G.respawnT = 0;
  buildFloor();
  enterMap(false);
  spotGrace = 4;
  bookie(`ENCORE! The Patrons want more. Every mob is back and angrier, and ${BOSSES[G.encoreBoss.type].name.replace(/^The /, 'the ')} is back by the stairs for a rematch.`);
  save();
}

// ---------- Daily Run ----------
// Same floor and same hero for everyone on the same day, one life. Your best score is kept in the Hall of Fame.
function dailyTitleHtml() {
  const day = todayKey();
  const cur = readSlot('daily');
  const best = dailyBest(day);
  const live = cur && cur.daily === day;
  return `<button class="btn purple" data-act="daily">${live ? 'CONTINUE TODAY\'S DAILY RUN' : 'DAILY RUN: ' + esc(day)}</button>
    <span class="muted" style="font-size:13px; text-align:center">Same floor and hero for everyone today. One life.${best ? ` Your best today: <b style="color:var(--gold)">${best.score}</b>.` : ''}</span>`;
}
function floorPts() { return (G.killed || []).filter((id) => id[0] === 'g').length * 30 + (G.bossesDead || []).length * 150 + (G.cleared ? 300 : 0); }
function dailyScore() { return (G.kills || 0) * 2 + (G.lvl || 1) * 10 + (G.dBank || 0) + floorPts(); }
function dailyHero(day) {
  const rng = makeRng(dailySeed(day) ^ 0x5bd1e995);
  const safeRaces = RACES.filter((x) => x.odds <= 12);
  const r = rng.pick(safeRaces), c = rng.pick(CLASSES), j = rng.pick(JOBS);
  const perks = rng.shuffle(j.perks).slice(0, 2);
  const sex = rng.chance(0.5) ? 'm' : 'f';
  return { race: r.id, cls: c.id, job: j.id, perks, sex, name: 'Daily ' + r.name.split(' ')[0] };
}
function startDaily() {
  const day = todayKey();
  const cur = readSlot('daily');
  if (cur && cur.daily === day) {
    if (!loadSlot('daily')) return showTitle();
    if (G.cleared) return showFloorClear();
    return enterMap(false);
  }
  // A run left over from another day ends now with the score it had.
  if (cur && cur.daily) { recordDaily(cur.daily, { score: cur.dScoreLast || 0, floor: cur.floor, lvl: cur.lvl, kills: cur.kills, name: cur.name }); deleteSlot('daily'); }
  const h = dailyHero(day);
  newGame('daily', h.name, h.job, h.race, h.cls, false, h.perks, h.sex, 'none', { seed: dailySeed(day), daily: day });
  bookie(`It's the DAILY RUN for ${day}! Everyone gets this same floor and this same ${race().name} ${cls().name}. One life. Make it count.`);
}
function endDaily(reason, won = false) {
  clearTimeout(saveTimer);
  const day = G.daily, score = dailyScore();
  const entry = { score, floor: G.floor, lvl: G.lvl, kills: G.kills, name: G.name, race: race().name, cls: cls().name };
  const before = dailyBest(day);
  recordDaily(day, entry);
  if (score >= 500) setFlag('daily500');
  recordHof();
  try { recordPlay(); } catch { /* stats are optional */ }
  deleteSlot('daily');
  mode = 'title'; lowHpPulse();
  B = null; prompt = null;
  textbox.classList.remove('picking');
  spotted = null; moveHeld = null; walk = null; keysDown = [];
  controls.innerHTML = '';
  const best = dailyBest(day);
  showOverlay(`
    <p class="banner ${won ? 'gold' : 'red'}" style="margin-top:32px">${won ? 'DAILY RUN BEATEN!' : 'DAILY RUN OVER'}</p>
    <p style="text-align:center">${esc(reason)}</p>
    <p class="banner gold" style="font-size:22px">SCORE ${score}</p>
    <div class="stat-list">
      <span>Floor <b>${G.floor}</b></span><span>Level <b>${G.lvl}</b></span>
      <span>Kills <b>${G.kills}</b></span><span>Best today <b>${best ? best.score : score}</b></span>
    </div>
    <p class="muted" style="font-size:14px">Score: 2 per kill, 10 per level, 30 per gate opened, 150 per boss, 300 per floor cleared.${!before || score > before.score ? ' <b style="color:var(--gold)">New best for today!</b>' : ''}</p>
    <div class="bookie"><img src="${sprite('bookie').toDataURL()}" alt=""><p><b style="color:var(--pink)">BOOKIE:</b> ${won ? 'You beat the whole show. Tomorrow the Patrons pick a new floor.' : 'That is a wrap for today. Same floor, same hero, until midnight. Want another try?'}</p></div>
    <button class="btn purple" data-act="daily">TRY TODAY'S RUN AGAIN</button>
    <button class="btn" data-act="hof">HALL OF FAME</button>
    <button class="btn grey" data-act="quit">BACK TO TITLE</button>`);
}

// ---------- Surprise rooms ----------
// One room per stage holds something odd: a Patron slot machine, a wandering merchant, a trapped gold chest,
// or a Patron's Champion (beat it fast for a big prize). Placed in dungeon.js.
const MERCHANTS = ['Rollo', 'Old Fen', 'Lucky Sue', 'Mister Pockets', 'Grandma Tusk'];
function indexExtras() {
  if (!FL || FL.tutorial) return;
  for (const sp of FL.surprises || []) if (sp.kind !== 'champ' && !G.opened.includes(sp.id)) objIndex.set(key(sp), { surprise: sp });
  for (const rv of FL.rivalSpots || []) if (!G.opened.includes(rv.id)) objIndex.set(key(rv), { rival: rv });
}
function drawExtras(camX, camY, onScreen, bob, draw) {
  if (!FL || FL.tutorial) return;
  for (const sp of FL.surprises || []) {
    if (sp.kind === 'champ' || G.opened.includes(sp.id) || !onScreen(sp) || !seen(sp.x, sp.y)) continue;
    const x = sp.x * 16 - camX, y = sp.y * 16 - camY;
    if (sp.kind === 'trap') { draw(boxSprite('box_gold'), sp.x * 16, sp.y * 16); continue; }
    if (sp.kind === 'merchant') { shadow(x, y); draw(npcSprite('merchant', { h: '#c49af0', b: '#b8693a', B: '#f5c542', o: '#5b3a29' }), sp.x * 16, sp.y * 16, bob); drawMark(x + 6, y - 9 + bob, '?', '#4fd8e8'); continue; }
    // Patron slot machine
    ctx.fillStyle = '#1a1426'; ctx.fillRect(x + 2, y, 12, 16);
    ctx.fillStyle = '#c8334a'; ctx.fillRect(x + 3, y + 1, 10, 14);
    ctx.fillStyle = '#fff6e0'; ctx.fillRect(x + 4, y + 4, 8, 4);
    ctx.fillStyle = (frame >> 3) % 2 ? '#f5c542' : '#ff5fa2'; ctx.fillRect(x + 5, y + 5, 2, 2); ctx.fillRect(x + 9, y + 5, 2, 2);
    ctx.fillStyle = '#f5c542'; ctx.fillRect(x + 4, y + 10, 8, 2); ctx.fillRect(x + 13, y + 3, 2, 5);
  }
  for (const rv of FL.rivalSpots || []) {
    if (G.opened.includes(rv.id) || !onScreen(rv) || !seen(rv.x, rv.y)) continue;
    const r = rivalInfo();
    shadow(rv.x * 16 - camX, rv.y * 16 - camY);
    draw(heroSprite(byId(RACES, r.race), byId(CLASSES, r.cls), 'down', 0, r.sex), rv.x * 16, rv.y * 16, bob);
    drawMark(rv.x * 16 - camX + 6, rv.y * 16 - camY - 9 + bob, '!', '#ff5fa2');
  }
}
function surpriseDone(sp) { if (!G.opened.includes(sp.id)) G.opened.push(sp.id); objIndex.delete(key(sp)); saveSoon(); }
function openSurprise(sp) {
  achieve('surprise');
  questEvent('surprise');
  if (sp.kind === 'gamble') return slotMachine(sp);
  if (sp.kind === 'merchant') return merchant(sp);
  if (sp.kind === 'trap') {
    ask('A shiny gold chest, sitting all alone. Nobody leaves gold lying around down here...', [
      { label: 'Open it anyway', color: 'red', fn: () => {
        const grp = makeGroup(R, FL.mobTypes || fd().mobs, Object.keys(TRAITS), Math.min(1, sp.depth + 0.1), true);
        startBattle({ id: 'st' + sp.stage, x: sp.x, y: sp.y, depth: sp.depth, trap: sp.id, ...grp });
      } },
      { label: 'Leave it', color: 'grey' },
    ]);
  }
}
function slotMachine(sp) {
  G.slotPulls = G.slotPulls || {};
  const pulls = G.slotPulls[sp.id] || 0;
  const cost = Math.round(15 * fsize());
  ask(`A Patron slot machine. ${cost} tokens a pull. It looks like it has ${3 - pulls} pull${3 - pulls === 1 ? '' : 's'} left in it.`, [
    { label: `Pull (${cost} tokens)`, color: 'gold', disabled: G.tokens < cost, fn: () => {
      G.tokens -= cost;
      G.slotPulls[sp.id] = pulls + 1;
      const r = R.next();
      if (r < 0.35) bookie('Nothing! The house always wins. Especially this house.');
      else if (r < 0.65) { G.tokens += cost * 2; say(`<span class="good">Ding ding!</span> +${cost * 2} tokens.`); }
      else if (r < 0.85) { say('<span class="good">Cherries!</span>'); addItem('potion_heal', 2); }
      else if (r < 0.97) { say('<span class="good">Three bells!</span>'); addItem('box_silver'); }
      else { say('<span class="good">JACKPOT!</span>'); addItem('box_gold'); addHype(2); bookie('JACKPOT! The Patrons are furious. Love it.'); }
      if (G.slotPulls[sp.id] >= 3) { say('The machine sparks, coughs, and dies.'); surpriseDone(sp); }
      updateHud(); saveSoon();
      if (G.slotPulls[sp.id] < 3) setTimeout(() => { if (canAct()) slotMachine(sp); }, 50);
    } },
    { label: 'Walk away', color: 'grey' },
  ]);
}
function merchant(sp) {
  const nm = MERCHANTS[(G.seed + sp.stage) % MERCHANTS.length];
  const mats = G.order.filter((id) => ITEMS[id].type === 'junk' && !ITEMS[id].nosell && count(id) > 0 && id !== 'j_scrap');
  const matCount = mats.reduce((a, id) => a + count(id), 0);
  const price = Math.round(14 * fsize());
  ask(`${nm}, a wandering merchant, opens a coat full of stuff. "One deal per customer. Choose wisely."`, [
    { label: 'Trade 3 crafting materials for a silver box', color: 'gold', disabled: matCount < 3, fn: () => {
      let left = 3;
      for (const id of mats) { while (left > 0 && count(id) > 0) { removeItem(id); left--; } }
      addItem('box_silver');
      say(`"Pleasure doing business," says ${esc(nm)}, and vanishes into the dark.`);
      surpriseDone(sp); updateHud();
    } },
    { label: `3 Health Potions for ${price} tokens`, color: 'green', disabled: G.tokens < price, fn: () => {
      G.tokens -= price; addItem('potion_heal', 3);
      say(`"Drink responsibly," says ${esc(nm)}, and vanishes into the dark.`);
      surpriseDone(sp); updateHud();
    } },
    { label: 'Not now', color: 'grey' },
  ]);
}

// ---------- Rival crawler ----------
// One rival per hero, who shows up twice a floor. They remember what you did to them and act on it:
// help them and they help you (gifts, and they soften up the next boss). Rob or ditch them and they
// send hired muscle after you and pick your pocket. Neutral rivals ask for help again, so you can change their mind.
function rivalInfo() {
  if (!G.rival) {
    const rng = makeRng(G.seed ^ 0x51ed27);
    const sex = rng.chance(0.5) ? 'm' : 'f';
    const pool = (n) => n[Math.floor(rng.next() * n.length)];
    G.rival = { name: randomHeroName(sex, [G.name]).split(' ')[0], race: pool(RACES).id, cls: pool(CLASSES).id, sex, rel: 0, mem: [], met: 0, assist: 0 };
  }
  return G.rival;
}
function rivalMem(t) { const r = rivalInfo(); r.mem.push({ t, f: G.floor }); if (r.mem.length > 8) r.mem.shift(); }
const RIVAL_PAST = {
  helped: 'you gave me a potion when I was dying', paid: 'you tossed me tokens for Doc', robbed: 'you robbed me while I was down',
  ignored: 'you walked right past me while I was bleeding', beatgoons: 'you flattened the muscle I sent', gift: 'I paid you back',
  tip: 'we traded notes', snub: 'you blew me off',
};
function rivalPast() {
  const r = rivalInfo();
  const m = r.mem.filter((x) => RIVAL_PAST[x.t]).slice(-1)[0];
  return m ? `${RIVAL_PAST[m.t]}${m.f !== G.floor ? ` back on Floor ${m.f}` : ''}` : '';
}
function rivalSay(t) { say(`<b style="color:var(--pink)">${esc(rivalInfo().name)}:</b> ${esc(t)}`); }
function rivalDone(spot) { if (!G.opened.includes(spot.id)) G.opened.push(spot.id); objIndex.delete(key(spot)); saveSoon(); updateHud(); }
function meetRival(spot) {
  const r = rivalInfo();
  const who = `${r.name} the ${byId(RACES, r.race).name} ${byId(CLASSES, r.cls).name}`;
  const first = !r.met;
  r.met++;
  if (first || (r.rel > -2 && r.rel < 2)) {
    // A rival in trouble. What you do here decides what they do next time.
    const intro = first
      ? `Another crawler! ${who} is slumped against the wall, bleeding. "Hey. You. Got anything? I'm not gonna make it."`
      : `${r.name} again, hurt and cornered. "Look... ${rivalPast() ? 'I remember ' + rivalPast() + '. ' : ''}I could really use a hand."`;
    const potion = ['potion_heal', 'potion_big'].find((id) => count(id) > 0);
    const tip = Math.round(20 * fsize()), loot = Math.round(30 * fsize());
    ask(intro, [
      { label: potion ? `Give them a ${ITEMS[potion].name}` : 'Give a potion (you have none)', color: 'green', disabled: !potion, fn: () => {
        removeItem(potion); r.rel += 2; rivalMem('helped'); tag('generous');
        rivalSay('You... actually helped. I won\'t forget this.'); bookie('Aww. The Patrons hate it. Ratings are up though.');
        rivalDone(spot);
      } },
      { label: `Toss them ${tip} tokens for Doc`, color: 'gold', disabled: G.tokens < tip, fn: () => {
        G.tokens -= tip; r.rel += 1; rivalMem('paid');
        rivalSay('Huh. Thanks. Maybe you\'re not like the others.'); rivalDone(spot);
      } },
      { label: `Rob them (+${loot} tokens)`, color: 'red', fn: () => {
        G.tokens += loot; r.rel -= 3; rivalMem('robbed'); tag('greedy'); addHype(1);
        rivalSay('You... you\'ll pay for this. I swear it.'); bookie('COLD! The Patrons are on their feet!');
        rivalDone(spot);
      } },
      { label: 'Walk away', color: 'grey', fn: () => {
        r.rel -= 1; rivalMem('ignored');
        rivalSay('Yeah. Figures.'); rivalDone(spot);
      } },
    ]);
    return;
  }
  if (r.rel >= 2) {
    // An ally pays you back and goes after the next boss for you.
    const box = G.floor >= 2 ? 'box_gold' : 'box_silver';
    rivalSay(`There you are! ${rivalPast() ? 'I still remember ' + rivalPast() + '. ' : ''}Here, take this. And I\'ll go rough up a boss for you.`);
    addItem(box); addItem('potion_heal', 2);
    r.assist = G.floor; rivalMem('gift'); achieve('rivalfriend');
    bookie(`${r.name} is helping you?! The Patrons did NOT see that coming.`);
    rivalDone(spot);
    return;
  }
  // An enemy: they pick your pocket and send hired muscle after you.
  const took = Math.min(G.tokens, Math.round(Math.max(10 * fsize(), G.tokens * 0.1)));
  G.tokens -= took;
  rivalSay(`${rivalPast() ? 'Remember when ' + rivalPast() + '? ' : ''}Payback time. Get them, boys!`);
  if (took) say(`${esc(r.name)} swipes <b>${took}</b> tokens and runs. Beat the muscle to get them back with interest.`);
  rivalDone(spot);
  const grp = makeGroup(R, FL.mobTypes || fd().mobs, Object.keys(TRAITS), Math.min(1, (roomAt(FL, spot.x, spot.y) || { depth: 0.3 }).depth + 0.1), true);
  startBattle({ id: 'rg' + spot.id, x: spot.x, y: spot.y, depth: (roomAt(FL, spot.x, spot.y) || { depth: 0.3 }).depth, goons: true, took, ...grp });
}
function rivalEndLine() {
  const r = rivalInfo();
  if (r.rel >= 2) return `${r.name} catches up at the stairs and gives you a fist bump. "See you down there, partner."`;
  if (r.rel <= -2) return `${r.name} watches you from the shadows. They are not done with you.`;
  return `${r.name} heads for the stairs too, giving you a long look on the way.`;
}

// ---------- Hall of Fame ----------
// Every hero you've played on this device (deleted ones too), records, unlocks and achievements.
let hofTab = 'records';
function showHallOfFame() {
  const list = hofHeroes();
  const normal = list.filter((h) => !h.daily);
  const t = hofTotals();
  const top = (arr, f) => arr.slice().sort((a, b) => f(b) - f(a))[0];
  const rec = (label, h, val) => h ? `<div class="hof-row"><span>${esc(label)}<br><span class="muted" style="font-size:13px">${esc(h.name)} (${esc(h.race)} ${esc(h.cls)})</span></span><span class="r">${val}</span></div>` : '';
  const fmtT = (sec) => { const m = Math.round((sec || 0) / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };
  const tabs = [['records', 'Records'], ['heroes', 'Heroes'], ['unlocks', 'Unlocks'], ['ach', 'Achievements'], ['daily', 'Daily']];
  let body = '';
  if (hofTab === 'records') {
    const deep = top(normal, (h) => (h.cleared || 0) * 100 + (h.bestFloor || 0) * 10 + (h.lvl || 0) / 100);
    body = normal.length ? `<div class="stack">
      ${rec('Deepest run', deep, deep ? `Floor ${deep.bestFloor}${deep.cleared >= deep.bestFloor ? ' cleared' : ''}` : '')}
      ${rec('Highest level', top(normal, (h) => h.lvl || 0), 'Level ' + (top(normal, (h) => h.lvl || 0) || {}).lvl)}
      ${rec('Most kills', top(normal, (h) => h.kills || 0), (top(normal, (h) => h.kills || 0) || {}).kills)}
      ${rec('Best odds', top(normal, (h) => -(h.bestOdds || 1e9)), ((top(normal, (h) => -(h.bestOdds || 1e9)) || {}).bestOdds || 0) + ' to 1')}
      ${rec('Most loot boxes opened', top(normal, (h) => h.boxes || 0), (top(normal, (h) => h.boxes || 0) || {}).boxes)}
      ${rec('Longest played', top(normal, (h) => h.playTime || 0), fmtT((top(normal, (h) => h.playTime || 0) || {}).playTime))}
      </div>
      <p class="muted" style="font-size:14px">All heroes together: <b>${t.kills}</b> kills, <b>${t.boxes}</b> boxes opened, <b>${t.quests}</b> quests done, <b>${t.bossKills}</b> bosses beaten.</p>`
      : '<p class="muted">No heroes yet. Make one and get your name up here.</p>';
  } else if (hofTab === 'heroes') {
    const live = new Set(listSlots().filter(Boolean).map((x) => x.seed));
    const sorted = normal.slice().sort((a, b) => (b.cleared || 0) - (a.cleared || 0) || (b.bestFloor || 0) - (a.bestFloor || 0) || (b.lvl || 0) - (a.lvl || 0)).slice(0, 40);
    body = sorted.length ? `<div class="stack">${sorted.map((h) => `<div class="hof-row ${live.has(h.seed) ? '' : 'dim'}"><span><b>${esc(h.name)}</b> ${live.has(h.seed) ? '' : '<span class="muted">(retired)</span>'}<br><span class="muted" style="font-size:13px">${esc(h.race)} ${esc(h.cls)} · ${h.kills || 0} kills · ${h.deaths || 0} deaths · ${fmtT(h.playTime)}</span></span><span class="r">Floor ${h.bestFloor || 1}<br>Lv ${h.lvl}</span></div>`).join('')}</div>`
      : '<p class="muted">No heroes yet.</p>';
  } else if (hofTab === 'unlocks') {
    const have = unlocked();
    const row = (b, id) => `<div class="hof-row ${have.includes(id) ? '' : 'dim'}"><span><b>${have.includes(id) ? '✓' : '🔒'} ${esc(b.name)}</b><br><span class="muted" style="font-size:13px">${esc(b.desc)}</span></span><span class="r" style="font-size:13px; max-width:45%">${have.includes(id) ? 'Unlocked' : esc(b.how)}</span></div>`;
    body = `<p class="muted" style="font-size:14px">Unlocks carry over to every new hero you make. Pick one backer on the last screen of making a hero.</p>
      <div class="stack">${BACKERS.filter((b) => b.id !== 'none').map((b) => row(b, b.id)).join('')}${row(PICKY, 'picky')}</div>`;
  } else if (hofTab === 'ach') {
    const got = new Set();
    for (let i = 0; i < SLOT_COUNT; i++) { const sl = readSlot(i); if (sl && sl.ach) Object.keys(sl.ach).forEach((k) => got.add(k)); }
    for (const h of list) (h.ach || []).forEach((k) => got.add(k));
    const all = Object.entries(ACHIEVEMENTS);
    body = `<p class="muted" style="font-size:14px">${all.filter(([k]) => got.has(k)).length} of ${all.length} earned by your heroes.</p>
      <div class="stack">${all.map(([k, a]) => `<div class="hof-row ${got.has(k) ? '' : 'dim'}"><span><b>${got.has(k) ? '★' : '☆'} ${esc(a.name)}</b><br><span class="muted" style="font-size:13px">${esc(a.text)}</span></span><span class="r" style="font-size:13px">${esc(ITEMS[a.reward] ? ITEMS[a.reward].name : '')}</span></div>`).join('')}</div>`;
  } else {
    const hist = dailyHistory();
    body = hist.length ? `<div class="stack">${hist.map(([day, d]) => `<div class="hof-row"><span><b>${esc(day)}</b><br><span class="muted" style="font-size:13px">${esc(d.name || '')} · Floor ${d.floor} · Lv ${d.lvl} · ${d.kills} kills · ${d.tries || 1} tr${(d.tries || 1) === 1 ? 'y' : 'ies'}</span></span><span class="r">${d.score}</span></div>`).join('')}</div>`
      : '<p class="muted">No Daily Runs yet. Try today\'s from the title screen.</p>';
  }
  showOverlay(`
    <h2>HALL OF FAME</h2>
    <div class="tabs">${tabs.map(([id, nm]) => `<button class="tab ${hofTab === id ? 'on' : ''}" data-act="hoftab" data-id="${id}">${nm}</button>`).join('')}</div>
    ${body}
    <button class="btn grey" data-act="hofback" style="position:sticky; bottom:0">BACK</button>`, 'hof');
}

Object.assign(overlayHandlers, {
  bet: (_, b) => {
    const id = b.dataset.id;
    G.nextBets = G.nextBets || [];
    G.nextBets = G.nextBets.includes(id) ? G.nextBets.filter((x) => x !== id) : [...G.nextBets, id];
    save();
    showFloorClear();
  },
  encore: () => startEncore(),
  daily: () => { countEvent('daily'); startDaily(); },
  hof: () => { hofTab = 'records'; showHallOfFame(); },
  hoftab: (_, b) => { hofTab = b.dataset.id; showHallOfFame(); },
  hofback: () => showTitle(),
});

// ---------- Quests ----------
// People in the safe rooms hand out quests that teach the game (data in quests.js).
// G.q = { a: { questId: count }, d: [done ids], ann: { questId: true once "complete" was announced } }.
// Count quests only count after you accept them. Check quests (level, gear...) are done once true.
function questState() {
  if (!G.q) G.q = { a: {}, d: [], ann: {} };
  G.q.a = G.q.a || {}; G.q.d = G.q.d || []; G.q.ann = G.q.ann || {};
  return G.q;
}
function questStat(q) {
  switch (q.st) {
    case 'level': return G.lvl;
    case 'weaponLvl': return moveLvl('weapon');
    case 'classLvl': return moveLvl('class');
    case 'worn': return GEAR_SLOTS.filter((sl) => G.equip[sl]).length;
    case 'upg': return Math.max(0, ...Object.entries(G.upg || {}).filter(([id]) => count(id) > 0).map(([, l]) => l));
    case 'moves': return G.moves.length;
    case 'enchWorn': return wornEnchants().length;
    case 'spellLvl': return Math.max(0, ...G.moves.map((m) => moveLvl(m)));
    // Bosses: beaten if you are past that floor, or it is down on this floor.
    case 'boss': return G.floor > q.floor || (G.floor === q.floor && G.bossesDead.includes(q.boss)) ? 1 : 0;
    default: return 0;
  }
}
// Owner: a quest you already did before picking it up still counts. Every quest event is tallied per floor in
// G.q.h[floor][key] whether or not a quest is active, and a count quest uses the higher of its own count and that tally.
function questKey(ev, mob, ctype) { return mob ? `${ev}|m:${mob}` : ctype ? `${ev}|c:${ctype}` : ev; }
function questHist(q) { const h = (questState().h || {})[q.floor] || {}; return h[questKey(q.ev, q.mob, q.ctype)] || 0; }
// Saves from before the tally: count the mobs already beaten on this floor, so kill quests picked up now still credit them.
function seedQuestHist() {
  const st = questState();
  if (st.h) return;
  const h = (st.h = {})[G.floor] = {};
  for (const m of FL.mobs || []) {
    if (!G.killed.includes(m.id)) continue;
    const n = (m.members && m.members.length) || 1;
    h.kill = (h.kill || 0) + n;
    for (const mm of m.members || [m]) { const k = questKey('kill', mm.type); h[k] = (h[k] || 0) + 1; }
  }
}
// Playtest (1000 sim runs): 9 of 20 Floor 1 quests were already done the moment you picked them up.
// Chapter 1 quests still count what you did before taking them (they teach the basics). From chapter 2 on,
// only what you do after you accept the quest counts.
function questProg(q) { return Math.min(q.n, q.st ? questStat(q) : Math.max(questState().a[q.id] || 0, q.ch === 1 ? questHist(q) : 0)); }
function questActive(q) { return q.id in questState().a; }
function questReady(q) { return questActive(q) && questProg(q) >= q.n; }
function questDoneIds() { return questState().d; }
function activeQuests() { return Object.keys(questState().a).map((id) => QUEST_BY_ID[id]).filter(Boolean); }
function readyQuests() { return activeQuests().filter(questReady); }
function floorQuests() { return QUESTS[G.floor] || []; }
// A giver in stage s offers their own chapter plus any earlier chapter you skipped.
function offeredBy(stage) {
  const st = questState();
  return floorQuests().filter((q) => q.ch <= stage + 1 && !(q.id in st.a) && !st.d.includes(q.id));
}
function questGiverOf(q) { return (QUEST_NPCS[q.floor] || [])[q.ch - 1]; }

// What a quest pays. XP is a share of a level at the level this chapter expects, so it stays useful
// without racing you ahead. From Floor 2 on (owner): more XP, more tokens and a loot box with every quest.
function questReward(q) {
  const f = floorDef(q.floor), boss = q.st === 'boss';
  const lvlAt = Math.round(f.lvl[0] + (f.lvl[1] - f.lvl[0]) * (q.ch - 1) / 4);
  const deep = q.floor >= 2;
  const xp = Math.max(5, Math.round(xpNeed(lvlAt) * (boss ? 0.25 : deep ? 0.07 : 0.1)));
  const fs = floorSize(q.floor);
  const tokens = Math.round((boss ? (deep ? 80 : 40) : deep ? 10 + 6 * q.ch : 6 + 4 * q.ch) * fs);
  const items = (q.items || []).map(([id, n]) => [isGear(id) && q.floor >= 2 ? `${baseId(id)}@${q.floor}` : id, n]);
  if (deep && !boss) items.push(['box_silver', 1]);
  return { xp, tokens, items };
}
function rewardText(rw) {
  return [`+${rw.xp} XP`, `+${rw.tokens} tokens`, ...rw.items.map(([id, n]) => `${ITEMS[id].name}${n > 1 ? ' x' + n : ''}`)].join(', ');
}

// Something happened that a quest might count (kills, crafting, boxes...).
function questEvent(ev, n = 1, info = {}) {
  if (!G || !G.q) return;
  const st = G.q;
  const hit = activeQuests().filter((q) => q.ev === ev && (!q.mob || q.mob === info.mob) && (!q.ctype || q.ctype === info.ctype));
  const was = hit.map(questProg);
  // Tally everything on this floor, so quests picked up later still count it.
  const h = ((st.h = st.h || {})[G.floor] = st.h[G.floor] || {});
  for (const k of new Set([ev, questKey(ev, info.mob), questKey(ev, null, info.ctype)])) h[k] = (h[k] || 0) + n;
  hit.forEach((q, i) => {
    st.a[q.id] = Math.min(q.n, (st.a[q.id] || 0) + n);
    const now = questProg(q);
    if (now > was[i] && now < q.n) say(`<span class="quest">Quest: ${esc(q.name)} ${now}/${q.n}</span>`);
  });
  questCheck();
}
// Announce quests that just became ready to turn in (once each).
function questCheck() {
  if (!G || !G.q) return;
  let changed = false;
  for (const q of activeQuests()) {
    if (G.q.ann[q.id] || !questReady(q)) continue;
    G.q.ann[q.id] = true;
    changed = true;
    say(`<span class="quest"><b>Quest complete: ${esc(q.name)}!</b></span> Turn it in with any quest giver in a safe room.`);
  }
  if (changed && mode === 'map' && !prompt && overlay.hidden) renderControls();
}

function acceptQuest(q) {
  const st = questState();
  if (q.id in st.a || st.d.includes(q.id)) return;
  st.a[q.id] = 0;
  delete st.ann[q.id];
}
function turnInQuest(q) {
  const st = questState();
  if (!questReady(q)) return null;
  delete st.a[q.id]; delete st.ann[q.id];
  st.d.push(q.id);
  const rw = questReward(q);
  G.tokens += rw.tokens;
  for (const [id, n] of rw.items) addItem(id, n, true);
  say(`<span class="quest"><b>Turned in: ${esc(q.name)}.</b></span> ${esc(rewardText(rw))}`);
  gainXp(rw.xp);
  addHype(q.st === 'boss' ? 2 : 0.5);
  // Chapter and floor achievements (more boxes).
  const list = QUESTS[q.floor];
  if (list.filter((x) => x.ch === q.ch).every((x) => st.d.includes(x.id))) achieve(`quests${q.floor}_${q.ch}`);
  if (list.every((x) => st.d.includes(x.id))) achieve(`quests${q.floor}_all`);
  updateHud();
  return rw;
}
function dropQuest(q) { const st = questState(); delete st.a[q.id]; delete st.ann[q.id]; }

// The mark over a quest giver's head: gold ? = something to turn in, gold ! = new quests,
// grey ? = their quests are still in progress.
function giverMark(g) {
  if (!G || !G.q) return '';
  if (readyQuests().length) return 'turnin';
  if (offeredBy(g.stage).length) return 'new';
  if (activeQuests().some((q) => q.floor === G.floor && q.ch === g.stage + 1)) return 'busy';
  return '';
}
const GLYPH = { '!': ['.#.', '.#.', '.#.', '...', '.#.'], '?': ['##.', '..#', '.#.', '...', '.#.'] };
function drawMark(x, y, ch, color) {
  const rows = GLYPH[ch];
  ctx.fillStyle = '#1a1426';
  ctx.fillRect(x - 1, y - 1, 8, 12);
  ctx.fillStyle = color;
  rows.forEach((row, ry) => [...row].forEach((c, rx) => { if (c === '#') ctx.fillRect(x + rx * 2, y + ry * 2, 2, 2); }));
}
function drawQuestGivers(camX, camY, onScreen, bob) {
  for (const g of FL.questGivers || []) {
    if (!onScreen(g) || !seen(g.x, g.y)) continue;
    const npc = QUEST_NPCS[G.floor] && QUEST_NPCS[G.floor][g.stage];
    if (!npc) continue;
    const gx = half(g.x * 16 - camX), gy = half(g.y * 16 - camY);
    if (g.board) ctx.drawImage(sprite('board'), gx, gy, 16, 16);
    else { shadow(gx, gy); ctx.drawImage(npcSprite(npc.name, npc.colors), gx, gy, 16, 16); }
  }
}
// Drawn after the characters so the hero never hides the ! or ?.
function drawQuestMarks(camX, camY, onScreen, bob) {
  for (const g of FL.questGivers || []) {
    if (!onScreen(g) || !seen(g.x, g.y)) continue;
    const m = giverMark(g);
    if (m) drawMark(half(g.x * 16 - camX) + 5, half(g.y * 16 - camY) - 12 + bob, m === 'new' ? '!' : '?', m === 'busy' ? '#8b84a3' : '#f5c542');
  }
}

// ----- Talking to a quest giver (or their job board) -----
let qTalk = null; // { g, note }
function openQuestGiver(g) {
  moveHeld = null;
  qTalk = { g, note: '' };
  renderQuestGiver();
}
function rewardChips(rw) {
  return `<div class="qrw"><span class="lbl">Reward</span><span class="rchip xp">+${rw.xp} XP</span><span class="rchip tk">+${rw.tokens} tokens</span>${rw.items.map(([id, n]) => `<span class="rchip" style="color:${RARITY[ITEMS[id].rarity].color}">${esc(ITEMS[id].name)}${n > 1 ? ' x' + n : ''}</span>`).join('')}</div>`;
}
// One quest as a card. btn: 'accept' (new, shows what they said), 'turnin', 'drop' (quest log), or '' (no button).
function questRowHtml(q, btn) {
  const giver = questGiverOf(q);
  const p = questProg(q), ready = btn !== 'accept' && p >= q.n;
  const img = q.st === 'boss' ? icon('box_gold') : npcSprite(giver.name, giver.colors).toDataURL();
  return `<div class="qcard ${ready ? 'ready' : ''}">
    <div class="qtop"><img src="${img}" alt=""><span class="qname">${esc(q.name)}<small>${esc(giver.name)}${q.floor !== G.floor ? ` · Floor ${q.floor}` : ` · Stage ${q.ch}`}</small></span>${btn === 'accept' ? '' : `<span class="qnum">${ready ? 'DONE' : `${p}/${q.n}`}</span>`}</div>
    ${btn === 'accept' ? `<span class="qtalk">"${esc(q.talk)}"</span>` : ''}
    <span class="qgoal">${esc(q.goal)}${btn === 'accept' && p > 0 ? ` <span class="ok" style="color:var(--green)">(${p >= q.n ? 'already done!' : `${p}/${q.n} done already`})</span>` : ''}</span>
    ${btn === 'accept' ? '' : `<div class="qbar"><div style="width:${Math.round(100 * p / q.n)}%"></div></div>`}
    ${btn === 'drop' && !ready ? `<span class="qtip">${esc(q.tip)}</span>` : ''}
    ${rewardChips(questReward(q))}
    ${btn === 'accept' ? `<div class="qact"><button class="act green" data-act="qaccept" data-id="${q.id}">Accept</button></div>`
    : btn === 'turnin' ? `<div class="qact"><button class="act gold" data-act="qturn" data-id="${q.id}">Turn in</button></div>`
    : btn === 'drop' && !ready ? `<div class="qact"><button class="act grey small" data-act="qdrop" data-id="${q.id}">Drop</button></div>` : ''}</div>`;
}
function renderQuestGiver() {
  const g = qTalk.g;
  const npc = QUEST_NPCS[G.floor][g.stage];
  const ready = readyQuests();
  const offer = offeredBy(g.stage);
  const mine = activeQuests().filter((q) => !questReady(q) && q.floor === G.floor && q.ch === g.stage + 1);
  const line = ready.length ? 'Nice work. Let\'s settle up.' : offer.length ? npc.hi : mine.length ? 'Still working on it? Check your Quests list for tips.' : npc.bye;
  const face = g.board ? sprite('board') : npcSprite(npc.name, npc.colors);
  showOverlay(`
    <div class="row-between"><h2>${g.board ? 'JOB BOARD' : esc(npc.name).toUpperCase()}</h2><span class="muted" style="font-size:14px">Floor ${G.floor} quests ${floorQuests().filter((q) => questDoneIds().includes(q.id)).length}/${floorQuests().length}</span></div>
    <div class="bookie quest-npc"><img src="${face.toDataURL()}" alt=""><p><b style="color:var(--gold)">${g.board ? `${esc(npc.name)}'s notes` : `${esc(npc.name)}, ${esc(npc.title)}`}:</b> ${esc(line)}</p></div>
    ${ready.length ? foldSec('qg_ready', 'Ready to turn in', ready.length, ready.map((q) => questRowHtml(q, 'turnin')).join(''), { color: 'gold', screen: 'qgiver' }) : ''}
    ${offer.length ? foldSec('qg_new', 'New quests', offer.length, `${offer.length > 1 ? `<button class="btn green" data-act="qacceptall">ACCEPT ALL ${offer.length}</button>` : ''}${offer.map((q) => questRowHtml(q, 'accept')).join('')}`, { color: 'green', screen: 'qgiver' }) : ''}
    ${mine.length ? foldSec('qg_mine', 'In progress', mine.length, mine.map((q) => questRowHtml(q, '')).join(''), { screen: 'qgiver' }) : ''}
    ${!ready.length && !offer.length && !mine.length ? `<p class="muted">Nothing new right now. ${g.stage < 3 ? 'More quests wait in the next stage\'s safe room.' : 'Go finish those bosses.'}</p>` : ''}
    ${toastHtml(qTalk.note)}
    <button class="btn grey" data-act="qclose" style="position:sticky; bottom:0">LEAVE</button>`, 'qgiver');
}

// ----- The quest log (Quests button) -----
function openQuestLog() {
  if (!canAct()) return;
  moveHeld = null;
  renderQuestLog();
}
function renderQuestLog(extra = '') {
  const st = questState();
  const act = activeQuests();
  const ready = act.filter(questReady);
  const going = act.filter((q) => !questReady(q));
  const fq = floorQuests();
  const done = fq.filter((q) => st.d.includes(q.id));
  const npcs = QUEST_NPCS[G.floor] || [];
  const F = (key, title, n, inner, o = {}) => foldSec('ql_' + key, title, n, inner, { ...o, screen: 'qlog' });
  // Quests nobody has given you yet, under the person who hands them out.
  const fresh = fq.filter((q) => !(q.id in st.a) && !st.d.includes(q.id));
  const freshHtml = npcs.map((n, i) => {
    const list = fresh.filter((q) => q.ch === i + 1);
    if (!list.length) return '';
    return `<div class="qgiver"><b>${esc(n.name)}</b>, ${esc(n.title)} · Stage ${i + 1} safe room</div>`
      + list.map((q) => { const p = questProg(q); return `<div class="qdone"><span class="ck" style="color:var(--gold)">!</span><span>${esc(q.name)}</span><span class="who">${p >= q.n ? '<b style="color:var(--green)">already done</b>' : p ? `${p}/${q.n} done` : esc(q.goal)}</span></div>`; }).join('');
  }).join('');
  const doneHtml = done.map((q) => `<div class="qdone"><span class="ck">✓</span><span>${esc(q.name)}</span><span class="who">${esc(questGiverOf(q).name)}</span></div>`).join('');
  showOverlay(`
    <div class="row-between"><h2>QUESTS</h2><span class="muted" style="font-size:14px">Floor ${G.floor}</span></div>
    ${fq.length ? `<div class="qfloor"><span>${done.length}/${fq.length} done</span><div class="qbar"><div style="width:${Math.round(100 * done.length / fq.length)}%"></div></div></div>` : ''}
    ${FL.tutorial || !fq.length ? '<p class="muted">No quests here.</p>' : ''}
    ${ready.length ? F('ready', 'Ready to turn in', ready.length, `<p class="note-sm">Turn these in with any quest giver or job board in a safe room.</p>${ready.map((q) => questRowHtml(q, 'drop')).join('')}`, { color: 'gold' }) : ''}
    ${F('going', 'In progress', going.length, going.length ? going.map((q) => questRowHtml(q, 'drop')).join('') : `<p class="note-sm">${ready.length ? 'Nothing else in progress.' : 'No quests in progress. Look for a gold ! over someone in a safe room.'}</p>`)}
    ${fresh.length ? F('fresh', 'Not picked up yet', fresh.length, freshHtml, { shutByDefault: true, sub: 'Talk to these people in safe rooms' }) : ''}
    ${done.length ? F('done', 'Completed', done.length, doneHtml, { color: 'green', shutByDefault: true }) : ''}
    ${toastHtml(extra)}
    <button class="btn grey" data-act="qlogclose" style="position:sticky; bottom:0">CLOSE</button>`, 'qlog');
}

Object.assign(overlayHandlers, {
  qaccept: (_, b) => {
    const q = QUEST_BY_ID[b.dataset.id];
    if (!q) return;
    acceptQuest(q);
    qTalk.note = `<p class="note good">Accepted: ${esc(q.name)}. ${esc(q.tip)}</p>`;
    questCheck();
    save();
    renderQuestGiver();
  },
  qacceptall: () => {
    const list = offeredBy(qTalk.g.stage);
    list.forEach(acceptQuest);
    qTalk.note = `<p class="note good">Accepted ${list.length} quests. Tap Quests at the bottom of the map for tips.</p>`;
    questCheck();
    save();
    renderQuestGiver();
  },
  qturn: (_, b) => {
    const q = QUEST_BY_ID[b.dataset.id];
    const rw = q && turnInQuest(q);
    if (!rw) return;
    bookie(R.pick(['Quest complete! The Patrons love a crawler with a to-do list.', 'Another job done. Somebody up there just won a side bet.', 'Errands on a death show. Riveting. Also, profitable.']));
    qTalk.note = `<div class="reveal"><p class="banner gold" style="font-size:16px">QUEST COMPLETE!</p>${lootRows(rw.items)}
      <div class="item"><div class="txt"><span class="nm" style="color:var(--gold)">+${rw.xp} XP · +${rw.tokens} tokens</span></div></div></div>`;
    save();
    renderQuestGiver();
  },
  qclose: () => { qTalk = null; save(); hideOverlay(); renderControls(); },
  qdrop: (_, b) => {
    const q = QUEST_BY_ID[b.dataset.id];
    if (!q) return;
    dropQuest(q);
    save();
    renderQuestLog(`<p class="note">Dropped ${esc(q.name)}.${q.floor === G.floor ? ` You can pick it up again from ${esc(questGiverOf(q).name)}.` : ''}</p>`);
  },
  qlogclose: () => { hideOverlay(); renderControls(); },
});

// ---------- Danger skulls (new player help) ----------
// Every mob on the map wears a little skull: green = easy for you right now, yellow = risky, red = likely to knock you out.
// It compares how long you'd take to beat the group with how hard they hit, against the HP you have right now.
let dangerKey = '', dangerStats = null;
function mobDanger(m) {
  const k = `${G.lvl}|${Math.round(G.hp)}|${GEAR_SLOTS.map((sl) => G.equip[sl] || '').join(',')}|${G.floor}|${G.encore ? 1 : 0}|${(G.bets || []).join(',')}`;
  if (k !== dangerKey) { dangerKey = k; dangerStats = stats(); }
  if (m.dangerKey === k) return m.danger;
  const s = dangerStats;
  const depth = m.depth != null ? m.depth : 0;
  const foes = m.members.map((mem, i) => makeEnemy(mem, i, depth));
  const K = fd().defK;
  const hpTotal = foes.reduce((a, e) => a + e.hp, 0);
  const avgDef = foes.reduce((a, e) => a + e.def, 0) / foes.length;
  const myHit = Math.max(1, (s.atk + 1 - avgDef) * movePow('weapon'));
  const turns = Math.ceil(hpTotal / myHit);
  const theirHit = foes.reduce((a, e) => a + (e.atk + 1) * K / (K + Math.max(0, s.def)) * 1.15, 0);
  // Members drop as you win, so on average a group hits for a bit over half its full damage.
  const taken = theirHit * turns * (foes.length > 1 ? 0.65 : 1);
  const risk = taken / Math.max(1, G.hp);
  m.dangerKey = k;
  m.danger = risk < 0.4 ? 0 : risk < 0.85 ? 1 : 2;
  return m.danger;
}
const SKULL = ['.###.', '#.#.#', '#####', '.#.#.'];
const SKULL_C = ['#6bbf59', '#f5c542', '#ff4f5e'];
function drawDangerSkull(m, x, y) {
  if (G.floor === 0) return;
  const d = mobDanger(m);
  ctx.fillStyle = '#1a1426'; ctx.fillRect(x - 1, y - 1, 7, 6);
  ctx.fillStyle = SKULL_C[d];
  SKULL.forEach((row, ry) => { for (let rx = 0; rx < 5; rx++) if (row[rx] === '#') ctx.fillRect(x + rx, y + ry, 1, 1); });
}

// ---------- Drawing ----------
// Each floor has its own colors (FLOORS[n].colors in data.js).
function TILE_C() { return (G && G.floor >= 1 ? fd() : FLOORS[1]).colors; }
function drawTile(x, y, sx, sy) {
  if (!seen(x, y)) { ctx.fillStyle = '#0a0712'; ctx.fillRect(sx, sy, 16, 16); return; }
  const t = tileAt(FL, x, y);
  const v = tileVariant(x, y);
  let img;
  if (t === T.WALL) img = tileAt(FL, x, y + 1) !== T.WALL ? tileArt('wall', TILE_C().wall, v) : tileArt('walltop', [], v);
  else if (t === T.SAFE) img = tileArt('safe', TILE_C().safe, v);
  else img = tileArt('floor', TILE_C().floor, ((x + y) & 1) | (v & 6), FL.decor[y * FL.w + x] || 0);
  ctx.drawImage(img, sx, sy, 16, 16);
  if (t === T.STAIRS) ctx.drawImage(sprite('stairs'), sx, sy, 16, 16);
}

let frame = 0;
// Positions snap to fractions of a game pixel: the screen has PX real pixels per game pixel, so movement is smoother.
function half(n) { return Math.round(n * PX) / PX; }
// A soft oval shadow under characters, drawn in half pixels.
function shadow(x, y) {
  x = half(x); y = half(y);
  ctx.fillStyle = 'rgba(10,7,18,0.22)'; ctx.fillRect(x + 2.5, y + 13.5, 11, 2.5); ctx.fillRect(x + 3.5, y + 13, 9, 3.5);
  ctx.fillStyle = 'rgba(10,7,18,0.2)'; ctx.fillRect(x + 4, y + 14, 8, 1.5);
}
function drawMap() {
  const now = performance.now();
  let heroFrame = 0;
  if (walk && walking(now)) {
    const p = (now - walk.t0) / walk.dur;
    heroDraw.x = walk.fx + (walk.tx - walk.fx) * p;
    heroDraw.y = walk.fy + (walk.ty - walk.fy) * p;
    if (p < 0.5) heroFrame = G.steps % 2 ? 1 : 2; // alternate feet each step
  } else { heroDraw.x = G.pos.x * 16; heroDraw.y = G.pos.y * 16; }
  const mdt = Math.min(0.1, (now - (drawMap.last || now)) / 1000);
  drawMap.last = now;
  // The camera always keeps you in the middle of the screen, even at the edge of the floor.
  const camX = half(heroDraw.x + 8 - 120);
  const camY = half(heroDraw.y + 8 - VH / 2);
  const x0 = Math.floor(camX / 16), y0 = Math.floor(camY / 16), rows = Math.ceil(VH / 16) + 1;
  ctx.fillStyle = '#0a0712'; ctx.fillRect(0, 0, 240, VH);
  for (let y = y0; y <= y0 + rows; y++) for (let x = x0; x <= x0 + 16; x++) drawTile(x, y, x * 16 - camX, y * 16 - camY);
  const bob = (frame >> 4) % 2;
  const onScreen = (p) => p.x >= x0 - 1 && p.x <= x0 + 16 && p.y >= y0 - 1 && p.y <= y0 + rows;
  const draw = (img, x, y, dy = 0) => ctx.drawImage(img, half(x - camX), half(y - camY + dy), 16, 16);
  for (const c of FL.chests) if (onScreen(c) && !G.opened.includes(c.id) && seen(c.x, c.y)) draw(boxSprite(c.tier), c.x * 16, c.y * 16);
  for (const b of FL.benches) if (onScreen(b) && seen(b.x, b.y)) draw(sprite('bench'), b.x * 16, b.y * 16);
  for (const b of FL.booths) if (onScreen(b) && seen(b.x, b.y)) draw(sprite('bookie'), b.x * 16, b.y * 16, bob);
  for (const b of FL.shops || []) if (onScreen(b) && seen(b.x, b.y)) draw(sprite('shop'), b.x * 16, b.y * 16, 0);
  for (const b of FL.beds || []) if (onScreen(b) && seen(b.x, b.y)) draw(sprite('bed', { u: '#5b3a29', U: '#8a4b2a' }, 'bed'), b.x * 16, b.y * 16);
  if (onScreen(FL.doc) && seen(FL.doc.x, FL.doc.y)) draw(docSprite(), FL.doc.x * 16, FL.doc.y * 16);
  drawQuestGivers(camX, camY, onScreen, bob);
  for (const g of FL.gates || []) if (onScreen(g) && seen(g.x, g.y) && !G.killed.includes(g.keeper)) {
    const gx = g.x * 16 - camX, gy = g.y * 16 - camY;
    ctx.fillStyle = '#1a1426'; ctx.fillRect(gx, gy, 16, 16);
    ctx.fillStyle = '#8b84a3'; for (let i = 1; i < 16; i += 4) ctx.fillRect(gx + i, gy, 2, 16);
    ctx.fillStyle = '#5a5373'; ctx.fillRect(gx, gy + 4, 16, 2); ctx.fillRect(gx, gy + 11, 16, 2);
    ctx.fillStyle = '#f5c542'; ctx.fillRect(gx + 6, gy + 7, 4, 3); ctx.fillStyle = '#1a1426'; ctx.fillRect(gx + 7, gy + 8, 2, 1);
  }
  for (const b of FL.bosses) if (onScreen(b) && !G.bossesDead.includes(b.id) && seen(b.x, b.y)) draw(sprite(BOSSES[b.type].sprite), b.x * 16, b.y * 16, bob);
  const eb = G.encore && !G.encoreBossDead && G.encoreBoss;
  if (eb && onScreen(eb)) {
    draw(sprite(BOSSES[eb.type].sprite), eb.x * 16, eb.y * 16, bob);
    ctx.fillStyle = '#ff5fa2'; ctx.fillRect(eb.x * 16 - camX + 2, eb.y * 16 - camY - 3, 12, 2);
  }
  drawExtras(camX, camY, onScreen, bob, draw);
  // Characters are drawn back to front so nearer ones overlap farther ones, each on a soft shadow.
  const actors = [];
  const glide = 16 / (stepDur() / 1000) * mdt;
  for (const m of mobsLive) {
    if (m.px === undefined || Math.abs(m.px - m.x * 16) > 32 || Math.abs(m.py - m.y * 16) > 32) { m.px = m.x * 16; m.py = m.y * 16; }
    const ddx = m.x * 16 - m.px, ddy = m.y * 16 - m.py;
    if (ddx) { m.faceLeft = ddx < 0; m.px += Math.sign(ddx) * Math.min(Math.abs(ddx), glide); }
    if (ddy) m.py += Math.sign(ddy) * Math.min(Math.abs(ddy), glide);
    if (!onScreen(m) || (!seen(m.x, m.y) && !(G.radar > 0) && !(spotted && spotted.m === m))) continue;
    actors.push({ y: m.py, fn: () => {
      const lead = m.members[0];
      const moving = ddx || ddy;
      const img = mobSprite(MOBS[lead.type].sprite, lead.traits);
      shadow(m.px - camX, m.py - camY);
      draw(m.faceLeft ? flipped(img) : img, m.px, m.py, moving ? -1 : ((frame >> 5) + m.id.length) % 2);
      if (spotted && spotted.m === m) { const ex = half(m.px - camX) + 6, ey = half(m.py - camY) - 9; ctx.fillStyle = '#1a1426'; ctx.fillRect(ex - 1, ey - 1, 6, 10); ctx.fillStyle = '#ff5fa2'; ctx.fillRect(ex, ey, 4, 5); ctx.fillRect(ex, ey + 6, 4, 2); }
      if (m.elite) { ctx.fillStyle = '#f5c542'; ctx.fillRect(half(m.px - camX) + 6, half(m.py - camY) - 2, 4, 2); }
      if (!(spotted && spotted.m === m)) drawMobMood(m, half(m.px - camX), half(m.py - camY));
      drawDangerSkull(m, half(m.px - camX) - 2, half(m.py - camY) - 3);
      if (m.members.length > 1) { ctx.fillStyle = '#1a1426'; ctx.fillRect(half(m.px - camX) + 10, half(m.py - camY), 7, 7); ctx.fillStyle = '#ff5fa2'; ctx.font = '8px Tiny5, monospace'; ctx.textAlign = 'left'; ctx.fillText('' + m.members.length, half(m.px - camX) + 11, half(m.py - camY) + 6); }
    } });
  }
  actors.push({ y: heroDraw.y, fn: () => {
    // See-through while invisible (it flickers in the last 5 seconds), a little faded while sneaking.
    ctx.globalAlpha = G.invis > 0 ? (G.invis < 5 && (frame >> 3) % 2 ? 0.6 : 0.3) : sneaking ? 0.75 : 1;
    shadow(heroDraw.x - camX, heroDraw.y - camY); draw(heroSprite(race(), cls(), face, heroFrame, G.sex), heroDraw.x, heroDraw.y, heroFrame ? -1 : 0);
    ctx.globalAlpha = 1;
  } });
  actors.sort((a, b) => a.y - b.y).forEach((a) => a.fn());
  drawQuestMarks(camX, camY, onScreen, bob);
  drawMiniMap();
}

// A yellow ? over a mob that has noticed something, and a drifting z over a sleeping one.
function drawMobMood(m, x, y) {
  ctx.font = '8px Tiny5, monospace'; ctx.textAlign = 'left';
  if (m.sleep) {
    const t = (frame >> 4) % 3;
    ctx.fillStyle = '#1a1426'; ctx.fillText('z', x + 7, y - 2 - t);
    ctx.fillStyle = '#c9c3da'; ctx.fillText('z', x + 6, y - 3 - t);
  } else if ((m.sus || 0) > 0.05) {
    ctx.fillStyle = '#1a1426'; ctx.fillText('?', x + 7, y - 3);
    ctx.fillStyle = m.sus > 0.6 ? '#ff9f43' : '#f5c542'; ctx.fillText('?', x + 6, y - 4);
  }
}

// The mini map: the area around you. Safe rooms are always marked. Mobs show only with Mob Radar.
function drawMiniMap() {
  const MW = 52, MH = 34, sx = 240 - MW - 3, sy = 3;
  const ox = clamp(G.pos.x - (MW >> 1), 0, Math.max(0, FL.w - MW)), oy = clamp(G.pos.y - (MH >> 1), 0, Math.max(0, FL.h - MH));
  ctx.fillStyle = 'rgba(10,7,18,0.82)'; ctx.fillRect(sx - 1, sy - 1, MW + 2, MH + 2);
  ctx.fillStyle = '#5a5373'; ctx.fillRect(sx - 2, sy - 2, MW + 4, 1); ctx.fillRect(sx - 2, sy + MH + 1, MW + 4, 1); ctx.fillRect(sx - 2, sy - 2, 1, MH + 4); ctx.fillRect(sx + MW + 1, sy - 2, 1, MH + 4);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const gx = ox + x, gy = oy + y;
    if (gx >= FL.w || gy >= FL.h) continue;
    const t = FL.tiles[gy * FL.w + gx];
    if (t === T.WALL) continue;
    if (t === T.SAFE) ctx.fillStyle = '#b8693a';
    else if (!SEEN[gy * FL.w + gx]) continue;
    else if (t === T.STAIRS) ctx.fillStyle = '#f5c542';
    else ctx.fillStyle = '#8b84a3';
    ctx.fillRect(sx + x, sy + y, 1, 1);
  }
  const inMini = (p) => p.x >= ox && p.x < ox + MW && p.y >= oy && p.y < oy + MH;
  for (const g of FL.gates || []) if (inMini(g) && !G.killed.includes(g.keeper)) { ctx.fillStyle = '#c8334a'; ctx.fillRect(sx + g.x - ox, sy + g.y - oy - 1, 1, 3); }
  for (const b of FL.bosses) if (!G.bossesDead.includes(b.id) && seen(b.x, b.y) && inMini(b)) { ctx.fillStyle = '#c8334a'; ctx.fillRect(sx + b.x - ox - 1, sy + b.y - oy - 1, 3, 3); }
  if (safePath) { ctx.fillStyle = '#fff6e0'; for (const i of safePath) { const gx = i % FL.w, gy = (i / FL.w) | 0; if (inMini({ x: gx, y: gy })) ctx.fillRect(sx + gx - ox, sy + gy - oy, 1, 1); } }
  if (guidePath) {
    ctx.fillStyle = '#b8e05a';
    for (const i of guidePath) { const gx = i % FL.w, gy = (i / FL.w) | 0; if (inMini({ x: gx, y: gy })) ctx.fillRect(sx + gx - ox, sy + gy - oy, 1, 1); }
    const gb = guideBoss();
    if (gb && inMini(gb)) { ctx.fillStyle = '#c8334a'; ctx.fillRect(sx + gb.x - ox - 1, sy + gb.y - oy - 1, 3, 3); }
  }
  if (G.radar > 0 && (frame >> 3) % 2) { ctx.fillStyle = '#ff5fa2'; for (const m of mobsLive) if (inMini(m)) ctx.fillRect(sx + m.x - ox, sy + m.y - oy, 1, 1); }
  if ((frame >> 4) % 2 === 0) { ctx.fillStyle = '#4fd8e8'; ctx.fillRect(sx + G.pos.x - ox - 1, sy + G.pos.y - oy - 1, 3, 3); }
}

function drawFx() {
  const now = performance.now();
  if (FX.proj) {
    const p = FX.proj;
    const t = (now - p.t0) / p.dur;
    if (t >= 1) p.finish();
    else {
      const x = p.x0 + (p.x1 - p.x0) * t, y = p.y0 + (p.y1 - p.y0) * t - Math.sin(Math.PI * t) * (p.kind === 'bolt' ? 4 : 22);
      ctx.fillStyle = p.color;
      const spin = Math.floor(t * 8) % 2;
      if (p.kind === 'blob') { ctx.fillRect(x - 3, y - 2, 6, 4); ctx.fillRect(x - 2, y - 3, 4, 6); ctx.fillStyle = '#fff6e0'; ctx.fillRect(x - 1, y - 2, 1, 1); }
      else if (p.kind === 'bone') { if (spin) { ctx.fillRect(x - 5, y - 1, 10, 2); ctx.fillRect(x - 6, y - 2, 2, 4); ctx.fillRect(x + 4, y - 2, 2, 4); } else { ctx.fillRect(x - 1, y - 5, 2, 10); ctx.fillRect(x - 2, y - 6, 4, 2); ctx.fillRect(x - 2, y + 4, 4, 2); } }
      else if (p.kind === 'tickets') { for (let i = 0; i < 3; i++) ctx.fillRect(x - 6 + i * 5, y - 3 + (i % 2) * 4, 4, 3); }
      else if (p.kind === 'bar') { if (spin) ctx.fillRect(x - 7, y - 1, 14, 3); else ctx.fillRect(x - 1, y - 7, 3, 14); }
      else if (p.kind === 'junk') { ctx.fillRect(x - 4, y - 4, 4, 4); ctx.fillStyle = '#8b84a3'; ctx.fillRect(x + 1, y - 1, 3, 3); ctx.fillStyle = '#c8334a'; ctx.fillRect(x - 3, y + 2, 3, 2); }
      else if (p.kind === 'fist') { ctx.fillRect(x - 3, y - 3, 7, 6); ctx.fillStyle = '#1a1426'; ctx.fillRect(x - 3, y - 1, 7, 1); }
      else if (p.kind === 'bomb') { ctx.fillRect(x - 3, y - 3, 6, 6); ctx.fillStyle = '#ff5fa2'; ctx.fillRect(x + 2, y - 5, 2, 2); }
      else if (p.kind === 'bolt') { ctx.fillRect(x - 3, y - 3, 6, 6); ctx.fillStyle = '#fff6e0'; ctx.fillRect(x - 1, y - 1, 2, 2); ctx.globalAlpha = 0.5; ctx.fillStyle = p.color; ctx.fillRect(x - 8 * Math.sign(p.x1 - p.x0), y - 1, 5, 2); ctx.globalAlpha = 1; }
      else ctx.fillRect(x - 2, y - 2, 4, 4);
    }
  }
  FX.bursts = FX.bursts.filter((b) => now - b.t0 < 320);
  for (const b of FX.bursts) {
    const t = (now - b.t0) / 320;
    ctx.fillStyle = b.color;
    const r = 4 + t * 12;
    if (b.kind === 'slash') { for (let i = 0; i < 12; i++) { ctx.fillRect(b.x - 12 + i * 2, b.y - 12 + i * 2, 2, 2); ctx.fillRect(b.x - 6 + i * 2, b.y - 14 + i * 2, 1, 1); } }
    else if (b.kind === 'boom') { ctx.globalAlpha = 1 - t; for (let a = 0; a < 8; a++) { const ang = a * Math.PI / 4; ctx.fillRect(b.x + Math.cos(ang) * r - 2, b.y + Math.sin(ang) * r - 2, 4, 4); } ctx.globalAlpha = 1; }
    else if (b.kind === 'zap') { for (let i = 0; i < 6; i++) ctx.fillRect(b.x - 2 + ((i % 2) ? 3 : -3), b.y - 30 + i * 6, 3, 6); }
    else if (b.kind === 'shield') { ctx.globalAlpha = 1 - t; ctx.fillRect(b.x - r, b.y - 18, 2, 30); ctx.fillRect(b.x + r, b.y - 18, 2, 30); ctx.globalAlpha = 1; }
    else if (b.kind === 'sparkle') { for (let i = 0; i < 6; i++) ctx.fillRect(b.x - 14 + i * 6, b.y - 10 - t * 16 + (i % 2) * 6, 2, 2); }
    else { ctx.fillRect(b.x - r / 2, b.y - 1, r, 2); ctx.fillRect(b.x - 1, b.y - r / 2, 2, r); }
  }
  FX.pops = FX.pops.filter((p) => now - p.t0 < 800);
  ctx.font = '8px "Press Start 2P", monospace';
  ctx.textAlign = 'center';
  for (const p of FX.pops) {
    const t = (now - p.t0) / 800;
    const y = Math.round(p.y - t * 14);
    ctx.fillStyle = '#1a1426';
    ctx.fillText(p.text, Math.round(p.x) + 1, y + 1);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, Math.round(p.x), y);
  }
}

function drawBattle() {
  // The fight happens in the floor you are on: its brick wall at the back, its stone floor in front,
  // darker toward the edges so the fighters stand out.
  const tc = TILE_C();
  for (let x = 0; x < 15; x++) {
    ctx.drawImage(tileArt('walltop', [], tileVariant(x, 1)), x * 16, 0, 16, 16);
    ctx.drawImage(tileArt('wall', tc.wall, tileVariant(x, 2)), x * 16, 16, 16, 16);
    ctx.drawImage(tileArt('wall', tc.wall, tileVariant(x, 3)), x * 16, 32, 16, 16);
    for (let y = 3; y < 10; y++) ctx.drawImage(tileArt('floor', tc.floor, ((x + y) & 1) | (tileVariant(x, y) & 6)), x * 16, y * 16, 16, 16);
  }
  const shade = ctx.createLinearGradient(0, 0, 0, 160);
  shade.addColorStop(0, 'rgba(10,7,18,0.75)'); shade.addColorStop(0.3, 'rgba(10,7,18,0.35)'); shade.addColorStop(0.55, 'rgba(10,7,18,0.2)'); shade.addColorStop(1, 'rgba(10,7,18,0.45)');
  ctx.fillStyle = shade; ctx.fillRect(0, 0, 240, 160);
  // Spotlights on the two sides, like a TV set.
  for (const [cx, cy, rx] of [[170, 74, 64], [52, 140, 48]]) {
    const spot = ctx.createRadialGradient(cx, cy - 30, 4, cx, cy - 20, rx * 1.1);
    spot.addColorStop(0, 'rgba(255,246,224,0.16)'); spot.addColorStop(1, 'rgba(255,246,224,0)');
    ctx.fillStyle = spot; ctx.fillRect(cx - rx * 1.2, 0, rx * 2.4, cy + 12);
    ctx.fillStyle = 'rgba(10,7,18,0.45)'; ellipse(cx, cy + 1, rx, 9);
    ctx.fillStyle = 'rgba(255,246,224,0.10)'; ellipse(cx, cy - 1, rx - 4, 6.5);
  }
  for (const e of B.enemies) {
    if (!e.alive && !e.flash) continue;
    const { x, y, size } = enemyBox(e);
    if (e.flash > 0) e.flash--;
    if (e.flash % 4 < 2) {
      ctx.drawImage(e.boss ? sprite(e.sprite) : mobSprite(e.sprite, e.traits), x, y + ((frame >> 4) % 2), size, size);
      if (e.frozen > 0) { ctx.globalAlpha = 0.4; ctx.fillStyle = '#4fd8e8'; ctx.fillRect(x + 2, y + 2, size - 4, size - 4); ctx.globalAlpha = 1; }
    }
    if (e.alive) {
      // HP numbers, then the health bar, then the XP the mob is worth.
      ctx.fillStyle = '#1a1426'; ctx.fillRect(x + 2, y + size + 9, size - 4, 4);
      ctx.fillStyle = e.hp / e.maxHp > 0.35 ? '#6bbf59' : '#c8334a';
      ctx.fillRect(x + 3, y + size + 10, Math.max(0, (size - 6) * (e.hp / e.maxHp)), 2);
      if (B.phase === 'target') { ctx.fillStyle = '#4fd8e8'; ctx.fillRect(x + size / 2 - 3, y - 6 - ((frame >> 3) % 2), 6, 3); ctx.fillRect(x + size / 2 - 1, y - 3 - ((frame >> 3) % 2), 2, 2); }
      if (e.elite) { ctx.fillStyle = '#f5c542'; ctx.fillRect(x + size / 2 - 4, y - 2, 8, 2); }
      ctx.font = '8px Tiny5, monospace'; ctx.textAlign = 'left';
      const lines = [[Math.max(0, e.hp) + '/' + e.maxHp + ' HP', '#fff6e0', 7], [xpFor(e) + ' XP', '#f5c542', 21]];
      for (const [t, col, dy] of lines) {
        const tx = Math.round(x + size / 2 - ctx.measureText(t).width / 2), ty = Math.round(y + size + dy);
        ctx.fillStyle = '#1a1426'; ctx.fillText(t, tx + 1, ty + 1); ctx.fillStyle = col; ctx.fillText(t, tx, ty);
      }
      if (e.intent === 'heavy' && (frame >> 3) % 2) { ctx.fillStyle = '#ff5fa2'; ctx.fillRect(x + size - 4, y, 2, 6); ctx.fillRect(x + size - 4, y + 8, 2, 2); }
    }
  }
  if (FX.heroFlash > 0) FX.heroFlash--;
  if (FX.heroFlash % 4 < 2) ctx.drawImage(heroSprite(race(), cls(), 'right', 0, G.sex), 28, 92, 48, 48);
  drawFx();
}
function ellipse(cx, cy, rx, ry) { ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); }

function drawIdle() {
  ctx.fillStyle = '#0f0b1a'; ctx.fillRect(0, 0, 240, 160);
  for (let i = 0; i < 40; i++) {
    const x = (i * 53 + frame * (i % 3 + 1) * 0.2) % 240, y = (i * 37) % 160;
    ctx.fillStyle = i % 5 ? '#3b2a4d' : '#ff5fa2'; ctx.fillRect(Math.floor(x), y, 1, 1);
  }
  ctx.drawImage(sprite('bookie'), 88, 40 + ((frame >> 4) % 2) * 2, 64, 64);
}

let lastT = performance.now();
let calmT = 0, regenAcc = 0; // seconds since the last fight, and partial HP healed
let hudTick = 0;
let statsAcc = 0;
// One bad frame must never freeze the whole game: the next frame is always queued first,
// and an error shows the crash note (index.html) instead of a silent frozen screen.
let loopErrs = 0;
function loop(now) {
  requestAnimationFrame(loop);
  try { frameStep(now); } catch (err) {
    if (loopErrs++ < 3 && window.__loErr) window.__loErr(err);
  }
}
function frameStep(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  frame++;
  ctx.setTransform(PX, 0, 0, PX, 0, 0); ctx.imageSmoothingEnabled = false;
  // Play stats count walking and fighting, not pause menus or a hidden app.
  if (G && FL && !document.hidden && ((mode === 'map' && overlay.hidden) || mode === 'battle')) { statsAcc += dt; if (statsAcc >= 15) recordPlay(); }
  if (G && G.potionCd > 0 && (mode === 'map' || mode === 'battle') && !document.hidden && !overlay.querySelector('.banner-paused')) {
    const before = Math.ceil(G.potionCd);
    G.potionCd = Math.max(0, G.potionCd - dt);
    if (Math.ceil(G.potionCd) !== before) refreshPotionTimers();
  }
  if (mode === 'map' && G && FL) {
    if (canAct()) {
      G.playTime += dt;
      // No auto heal (owner's call). Heal with potions, food, skills or Doc in the safe room.
      if (G.guide > 0) {
        G.guide -= dt;
        if (G.guide <= 0) { G.guide = 0; guidePath = null; say('Your Boss Compass wore off.'); updateHud(); }
        else updateGuide();
      }
      if (G.safeGuide > 0) {
        G.safeGuide -= dt;
        if (G.safeGuide <= 0) { G.safeGuide = 0; safePath = null; say('Your Safe Room Compass wore off.'); updateHud(); }
        else updateSafeGuide();
      }
      if (G.calm > 0) {
        G.calm -= dt;
        if (G.calm <= 0) { G.calm = 0; say('The mobs are back from their break. Watch out.'); }
      }
      if (G.invis > 0) {
        G.invis -= dt;
        if (G.invis <= 0) { G.invis = 0; say('Your invisibility wore off. They can see you again.'); updateHud(); }
      }
      if (G.radar > 0) {
        G.radar -= dt;
        if (G.radar <= 0) { G.radar = 0; say('Your Mob Radar wore off.'); updateHud(); }
      }
      if (!FL.tutorial) {
        G.respawnT += dt;
        if (G.respawnT >= (G.floor <= 2 ? 80 : 40)) { G.respawnT = 0; respawnMobs(); }
      }
      hudTick += dt;
      if (hudTick > 0.5) { hudTick = 0; updateHud(); }
      // Start the next step right as the current one finishes. Bumping a wall just turns you.
      checkSpotted(dt);
      if (moveHeld && !spotted && !walking(now) && now - lastStep > 60) { lastStep = now; tryStep(moveHeld); }
      else if (!moveHeld && !walking(now)) lastStep = 0;
    }
    // The bag, shop and menus cover the whole screen, so skip drawing the map under them (smoother on phones).
    if (mode === 'map' && overlay.hidden) drawMap();
  } else if (mode === 'battle' && B) {
    drawBattle();
  } else drawIdle();
}

// ---------- Visit counter (GoatCounter) ----------
// Free and cookie-free: counts page visits plus anonymous "new-hero" and "continue" events,
// so the owner can see how many people play. Follows the same Settings switch as play stats.
function loadCounter() {
  if (!COUNTER_CODE || !statsOn() || window.goatcounter || location.hostname === 'localhost') return;
  window.goatcounter = { allow_local: false };
  const s = document.createElement('script');
  s.async = true;
  s.dataset.goatcounter = `https://${COUNTER_CODE}.goatcounter.com/count`;
  s.src = 'https://gc.zgo.at/count.js';
  document.head.appendChild(s);
}
function countEvent(name) {
  try { if (statsOn() && window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: name, title: name, event: true }); } catch { /* counter blocked */ }
}
loadCounter();

showTitle();
requestAnimationFrame(loop);

// For automated tests.
window.__longodds = { get guidePath() { return guidePath; }, get G() { return G; }, get FL() { return FL; }, get mode() { return mode; }, get B() { return B; }, mobsLive: () => mobsLive, seen: (x, y) => seen(x, y) };

// Tapping the mini map opens the full-screen map.
canvas.addEventListener('click', (e) => {
  if (mode !== 'map' || !canAct()) return;
  const r = canvas.getBoundingClientRect();
  const x = ((e.clientX - r.left) * 240) / r.width, y = ((e.clientY - r.top) * VH) / r.height;
  if (x >= 240 - 52 - 10 && y <= 34 + 10) openFullMap();
});

// ---------- Suggestions box ----------
// Players send ideas and bug reports. Web3Forms emails them to the game owner without
// showing the owner's address. If sending fails or no key is set yet, the suggestion
// waits on this device and is sent next time the game opens.
const SUG_QUEUE = 'longodds.suggestions';
let sugState = { from: 'title', msg: '', kind: 'Idea', name: playerName() };
function sugQueue() { try { return JSON.parse(localStorage.getItem(SUG_QUEUE) || '[]'); } catch { return []; } }
function setSugQueue(q) { try { localStorage.setItem(SUG_QUEUE, JSON.stringify(q)); } catch { /* storage blocked */ } }
async function sendSuggestion(sg) {
  if (!SUGGEST_KEY) return false;
  try {
    const r = await fetch('https://api.web3forms.com/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        access_key: SUGGEST_KEY,
        subject: `Long Odds ${sg.kind}: ${sg.text.slice(0, 50)}`,
        from_name: sg.name || 'A Long Odds player',
        kind: sg.kind,
        message: sg.text,
        player: sg.name || '(no name given)',
        build: sg.build,
        where: sg.where,
        sent: sg.at,
        botcheck: '',
      }),
    });
    const j = await r.json().catch(() => ({}));
    return r.ok && j.success !== false;
  } catch { return false; }
}
async function flushSuggestions() {
  const q = sugQueue();
  if (!q.length || !SUGGEST_KEY) return;
  const left = [];
  for (const sg of q) if (!(await sendSuggestion(sg))) left.push(sg);
  setSugQueue(left);
}
function openSuggest(from) {
  sugState = { ...sugState, from, msg: '', sent: false };
  renderSuggest();
}
function renderSuggest() {
  const kinds = ['Idea', 'Bug', 'Balance', 'Other'];
  const backLabel = sugState.from === 'menu' ? 'BACK TO GAME' : 'BACK TO TITLE';
  if (sugState.sent) {
    showOverlay(`
      <h2>SUGGESTIONS BOX</h2>
      <p class="banner gold" style="margin-top:16px">THANK YOU!</p>
      <div class="bookie"><img src="${sprite('bookie').toDataURL()}" alt=""><p><b style="color:var(--pink)">BOOKIE:</b> ${esc(sugState.msg)}</p></div>
      <button class="btn green" data-act="sugback">${backLabel}</button>
      <button class="btn grey" data-act="sugmore">SEND ANOTHER</button>`);
    return;
  }
  showOverlay(`
    <h2>SUGGESTIONS BOX</h2>
    <div class="bookie"><img src="${sprite('bookie').toDataURL()}" alt=""><p><b style="color:var(--pink)">BOOKIE:</b> Got an idea, a bug, or a complaint about the odds? It goes straight to the people who make this show.</p></div>
    <label>What kind?</label>
    <div class="tabs">${kinds.map((k) => `<button class="tab ${sugState.kind === k ? 'on' : ''}" data-act="sugkind" data-id="${k}">${k}</button>`).join('')}</div>
    <label for="sugtext">Your suggestion</label>
    <textarea id="sugtext" maxlength="1500" rows="6" placeholder="Tell us what you'd add, change or fix.">${esc(sugState.draft || '')}</textarea>
    <label for="sugname">Your name (optional)</label>
    <input id="sugname" type="text" maxlength="30" autocomplete="off" value="${esc(sugState.name || '')}" placeholder="Leave blank to stay anonymous">
    ${sugState.msg ? `<p class="note ${sugState.ok ? 'good' : ''}">${esc(sugState.msg)}</p>` : ''}
    <div class="grid2"><button class="btn grey" data-act="sugback">BACK</button><button class="btn green" data-act="sugsend">SEND</button></div>`);
  const ta = $('sugtext'), nm = $('sugname');
  ta.addEventListener('input', () => { sugState.draft = ta.value; });
  nm.addEventListener('input', () => { sugState.name = nm.value; });
}
Object.assign(overlayHandlers, {
  suggest: () => openSuggest(mode === 'map' ? 'menu' : 'title'),
  sugmore: () => { sugState.sent = false; sugState.msg = ''; renderSuggest(); },
  sugkind: (_, b) => { sugState.kind = b.dataset.id; renderSuggest(); },
  sugback: () => { sugState.msg = ''; sugState.sent = false; if (sugState.from === 'menu') openMenu(true); else showTitle(); },
  sugsend: async (_, b) => {
    const text = (sugState.draft || '').trim();
    if (text.length < 3) { sugState.msg = 'Write a little more first.'; sugState.ok = false; return renderSuggest(); }
    b.disabled = true; b.textContent = 'SENDING...';
    const sg = {
      kind: sugState.kind, text, name: (sugState.name || '').trim(), build: VERSION, at: new Date().toISOString(),
      where: G ? `${G.floor === 0 ? 'Tutorial' : 'Floor ' + G.floor}, level ${G.lvl} ${race().name} ${cls().name}` : 'Title screen',
    };
    if (sg.name) setPlayerName(sg.name);
    const sent = await sendSuggestion(sg);
    if (!sent) setSugQueue(sugQueue().concat(sg));
    sugState.draft = '';
    sugState.ok = true;
    sugState.msg = sent ? 'Sent! Thank you. Every suggestion gets read.' : 'Saved! It will be sent automatically the next time you open the game.';
    sugState.sent = true;
    renderSuggest();
  },
});
flushSuggestions();

// ---------- Settings ----------
let setFrom = 'title';
function openSettings(from) { setFrom = from; renderSettings(); }
function renderSettings() {
  const on = statsOn();
  showOverlay(`
    <h2>SETTINGS</h2>
    <label>Send play stats to the developer</label>
    <div class="tabs"><button class="tab ${on ? 'on' : ''}" data-act="statsset" data-id="on">On</button><button class="tab ${on ? '' : 'on'}" data-act="statsset" data-id="off">Off</button></div>
    <p class="muted" style="font-size:15px">When on, the game sends the developer at most one short report a day: your hero names, race, class, level, floor, play time, your name below if you give one, and a random player number (not linked to you). It helps make the game better. Nothing else is sent.</p>
    <p class="muted" style="font-size:15px">It also adds one to an anonymous visit counter (GoatCounter: no cookies, no names) so the developer can see how many people play.</p>
    <label for="setname">Your name (optional)</label>
    <input id="setname" type="text" maxlength="30" autocomplete="off" value="${esc(playerName())}" placeholder="Leave blank to stay anonymous">
    <button class="btn green" data-act="setback">${setFrom === 'menu' ? 'BACK TO GAME' : 'BACK TO TITLE'}</button>`);
  const nm = $('setname');
  nm.addEventListener('input', () => { setPlayerName(nm.value); sugState.name = nm.value.trim(); });
}
Object.assign(overlayHandlers, {
  settings: () => openSettings(mode === 'map' ? 'menu' : 'title'),
  statsset: (_, b) => { setStatsOn(b.dataset.id === 'on'); if (statsOn()) loadCounter(); renderSettings(); },
  setback: () => { if (setFrom === 'menu') openMenu(true); else showTitle(); },
});
flushStats();

// Test hook for automated playtests only: open the game with ?debug to reach these from the browser console.
if (location.search.includes('debug')) window.__LO = { G: () => G, setSneak, sneak: () => sneaking, spotted: () => spotted, checkSpotted, FL: () => FL, B: () => B, startBattle, startBossBattle, doPlayer, stats, shopStock, priceOf, upgCost, canUpgrade, gearStats, save, makeEnemy, newGame, goDownstairs, gainXp, consume, enemyTurn, victory, shiftOdds, minOdds, loadSlot, addHype, openShop, openQuestGiver, openQuestLog, questEvent, openBench, renderBench, setBenchTab: (t) => { benchTab = t; }, enterMap, interact, tryStep, renderQuestGiver, startEncore, payBets, showFloorClear, useStairs, meetRival, openSurprise, mobDanger, endDaily, startDaily, showHallOfFame, checkEnd, xpNeed, indexObjects, mobsLive: () => mobsLive, prompt: () => prompt, die, startDailyHero: dailyHero, dailyScore, rivalInfo };
