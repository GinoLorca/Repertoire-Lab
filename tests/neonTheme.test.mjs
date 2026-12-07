// Grand Theft (skin 'neon', from Chess Arcade 7f5f5de): its palette, its marks, its own piece set, its drawings, and
// a stylesheet block that touches no other theme. The look itself is checked in a browser by the neon kit
// (test-kits/repertoire-lab/neon/t_neon.mjs). Held until its catch-up (user, 2026-12-07): in the code, never offered
// or worn (tests/heldThemes.test.mjs); this file keeps the dormant port whole for that day.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { SKINS, SKIN_TOKENS, SKIN_ORDER } from '../src/lib/skins.js';
import { RL_PIECE_STYLES, HELD_PIECE_STYLES } from '../src/lib/pieceStyles.js';
import { PIECE_ART, PIECE_STYLE_DEFAULTS, PIECE_STYLE_LABELS } from '../src/lib/pieceArt.gen.js';

const N = SKINS.neon;
const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const block = css.slice(css.indexOf('/* @neon */'), css.indexOf('/* @neon:end */'));

test('Grand Theft: in the code by its name, with the board drawn under clear squares and marks by kind', () => {
  assert.ok(N, 'SKINS.neon');
  assert.equal(N.id, 'neon');
  assert.equal(N.name, 'Grand Theft');
  assert.equal(N.blurb, 'An 80s Florida bayfront: the golden hour over the skyline by day, the city lit in pink and teal neon after dark. A teal and cream board with palms printed on the squares.');
  assert.equal(N.boardArt, true);
  assert.deepEqual(N.marks, { corners: true });
  assert.ok(SKIN_ORDER.includes('neon'));
  assert.equal(N.held, true, 'held until the catch-up');
});

test('Grand Theft: every token in both faces, plain hex (the board colors get an alpha appended)', () => {
  for (const face of ['light', 'dark']) {
    for (const k of [...SKIN_TOKENS, 'boardLight', 'boardDark', 'pieceLight', 'pieceDark']) {
      assert.match(N[face][k] ?? '', /^#[0-9a-f]{6}$/, `${face} ${k}`);
    }
    assert.equal(N[face].boardLight, '#f7e3c6');
    assert.equal(N[face].boardDark, '#167b80');
  }
});

test('Grand Theft: body text reads at 4.5:1 or more on its panels and cards, by day and by night', () => {
  for (const face of ['light', 'dark']) {
    const p = N[face];
    for (const fg of ['--text', '--muted', '--accent', '--green', '--red', '--amber']) {
      for (const bg of ['--panel', '--card', '--card-hover']) {
        assert.ok(ratio(p[fg], p[bg]) >= 4.5, `${face}: ${fg} ${p[fg]} on ${bg} ${p[bg]} is ${ratio(p[fg], p[bg]).toFixed(2)}`);
      }
    }
    // the accent's fills: white on the deep pink by day; by night the light pink takes the page's dark ground (the
    // @neon block's dark-text rule) and white stays on the deeper accent-dim
    if (face === 'light') assert.ok(ratio('#ffffff', p['--accent']) >= 4.5);
    else assert.ok(ratio(p['--bg'], p['--accent']) >= 4.5);
    assert.ok(ratio('#ffffff', p['--accent-dim']) >= 4.5, `${face}: white on --accent-dim`);
  }
});

test('Grand Theft: its own piece set (Neon Palms, held with it), drawn in the Default set\'s 45 box', () => {
  assert.ok(RL_PIECE_STYLES.includes('neonPalms') && HELD_PIECE_STYLES.includes('neonPalms'));
  assert.equal(PIECE_STYLE_DEFAULTS.neon, 'neonPalms');
  assert.equal(PIECE_STYLE_LABELS.neonPalms, 'Neon Palms Chess Set');
  const art = PIECE_ART.neonPalms;
  assert.equal(Object.keys(art).length, 12);
  for (const [code, t] of Object.entries(art)) assert.equal(t.p.viewBox, '0 0 45 45', code);
});

test('Grand Theft: its stylesheet block touches only itself (and its own card in Settings), and nothing moves', () => {
  assert.ok(block.length > 2000, 'the @neon block is filled');
  const body = block.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...body.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1].trim()).filter(Boolean);
  assert.ok(selectors.length > 20);
  for (const sel of selectors) {
    for (const one of sel.split(/,(?![^(]*\))/).map((s) => s.trim())) {
      assert.ok(one.startsWith(':root[data-skin="neon"]') || one.startsWith('.board-preview[data-pv="neon"]'), `scoped: ${one}`);
    }
  }
  assert.doesNotMatch(body, /@keyframes|animation\s*:|transition\s*:/, 'no animation of its own');
});

test('Grand Theft: the drawings it names are in public/themes/neon, each one small', () => {
  const files = [...new Set([...block.matchAll(/url\("\/themes\/neon\/([^"]+)"\)/g)].map((m) => m[1]))].sort();
  assert.deepEqual(files, ['nn-board.svg', 'nn-wall-d.svg', 'nn-wall-n.svg']);
  for (const f of files) {
    const { size } = statSync(new URL(`../public/themes/neon/${f}`, import.meta.url));
    assert.ok(size > 20000 && size < 150000, `${f}: ${size} bytes`);
    assert.match(readFileSync(new URL(`../public/themes/neon/${f}`, import.meta.url), 'utf8'), /^<svg xmlns=['"]http:\/\/www\.w3\.org\/2000\/svg['"]/);
  }
});
