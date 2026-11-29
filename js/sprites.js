// Pixel art: a 24 color palette and 16x16 sprite maps, rebuilt at 32x32 for the screen (see paint()).
export const PAL = {
  k: '#1a1426', o: '#5a5373', O: '#8b84a3', w: '#fff6e0', e: '#e8dcc0',
  s: '#f2b48a', S: '#c47a5a', h: '#5b3a29', b: '#3a6ea5', B: '#6aa0d8',
  g: '#6bbf59', G: '#2f7a3c', t: '#b8e05a', r: '#c8334a', R: '#7a1c2e',
  y: '#f5c542', Y: '#b8862b', p: '#8a4fc9', P: '#c49af0', n: '#ff5fa2', c: '#4fd8e8',
  u: '#8a4b2a', U: '#b8693a',
};

const MAPS = {
  trashcan: ['................', '.....kkkkkk.....', '...kkOOOOOOkk...', '..kOOOOOOOOOOk..', '..kkkkkkkkkkkk..', '...kowkoowkok...', '...kokkookkok...', '...koooooooook..', '...korrrrrrok...', '...kowowowook...', '...koOoOoOook...', '...koOoOoOook...', '...koOoOoOook...', '...koooooooook..', '....kkkkkkkkk...', '................'],
  mannequin: ['................', '......kkkk......', '.....keeeek.....', '.....kekkek.....', '.....keeeek.....', '......kkkk......', '....kkeeeekk....', '...keekeekeek...', '...kek.ee.kek...', '...kek.ee.kek...', '....k.keek.k....', '......keek......', '.....kekkek.....', '.....kek.kek....', '.....kk...kk....', '................'],
  bat: ['................', '................', '................', '.k....k..k....k.', '.kk..kpkkpk..kk.', '.kpk.kppppk.kpk.', '.kppkpwppwpkppk.', '.kpppppppppppppk', '.kpPpppkkpppPpk.', '..kpPpprrppPpk..', '..kkpPpppppPkk..', '....kkppppkk....', '......kppk......', '.......kk.......', '................', '................'],
  roach: ['................', '..k..........k..', '...k........k...', '....k.kkkk.k....', '.....kuuuuk.....', '....kuUUUUuk....', '...kuUkUUkUuk...', '.k.kuUUUUUUuk.k.', '..kkuuuuuuuukk..', '.k.kuUuuuuUuk.k.', '..kkuuUuuUuukk..', '.k.kuuuuuuuuk.k.', '....kuuuuuuk....', '.....kkkkkk.....', '................', '................'],
  hero: ['................', '.....kkkkkk.....', '....khhhhhhk....', '...khhhhhhhhk...', '...khsssssshk...', '...kssksskssk...', '...kssssssssk...', '....ksSSSSsk....', '...kkbbbbbbkk...', '..kbbBbbbbBbbk..', '..ksbBbbbbBbsk..', '..kskbbbbbbksk..', '...kkbbbbbbkk...', '....kookkook....', '....kkk..kkk....', '................'],
  slime: ['................', '................', '......kkkk......', '....kkggggkk....', '...kggtggggGk...', '..kgtggggggGGk..', '..kggkwggkwgGk..', '..kggkkggkkgGk..', '.kgggggggggggGk.', '.kggggrrrrgggGk.', '.kGgggggggggGGk.', '.kGGGgggggGGGGk.', '..kkkkkkkkkkkk..', '................', '................', '................'],
  rat: ['................', '..kk........kk..', '.knnk......knnk.', '.knokkkkkkkkonk.', '..kooooooooook..', '..koOooooooOok..', '.kookrkookrkook.', '.kooookkkkooook.', '.kOoookwwkoooOk.', '..kOooooooooOk..', '..kooooooooook..', '...kooooooook...', '..kOkkkkkkkkOk..', '..kk........kk..', '................', '................'],
  gremlin: ['................', '..k..........k..', '..kk........kk..', '..kgk.kkkk.kgk..', '...kgkggggkgk...', '....kggggggk....', '...kgwkggkwgk...', '...kgkkggkkgk...', '...kggggggggk...', '....kgrrrrgk....', '...kkkggggkkk...', '..kyykYYYYkyyk..', '..kgkYyyyYkgk...', '....kYYYYk......', '....kgk.kgk.....', '....kk...kk.....'],
  pigeon: ['................', '.....kkkk.......', '....kOOOOk......', '...kOOkwOOk.....', '...kOOOOOOkyy...', '....kOOOOOkk....', '...kooooooOk....', '..kooOOooooOk...', '..koOOOOoooook..', '..kooOOOooooook.', '...kooooooooook.', '....kkkooookkk..', '......kyk.kyk...', '......kk..kk....', '................', '................'],
  king: ['..ky.ky.ky.ky...', '..kyykyykyykyk..', '..kyyyyyyyyyyk..', '..kkkkkkkkkkkk..', '.kOOOOOOOOOOOOk.', '.kOkkkOOOOkkkOk.', '.kOkrkOOOOkrkOk.', '.kOkkkOOOOkkkOk.', '.kOOOOOOOOOOOOk.', '.kOOkkkkkkkkOOk.', '.kOOkwkwkwkkOOk.', '.kOOkkkkkkkkOOk.', '.kooooooooooook.', '.kokk.kokk.kkok.', '.kok..kok...kok.', '.kkk..kkk...kkk.'],
  hoarder: ['................', '......kkkk......', '.....kOOOOk.....', '....kOkOOkOk....', '....kOyOOyOk....', '.....kOOOOk.kk..', '...kkkuuuukkyyk.', '..kuuuUuuuUkyYk.', '..kuUuuuuuukkyk.', '..kuuuuuuuuk.k..', '...kuuuUuuuk....', '...kuuuuuuuk....', '....kuuuuuk.....', '....kOk.kOk.....', '....kkk.kkk.....', '................'],
  scroll: ['................', '..kkkkkkkkkkkk..', '.kUeeeeeeeeeeUk.', '.kkeeeeeeeeeekk.', '..keoooooooeek..', '..keeeeeeeeeek..', '..keoooooeeeek..', '..keeeeeeeeeek..', '..keooooooooek..', '..keeeeeeeeeek..', '..keeeeeeerrek..', '.kkeeeeeeerrekk.', '.kUeeeeeeeeeeUk.', '..kkkkkkkkkkkk..', '................', '................'],
  bookie: ['................', '....k......k....', '.....k....k.....', '......k..k......', '..kkkkkkkkkkkk..', '.kooooooooooook.', '.kokkkkkkkkkkok.', '.kokcccccccckok.', '.kokckcccckckok.', '.kokcccccccckok.', '.kokcnnnnnnckok.', '.kokcckkkkcckok.', '.kokkkkkkkkkkok.', '.koooooooooOook.', '.kkkkkkkkkkkkkk.', '..kk........kk..'],
  potion: ['................', '......kkkk......', '......kYYk......', '......kkkk......', '.......kk.......', '......kOOk......', '.....kOOOOk.....', '....krrrrrrk....', '...krwrrrrrrk...', '...krwrrrrrrk...', '...krrrrrrrRk...', '...krrrrrrRRk...', '....krrrrRRk....', '.....kkkkkk.....', '................', '................'],
  box: ['................', '................', '................', '..kkkkkkkkkkkk..', '.kAAAAAAAAAAAAk.', '.kaaaaaaaaaaaak.', '.kaaaaaaaaaaaak.', '.kkkkkkLLkkkkkk.', '.kaaaaLkkLaaaak.', '.kaaaaaLLaaaaak.', '.kaaaaaaaaaaaak.', '.kaaaaaaaaaaaak.', '.kaaaaaaaaaaaak.', '.kkkkkkkkkkkkkk.', '................', '................'],
  sword: ['................', '.............kk.', '............kwk.', '...........kwOk.', '..........kwOk..', '.........kwOk...', '........kwOk....', '.......kwOk.....', '..kk..kwOk......', '..kYkkwOk.......', '...kYYOk........', '....kYYk........', '...kYkkYk.......', '..kYk..kk.......', '..kk............', '................'],
  vest: ['................', '...kkk....kkk...', '..kbbbk..kbbbk..', '.kbbbbbkkbbbbbk.', '.kbBbbbbbbbbBbk.', '.kbBbbbbbbbbBbk.', '..kkbbbbbbbbkk..', '...kbyybbyybk...', '...kbbbbbbbbk...', '...kbbbbbbbbk...', '...kbyybbyybk...', '...kbbbbbbbbk...', '...kkkkkkkkkk...', '................', '................', '................'],
  hat: ['................', '................', '................', '.....kkkkkk.....', '....kbbbbbbk....', '...kbBbbbbbbk...', '...kbBbbbbbbk...', '...kyyyyyyyyk...', '..kkkkkkkkkkkk..', '.kbbbbbbbbbbbbk.', '..kkkkkkkkkkkk..', '................', '................', '................', '................', '................'],
  shirt: ['................', '...kkkk..kkkk...', '..kbbbbkkbbbbk..', '.kbbbbbbbbbbbbk.', 'kbbBbbbbbbbbBbbk', 'kbbkbbbbbbbbkbbk', '.kk.kbbbbbbk.kk.', '....kbbybbbk....', '....kbbbbbbk....', '....kbbbbbbk....', '....kbbbbbbk....', '....kkkkkkkk....', '................', '................', '................', '................'],
  bracer: ['................', '................', '................', '....kkkkkkkk....', '...kbbbbbbbbk...', '...kByyBByybk...', '...kbbbbbbbbk...', '...kByyBByybk...', '...kbbbbbbbbk...', '....kkkkkkkk....', '................', '................', '................', '................', '................', '................'],
  boot: ['................', '................', '.....kkkk.......', '.....kbbk.......', '.....kbBk.......', '.....kbBk.......', '.....kbbk.......', '.....kbbk.......', '.....kbbkkkk....', '.....kbbbbbbk...', '.....kbbbbbbbk..', '.....kyyyyyyyk..', '.....kkkkkkkkk..', '................', '................', '................'],
  shop: ['................', '..kkkkkkkkkkkk..', '.knnnnnnnnnnnnk.', '.knwnwnwnwnwnnk.', '.kkkkkkkkkkkkkk.', '.koooooooooooOk.', '.kocckcckcckoOk.', '.kocckcckcckoOk.', '.koooooooooooOk.', '.koyykggkrrkoOk.', '.koooooooooooOk.', '.kokkkkkkkkkkok.', '.kowwwwwwwwwwok.', '.kokkkkkkkkkkok.', '.kkkkkkkkkkkkkk.', '..kk........kk..'],
  amulet: ['................', '....kk....kk....', '.....k....k.....', '......k..k......', '.......kk.......', '.......kk.......', '......kyyk......', '.....kybByk.....', '.....kbBbbk.....', '.....kbbbbk.....', '......kbbk......', '.......kk.......', '................', '................', '................', '................'],
  ring: ['................', '................', '................', '......kkkk......', '.....kbBBbk.....', '......kbbk......', '....kkkkkkkk....', '...kyyyyyyyyk...', '..kyk......kyk..', '..kyk......kyk..', '..kyk......kyk..', '...kyyyyyyyyk...', '....kkkkkkkk....', '................', '................', '................'],
  pants: ['................', '................', '...kkkkkkkkkk...', '...kbbbbbbbbk...', '...kyyyyyyyyk...', '...kbbbbbbbbk...', '...kbBbkkbBbk...', '...kbBbkkbBbk...', '...kbBbkkbBbk...', '...kbbbkkbbbk...', '...kbbbkkbbbk...', '...kbbbkkbbbk...', '..kkkkkk.kkkkk..', '................', '................', '................'],
  cape: ['................', '.....kkkkkk.....', '....kyyyyyyk....', '...kbbbbbbbbk...', '...kbBbbbbbbk...', '..kbbBbbbbbbbk..', '..kbbBbbbbbbbk..', '..kbbbbbbbbbbk..', '.kbbbbbbbbbbbbk.', '.kbbbbbbbbbbbbk.', '.kbbbbbbbbbbbbk.', 'kbbbbbbbbbbbbbbk', 'kkkkkkkkkkkkkkkk', '................', '................', '................'],
  stairs: ['kkkkkkkkkkkkkkkk', 'kOOOOOOOOOOOOOOk', 'kkkkkkkkkkkkkkkk', 'kooooooooooooook', 'kkkkkkkkkkkkkkkk', 'k.oooooooooooo.k', 'kkkkkkkkkkkkkkkk', 'k..oooooooooo..k', 'kkkkkkkkkkkkkkkk', 'k...oooooooo...k', 'kkkkkkkkkkkkkkkk', 'k....oooooo....k', 'kkkkkkkkkkkkkkkk', 'k.....kkkk.....k', 'k..............k', 'kkkkkkkkkkkkkkkk'],
  nugget: ['................', '................', '................', '....kkkk........', '...kYyyyk.......', '..kYyyyyyk..kkk.', '..kYywkwyk.kYyyk', '..kkYyyykkkYwkwk', '.kkkkkkkkYyyyyyk', 'kYyyyk..kkYyyykk', 'kYwkwyk...kkkk..', 'kYyyyyyk........', '.kYyyyyk........', '..kkkkk.........', '................', '................'],
  fizz: ['..........k.....', '.........kwk....', '.........kwk....', '...kkkkkkkwkk...', '..kwwwwwwwwwwk..', '..kkkkkkkkkkkk..', '...krrrrrrrrk...', '...krwkrrkwrk...', '...krkkrrkkrk...', '...krrrrrrrrk...', '...krwwwwwwrk...', '....krrrrrrk....', '....krrrrrrk....', '....kRRRRRRk....', '.....kkkkkk.....', '................'],
  meatball: ['................', '................', '.....kkkkkk.....', '...kkuuUuuukk...', '..kuUuuuuuUuuk..', '..kurrrruuuuuk..', '.kuuwkuuuuwkuuk.', '.kuukkuuuukkuuk.', '.kuuuuuUuuuuuuk.', '.kuUuurrrruuUuk.', '.kuuurrkkrruuuk.', '..kuuuuuuuuuuk..', '..kkuuUuuuuukk..', '....kkkkkkkk....', '................', '................'],
  busboy: ['................', '.....kkkkkk.....', '....kggggggk....', '....kgrkgrkk....', '....kggggggk....', '....kgkkkkgk....', '.....kggggk.....', '...kkwwwwwwkk...', '..kgkwwwwwwkgk..', 'kkkkkkwwwwkkkkkk', 'kOOOOkwwwwkOOOOk', '.kkkkkwwwwkkkkk.', '....kwwwwwwk....', '....kokkkkok....', '....kok..kok....', '....kkk..kkk....'],
  pizza: ['.kkkkkkkkkkkkkk.', '.kUUUUUUUUUUUUk.', '.kuuuuuuuuuuuuk.', '..kyyyrryyyyyk..', '..kywkyyyywkyk..', '...kyyyrryyyk...', '...kyyrrrryyk...', '....kyyrryyk....', '....kyyyyyyk....', '.....kyyyyk.....', '.....kyrryk.....', '......kyyk......', '......kyyk......', '.......kk.......', '................', '................'],
  frycook: ['.....kkkkkk.....', '....kwwwwwwk....', '...kwwwwwwwwk...', '...kwwwwwwwwk...', '....kkkkkkkk....', '....ksssssskk...', '....kkskssksk...', '....ksssssssk...', '....ksRRRRssk.k.', '...kkksssskkkkOk', '..kwwwwwwwwwwkOk', '..kwwwwrrwwwwkkk', '..kwwwwwwwwwwk..', '..kwwwwwwwwwwk..', '...kkkk..kkkk...', '................'],
  buffet: ['................', '......kkkk......', '....kktttttkk...', '...kttttttttk...', '..kttwkttwkttk..', '..kttkkttkkttk..', '.ktttttttttttk..', '.kttrrrrrrrttk..', 'ktttrwwwwrrtttk.', 'kttttrrrrrttttk.', 'ktyttttttttgytk.', 'kttyttgtttttttk.', 'kGtttttttttyttk.', 'kGGttttttttttGk.', '.kkkkkkkkkkkkkk.', '................'],
  cone: ['................', '.......kk.......', '......kUUk......', '......kUUk......', '.....kwwwwk.....', '.....kUUUUk.....', '....kUkUUkUk....', '....kUrkkrUk....', '...kwwwwwwwwk...', '...kUUUUUUUUk...', '..kUUUkkkkUUUk..', '..kwwwwwwwwwwk..', '.kUUUUUUUUUUUUk.', 'kkkkkkkkkkkkkkkk', 'kooooooooooooook', 'kkkkkkkkkkkkkkkk'],
  alarm: ['................', '.n..........n...', '..n...kk...n....', '.....krrk.......', '....krrrrk......', '...kkkkkkkkk....', '..krrrrrrrrrk.n.', '.krwrrrrrrrwrk..', '.kOkkrrrrrkkOk..', '.kokwkrrrkwkok..', '.kOkkrkkkrkkOk..', '.krrrrnnnrrrrk..', '.kkkkkkkkkkkkk..', '..kok.....kok...', '..kkk.....kkk...', '................'],
  tire: ['................', '.....kkkkkk.....', '...kkokkokokk...', '..kokkkkkkkkok..', '.kokkkOOOOkkkok.', '.kkkkOooooOkkkk.', 'kokkOorkkroOkkok', 'kkkkOokwwkoOkkkk', 'kokkOokkkkoOkkok', 'kkkkOooooooOkkkk', '.kokkOOOOOOkkok.', '.kkkkkkkkkkkkkk.', '..kokkkkkkkkok..', '...kkokkokokk...', '.....kkkkkk.....', '................'],
  meter: ['................', '....kkkkkkkk....', '...kOOOOOOOOk...', '...kOkkkkkkOk...', '...kOkcwwckOk...', '...kOkrkkrkOk...', '...kOkkkkkkOk...', '...kOOyyOOOOk...', '...kOOkkOOOOk...', '...kOkwwwwkOk...', '....kkkkkkkk....', '......kook......', '......kOok......', '......kook......', '....kkkkkkkk....', '....kOOOOOOk....'],
  valet: ['................', '.....kkkkkk.....', '....kRRRRRRk....', '...kkkkkkkkkk...', '....kggggggk....', '....kgrkgrkk....', '....kggggggk....', '....kgkwwkgk....', '...kkRRRRRRkk...', '..kgkRyRRyRkgk..', '..kgkRRRRRRkyyk.', '..kkkRyRRyRkyk..', '....kRRRRRRk....', '....kokkkkok....', '....kok..kok....', '....kkk..kkk....'],
  towtruck: ['................', '.........k......', '........kOk.....', '.......kOk......', '..kkkkkOk.......', '.kyyyykk........', '.kyccyk.kkkk....', '.kycwyk.kOk.....', 'kkyyyykkkkkkkkk.', 'kyyyyyyyyyyyyyk.', 'kyrryyyyyyyyyykk', 'kyyyyyyyyyyyyyyk', 'kkkkkkkkkkkkkkkk', '.kokk.....kokk..', '.kOok.....kOok..', '..kk.......kk...'],
  metermaid: ['....kkkkkkkk....', '...kbbbbbbbbk...', '..kkkkkkkkkkkk..', '....ksssssk.....', '....kckksckk....', '....ksssssk.....', '....ksSRRSk.....', '...kkkssskkk....', '..kbbbbbbbbbk...', '.kbbbyybbbbbbk..', '.ksbbbbbbbbwwwk.', '.ksbbbbbbbbwrwk.', '..kbbbbbbbbwwwk.', '...kbbbkbbbbk...', '...kokk.kkok....', '...kkk...kkk....'],
  board: ['................', '.kkkkkkkkkkkkkk.', '.kuuuuuuuuuuuuk.', '.kuwwwkuUeeeUuk.', '.kuwoowuUeoeUuk.', '.kuwwwwuUeeeUuk.', '.kuwoowuuuuuuuk.', '.kuwwwwuyyyyyuk.', '.kuuuuuuyokoyuk.', '.kueeeeuyyyyyuk.', '.kueooeuuuuuuuk.', '.kueeeeuuuuuuuk.', '.kkkkkkkkkkkkkk.', '...ko......ok...', '...ko......ok...', '...kk......kk...'],
  bed: ['................', '.kkkkkkkkkkkkkk.', '.kUUUUUUUUUUUUk.', '.kuwwwwwwwwwwuk.', '.kuwwwwwwwwwwuk.', '.kueeeeeeeeeeuk.', '.kuBBBBBBBBBBuk.', '.kubbbbbbbbbbuk.', '.kubbbbbbbbbbuk.', '.kubbBbbbbBbbuk.', '.kubbbbbbbbbbuk.', '.kubbbbbbbbbbuk.', '.kuBBBBBBBBBBuk.', '.kUUUUUUUUUUUUk.', '.kkkkkkkkkkkkkk.', '.kk..........kk.'],
  bench: ['................', '................', '....kkk.........', '...kOOOk...kk...', '...kOoOk..kyk...', '..kkkOkkkkkYkk..', '.kUUUUUUUUUUUUk.', '.kuuuuuuuuuuuuk.', '.kkkkkkkkkkkkkk.', '..kuk......kuk..', '..kuk......kuk..', '..kukkkkkkkkuk..', '..kuuuuuuuuuuk..', '..kukkkkkkkkuk..', '..kuk......kuk..', '..kkk......kkk..'],
  drone: ['................', '................', '.kkkk......kkkk.', '..kk........kk..', '...k.kkkkkk.k...', '...kkOOOOOOkk...', '....kOkkkkOk....', '....kOkrrkOk....', '....kOkkkkOk....', '....kOOOOOOk....', '.....kwwwwk.....', '.....kwrrwk.....', '.....kwwwwk.....', '......kkkk......', '................', '................'],
};

export const BOX_COLORS = {
  box_rusty: { a: '#8a4b2a', A: '#b8693a', L: '#b8862b' },
  box_silver: { a: '#8b84a3', A: '#e8dcc0', L: '#4fd8e8' },
  box_gold: { a: '#b8862b', A: '#f5c542', L: '#fff6e0' },
  box_patron: { a: '#8a4fc9', A: '#c49af0', L: '#ff5fa2' },
};

const cache = new Map();

// Sprites are drawn as 16x16 text maps, then rebuilt at 32x32 (double the pixels) when first used:
// 1) Scale2x rounds off the staircase edges, 2) the outer outline is thinned to 1 pixel with a darker
// shade of the color inside it, 3) each shape gets a light top-left edge and a shaded bottom-right edge.
// The game still places sprites on a 16 pixel grid; the screen just has twice the detail now.
export const SS = 2; // pixels per map pixel
export const SPX = 16 * SS; // sprite canvas size
const rgbCache = new Map();
function rgb(hex) {
  let v = rgbCache.get(hex);
  if (!v) {
    const h = hex.replace('#', '');
    v = h.length === 3 ? [...h].map((c) => parseInt(c + c, 16)) : [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    rgbCache.set(hex, v);
  }
  return v;
}
export function mix(hex, toHex, t) {
  const a = rgb(hex), b = rgb(toHex);
  return '#' + a.map((c, i) => Math.round(c + (b[i] - c) * t).toString(16).padStart(2, '0')).join('');
}
const LIGHT = '#fff6e0', DARK = '#1a1426';
function scale2x(rows) {
  const at = (x, y) => (x < 0 || y < 0 || x > 15 || y > 15 ? '.' : rows[y][x]);
  const out = Array.from({ length: 32 }, () => new Array(32));
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const P = at(x, y), A = at(x, y - 1), B = at(x + 1, y), C = at(x - 1, y), D = at(x, y + 1);
    out[y * 2][x * 2] = C === A && C !== D && A !== B ? A : P;
    out[y * 2][x * 2 + 1] = A === B && A !== C && B !== D ? B : P;
    out[y * 2 + 1][x * 2] = D === C && D !== B && C !== A ? C : P;
    out[y * 2 + 1][x * 2 + 1] = B === D && B !== A && D !== C ? D : P;
  }
  return out;
}
function paint(rows, over) {
  const src = rows.map((r) => ((r || '') + '................').slice(0, 16));
  const big = scale2x(src);
  const colOf = (ch) => (ch === '.' ? null : (over && over[ch]) || PAL[ch] || null);
  const col = big.map((r) => r.map(colOf));
  const N = 32;
  const empty = (x, y) => x < 0 || y < 0 || x >= N || y >= N || !col[y][x];
  const edge = (x, y) => empty(x, y) || big[y][x] === 'k';
  // A 16x16 cell is on the silhouette when its outline pixel touches the outside.
  const sil = (x, y) => src[y][x] === 'k' && [[0, -1], [1, 0], [0, 1], [-1, 0]].some(([dx, dy]) => {
    const nx = x + dx, ny = y + dy;
    return nx < 0 || ny < 0 || nx > 15 || ny > 15 || src[ny][nx] === '.';
  });
  const solid = (x, y) => src[y][x] !== '.' && src[y][x] !== 'k';
  const eye = (x, y) => solid(x, y - 1) && solid(x, y + 1) && solid(x - 1, y) && solid(x + 1, y) && src[y][x - 1] === src[y][x + 1];
  const res = col.map((r) => r.slice());
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const c = col[y][x];
    if (!c) continue;
    if (big[y][x] === 'k') {
      // A lone dark pixel inside a face is an eye: give it a tiny glint so faces look alive.
      const sx = x >> 1, sy = y >> 1;
      if (!(x & 1) && !(y & 1) && sx > 0 && sy > 0 && sx < 15 && sy < 15 && eye(sx, sy)) { res[y][x] = LIGHT; continue; }
      // Inner half of a thick outline: tint it with the color it wraps (a classic "sel-out" outline).
      if (!sil(x >> 1, y >> 1)) continue;
      if (empty(x, y - 1) || empty(x + 1, y) || empty(x, y + 1) || empty(x - 1, y)) continue;
      let fill = null;
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const nx = x + dx, ny = y + dy;
        if (!empty(nx, ny) && big[ny][nx] !== 'k') { fill = col[ny][nx]; break; }
      }
      if (fill) res[y][x] = mix(fill, DARK, 0.55);
      continue;
    }
    // Light from the top left: bright rim on top, softer on the left, shade on the bottom and right.
    if (edge(x, y - 1)) res[y][x] = mix(c, LIGHT, 0.28);
    else if (edge(x - 1, y)) res[y][x] = mix(c, LIGHT, 0.14);
    else if (edge(x, y + 1)) res[y][x] = mix(c, DARK, 0.26);
    else if (edge(x + 1, y)) res[y][x] = mix(c, DARK, 0.14);
  }
  const cv = document.createElement('canvas');
  cv.width = N; cv.height = N;
  const g = cv.getContext('2d');
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (!res[y][x]) continue;
    g.fillStyle = res[y][x];
    g.fillRect(x, y, 1, 1);
  }
  return cv;
}

export function sprite(name, over = null, key = '') {
  const id = name + '|' + key;
  if (cache.has(id)) return cache.get(id);
  const c = paint(MAPS[name], over);
  cache.set(id, c);
  return c;
}

// Hero poses: facing down, up or sideways, each with an idle frame and two walking frames.
const HERO_BACK = ['................', '.....kkkkkk.....', '....khhhhhhk....', '...khhhhhhhhk...', '...khhhhhhhhk...', '...khhhhhhhhk...', '...kshhhhhhsk...', '....kSSSSSSk....', '...kkbbbbbbkk...', '..kbbbbbbbbbbk..', '..ksbbbbbbbbsk..', '..kskbbbbbbksk..', '...kkbbbbbbkk...', '....kookkook....', '....kkk..kkk....', '................'];
const HERO_SIDE = ['................', '.....kkkkkk.....', '....khhhhhhk....', '...khhhhhhhhk...', '...ksssshhhhk...', '...kskssshhhk...', '..kssssssshhk...', '....ksSSSssk....', '....kkbbbbkk....', '....kbbBbbbk....', '....kbsBbbbk....', '....kbskbbbk....', '....kkbbbbkk....', '.....kookok.....', '.....kkkkkk.....', '................'];
const LEGS = {
  front: [['....kookkook....', '....kkk..kkk....'], ['....kookkkk.....', '....kkk.........'], ['.....kkkkook....', '.........kkk....']],
  side: [['.....kookok.....', '.....kkkkkk.....'], ['....kook.kok....', '....kkk...kk....'], ['.....kookk......', '.....kkkk.......']],
};
function withLegs(rows, legs) { return [...rows.slice(0, 13), legs[0], legs[1], rows[15]]; }
for (let f = 0; f < 3; f++) {
  MAPS['hero_down' + f] = withLegs(MAPS.hero, LEGS.front[f]);
  MAPS['hero_up' + f] = withLegs(HERO_BACK, LEGS.front[f]);
  MAPS['hero_left' + f] = withLegs(HERO_SIDE, LEGS.side[f]);
}
// Female variants: long hair that falls past the shoulders.
function longHair(rows, cols) {
  const out = rows.slice();
  for (let y = 4; y <= 9; y++) {
    const r = out[y].split('');
    for (const [hx, kx] of cols) {
      if (r[hx] === '.' || (y >= 4 && r[hx] === 'k' && y < 8)) r[hx] = 'h';
      if (r[kx] === '.') r[kx] = 'k';
    }
    out[y] = r.join('');
  }
  const last = out[10].split('');
  for (const [hx] of cols) if (last[hx] === '.') last[hx] = 'k';
  out[10] = last.join('');
  return out;
}
for (let f = 0; f < 3; f++) {
  MAPS['heroF_down' + f] = longHair(MAPS['hero_down' + f], [[2, 1], [13, 14]]);
  MAPS['heroF_up' + f] = longHair(MAPS['hero_up' + f], [[2, 1], [13, 14]]).map((r, y) => (y === 7 ? '....khhhhhhk....' : r));
  MAPS['heroF_left' + f] = longHair(MAPS['hero_left' + f], [[12, 13]]);
}
function mirror(c) {
  const m = document.createElement('canvas');
  m.width = c.width; m.height = c.height;
  const g = m.getContext('2d');
  g.translate(c.width, 0); g.scale(-1, 1); g.drawImage(c, 0, 0);
  return m;
}
const mirrorCache = new Map();
export function flipped(c) {
  if (!mirrorCache.has(c)) mirrorCache.set(c, mirror(c));
  return mirrorCache.get(c);
}
// Race features (horns, ears, fins, glowing eyes...) are extra pixels painted over the hero map.
function withFeat(name, race, view) {
  const px = race.feat && (race.feat[view] || race.feat.all);
  if (!px) return name;
  const key = name + '#' + race.id;
  if (!MAPS[key]) {
    const rows = MAPS[name].map((r) => r.split(''));
    for (const [x, y, ch] of px) rows[y][x] = ch;
    MAPS[key] = rows.map((r) => r.join(''));
  }
  return key;
}
// dir: down | up | left | right. frame: 0 standing, 1 and 2 mid-step.
export function heroSprite(race, cls, dir = 'down', frame = 0, sex = 'm') {
  const over = { ...(race.over || {}), s: race.skin, S: race.shade, h: race.hair || '#5b3a29', b: cls.coat, B: cls.coatLight };
  const base = dir === 'right' ? 'left' : dir;
  const c = sprite(withFeat((sex === 'f' ? 'heroF_' : 'hero_') + base + frame, race, base), over, race.id + cls.id);
  return dir === 'right' ? flipped(c) : c;
}

export function docSprite() {
  return sprite('hero', { h: '#7a1c2e', b: '#e8dcc0', B: '#fff6e0', o: '#3a6ea5' }, 'doc');
}

// Quest givers are regular people: the hero sprite repainted with their own colors.
export function npcSprite(name, colors) {
  return sprite('hero', colors, 'npc_' + name);
}

export function boxSprite(id) {
  return sprite('box', BOX_COLORS[id] || BOX_COLORS.box_rusty, id);
}

export function mobSprite(name, traits = []) {
  // Armored mobs look metallic, elites get a gold tint.
  if (traits.includes('armored')) return sprite(name, { g: '#8b84a3', t: '#e8dcc0', G: '#5a5373', o: '#8b84a3' }, 'armored');
  if (traits.includes('toxic')) return sprite(name, { g: '#b8e05a', t: '#fff6e0', o: '#6bbf59', O: '#b8e05a' }, 'toxic');
  if (traits.includes('famous')) return sprite(name, { n: '#f5c542', o: '#c49af0', O: '#e0c4f0' }, 'famous');
  return sprite(name);
}

const POTION_COLORS = {
  potion_heal: null,
  potion_big: { r: '#ff5fa2', R: '#c8334a' },
  potion_mana: { r: '#4fd8e8', R: '#3a6ea5' },
  potion_mana_big: { r: '#8a4fc9', R: '#3a6ea5' },
  potion_mystery: { r: '#c49af0', R: '#8a4fc9' },
  potion_radar: { r: '#ff5fa2', R: '#8a4fc9', w: '#4fd8e8' },
  potion_path: { r: '#b8e05a', R: '#2f7a3c', w: '#fff6e0' },
  potion_invis: { r: '#c9c3da', R: '#5a5373', w: '#fff6e0' },
};

const ARMOR_COLORS = {
  a_vest: { b: '#f5c542', B: '#fff6e0', y: '#c9c3da' },
  a_jacket: { b: '#3a6ea5', B: '#6aa0d8', y: '#1a1426' },
  a_suit: { b: '#b8862b', B: '#f5c542', y: '#fff6e0' },
  a_coat: { b: '#8a4fc9', B: '#c49af0', y: '#fff6e0' },
};

// Gear for the new slots is tinted by rarity.
const GEAR_TINT = {
  common: { b: '#8b84a3', B: '#c9c3da', y: '#5a5373' },
  rusty: { b: '#8a4b2a', B: '#b8693a', y: '#f5c542' },
  silver: { b: '#3a6ea5', B: '#6aa0d8', y: '#e8dcc0' },
  gold: { b: '#b8862b', B: '#f5c542', y: '#fff6e0' },
  patron: { b: '#8a4fc9', B: '#c49af0', y: '#ff5fa2' },
};
const SLOT_SPRITE = { head: 'hat', shirt: 'shirt', wrist: 'bracer', shoes: 'boot', neck: 'amulet', ring: 'ring', ring1: 'ring', ring2: 'ring', legs: 'pants', back: 'cape' };
export function slotIcon(slot) {
  const name = SLOT_SPRITE[slot] || (slot === 'weapon' ? 'sword' : 'vest');
  return sprite(name, { b: '#3d3550', B: '#5a5373', y: '#3d3550', k: '#5a5373', w: '#5a5373', O: '#3d3550', Y: '#3d3550' }, 'empty').toDataURL();
}

// Small icon for an inventory item, as a data URL for <img> tags.
const iconCache = new Map();
export function itemIcon(id, type, rarity = 'common') {
  if (iconCache.has(id)) return iconCache.get(id);
  let c;
  if (type === 'box') c = boxSprite(id);
  else if (type === 'scroll') c = sprite('scroll', null, 'scroll');
  else if (type === 'potion') c = sprite('potion', POTION_COLORS[id], id);
  else if (type === 'bomb') c = sprite('potion', { r: '#5a5373', R: '#1a1426', Y: '#ff5fa2', w: '#8b84a3' }, id);
  else if (type === 'food') c = sprite('potion', { r: '#b8693a', R: '#8a4b2a', O: '#f5c542', Y: '#c8334a' }, id);
  else if (type === 'weapon') c = sprite('sword', null, id);
  else if (type === 'armor') c = sprite('vest', ARMOR_COLORS[id] || GEAR_TINT[rarity], id);
  else if (SLOT_SPRITE[type]) c = sprite(SLOT_SPRITE[type], GEAR_TINT[rarity], id);
  else c = sprite('potion', { r: '#5b3a29', R: '#1a1426', O: '#5a5373' }, id);
  const url = c.toDataURL();
  iconCache.set(id, url);
  return url;
}

// ---------- Floor and wall tiles (32x32 for a 16x16 game tile) ----------
// Painted once per look and cached. kind: floor | safe | wall | walltop. v: a small number that picks
// the brick offset, the speckle pattern and any decoration (puddle, crack, mess), so rooms don't look stamped.
const tileCache = new Map();
function hash(a, b) { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return (h ^ (h >>> 16)) >>> 0; }
export function tileVariant(x, y) { return hash(x, y) % 8; }
export function tileArt(kind, c, v = 0, deco = 0) {
  const id = kind + '|' + c.join(',') + '|' + v + '|' + deco;
  let cv = tileCache.get(id);
  if (cv) return cv;
  cv = document.createElement('canvas');
  cv.width = 32; cv.height = 32;
  const g = cv.getContext('2d');
  const R = (col, x, y, w = 1, h = 1) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  if (kind === 'walltop') {
    R('#140e20', 0, 0, 32, 32);
    R('#1a1328', (v * 7) % 28, (v * 11) % 28, 2, 1);
  } else if (kind === 'wall') {
    const [base, cap, mortar, foot] = c;
    R(base, 0, 0, 32, 32);
    // Cap stone along the top with a lit edge.
    R(cap, 0, 0, 32, 4); R(mix(cap, LIGHT, 0.25), 0, 0, 32, 1); R(mix(cap, DARK, 0.3), 0, 3, 32, 1);
    // Three courses of staggered bricks, each with a lit top and a shaded bottom.
    const rows = [[4, 7, 0], [12, 7, 8], [20, 6, 4]];
    for (const [y, h, shift] of rows) {
      const off = (shift + (v & 1) * 8) % 16;
      R(mortar, 0, y + h, 32, 1);
      for (let bx = -off; bx < 32; bx += 16) {
        R(mortar, bx, y, 1, h);
        R(mix(base, LIGHT, 0.12), bx + 1, y, 15, 1);
        R(mix(base, DARK, 0.18), bx + 1, y + h - 1, 15, 1);
      }
    }
    if (v === 3) { R(mortar, 9, 14, 1, 3); R(mortar, 10, 16, 2, 1); }
    if (v === 6) { R(mix(base, '#6bbf59', 0.35), 22, 25, 3, 1); R(mix(base, '#6bbf59', 0.35), 23, 24, 1, 1); }
    // Base shadow where the wall meets the floor.
    R(foot, 0, 27, 32, 5); R(mix(foot, DARK, 0.4), 0, 31, 32, 1);
  } else if (kind === 'safe') {
    // Wooden planks (or painted boards on later floors), seams staggered per tile.
    const [a, b, hi] = c;
    for (let p = 0; p < 4; p++) {
      const y = p * 8, col = (p + v) % 2 ? a : b;
      R(col, 0, y, 32, 8);
      R(mix(col, LIGHT, 0.16), 0, y, 32, 1);
      R(mix(col, DARK, 0.35), 0, y + 7, 32, 1);
      R(mix(col, DARK, 0.07), (p * 9 + v * 5) % 20 + 4, y + 3 + (p & 1), 7, 1);
      if ((p + v) % 3 === 0) {
        const seam = (p * 13 + v * 7) % 24 + 4;
        R(mix(col, DARK, 0.3), seam, y + 1, 1, 6);
        R(mix(hi, LIGHT, 0.1), seam + 1, y + 1, 1, 6);
      }
    }
  } else {
    const [a, b, edge] = c;
    const base = v & 1 ? a : b;
    R(base, 0, 0, 32, 32);
    // Beveled stone: thin grout on the top/left, a lit inner edge and a soft shadow on the bottom/right.
    R(edge, 0, 0, 32, 1); R(edge, 0, 0, 1, 32);
    R(mix(base, LIGHT, 0.1), 1, 1, 31, 1); R(mix(base, LIGHT, 0.06), 1, 1, 1, 31);
    R(mix(base, DARK, 0.12), 1, 31, 31, 1); R(mix(base, DARK, 0.08), 31, 1, 1, 31);
    // A few speckles so big rooms don't look flat.
    let h = hash(v, 99);
    for (let i = 0; i < 5; i++) {
      const sx = 3 + (h % 26), sy = 3 + ((h >>> 5) % 26);
      R(mix(base, i % 2 ? DARK : LIGHT, i % 2 ? 0.16 : 0.08), sx, sy, i === 0 ? 2 : 1, 1);
      h = hash(h, i);
    }
    if (v === 5) { R(mix(base, DARK, 0.2), 6, 20, 5, 1); R(mix(base, DARK, 0.2), 10, 21, 1, 3); }
    if (deco === 1) { // puddle
      R('#2c4f7a', 7, 18, 18, 7); R('#2c4f7a', 9, 17, 13, 9); R('#3a6ea5', 9, 18, 14, 6); R('#3a6ea5', 8, 19, 16, 4);
      R('#6aa0d8', 10, 19, 6, 1); R('#9cc6ee', 11, 19, 2, 1); R('#6aa0d8', 18, 22, 3, 1);
    } else if (deco === 2) { // crack
      const cr = '#2a1f38';
      R(cr, 6, 7, 1, 4); R(cr, 7, 10, 1, 5); R(cr, 8, 14, 4, 1); R(cr, 11, 15, 1, 2); R(cr, 12, 16, 4, 1); R(cr, 16, 17, 1, 5); R(cr, 7, 12, 3, 1);
      R(mix(base, LIGHT, 0.15), 8, 8, 1, 3); R(mix(base, LIGHT, 0.15), 13, 15, 3, 1);
    } else if (deco === 3) { // a little mess: a crumpled ticket and a dark stain
      R('#1a1426', 19, 9, 6, 5); R('#e8dcc0', 20, 9, 4, 4); R('#fff6e0', 20, 9, 3, 1); R('#c9c3da', 23, 11, 1, 2); R('#8b84a3', 21, 11, 2, 1);
      R('#7a1c2e', 9, 21, 5, 2); R('#7a1c2e', 10, 23, 3, 1); R('#c8334a', 10, 21, 2, 1);
    }
  }
  tileCache.set(id, cv);
  return cv;
}
