// Outer Space's sky (Chess Arcade 657890f, 2026-12-29): the space station over the live Earth, its glass board, the choice in
// Settings. (Its pieces, their tint and their glow: tests/pieceRender.test.mjs.) The look itself was checked in a browser.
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

test('its pictures: there, small, kept for offline with the rest', () => {
  const dir = new URL('../public/themes/outerspace/', import.meta.url);
  const files = readdirSync(dir).filter((f) => !f.startsWith('.')).sort();
  assert.deepEqual(files, ['earth.webp', 'moon.webp', 'stars.svg', 'station.webp']);
  assert.ok(files.reduce((n, f) => n + statSync(new URL(f, dir)).size, 0) < 300e3);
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
