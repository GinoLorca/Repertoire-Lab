// Grand Theft (skin 'neon', caught up with Chess Arcade 6eb02dc on 2026-12-09): its palette, its marks, its own piece
// set and sounds, its pictures, the sky that lives over them (lib/neonSky.js), and a stylesheet block that touches no
// other theme. The look itself was checked in a browser (pictures in ~/rltheme-work/gt-shots).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, readdirSync } from 'node:fs';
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
// a selector list split at its own commas, not the ones inside :is() or :not()
const topLevel = (sel) => {
  const out = []; let depth = 0, cur = '';
  for (const ch of sel) {
    if (ch === '(') depth += 1; else if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  return [...out, cur.trim()].filter(Boolean);
};

test('Grand Theft: in the code by its name, with the board drawn under clear squares and marks by kind', () => {
  assert.ok(N, 'SKINS.neon');
  assert.equal(N.id, 'neon');
  assert.equal(N.name, 'Grand Theft');
  assert.match(N.blurb, /^An 80s Florida bayfront/);
  assert.equal(N.boardArt, true);
  assert.deepEqual(N.marks, { corners: true });
  assert.ok(SKIN_ORDER.includes('neon'));
  assert.equal(N.held, undefined, 'offered and worn since its catch-up');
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

test('Grand Theft: its own piece set (Neon Palms), drawn in the Default set\'s 45 box', () => {
  assert.ok(RL_PIECE_STYLES.includes('neonPalms') && !HELD_PIECE_STYLES.includes('neonPalms'));
  assert.equal(PIECE_STYLE_DEFAULTS.neon, 'neonPalms');
  assert.equal(PIECE_STYLE_LABELS.neonPalms, 'Neon Palms Chess Set');
  const art = PIECE_ART.neonPalms;
  assert.equal(Object.keys(art).length, 12);
  for (const [code, t] of Object.entries(art)) assert.equal(t.p.viewBox, '0 0 45 45', code);
});

test('Grand Theft: its stylesheet block touches only itself (and its own card in Settings); only the frame\'s glow moves', () => {
  assert.ok(block.length > 2000, 'the @neon block is filled');
  assert.ok(block.includes('/* @neon:gen */') && block.includes('/* @neon:gen:end */'), 'the generated tokens');
  const body = block.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media \(prefers-color-scheme: dark\)\{/, '').replace(/@media \(prefers-reduced-motion: reduce\) \{/, '');
  const rules = body.replace(/@keyframes [\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  const selectors = [...rules.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1].trim()).filter(Boolean);
  assert.ok(selectors.length > 20);
  for (const sel of selectors) {
    for (const one of topLevel(sel)) {
      assert.ok(one.startsWith(':root[data-skin="neon"]') || one.startsWith('.board-preview[data-pv="neon"]'), `scoped: ${one}`);
    }
  }
  assert.deepEqual([...body.matchAll(/@keyframes ([\w-]+)/g)].map((m) => m[1]), ['nn-hum'], 'one animation: the frame\'s hum');
  assert.match(block, /\[data-boardid\]::after \{ animation: none; opacity: 0\.92; \}/, 'still with reduced motion');
  assert.doesNotMatch(body, /transition\s*:/);
});

test('Grand Theft: the sky (lib/neonSky.css) is its own, opacity and transform only, still with reduced motion', () => {
  const sky = readFileSync(new URL('../src/lib/neonSky.css', import.meta.url), 'utf8');
  assert.match(sky, /^\/\* Generated by ~\/rltheme-work\/tools\/neon-port\.py from Chess Arcade [0-9a-f]{7}/);
  const body = sky.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of body.matchAll(/@keyframes [\w-]+\s*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)) {
    for (const d of m[1].matchAll(/\{([^{}]*)\}/g)) {
      for (const prop of d[1].split(';').map((x) => x.split(':')[0].trim()).filter(Boolean)) {
        assert.ok(['transform', 'opacity', 'animation-timing-function', 'visibility'].includes(prop), `animated: ${prop}`);
      }
    }
  }
  assert.match(sky, /@media \(prefers-reduced-motion: reduce\)\{ #nn-sky i\{ animation-play-state:paused !important; \} \}/);
  assert.match(sky, /#nn-sky\{ display:none; \}/, 'hidden with any other theme');
  assert.match(sky, /:root\[data-skin="neon"\]:not\(\.has-custom-bg\):not\(\.no-skin-wall\) #nn-sky\{ display:block;/, 'and under your own picture');
  assert.doesNotMatch(sky, /data:image\/[a-z+]+;base64/, 'its pictures are files');
});

test('Grand Theft: every picture it names is in public/themes/neon/gt, and every file there is named', () => {
  const sky = readFileSync(new URL('../src/lib/neonSky.css', import.meta.url), 'utf8');
  const named = new Set([...(block + sky).matchAll(/url\("\/themes\/neon\/gt\/([^"]+)"\)/g)].map((m) => m[1]));
  const files = readdirSync(new URL('../public/themes/neon/gt/', import.meta.url)).filter((f) => !f.startsWith('.'));
  assert.deepEqual([...named].sort(), files.sort());
  for (const f of ['nn-photo-m.webp', 'nn-photo-t.webp', 'nn-photo-n.webp', 'nn-board.webp']) assert.ok(named.has(f), f);
  let total = 0;
  for (const f of files) {
    const { size } = statSync(new URL(`../public/themes/neon/gt/${f}`, import.meta.url));
    assert.ok(size < 400000, `${f}: ${size} bytes`);
    total += size;
  }
  assert.ok(total < 4.5e6, `all of it: ${total} bytes`);
});
