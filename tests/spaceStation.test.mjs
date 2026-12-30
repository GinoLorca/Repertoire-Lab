// Outer Space's sky (Chess Arcade's, 2026-12-29, the bigger station): the space station over the live Earth, its flight, its
// glass board, the choice in Settings. (Its pieces, their tint and their glow: tests/pieceRender.test.mjs.) The look itself was
// checked in a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { osOrbitAt, osSunAt, osTle, osMoonAt } from '../src/lib/spaceOrbit.js';
import { OS_CHOICES, OS_LIVE, osPref, osShown } from '../src/lib/spaceStation.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const sky = read('src/lib/spaceSky.css');
const page = read('src/lib/spaceSky.js');
const TLE = page.match(/OS_TLE = '([^']+)'/)[1].replace('\\n', '\n');
const D = Math.PI / 180;

test('the orbit: read off its two published lines, and only the station’s', () => {
  const o = osTle(TLE);
  assert.ok(o);
  assert.ok(Math.abs(o.i - 51.6325) < 1e-9 && Math.abs(o.n - 15.50035822) < 1e-6);
  assert.equal(new Date(o.t).toISOString().slice(0, 10), '2026-12-28');
  assert.equal(osTle('nothing found'), null);
  assert.equal(osTle(TLE.replaceAll('25544', '25545')), null);
  assert.equal(osTle(TLE.replace('51.6325', '98.6325')), null, 'another inclination is another satellite');
});

test('the station keeps its height, its latitudes and its 93 minutes', () => {
  const o = osTle(TLE);
  for (let m = 0; m < 200; m += 5) {
    const p = osOrbitAt(o, o.t + m * 60000);
    assert.ok(p.km > 400 && p.km < 440, `${p.km} km`);
    assert.ok(Math.abs(p.lat) < 51.9);
    assert.ok(Math.abs(Math.hypot(...p.p) - 1) < 1e-9);
  }
  // one turn later: the same latitude, and Earth has turned about 23 degrees under it
  const T = 864e5 / o.n;
  const a = osOrbitAt(o, o.t), b = osOrbitAt(o, o.t + T);
  assert.ok(Math.abs(a.lat - b.lat) < 0.4);
  const west = ((a.lon - b.lon) % 360 + 360) % 360;
  assert.ok(west > 22 && west < 25, `${west} degrees west`);
});

test('the sun and the moon stand where they should', () => {
  const lat = (iso) => Math.asin(osSunAt(Date.parse(iso))[2]) / D;
  assert.ok(Math.abs(lat('2026-06-21T12:00:00Z') - 23.44) < 0.1);
  assert.ok(Math.abs(lat('2026-12-21T12:00:00Z') + 23.44) < 0.1);
  const noon = osSunAt(Date.parse('2026-04-15T12:00:00Z'));
  assert.ok(Math.abs(Math.atan2(noon[1], noon[0]) / D) < 1, 'over Greenwich at noon');
  assert.ok(Math.abs(osMoonAt(Date.parse('2026-12-24T01:28:00Z')) - 180) < 2, 'full on December 24, 2026');
  const n = osMoonAt(Date.parse('2027-01-07T20:24:00Z'));
  assert.ok(Math.min(n, 360 - n) < 2, 'new on January 7, 2027');
});

test('the choice: Live unless Still or Off was picked, and the sky only where it can be seen', () => {
  assert.deepEqual(OS_CHOICES.map(([k]) => k), ['live', 'still', 'off']);
  assert.equal(osPref({}), 'live');
  assert.equal(osPref(null), 'live');
  assert.equal(osPref({ osView: 'still' }), 'still');
  assert.equal(osPref({ osView: 'off' }), 'off');
  assert.equal(osPref({ osView: 'toString' }), 'live');
  assert.equal(osShown({ skin: 'outerspace' }), true);
  assert.equal(osShown({ skin: 'outerspace', osView: 'still' }), true);
  assert.equal(osShown({ skin: 'outerspace', osView: 'off' }), false);
  assert.equal(osShown({ skin: 'outerspace', skinWallpaper: false }), false);
  assert.equal(osShown({ skin: 'outerspace', backgrounds: { outerspace: 'data:image/png;base64,AA' } }), false, 'your own picture lies over it');
  assert.equal(osShown({ skin: 'uptown' }), false);
  assert.equal(osShown({}), false);
  assert.match(OS_LIVE, /^https:\/\/www\.youtube\.com\/playlist\?list=/);
});

test('its stylesheet touches Outer Space alone, and rests without the sky', () => {
  const bare = sky.replace(/\/\*[\s\S]*?\*\//g, '');
  const sels = [...bare.matchAll(/(?:^|[{}])\s*([^{}@]+)\{/g)].map((m) => m[1].trim()).filter((s) => !/^(\d|from|to)/.test(s) && !/%$/.test(s));
  assert.ok(sels.length > 25);
  for (const s of sels) {
    // the sky's own layer is made for this theme only; everything else names the theme, and [data-os] but for its three numbers
    assert.ok(/^#os-sky/.test(s) || s.includes(':root[data-skin="outerspace"]') || /^:root\[data-os="still"\] #os-sky/.test(s), s);
    if (!/#os-sky/.test(s) && !/^:root\[data-skin="outerspace"\](\[data-theme="dark"\])?$/.test(s)) assert.ok(s.includes('[data-os]'), `${s}: also without the sky`);
  }
  assert.ok(!/backdrop-filter|filter:\s*blur/.test(bare), 'no blur: Earth passing behind costs a move nothing');
  assert.ok(!read('src/styles.css').includes('data-os'), 'nothing of it in the stylesheet everybody loads');
});

test('its flight: never behind glass or words, and once a round all of it in view', () => {
  // the sums by themselves (they need no page), against made-up screens: columns of cards, or cards anywhere, some of them glass
  const code = page.slice(page.indexOf('const OS_EYE'), page.indexOf('// over from one place to another'));
  const { osWindow, osPose, osReach, osMost } = new Function(`${code}; return { osWindow, osPose, osReach, osMost };`)();
  let seed = 7, shown = 0;
  const any = (a, b) => { seed = (seed * 16807) % 2147483647; return a + ((b - a) * seed) / 2147483647; };
  for (let n = 0; n < 300; n++) {
    const W = Math.round(any(320, 2600)), H = Math.round(any(340, 1500)), boxes = [];
    // as osTaken gives them: with 9 px of air around, then: a small button in a corner? glass (or words)?
    const add = (x, y, w, h, small, glass) => boxes.push([x - 9, y - 9, x + w + 9, y + h + 9, 0, 0, +small, +glass]);
    if (n % 2) {
      const w = any(0.3, 0.97) * W, x = any(0, 1) < 0.7 ? (W - w) / 2 : any(0, W - w);
      for (let y = any(0, 90); y < H;) {
        const h = any(40, 420), k = Math.ceil(any(0, 3));
        for (let i = 0; i < k; i++) add(x + (w / k) * i, y, w / k - 8, h, false, any(0, 1) < 0.2);
        y += h + any(4, 40);
      }
    } else for (let k = any(1, 9); k > 0; k--) add(any(-40, W - 30), any(-40, H - 20), any(30, W * 0.8), any(16, H * 0.8), false, any(0, 1) < 0.35);
    if (any(0, 1) < 0.6) add(W - 60, 12, 44, 44, true, true);
    if (any(0, 1) < 0.5) add(any(8, W - 170), H - 56, 150, 40, true, true);
    const room = osWindow(boxes, W, H, 5, H - 5), at = `screen ${n}, ${W}x${H}`;
    if (!room) continue;      // nowhere free on it: the station isn't shown
    shown++;
    assert.ok(room.far > 0 && room.far <= room.near && room.near <= osMost(W), `${at}: ${room.near} px close by, ${room.far} far back`);
    for (let t = 0; t < 184; t++) {      // two rounds, second by second
      const p = osPose(room, t), r = osReach(p[2], p[3], p[4]), s = t % 92;
      assert.ok(p.every(Number.isFinite), `${at}, second ${t}: ${p}`);
      const [x0, y0, x1, y1] = [p[0] + r[0], p[1] + r[1], p[0] + r[2], p[1] + r[3]];
      const over = (b, air) => b[0] < x1 - air && b[2] > x0 + air && b[1] < y1 - air && b[3] > y0 + air;
      assert.ok(!boxes.some((b) => b[7] && !b[6] && over(b, 9.2)), `${at}, second ${t}: behind glass`);
      if (s < 57 || s > 69) continue;
      assert.ok(x0 > -1 && y0 > -1 && x1 < W + 1 && y1 < H + 1, `${at}, second ${t}: not all of it in view`);
      assert.ok(!boxes.some((b) => over(b, 9.5)), `${at}, second ${t}: something in front of it`);
    }
  }
  assert.ok(shown > 150, `${shown} of 300 screens had room for it`);
});

test('on a screen full of cards all of it stands in a clear spot between them', () => {
  const code = page.slice(page.indexOf('function osClear('), page.indexOf('// ---- The station, close by')) + page.slice(page.indexOf('const OS_EYE'), page.indexOf('// over from one place to another'));
  const { osWindow, osNook, osPose, osReach } = new Function('OS', 'osBoard', `${code}; return { osWindow, osNook, osPose, osReach };`)({ edge: 700 }, () => false);
  // an iPad held upright: a title with a clear spot at its right, and cards from edge to edge under it
  const boxes = [[0, 0, 834, 64, 0, 0, 0, 0], [20, 80, 420, 140, 0, 0, 0, 1], [0, 148, 834, 1190, 0, 0, 0, 0]];
  assert.equal(osWindow(boxes, 834, 1194, 5, 1189), null, 'no window at an edge');
  const room = osNook(boxes, 834, 1194, 5, 1189);
  assert.ok(room.near > 112 && room.near <= 120, `as large as fits: ${room.near}`);
  for (let t = 0; t < 184; t += 0.5) {
    const p = osPose(room, t), o = osReach(p[2], p[3], p[4]);
    assert.ok(p[0] + o[0] > 420 && p[0] + o[2] < 834 && p[1] + o[1] > 64 && p[1] + o[3] < 148, `second ${t}`);
  }
  // nothing clear but a sliver over the clouds: rather none than a smudge
  assert.equal(osNook([[0, 0, 834, 1100, 0, 0, 0, 0], [0, 1152, 834, 1194, 0, 0, 0, 0]], 834, 1194, 5, 1189), null);
});

test('its flight over to another screen: one movement, and not seen on its way behind a board', () => {
  const code = page.slice(page.indexOf('const OS_EYE'), page.indexOf('// looks after its way'));
  const OS = { most: 1300, room: null, ways: null }, clock = { now: () => 0 };
  const { osWindow, osPose, osCss, osGlide } = new Function('OS', 'performance', `${code}; return { osWindow, osPose, osCss, osGlide };`)(OS, clock);
  let plays = [];
  const part = (name) => ({ style: {}, querySelector: () => part('small'), animate: (frames, how) => { plays.push({ name, frames, ...how }); return { cancel() {} }; } });
  const board = [420, 60, 1110, 800, 0, 0, 0, 1], from = [150, 200, 240, 3, 0], start = 2 * 92 - 2.8;
  OS.room = osWindow([board], 1512, 900, 5, 895);
  const at = (s) => plays[0].frames.find((f) => Math.abs(f.offset * 60 - s) < 1e-6)?.transform;
  osGlide(part('fly'), start, { p: from, ms: 2800, ease: 0, seen: '1', glass: [board] });
  assert.equal(at(0), osCss(from, 1300), 'it sets out from where it was');
  for (const s of [3, 10, 45, 60]) assert.equal(at(s), osCss(osPose(OS.room, start + s), 1300), `${s} seconds on it is where it should be`);
  assert.equal(plays.filter((p) => p.name === 'fly' && p.frames.some((f) => f.transform)).length, 1, 'one on top of another the browser would move itself, picture by picture');
  const veil = plays.find((p) => p.name === 'fly' && p.frames.some((f) => 'opacity' in f)).frames.map((f) => Number(f.opacity));
  assert.ok(Math.min(...veil) === 0 && veil.at(-1) === 1, `gone behind the board, and back: ${veil}`);
  plays = []; osGlide(part('fly'), start + 40);
  assert.equal(plays.length, 2, 'the next minute: the station and the small picture over it');
});

test('its pictures: there, small, kept for offline with the rest', () => {
  const dir = new URL('../public/themes/outerspace/', import.meta.url);
  const files = readdirSync(dir).filter((f) => !f.startsWith('.')).sort();
  assert.deepEqual(files, ['earth.webp', 'moon.webp', 'stars.svg', 'station.webp']);
  // most of it is the station, 2,400 dots wide: it passes close by up to 1,300 px wide, and an iPad draws two dots to a px
  assert.ok(files.reduce((n, f) => n + statSync(new URL(f, dir)).size, 0) < 600e3);
  for (const f of files) assert.ok(page.includes(`}${f}`) || sky.includes(`/themes/outerspace/${f}`), f);
  // the stand-in Earth is for the day there is no network, so it has to be on the device already
  assert.ok(!read('scripts/precache.mjs').includes('themes\\/outerspace'), 'pinned for offline');
  // and one that didn't arrive is asked for again
  assert.match(page, /img\.onerror|im\.onerror = \(\)=> im\.removeAttribute\('src'\)/);
  assert.match(page, /im\.onerror = \(\)=>\{ OS\.moonIm = null; \}/);
  assert.match(page, /im\.onerror = \(\)=> im\.remove\(\)/);
});

test('the app loads the sky and the glow only when they are on, and asks nobody about the user', () => {
  const app = read('src/App.jsx');
  assert.match(app, /import\('\.\/lib\/spaceSky\.js'\)/);
  assert.match(app, /import\('\.\/lib\/pieceGlow\.js'\)/);
  assert.ok(!/^import .*(spaceSky|pieceGlow)/m.test(app));
  const code = page + read('src/lib/spaceEarth.worker.js');
  const hosts = new Set([...code.matchAll(/https:\/\/([\w.-]+)/g)].map((m) => m[1]));
  assert.deepEqual([...hosts].sort(), ['api.wheretheiss.at', 'celestrak.org', 'gibs.earthdata.nasa.gov']);
  for (const m of code.matchAll(/fetch\w*\([^;]*?\{([^}]*)\}/g)) if (/cache:/.test(m[1])) assert.match(m[1], /credentials:\s*'omit'.*referrerPolicy:\s*'no-referrer'/);
});
