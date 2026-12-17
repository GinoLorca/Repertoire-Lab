// Dino Land (skin 'dino', from Chess Arcade 2026-12-16): its palette, its marks (footprints and coral corners), its
// own piece set and sounds, its pictures (Chess Arcade's, byte for byte), and a stylesheet block that touches no other
// theme and moves nothing. The look itself was checked in a browser (pictures in ~/dino-work/rl-shots).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, readdirSync } from 'node:fs';
import { SKINS, SKIN_TOKENS, SKIN_ORDER } from '../src/lib/skins.js';
import { RL_PIECE_STYLES, HELD_PIECE_STYLES } from '../src/lib/pieceStyles.js';
import { PIECE_ART, PIECE_STYLE_DEFAULTS, PIECE_STYLE_LABELS } from '../src/lib/pieceArt.gen.js';
import { SKIN_SOUNDS } from '../src/lib/sound.js';

const N = SKINS.dino;
const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const block = css.slice(css.indexOf('/* @dino */'), css.indexOf('/* @dino:end */'));
const topLevel = (sel) => {
  const out = []; let depth = 0, cur = '';
  for (const ch of sel) {
    if (ch === '(') depth += 1; else if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  return [...out, cur.trim()].filter(Boolean);
};

test('Dino Land: in the code by its name, offered last, the board under clear squares, footprints and corners', () => {
  assert.ok(N, 'SKINS.dino');
  assert.equal(N.id, 'dino');
  assert.equal(N.name, 'Dino Land');
  assert.match(N.blurb, /^Dinosaurs doodled in ink/);
  assert.equal(N.boardArt, true);
  assert.deepEqual(N.marks, { corners: true, foot: true });
  assert.equal(N.lastMoveTo, undefined, 'both squares of the last move marked alike, as in Chess Arcade');
  assert.equal(SKIN_ORDER[SKIN_ORDER.length - 1], 'dino');
  assert.equal(N.held, undefined);
});

test('Dino Land: every token in both faces, plain hex; the board cream and fern green', () => {
  for (const face of ['light', 'dark']) {
    for (const k of [...SKIN_TOKENS, 'boardLight', 'boardDark', 'pieceLight', 'pieceDark']) {
      assert.match(N[face][k] ?? '', /^#[0-9a-f]{6}$/, `${face} ${k}`);
    }
    assert.equal(N[face].boardLight, '#f3e9cf');
    assert.equal(N[face].boardDark, '#7fb565');
  }
});

test('Dino Land: body text reads at 4.5:1 or more on its panels and cards, by day and by night', () => {
  for (const face of ['light', 'dark']) {
    const p = N[face];
    for (const fg of ['--text', '--muted', '--accent', '--green', '--red', '--amber']) {
      for (const bg of ['--panel', '--card', '--card-hover']) {
        assert.ok(ratio(p[fg], p[bg]) >= 4.5, `${face}: ${fg} ${p[fg]} on ${bg} ${p[bg]} is ${ratio(p[fg], p[bg]).toFixed(2)}`);
      }
    }
    if (face === 'light') assert.ok(ratio('#ffffff', p['--accent']) >= 4.5);
    else assert.ok(ratio(p['--bg'], p['--accent']) >= 4.5, 'the light green accent takes the dark ground as text');
    assert.ok(ratio('#ffffff', p['--accent-dim']) >= 4.5, `${face}: white on --accent-dim`);
  }
  // the main button: white on the deep green by day, the dark green ink on the bright green by night
  assert.ok(ratio('#ffffff', '#257c3f') >= 4.5);
  assert.ok(ratio('#0f1d10', '#4cba68') >= 4.5);
});

test('Dino Land: its own piece set (the Dino Doodle Chess Set), drawn in the Default set\'s 45 box', () => {
  assert.ok(RL_PIECE_STYLES.includes('dinoDoodle') && !HELD_PIECE_STYLES.includes('dinoDoodle'));
  assert.equal(PIECE_STYLE_DEFAULTS.dino, 'dinoDoodle');
  assert.equal(PIECE_STYLE_LABELS.dinoDoodle, 'Dino Doodle Chess Set');
  const art = PIECE_ART.dinoDoodle;
  assert.equal(Object.keys(art).length, 12);
  for (const [code, t] of Object.entries(art)) assert.equal(t.p.viewBox, '0 0 45 45', code);
});

test('Dino Land: its own sounds, Chess Arcade\'s files; check plays alone', () => {
  const S = SKIN_SOUNDS.dino;
  assert.deepEqual(Object.keys(S).sort(), ['capture', 'castle', 'check', 'checkmate', 'complete', 'move', 'promote', 'sessionStart']);
  assert.equal(S.sessionStart, '/sounds/themes/dino/matchStart.mp3');
  assert.equal(S.complete, '/sounds/themes/dino/win.mp3');
  for (const f of Object.values(S)) {
    const { size } = statSync(new URL(`../public${f}`, import.meta.url));
    assert.ok(size > 1000 && size < 40000, `${f}: ${size} bytes`);
  }
  const src = readFileSync(new URL('../src/lib/sound.js', import.meta.url), 'utf8');
  assert.match(src, /const CHECK_ALONE_SKINS = new Set\(\[[^\]]*'dino'[^\]]*\]\);/);
});

test('Dino Land: its stylesheet block touches only itself (and its own card in Settings); nothing moves', () => {
  assert.ok(block.length > 2000, 'the @dino block is filled');
  const body = block.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...body.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1].trim()).filter(Boolean);
  assert.ok(selectors.length > 20);
  for (const sel of selectors) {
    for (const one of topLevel(sel)) {
      assert.ok(one.startsWith(':root[data-skin="dino"]') || one.startsWith('.board-preview[data-pv="dino"]'), `scoped: ${one}`);
    }
  }
  assert.doesNotMatch(body, /@keyframes|animation\s*:|transition\s*:/);
  assert.doesNotMatch(body, /background-attachment\s*:\s*fixed/);
  // the board's frame stays within 5px, as every theme's
  assert.ok(block.includes('[data-boardid] {\n  background: url("/themes/dino/dn-board.svg")'), 'the board picture');
  assert.ok(block.includes('\n  box-shadow: 0 0 0 5px var(--dn-frame), var(--dn-shadow);\n'), 'the frame: 5px');
});

test('Dino Land: every picture it names is in public/themes/dino, and every file there is named', () => {
  const named = new Set([...block.matchAll(/url\("\/themes\/dino\/([^"]+)"\)/g)].map((m) => m[1]));
  const files = readdirSync(new URL('../public/themes/dino/', import.meta.url)).filter((f) => !f.startsWith('.'));
  assert.deepEqual([...named].sort(), files.sort());
  assert.deepEqual(files.sort(), ['dn-board.svg', 'dn-wall-d.svg', 'dn-wall-n.svg']);
  let total = 0;
  for (const f of files) {
    const { size } = statSync(new URL(`../public/themes/dino/${f}`, import.meta.url));
    assert.ok(size < 120000, `${f}: ${size} bytes`);
    total += size;
  }
  assert.ok(total < 260000, `all of it: ${total} bytes`);
});
