// The hero at 64x64, drawn by hand in code (owner picked this look on 2026-11-29).
// Each pixel holds a letter. Hero letters are recolored per race and class:
//   s skin, S skin shade, 4 skin light, 7 cheek, h hair, 1 hair light, 2 hair dark,
//   b coat, B coat light, 3 coat dark, o pants, 9 pants light, 5 pants dark, x/X/6 boots.
// Any other letter is a palette color from sprites.js (k outline, w white, y gold, R dark red...).
// Views: down (front), up (back), left (side; right is a mirror). Frames: 0 standing, 1 and 2 mid-step.

const N = 64;
function blank() { return Array.from({ length: N }, () => new Array(N).fill('.')); }

function painter(G) {
  const put = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < N && y < N) G[y][x] = c; };
  const rect = (x0, y0, x1, y1, c) => {
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (y1 < y0) [y0, y1] = [y1, y0];
    for (let y = Math.round(y0); y <= Math.round(y1); y++) for (let x = Math.round(x0); x <= Math.round(x1); x++) put(x, y, c);
  };
  const ell = (cx, cy, rx, ry, c, cond = () => true) => {
    for (let y = Math.floor(cy - ry) - 1; y <= Math.ceil(cy + ry) + 1; y++) for (let x = Math.floor(cx - rx) - 1; x <= Math.ceil(cx + rx) + 1; x++) {
      if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1 && cond(x, y)) put(x, y, c);
    }
  };
  const at = (x, y) => (x >= 0 && y >= 0 && x < N && y < N ? G[y][x] : '.');
  return { put, rect, ell, at };
}

// Boots: front/back view (cx = center) or side view facing left.
function boot(p, cx, top, side) {
  if (side) {
    p.ell(cx - 1, top + 2.5, 6, 3, 'x'); p.rect(cx - 7, top + 2, cx + 4, top + 4, 'x'); p.rect(cx - 7, top + 4, cx + 4, top + 4, 'k'); p.put(cx - 2, top + 1, 'X');
  } else {
    p.ell(cx, top + 2.5, 5.5, 3, 'x'); p.rect(cx - 5, top + 2, cx + 5, top + 4, 'x'); p.rect(cx - 5, top + 4, cx + 5, top + 4, 'k'); p.put(cx, top, 'X');
  }
}

function drawFrontBack(p, back, frame, female) {
  // Legs: on a step one foot lifts a little.
  const liftL = frame === 1 ? 2 : 0, liftR = frame === 2 ? 2 : 0;
  p.rect(23, 49, 30, 56 - liftL, 'o'); p.rect(34, 49, 41, 56 - liftR, 'o');
  boot(p, 26, 56 - liftL, false); boot(p, 38, 56 - liftR, false);
  // Coat: a slight trapezoid.
  for (let y = 33; y <= 50; y++) { const w = 10 + ((y - 33) >> 2); p.rect(32 - w, y, 31 + w, y, 'b'); }
  // Long hair falls past the shoulders (behind the arms).
  if (female) { p.rect(14, 14, 19, 39, 'h'); p.rect(44, 14, 49, 39, 'h'); p.rect(15, 40, 18, 41, 'h'); p.rect(45, 40, 48, 41, 'h'); }
  // Arms swing a little with each step.
  const swL = frame === 1 ? -1 : frame === 2 ? 1 : 0, swR = -swL;
  for (let y = 35; y <= 46 + swL; y++) p.rect(14 + (y < 37 ? 1 : 0), y, 19, y, 'b');
  for (let y = 35; y <= 46 + swR; y++) p.rect(44, y, 49 - (y < 37 ? 1 : 0), y, 'b');
  p.ell(17, 48.5 + swL, 3.2, 3, 's'); p.ell(46, 48.5 + swR, 3.2, 3, 's');
  p.rect(28, 30, 35, 34, 'S');
  // Head, ears, hair.
  p.ell(31.5, 19.5, 13.5, 13, 's');
  p.ell(17.6, 21, 2.2, 3, 's'); p.ell(45.4, 21, 2.2, 3, 's');
  p.ell(31.5, 16, 15, 11.5, 'h', (x, y) => y <= 14);
  if (back) {
    // The back of the head is all hair down to the neck.
    p.ell(31.5, 18, 14.5, 13.5, 'h', (x, y) => y <= 30);
    p.ell(17.6, 21, 2.2, 3, 's'); p.ell(45.4, 21, 2.2, 3, 's');
  } else {
    for (let x = 17; x <= 46; x++) { const bang = [2, 3, 1, 2, 4, 2, 1, 3, 2][(x - 17) % 9]; for (let y = 13; y < 13 + bang; y++) p.put(x, y, 'h'); }
  }
  for (let y = 14; y <= 21; y++) { p.put(17, y, 'h'); p.put(18, y, 'h'); p.put(45, y, 'h'); p.put(46, y, 'h'); }
  p.rect(17, 14, 19, 19, 'h'); p.rect(44, 14, 46, 19, 'h');
  if (female && !back) { p.rect(16, 14, 19, 28, 'h'); p.rect(44, 14, 47, 28, 'h'); }
  if (female && back) p.ell(31.5, 30, 12, 6, 'h', (x, y) => y >= 28);
}

function frontDetails(p, back) {
  if (back) {
    p.rect(27, 33, 36, 34, 'w');
    for (let y = 37; y <= 46; y++) p.put(31, y, '3');
    p.rect(20, 47, 43, 48, 'X');
    return;
  }
  for (const ex of [25, 36]) {
    p.rect(ex, 19, ex + 3, 23, 'w'); p.rect(ex + 1, 19, ex + 3, 23, 'k'); p.put(ex + 1, 20, 'w');
    p.rect(ex - 1, 17, ex + 3, 17, '2');
  }
  p.put(31, 24, 'S'); p.put(32, 24, 'S'); p.put(32, 23, 'S');
  p.rect(29, 27, 34, 27, 'R'); p.put(28, 26, 'R'); p.put(35, 26, 'R');
  p.rect(24, 25, 26, 25, '7'); p.rect(37, 25, 39, 25, '7');
  [[27, 36], [28, 35], [29, 34], [30, 33]].forEach(([a, b], i) => {
    p.put(a, 33 + i, 'w'); p.put(a + 1, 33 + i, 'w'); p.put(b, 33 + i, 'w'); p.put(b - 1, 33 + i, 'w');
    for (let x = a + 2; x < b - 1; x++) p.put(x, 33 + i, 'S');
  });
  p.put(31, 37, 'w'); p.put(32, 37, 'w');
  for (let y = 38; y <= 48; y++) { p.put(31, y, '3'); p.put(32, y, '3'); }
  p.put(33, 40, 'y'); p.put(33, 44, 'y');
  p.rect(20, 47, 43, 48, 'X'); p.rect(30, 47, 33, 48, 'y'); p.put(31, 47, 'Y');
  p.rect(22, 41, 26, 41, '3');
}

function drawSide(p, frame, female) {
  // Legs scissor on a step: the near leg goes forward on frame 1, back on frame 2.
  const k = frame === 1 ? 1 : frame === 2 ? -1 : 0;
  const legs = [[28, -k], [26, k]]; // far leg first, near leg on top
  legs.forEach(([x0, s], i) => {
    for (let y = 49; y <= 56; y++) { const off = Math.round((y - 49) * -s); p.rect(x0 + off, y, x0 + 6 + off, y, 'o'); if (i === 1) p.put(x0 + 7 + off, y, '5'); }
    boot(p, x0 + 4 + Math.round(7 * -s), 56, true);
  });
  p.rect(23, 33, 40, 50, 'b');
  if (female) { p.rect(34, 14, 44, 40, 'h'); p.rect(36, 41, 42, 42, 'h'); }
  p.rect(28, 30, 34, 34, 'S');
  p.ell(31, 19.5, 12.5, 13, 's');
  p.ell(18.9, 22.5, 1.3, 1.7, 's'); // nose
  p.ell(33, 16, 14, 11.5, 'h', (x, y) => y <= 14 || x >= 35);
  p.ell(35, 19, 11, 12.5, 'h', (x, y) => x >= 34 && y <= 29);
  for (let x = 20; x <= 34; x++) { const bang = [2, 3, 1, 2, 4, 2, 1][(x - 20) % 7]; for (let y = 13; y < 13 + bang; y++) p.put(x, y, 'h'); }
  p.ell(35.5, 21.5, 2.4, 3.2, 's');
}

function sideDetails(p, frame) {
  p.rect(21, 19, 23, 23, 'k'); p.rect(24, 19, 24, 23, 'w'); p.put(22, 20, 'w');
  p.rect(20, 17, 25, 17, '2');
  p.rect(20, 27, 24, 27, 'R'); p.put(25, 26, 'R');
  p.rect(25, 25, 27, 25, '7');
  p.put(35, 21, 'S'); p.put(35, 22, 'S');
  p.rect(23, 33, 26, 35, 'w'); p.rect(24, 36, 25, 36, 'w');
  p.rect(23, 47, 40, 48, 'X'); p.rect(23, 47, 25, 48, 'y');
  // Near arm swings opposite to the near leg.
  const sw = frame === 1 ? 0.3 : frame === 2 ? -0.3 : 0;
  for (let y = 35; y <= 46; y++) { const o = Math.round((y - 35) * sw); p.rect(28 + o, y, 34 + o, y, 'b'); p.put(28 + o, y, 'B'); p.put(34 + o, y, '3'); p.put(27 + o, y, 'k'); p.put(35 + o, y, 'k'); }
  p.rect(28, 34, 34, 34, 'k');
  const ho = Math.round(11 * sw);
  p.ell(31 + ho, 48.5, 3.2, 3, 's');
}

// ----- Race features, drawn at 64x64. Each gets the view so side views can show one side only.
function horn(p, x, dir, c, h = 9, curl = 3) {
  // A horn growing up from the head at x, curving outward (dir -1 left, +1 right).
  for (let i = 0; i < h; i++) {
    const w = Math.max(1, Math.round(3 - i * 0.28));
    const cx = x + dir * Math.round((i / h) ** 2 * curl);
    p.rect(cx - (w >> 1), 9 - i, cx + (w >> 1) + (w > 1 ? 0 : 0), 9 - i, c);
  }
}
function earUp(p, x, c, inner, h = 9) {
  for (let i = 0; i < h; i++) { const w = Math.max(1, Math.round(4.5 - i * 0.45)); p.rect(x - w, 11 - i, x + w, 11 - i, c); if (inner && i < h - 3 && w > 1) p.rect(x - w + 2, 11 - i, x + w - 2, 11 - i, inner); }
}
function pointyEars(p, v, c) {
  SIDES[v].forEach(([x, d]) => { const ex = v === 'left' ? 36 : d < 0 ? 16 : 47; for (let i = 0; i < 6; i++) p.rect(ex + d * i, 19 - (i >> 1), ex + d * i, 23 - i, c); });
}
const SIDES = { down: [[22, -1], [41, 1]], up: [[22, -1], [41, 1]], left: [[37, 1]] };
export const FEAT64 = {
  minotaur: (p, v) => SIDES[v].forEach(([x, d]) => { horn(p, x + d * 4, d, 'e', 10, 6); }),
  satyr: (p, v) => SIDES[v].forEach(([x, d]) => horn(p, x, d, 'e', 7, 3)),
  imp: (p, v) => SIDES[v].forEach(([x, d]) => horn(p, x, d, 'r', 7, 2)),
  gargoyle: (p, v) => SIDES[v].forEach(([x, d]) => horn(p, x + d * 3, d, 'o', 8, 4)),
  kobold: (p, v) => SIDES[v].forEach(([x, d]) => horn(p, x, d, 'R', 5, 2)),
  catfolk: (p, v) => SIDES[v].forEach(([x]) => earUp(p, x, 'h', 'n', 9)),
  foxkin: (p, v) => SIDES[v].forEach(([x]) => earUp(p, x, 'U', 'w', 11)),
  bear: (p, v) => SIDES[v].forEach(([x]) => { p.ell(x, 7, 4.5, 4, 'u'); p.ell(x, 7.5, 2, 2, 'U'); }),
  ratfolk: (p, v) => SIDES[v].forEach(([x, d]) => { p.ell(x + d * 3, 7, 5, 5, 'o'); p.ell(x + d * 3, 7.5, 3, 3, 'n'); }),
  merfolk: (p, v) => SIDES[v].forEach(([x, d]) => {
    const ex = v === 'left' ? 38 : d < 0 ? 15 : 48;
    for (let i = 0; i < 4; i++) p.rect(ex + d * i, 17 + i, ex + d * i + d * 2, 24 - i, i % 2 ? 'B' : 'c');
  }),
  hobgoblin: (p, v) => pointyEars(p, v, 'S'),
  elf: (p, v) => pointyEars(p, v, 's'),
  goblin: (p, v) => pointyEars(p, v, 's'),
  fairy: (p, v) => pointyEars(p, v, 's'),
  pixie: (p, v) => pointyEars(p, v, 's'),
  orc: (p, v) => { if (v === 'down') { p.put(29, 27, 'w'); p.put(29, 26, 'w'); p.put(34, 27, 'w'); p.put(34, 26, 'w'); } if (v === 'left') { p.put(21, 26, 'w'); p.put(21, 27, 'w'); } },
  harpy: (p, v) => (v === 'left' ? [[41, 1]] : [[12, -1], [51, 1]]).forEach(([x, d]) => {
    for (let i = 0; i < 7; i++) p.rect(x + d * i, 34 + i, x + d * i + d, 46 - (i >> 1), i % 3 === 2 ? 'U' : 'u');
  }),
  mushroom: (p, v) => {
    p.ell(31.5, 11, 19, 9, 'r', (x, y) => y <= 15);
    for (const [x, y, r] of [[24, 7, 2], [36, 6, 2.5], [44, 11, 1.6], [18, 12, 1.6], [30, 12, 1.4]]) if (v !== 'left' || x > 20) p.ell(x, y, r, r, 'w');
  },
  dryad: (p, v) => { p.ell(28, 4, 3, 2, 'g'); p.ell(35, 3, 3, 2, 't'); p.rect(31, 3, 32, 7, 'G'); },
  golem: (p, v) => {
    if (v === 'down') { p.rect(26, 20, 28, 21, 'y'); p.rect(37, 20, 39, 21, 'y'); }
    if (v === 'left') p.rect(21, 20, 23, 21, 'y');
    p.put(32, 11, 'u'); p.put(31, 12, 'u'); p.put(32, 13, 'u'); p.put(33, 14, 'u');
  },
  banshee: (p, v) => { if (v === 'down') { p.rect(26, 24, 26, 28, 'c'); p.rect(38, 24, 38, 28, 'c'); } if (v === 'left') p.rect(23, 24, 23, 28, 'c'); },
  crow: (p, v) => { if (v === 'down') { p.ell(31.5, 25.5, 3, 2.5, 'y'); p.put(31, 27, 'Y'); p.put(32, 27, 'Y'); } if (v === 'left') { p.ell(17, 24, 3, 2, 'y'); p.put(15, 24, 'Y'); } },
  owl: (p, v) => FEAT64.crow(p, v),
  dhampir: (p, v) => { if (v === 'down') { p.put(30, 28, 'w'); p.put(33, 28, 'w'); } if (v === 'left') p.put(21, 28, 'w'); },
};

// Older races without a 64 drawing: their 16x16 feature pixels are scaled onto the 64 head.
function legacyFeat(p, px) {
  for (const [x, y, ch] of px) {
    const X = Math.round(31.5 + (x + 0.5 - 8) * 3), Y = Math.round(4.5 + (y - 1) * 4.75);
    p.rect(X - 2, Y - 2, X + 1, Y + 2, ch);
  }
}

const LIGHTER = { s: '4', b: 'B', h: '1', o: '9', x: 'X' };
const DARKER = { s: 'S', b: '3', h: '2', o: '5', x: '6' };
const cacheG = new Map();
// Returns the 64x64 letter grid for this pose. race may be null (plain person).
export function heroGrid(view, frame, female, race) {
  const id = view + frame + (female ? 'f' : 'm') + (race ? race.id : '');
  if (cacheG.has(id)) return cacheG.get(id);
  const G = blank(), p = painter(G);
  if (view === 'left') drawSide(p, frame, female); else drawFrontBack(p, view === 'up', frame, female);
  // Features that sit behind the outline pass are painted on the shape itself.
  const f64 = race && FEAT64[race.id];
  if (f64) f64(p, view);
  else if (race && race.feat) { const px = race.feat[view] || race.feat.all; if (px) legacyFeat(p, px); }
  const REG = G.map((r) => r.slice());
  if (view === 'left') sideDetails(p, frame); else frontDetails(p, view === 'up');
  // Outline: every empty pixel touching the shape.
  const filled = G.map((r) => r.map((c) => c !== '.'));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (filled[y][x]) continue;
    if ((x > 0 && filled[y][x - 1]) || (x < N - 1 && filled[y][x + 1]) || (y > 0 && filled[y - 1][x]) || (y < N - 1 && filled[y + 1][x])) G[y][x] = 'k';
  }
  // Seams between parts.
  const n4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const touches = (x, y, c) => n4.some(([dx, dy]) => { const a = x + dx, b = y + dy; return a >= 0 && b >= 0 && a < N && b < N && REG[b][a] === c; });
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (REG[y][x] === 'h' && G[y][x] === 'h' && touches(x, y, 's')) G[y][x] = '2';
    else if (REG[y][x] === 's' && G[y][x] === 's' && touches(x, y, 'h')) G[y][x] = 'S';
    else if (REG[y][x] !== 'h' && REG[y][x] !== 's' && REG[y][x] !== '.' && G[y][x] === REG[y][x] && touches(x, y, 'h') && REG[y][x] !== 'b') G[y][x] = 'k';
  }
  if (view !== 'left') {
    for (let y = 35; y <= 46; y++) { G[y][20] = 'k'; G[y][43] = 'k'; }
    for (let y = 49; y <= 56; y++) for (let x = 31; x <= 33; x++) if (REG[y][x] === 'o' || REG[y][x] === '.') G[y][x] = G[y][x] === '.' ? '.' : 'k';
  }
  // Light from the top left, by part.
  const same = (x, y, c) => x >= 0 && y >= 0 && x < N && y < N && REG[y][x] === c;
  const out = G.map((r) => r.slice());
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const c = G[y][x];
    if (!LIGHTER[c]) continue;
    let up = 0, dn = 0;
    for (let d = 1; d <= 3; d++) { if (same(x, y - d, c)) up++; if (same(x, y + d, c)) dn++; }
    const lf = same(x - 1, y, c), rt = same(x + 1, y, c) && same(x + 2, y, c);
    if (up === 0 || (!lf && up < 3)) out[y][x] = LIGHTER[c];
    else if (dn === 0 || !rt) out[y][x] = DARKER[c];
    else if (dn === 1 && (x + y) % 2 && c !== 's') out[y][x] = DARKER[c];
  }
  // Hair strands and a shine.
  if (view !== 'left') {
    for (let x = 22; x < 42; x += 4) for (let y = 6; y <= 10; y++) { const xx = x + ((y - 6) / 3 | 0); if (out[y][xx] === 'h' || out[y][xx] === '1') out[y][xx] = '2'; }
    if (view === 'down') for (let x = 24; x < 32; x++) { const y = 7 + (Math.abs(x - 27) / 3 | 0); if (out[y][x] === 'h') out[y][x] = '1'; }
  } else {
    for (let x = 30; x < 46; x += 4) for (let y = 7; y <= 12; y++) { const xx = x + ((y - 7) / 3 | 0); if (out[y][xx] === 'h' || out[y][xx] === '1') out[y][xx] = '2'; }
  }
  cacheG.set(id, out);
  return out;
}
