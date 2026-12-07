// A held theme (user, 2026-12-07: "the Grand Theft theme is going to be ongoing, but we can ship automatically the
// stained glass"): Grand Theft ships in the code, dormant, until its catch-up. One switch holds it: `held: true` on
// the theme (src/lib/skins.js), with its own piece set in HELD_PIECE_STYLES (src/lib/pieceStyles.js). Held means
// nobody can pick it or meet it: Settings > Themes and the Piece style row leave it out, and a saved choice of it,
// from anywhere (this device, a synced setting, the Game Review frame's look), quietly wears the default theme and
// that theme's set. Stained Glass and every other theme are untouched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { SKINS, SKIN_ORDER, SKIN_CHOICES, SKIN_HELD_FALLBACK, skinOf, skinId, skinMarks } from '../src/lib/skins.js';
import { DEFAULT_SETTINGS } from '../src/lib/settingsDefaults.js';
import {
  RL_PIECE_STYLES, HELD_PIECE_STYLES, PIECE_STYLE_ORDER, PIECE_THEMES, isPieceStyle, themePieceStyle, pieceStyleOf, withPieceStyle,
} from '../src/lib/pieceStyles.js';
import { PIECE_STYLE_DEFAULTS } from '../src/lib/pieceArt.gen.js';
import { boardColors, boardPieces, backgroundFor, applySkin } from '../src/lib/theme.js';
import { SKIN_SOUNDS } from '../src/lib/sound.js';

// arcadeLook.js's hook reads the store; currentLook doesn't (as tests/arcadeLook.test.mjs stands it in)
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '../store' && context.parentURL?.endsWith('/src/lib/arcadeLook.js')) {
      return { url: 'data:text/javascript,export const useStore = () => ({ state: { settings: {} } });', shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { currentLook } = await import('../src/lib/arcadeLook.js');

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const HELD = SKIN_ORDER.filter((id) => SKINS[id].held === true);

test('the switch: Grand Theft is held, and its own set with it; nothing else is', () => {
  assert.deepEqual(HELD, ['neon']);
  assert.deepEqual(Object.keys(SKINS).filter((id) => 'held' in SKINS[id]), ['neon'], 'only Grand Theft carries the flag');
  assert.deepEqual(HELD_PIECE_STYLES, ['neonPalms']);
  // each held theme's own set is held with it, and a held set is no worn theme's own
  for (const id of HELD) assert.ok(HELD_PIECE_STYLES.includes(PIECE_STYLE_DEFAULTS[id]), id);
  for (const id of SKIN_CHOICES) assert.ok(!HELD_PIECE_STYLES.includes(themePieceStyle(id)), id);
  // ported and kept, for the catch-up
  assert.ok(SKIN_ORDER.includes('neon') && RL_PIECE_STYLES.includes('neonPalms'));
  assert.equal(SKINS.neon.name, 'Grand Theft');
  // Stained Glass ships whole
  assert.equal(SKINS.glass.held, undefined);
  assert.equal(themePieceStyle('glass'), 'stainedGlass');
  assert.ok(isPieceStyle('stainedGlass'));
});

test('Settings > Themes: every theme but the held one, in Chess Arcade\'s order; the Piece style row likewise', () => {
  assert.deepEqual(SKIN_CHOICES, ['felt', 'hustler', 'bauhaus', 'gameboy', 'outerspace', 'drivethru', 'rose', 'chessbook', 'uptown', 'cards', 'glass']);
  assert.ok(!PIECE_STYLE_ORDER.includes('neonPalms'));
  assert.ok(PIECE_STYLE_ORDER.includes('stainedGlass'));
  assert.ok(!PIECE_THEMES.includes('neon'), 'no pick is kept for a held theme');
  // the cards and the set buttons are drawn from those lists, and nothing else lists themes there
  const view = read('../src/views/SettingsView.jsx');
  assert.match(view, /\{SKIN_CHOICES\.map\(\(id\) => \(/);
  assert.doesNotMatch(view, /SKIN_ORDER/);
  assert.match(view, /\{PIECE_STYLE_ORDER\.map\(\(key\) => \(/);
  assert.doesNotMatch(view, /neon|Grand Theft|Neon Palms/i);
});

test('a saved Grand Theft (this device, a synced setting) quietly wears the default theme, and nothing saved is rewritten', () => {
  assert.equal(SKIN_HELD_FALLBACK, DEFAULT_SETTINGS.skin);
  assert.equal(SKIN_HELD_FALLBACK, 'felt');
  const saved = Object.freeze({ skin: 'neon', pieceStyleBySkin: Object.freeze({ neon: 'neonPalms' }), backgrounds: Object.freeze({ neon: 'data:image/png;base64,AAAA', felt: 'data:image/png;base64,BBBB' }) });
  assert.equal(skinId(saved), 'felt');
  assert.equal(skinOf(saved), SKINS.felt);
  assert.equal(skinMarks(saved), undefined, 'the usual dots and rings');
  for (const face of ['light', 'dark']) {
    assert.deepEqual(boardColors(saved, face), boardColors({ skin: 'felt' }, face), face);
    assert.deepEqual(boardPieces(saved, face), boardPieces({ skin: 'felt' }, face), face);
  }
  assert.equal(pieceStyleOf(saved), themePieceStyle('felt'));
  assert.equal(backgroundFor(saved), 'data:image/png;base64,BBBB', 'the default theme\'s own picture, if there is one');
  assert.equal(SKIN_SOUNDS.neon, undefined, 'the built-in sounds, as Tournament Felt\'s');
  assert.equal(SKIN_SOUNDS.felt, undefined);
  // every other value reads as it always has
  assert.equal(skinId({ skin: 'glass' }), 'glass');
  assert.equal(skinId({ skin: 'nope' }), 'custom');
  assert.equal(skinId({}), 'custom');
  assert.equal(skinOf({ skin: 'nope' }), null);
});

test('a saved Neon Palms set, on any theme, draws that theme\'s own set; picking it changes nothing', () => {
  assert.equal(isPieceStyle('neonPalms'), false);
  for (const skin of PIECE_THEMES) {
    const s = { skin, pieceStyleBySkin: { [skin]: 'neonPalms' } };
    if (skin === 'custom') delete s.skin;
    assert.equal(pieceStyleOf(s), themePieceStyle(skin), skin);
    assert.equal(boardPieces(s, 'dark').set, themePieceStyle(skin), skin);
  }
  const s = { skin: 'glass', pieceStyleBySkin: { felt: 'minimalTwo' } };
  assert.deepEqual(withPieceStyle(s, 'glass', 'neonPalms'), { felt: 'minimalTwo' });
  assert.deepEqual(withPieceStyle(s, 'neon', 'default'), { felt: 'minimalTwo' }, 'nor for the held theme');
});

test('the page and the Game Review frame never wear it: <html> and the frame\'s look say Tournament Felt', () => {
  const props = new Map();
  const root = {
    dataset: {}, classList: { toggle() {} },
    style: { setProperty: (k, v) => props.set(k, v), removeProperty: (k) => props.delete(k) },
    removeAttribute: (a) => { delete root.dataset[a.replace(/^data-/, '').replace(/-(\w)/g, (_, c) => c.toUpperCase())]; },
  };
  globalThis.document = { documentElement: root, querySelector: () => null };
  globalThis.getComputedStyle = () => ({ getPropertyValue: (n) => props.get(n) ?? '' });
  try {
    for (const face of ['light', 'dark']) {
      const saved = { skin: 'neon', theme: face, pieceStyleBySkin: { neon: 'neonPalms', felt: 'neonPalms' } };
      root.dataset.theme = face;
      applySkin(saved, face);
      assert.equal(root.dataset.skin, 'felt', face);
      assert.equal(root.dataset.pset, themePieceStyle('felt'), face);
      for (const [k, v] of Object.entries(SKINS.felt[face])) if (k.startsWith('--')) assert.equal(props.get(k), v, `${face} ${k}`);
      const look = currentLook(saved);
      assert.equal(look.skin, 'felt', `${face}: the frame is handed Tournament Felt`);
      assert.equal(look.pieces, themePieceStyle('felt'), `${face}: and its set`);
      assert.equal(look.weather, undefined);
    }
    // Stained Glass, by contrast, is worn whole
    applySkin({ skin: 'glass' }, 'dark');
    assert.equal(root.dataset.skin, 'glass');
    assert.equal(root.dataset.pset, 'stainedGlass');
  } finally {
    delete globalThis.document;
    delete globalThis.getComputedStyle;
  }
});

test('the held theme\'s drawings are not pinned for offline; Stained Glass\'s are', () => {
  const src = read('../scripts/precache.mjs');
  assert.match(src, /for \(const s of Object\.values\(SKINS\)\) if \(s\.held === true\) SKIP_PATTERNS\.push\(new RegExp\(`\^\/themes\/\$\{s\.id\}\/`\)\);/);
  // the stylesheet's Grand Theft rules are all keyed on data-skin="neon" (tests/neonTheme.test.mjs), which the page
  // never wears (above), or on its Settings card, which is never drawn
  assert.ok(read('../src/styles.css').includes('/* @glass */'));
});
