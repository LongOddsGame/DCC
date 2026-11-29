// Builds a big random floor from a seed: a grid of rooms joined by paths, many safe rooms,
// chests, mob groups that get tougher the farther you go, and two boss rooms.
import { makeRng } from './rng.js?v=__BUILD_VERSION__';
import { TRAITS, FLOOR_RULES, floorDef } from './data.js?v=__BUILD_VERSION__';

export const T = { WALL: 0, FLOOR: 1, SAFE: 2, STAIRS: 3 };
export const STAGES = 4;        // each floor is split into stages joined by locked gates
const CELL = 14;                 // each cell of a stage grid holds one room or a crossing
const SCOLS = 6, SROWS = 4;      // cells per stage: 84 x 56 tiles, small enough to read at a glance
const SW = SCOLS * CELL, SH = SROWS * CELL;

// A floor is 4 stages in a row, left to right. Stages 1 to 3 each end in a gate guarded by a
// gatekeeper. Beat it and the gate opens. Stage 4 holds the two bosses and the stairs down.
export function generateFloor(seed, floor, opts = {}) {
  const rng = makeRng(seed + floor * 7919);
  const W = STAGES * (SW + 2) + 1, H = SH + 2;
  const tiles = new Uint8Array(W * H);
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? T.WALL : tiles[y * W + x]);
  const set = (x, y, v) => { if (x > 0 && y > 0 && x < W - 1 && y < H - 1) tiles[y * W + x] = v; };
  const dig = (a, b) => {
    let x = a.x, y = a.y;
    const stepX = () => { while (x !== b.x) { set(x, y, T.FLOOR); x += Math.sign(b.x - x); } };
    const stepY = () => { while (y !== b.y) { set(x, y, T.FLOOR); y += Math.sign(b.y - y); } };
    if (rng.chance(0.5)) { stepX(); stepY(); } else { stepY(); stepX(); }
    set(x, y, T.FLOOR);
  };
  // Layout 2 (owner, 2026-11-29: wider hallways, rooms that make more sense). Hallways are 2 tiles wide and
  // run through the gap between two rooms, so every doorway sits in the middle of the wall that faces the
  // room it leads to, and a hall never scrapes along the side of a room. Saves made before this keep
  // layout 1 for the floor they're on (see opts.lay), so nothing moves under a hero mid-floor.
  const v2 = (opts.lay || 1) >= 2;
  const hall = (x1, y1, x2, y2) => {
    for (let yy = Math.min(y1, y2); yy <= Math.max(y1, y2) + 1; yy++)
      for (let xx = Math.min(x1, x2); xx <= Math.max(x1, x2) + 1; xx++) set(xx, yy, T.FLOOR);
  };
  // a and b are the centers of rooms in neighbouring cells; gap is the first column (or row) of b's cell.
  const dig2 = (a, b, gap, across) => {
    if (across) { const mx = gap - 1; hall(a.x, a.y, mx, a.y); hall(mx, a.y, mx, b.y); hall(mx, b.y, b.x, b.y); }
    else { const my = gap - 1; hall(a.x, a.y, a.x, my); hall(a.x, my, b.x, my); hall(b.x, my, b.x, b.y); }
  };

  const rooms = [];
  const stages = [];
  for (let s = 0; s < STAGES; s++) {
    const sx0 = 1 + s * (SW + 2), sy0 = 1;
    const nodes = [], srooms = [];
    for (let cy = 0; cy < SROWS; cy++) for (let cx = 0; cx < SCOLS; cx++) {
      const ox = sx0 + cx * CELL, oy = sy0 + cy * CELL;
      let node;
      if (v2) {
        // Bigger rooms (6-10 x 5-8), and the spots where no room fits are small 3x3 landings, not dead-end dots.
        // Rooms in the first column of stages 2-4 keep one extra tile clear on the left for the hall in from the gate.
        if (rng.chance(0.82)) {
          const lm = cx === 0 && s > 0 ? 3 : 2;
          const w = rng.int(6, CELL - 2 - lm), h = rng.int(5, 8);
          const x = ox + rng.int(lm, CELL - w - 2), y = oy + rng.int(2, CELL - h - 2);
          const r = { x, y, w, h, cx: x + ((w - 1) >> 1), cy: y + ((h - 1) >> 1), stage: s, col: cx, row: cy };
          srooms.push(r); rooms.push(r);
          for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) set(xx, yy, T.FLOOR);
          node = { x: r.cx, y: r.cy };
        } else {
          node = { x: ox + rng.int(4, CELL - 6), y: oy + rng.int(4, CELL - 6) };
          hall(node.x - 1, node.y - 1, node.x, node.y);
        }
        nodes.push(node);
        continue;
      }
      if (rng.chance(0.8)) {
        const w = rng.int(5, 9), h = rng.int(4, 7);
        const x = ox + rng.int(2, CELL - w - 2), y = oy + rng.int(2, CELL - h - 2);
        const r = { x, y, w, h, cx: x + (w >> 1), cy: y + (h >> 1), stage: s, col: cx, row: cy };
        srooms.push(r); rooms.push(r);
        for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) set(xx, yy, T.FLOOR);
        node = { x: r.cx, y: r.cy };
      } else {
        node = { x: ox + rng.int(4, CELL - 5), y: oy + rng.int(4, CELL - 5) };
        set(node.x, node.y, T.FLOOR);
      }
      nodes.push(node);
    }
    const nodeAt = (cx, cy) => nodes[cy * SCOLS + cx];
    const link = (ax, ay, bx, by) => {
      if (!v2) return dig(nodeAt(ax, ay), nodeAt(bx, by));
      // Always dig from the left/top cell to the right/bottom one.
      if (bx < ax || by < ay) [ax, ay, bx, by] = [bx, by, ax, ay];
      const across = bx !== ax;
      dig2(nodeAt(ax, ay), nodeAt(bx, by), across ? sx0 + bx * CELL : sy0 + by * CELL, across);
    };
    // A maze over the stage grid so every room connects, plus a few loops.
    const visited = new Uint8Array(SCOLS * SROWS);
    const stack = [[0, rng.int(0, SROWS - 1)]];
    visited[stack[0][1] * SCOLS] = 1;
    while (stack.length) {
      const [cx, cy] = stack[stack.length - 1];
      const next = rng.shuffle([[1, 0], [-1, 0], [0, 1], [0, -1]])
        .map(([dx, dy]) => [cx + dx, cy + dy])
        .filter(([nx, ny]) => nx >= 0 && ny >= 0 && nx < SCOLS && ny < SROWS && !visited[ny * SCOLS + nx]);
      if (!next.length) { stack.pop(); continue; }
      const [nx, ny] = next[0];
      visited[ny * SCOLS + nx] = 1;
      link(cx, cy, nx, ny);
      stack.push([nx, ny]);
    }
    for (let i = 0; i < 5; i++) {
      const cx = rng.int(0, SCOLS - 2), cy = rng.int(0, SROWS - 2);
      const [dx, dy] = rng.pick([[1, 0], [0, 1]]);
      link(cx, cy, cx + dx, cy + dy);
    }
    const entry = srooms.filter((r) => r.col === Math.min(...srooms.map((q) => q.col))).sort((a, b) => Math.abs(a.cy - H / 2) - Math.abs(b.cy - H / 2))[0];
    const exit = srooms.filter((r) => r.col === Math.max(...srooms.map((q) => q.col))).sort((a, b) => Math.abs(a.cy - H / 2) - Math.abs(b.cy - H / 2))[0];
    stages.push({ i: s, x: sx0, y: sy0, w: SW, h: SH, rooms: srooms, entry, exit });
  }

  // Gates: a corridor from each stage's exit room through the wall to the next stage's entry room.
  const gates = [];
  for (let s = 0; s < STAGES - 1; s++) {
    const a = stages[s].exit, b = stages[s + 1].entry;
    const wallX = stages[s].x + SW;          // first wall column between the stages
    const gy = a.cy;
    if (v2) {
      // Wide hall out of the exit room, narrowing to one tile for the last steps so the gatekeeper and the
      // gate still block the way. On the far side a wide hall runs down the stage's left edge to the entry room.
      hall(a.x + a.w, gy, wallX - 3, gy);
      for (let x = wallX - 2; x <= wallX + 1; x++) set(x, gy, T.FLOOR);
      hall(wallX + 2, gy, wallX + 2, b.cy);
      hall(wallX + 2, b.cy, b.cx, b.cy);
    } else {
      for (let x = a.x + a.w; x <= wallX + 1; x++) set(x, gy, T.FLOOR);
      dig({ x: wallX + 2, y: gy }, { x: b.cx, y: b.cy });
    }
    gates.push({ id: 'gate' + s, stage: s, x: wallX, y: gy, keeper: 'g' + s });
  }

  // Walking distance from the start to every tile.
  const start = stages[0].entry;
  const dist = new Int32Array(W * H).fill(-1);
  const q = new Int32Array(W * H);
  let qh = 0, qt = 0;
  q[qt++] = start.cy * W + start.cx;
  dist[start.cy * W + start.cx] = 0;
  while (qh < qt) {
    const i = q[qh++];
    const x = i % W;
    const nb = [x < W - 1 ? i + 1 : -1, x > 0 ? i - 1 : -1, i + W < W * H ? i + W : -1, i - W];
    for (const j of nb) {
      if (j < 0 || tiles[j] === T.WALL || dist[j] >= 0) continue;
      dist[j] = dist[i] + 1;
      q[qt++] = j;
    }
  }
  const rd = (r) => dist[r.cy * W + r.cx];

  // Bosses: stage 4's farthest room holds the King and the stairs, another far room holds the Hoarder.
  const last = stages[STAGES - 1];
  const lastRooms = last.rooms.filter((r) => r !== last.entry);
  const bossRoom = lastRooms.slice().sort((a, b) => rd(b) - rd(a))[0];
  const score2 = (r) => Math.min(rd(r) - rd(last.entry), Math.abs(r.cx - bossRoom.cx) + Math.abs(r.cy - bossRoom.cy));
  const boss2Room = lastRooms.filter((r) => r !== bossRoom).sort((a, b) => score2(b) - score2(a))[0];
  const stairs = { x: bossRoom.x + bossRoom.w - 2, y: bossRoom.cy };
  set(stairs.x, stairs.y, T.STAIRS);
  const fd = floorDef(floor);
  const bosses = [
    { id: 'b1', type: fd.bosses[0], x: stairs.x - 1, y: stairs.y },
    { id: 'b2', type: fd.bosses[1], x: boss2Room.cx, y: boss2Room.cy },
  ];

  // Safe rooms: two per stage (owner request). One near the start of the stage, and one deeper in.
  const safeRooms = [];
  for (const st of stages) {
    const near = st.rooms.filter((r) => r !== st.entry && r !== st.exit && r !== bossRoom && r !== boss2Room).sort((a, b) => rd(a) - rd(b));
    if (near[0]) safeRooms.push(near[0]);
    // The second goes about two thirds of the way through the stage, if the stage has room to spare.
    if (near.length >= 4) safeRooms.push(near[Math.max(2, Math.floor(near.length * 0.66))]);
  }
  for (const sr of safeRooms) for (let yy = sr.y; yy < sr.y + sr.h; yy++) for (let xx = sr.x; xx < sr.x + sr.w; xx++) set(xx, yy, T.SAFE);
  const safeRoom = safeRooms[0];
  // Never put furniture (or a chest or mob) right inside a doorway: it used to block the way into safe rooms.
  const inRoom = (r, x, y) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  const nearDoor = (r, x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !inRoom(r, x + dx, y + dy) && at(x + dx, y + dy) !== T.WALL);
  const placed = new Set([key(stairs), ...bosses.map(key), key({ x: start.cx, y: start.cy }), ...gates.map(key)]);
  const place = (r, want, optional = false) => {
    const ok = (x, y) => inRoom(r, x, y) && !nearDoor(r, x, y) && !placed.has(x + ',' + y);
    let best = ok(want.x, want.y) ? want : null;
    if (!best) {
      let bd = 1e9;
      for (let yy = r.y; yy < r.y + r.h; yy++) for (let xx = r.x; xx < r.x + r.w; xx++) {
        const d = Math.abs(xx - want.x) + Math.abs(yy - want.y);
        if (d < bd && ok(xx, yy)) { bd = d; best = { x: xx, y: yy }; }
      }
    }
    if (!best) { if (optional) return null; best = want; }
    placed.add(best.x + ',' + best.y);
    return best;
  };
  const doc = place(safeRoom, { x: safeRoom.cx, y: safeRoom.y + 1 });
  const booths = safeRooms.map((r) => place(r, { x: Math.min(r.cx + 2, r.x + r.w - 1), y: r.y + 1 }));
  const benches = safeRooms.map((r) => place(r, { x: Math.max(r.cx - 2, r.x), y: r.y + 1 }));
  const shops = safeRooms.filter((r) => r.w >= 3 && r.h >= 3).map((r) => place(r, { x: r.x + r.w - 1, y: r.y + r.h - 1 }));
  // A bed in every safe room: sleep in it to restore HP and MP for free.
  const beds = safeRooms.map((r) => place(r, { x: r.x, y: r.y + r.h - 1 }));
  // Quest givers (owner request): the first safe room of each stage has that stage's quest giver,
  // and the second one has their job board. Placed last and with no random rolls, so older floors keep
  // the same layout. Skipped if the room has no free spot left.
  const questGivers = [];
  const stageSeen = new Set();
  for (const r of safeRooms) {
    const board = stageSeen.has(r.stage);
    stageSeen.add(r.stage);
    const p = place(r, { x: r.cx, y: r.y + r.h - 1 }, true);
    if (p) questGivers.push({ x: p.x, y: p.y, stage: r.stage, board });
  }

  const taken = new Set([key(stairs), ...bosses.map(key), key(doc), ...booths.map(key), ...benches.map(key), ...shops.map(key), ...beds.map(key), key({ x: start.cx, y: start.cy }), ...gates.map(key)]);
  const freeSpot = (room) => {
    for (let i = 0; i < 40; i++) {
      const p = { x: rng.int(room.x, room.x + room.w - 1), y: rng.int(room.y, room.y + room.h - 1) };
      if (at(p.x, p.y) === T.FLOOR && !taken.has(key(p)) && !nearDoor(room, p.x, p.y)) { taken.add(key(p)); return p; }
    }
    return null;
  };
  const types = fd.mobs.slice();
  const traitIds = Object.keys(TRAITS);
  // Depth goes from 0 at the start to 1 at the bosses, stage by stage.
  const depthOf = (r) => Math.min(1, (r.stage + Math.min(1, (r.col + 0.5) / SCOLS)) / STAGES);
  for (const r of rooms) r.depth = depthOf(r); // respawned mobs use their room's depth too

  // Gatekeepers stand right in front of each gate.
  const mobs = [];
  for (const g of gates) {
    const d = (g.stage + 1) / STAGES;
    const grp = makeGroup(rng, types, traitIds, d, true);
    mobs.push({ id: g.keeper, x: g.x - 1, y: g.y, depth: d, still: true, gate: g.stage, ...grp });
    taken.add(key({ x: g.x - 1, y: g.y }));
  }

  const fightRooms = rooms.filter((r) => !safeRooms.includes(r) && r !== start);
  const far = Math.max(1, rd(bossRoom));

  // Chests: better boxes in later stages.
  const chests = [];
  let ci = 0;
  for (const r of fightRooms) {
    if (!rng.chance(0.25)) continue; // fewer, better chests (owner: too many leftover boxes)
    const p = freeSpot(r);
    if (!p) continue;
    const depth = depthOf(r);
    let tier = 'box_rusty';
    if (rng.chance(0.04 + depth * 0.18)) tier = 'box_gold';
    else if (rng.chance(0.15 + depth * 0.4)) tier = 'box_silver';
    chests.push({ id: 'c' + ci++, x: p.x, y: p.y, tier });
  }
  if (opts.extraChest) {
    for (const r of stages[0].rooms.filter((x) => !safeRooms.includes(x)).slice(0, 4)) {
      const p = freeSpot(r);
      if (p) chests.push({ id: 'c' + ci++, x: p.x, y: p.y, tier: 'box_rusty' });
    }
  }

  // Mob groups: more traits, bigger groups and more elites in later stages.
  let mi = 0, quietRoom = false;
  // Every fight room has at least two groups, and many get a third (owner: too easy, more mobs).
  // Deeper floors and later stages pack rooms tighter.
  // Except Floor 1 stage 1 (owner: new heroes kept dying at level 1): one group per room, sometimes two,
  // smaller packs and no elites, so a brand new hero can warm up.
  for (const r of fightRooms) {
    const easy = isEasyStart(floor, r);
    const groups = easy ? 1 + (rng.chance(0.4) ? 1 : 0) : 2 + (rng.chance(0.4 + 0.15 * (floor - 1) + depthOf(r) * 0.2) ? 1 : 0);
    for (let gi = 0; gi < groups; gi++) {
      const p = freeSpot(r);
      if (!p) continue;
      const depth = depthOf(r);
      const m = { id: 'm' + mi++, x: p.x, y: p.y, depth, ...makeGroup(rng, types, traitIds, depth, !easy && rng.chance(0.03 + depth * 0.07), easy) };
      // Playtest (1000 sim runs): Floor 1 stages 1 and 2 had ~2 groups per room, 77% of fights were mobs jumping you
      // and half started within 10 seconds of the last. Now one group per room on all of Floor 1 (stages 3-4 too: Floor 1 still took ~70 minutes). The extra groups are still
      // rolled (and skipped) so the rest of the floor, and old saves, keep the same layout and mob ids.
      if (floor === 1 && gi > 0) continue;
      // Playtest round 3, build 2 (shorter floors): Floor 2 gets one group per room in stages 1-2 and at most two in 3-4,
      // and every other fight room in Floor 1 stage 4 is left empty. Rolls are kept, so layouts and ids don't change.
      if (floor === 2 && gi > (r.stage < 2 ? 0 : 1)) continue;
      if (floor === 1 && r.stage === STAGES - 1 && quietRoom) continue;
      mobs.push(m);
    }
    if (floor === 1 && r.stage === STAGES - 1) quietRoom = !quietRoom;
  }

  const decor = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (tiles[i] === T.FLOOR && rng.chance(0.03)) decor[i] = rng.int(1, 3);

  const rule = rng.pick(FLOOR_RULES.filter((x) => fd.rules.includes(x.id)));

  // Surprise rooms and rival crawler spots. They use their own random numbers, rolled after everything
  // else, so floors in older saves keep the same rooms, mobs and chests they always had.
  const xr = makeRng((seed ^ 0x9e3779b9) + floor * 104729);
  const freeX = (room) => {
    for (let i = 0; i < 40; i++) {
      const p = { x: xr.int(room.x, room.x + room.w - 1), y: xr.int(room.y, room.y + room.h - 1) };
      if (at(p.x, p.y) === T.FLOOR && !taken.has(key(p)) && !nearDoor(room, p.x, p.y)) { taken.add(key(p)); return p; }
    }
    return null;
  };
  const usedRooms = new Set([bossRoom, boss2Room]);
  const roomIn = (st, minCol = 0) => xr.shuffle(fightRooms.filter((r) => r.stage === st && r.col >= minCol && !usedRooms.has(r)))[0];
  const surprises = [];
  const kinds = [xr.pick(['gamble', 'merchant']), ...xr.shuffle(['gamble', 'merchant', 'trap', 'champ']).slice(0, 3)];
  for (let st = 0; st < STAGES; st++) {
    const r = roomIn(st, st === 0 ? FIRST_SECTION_COLS : 0);
    if (!r) continue;
    const p = freeX(r);
    if (!p) continue;
    usedRooms.add(r);
    const id = 's' + st, kind = kinds[st], depth = depthOf(r);
    surprises.push({ id, kind, x: p.x, y: p.y, stage: st, depth });
    if (kind === 'champ') {
      const grp = makeGroup(xr, types, traitIds, Math.min(1, depth + 0.15), true);
      for (const m of grp.members) m.champ = true;
      mobs.push({ id: 'p' + st, x: p.x, y: p.y, depth, still: true, champ: true, surprise: id, ...grp });
    }
  }
  // A rival crawler shows up twice a floor: once in Stage 1 or 2, once in Stage 3.
  const rivalSpots = [];
  [[xr.pick([0, 1]), 0], [2, 1]].forEach(([st, n]) => {
    const r = roomIn(st, st === 0 ? FIRST_SECTION_COLS + 1 : 0);
    const p = r && freeX(r);
    if (p) { usedRooms.add(r); rivalSpots.push({ id: 'rv' + n, x: p.x, y: p.y, stage: st, n }); }
  });

  return { floor, mobTypes: types, w: W, h: H, tiles, decor, rooms, stages, gates, start: { x: start.cx, y: start.cy }, stairs, bosses, doc, booths, benches, shops, beds, questGivers, safeRoom, safeRooms, chests, mobs, rule, far, dist, surprises, rivalSpots };
}

// Which stage (0 to 3) a tile is in.
export function stageAt(fl, x) {
  if (!fl.stages) return 0;
  return Math.max(0, Math.min(fl.stages.length - 1, Math.floor((x - 1) / (SW + 2))));
}

// Floor 1, stage 1: the gentle warm-up area. Returns 2 for its first section (the first two
// columns of rooms, where a brand new hero starts), 1 for the rest of stage 1, 0 everywhere else.
export function isEasyStart(floor, room) {
  if (floor !== 1 || !room || room.stage !== 0) return 0;
  return room.col < FIRST_SECTION_COLS ? 2 : 1;
}
export const FIRST_SECTION_COLS = 2;

export function makeGroup(rng, types, traitIds, depth, elite, easy = false) {
  const roll = rng.next();
  // Bigger packs than before (owner: more mobs). Lone mobs get rare near the bosses.
  // The easy start area uses packs of 1 (60%) or 2 (40%) only.
  // The first section (easy 2) is mostly lone mobs with no traits (owner: a blob and a bat together killed new players).
  const size = easy === 2 ? (roll < 0.85 ? 1 : 2) : easy ? (roll < 0.6 ? 1 : 2) : roll < 0.3 - depth * 0.15 ? 1 : roll < 0.72 - depth * 0.12 ? 2 : 3;
  const members = [];
  for (let m = 0; m < size; m++) {
    const tr = rng.next() - depth * 0.25 + (easy ? 0.2 : 0); // fewer traits in the easy start
    const n = easy === 2 ? 0 : elite && m === 0 ? 3 : tr < 0.5 ? 0 : tr < 0.85 ? 1 : 2;
    members.push({ type: rng.pick(types), traits: rng.shuffle(traitIds).slice(0, n), elite: elite && m === 0 });
  }
  return { members, elite };
}

// A small hand-made practice floor for the tutorial.
const TUT = [
  '##########################',
  '#.....#.........#SSSSSS###',
  '#.....#.........#SSSSSS###',
  '#...............SSSSSS..>#',
  '#.....#.........#SSSSSS###',
  '#.....#.........#SSSSSS###',
  '##########################',
];
export function tutorialFloor() {
  const w = TUT[0].length, h = TUT.length;
  const tiles = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = TUT[y][x];
    tiles[y * w + x] = c === '#' ? T.WALL : c === 'S' ? T.SAFE : c === '>' ? T.STAIRS : T.FLOOR;
  }
  const rooms = [
    { x: 1, y: 1, w: 5, h: 5 }, { x: 7, y: 1, w: 9, h: 5 }, { x: 17, y: 1, w: 6, h: 5 }, { x: 23, y: 3, w: 2, h: 1 },
  ];
  const off = { x: -9, y: -9 };
  return {
    w, h, tiles, decor: new Uint8Array(w * h), rooms, start: { x: 2, y: 3 }, stairs: { x: 24, y: 3 }, bosses: [],
    doc: off, booths: [{ x: 19, y: 1 }], benches: [{ x: 17, y: 5 }], shops: [{ x: 22, y: 5 }], beds: [{ x: 22, y: 1 }], questGivers: [], safeRoom: rooms[2], safeRooms: [rooms[2]],
    chests: [{ id: 't0', x: 10, y: 2, tier: 'box_silver' }],
    mobs: [{ id: 't1', x: 13, y: 4, members: [{ type: 'rat', traits: ['cowardly'], elite: false, tutorial: true }], elite: false, still: true, depth: 0 }],
    rule: { id: 'tutorial', name: 'Practice', text: 'Nothing here can really hurt you. Probably.' }, tutorial: true, far: 1,
  };
}

export function key(p) { return p.x + ',' + p.y; }

export function walkable(fl, x, y) {
  if (x < 0 || y < 0 || x >= fl.w || y >= fl.h) return false;
  return fl.tiles[y * fl.w + x] !== T.WALL;
}

export function tileAt(fl, x, y) {
  if (x < 0 || y < 0 || x >= fl.w || y >= fl.h) return T.WALL;
  return fl.tiles[y * fl.w + x];
}

// Rooms are stored on a coarse grid lookup so finding the room you're in stays fast on huge floors.
export function roomAt(fl, x, y) {
  if (!fl.roomGrid) {
    fl.roomGrid = new Map();
    for (const r of fl.rooms) {
      for (let gy = Math.floor(r.y / 16); gy <= Math.floor((r.y + r.h - 1) / 16); gy++)
        for (let gx = Math.floor(r.x / 16); gx <= Math.floor((r.x + r.w - 1) / 16); gx++) {
          const k = gx + ',' + gy;
          if (!fl.roomGrid.has(k)) fl.roomGrid.set(k, []);
          fl.roomGrid.get(k).push(r);
        }
    }
  }
  const list = fl.roomGrid.get(Math.floor(x / 16) + ',' + Math.floor(y / 16)) || [];
  return list.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) || null;
}
