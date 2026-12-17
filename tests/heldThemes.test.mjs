// A held theme: one switch, `held: true` on a theme (src/lib/skins.js) with its own piece set in HELD_PIECE_STYLES
// (src/lib/pieceStyles.js), keeps a ported theme in the code but never offered or worn (Grand Theft was held from
// 2026-12-07, the user: "the Grand Theft theme is going to be ongoing", until its catch-up on 2026-12-09). Nothing is
// held now: every theme is offered and worn, Grand Theft and its Neon Palms set with the rest. The switch stays for
// the next theme that needs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { SKINS, SKIN_ORDER, SKIN_CHOICES, SKIN_HELD_FALLBACK, skinOf, skinId, skinMarks } from '../src/lib/skins.js';
import { DEFAULT_SETTINGS } from '../src/lib/settingsDefaults.js';
import {
  HELD_PIECE_STYLES, PIECE_STYLE_ORDER, PIECE_THEMES, isPieceStyle, themePieceStyle, pieceStyleOf, withPieceStyle,
} from '../src/lib/pieceStyles.js';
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

test('the switch: nothing is held now, Grand Theft and its set included', () => {
  assert.deepEqual(HELD, []);
  assert.deepEqual(Object.keys(SKINS).filter((id) => 'held' in SKINS[id]), [], 'no theme carries the flag');
  assert.deepEqual(HELD_PIECE_STYLES, []);
  assert.equal(SKIN_HELD_FALLBACK, DEFAULT_SETTINGS.skin, 'the switch is still there for the next held theme');
  assert.equal(SKINS.neon.name, 'Grand Theft');
  assert.equal(themePieceStyle('neon'), 'neonPalms');
  assert.ok(isPieceStyle('neonPalms') && isPieceStyle('stainedGlass'));
});

test('Settings > Themes: every theme, in Chess Arcade\'s order; the Piece style row likewise', () => {
  assert.deepEqual(SKIN_CHOICES, ['felt', 'hustler', 'bauhaus', 'gameboy', 'outerspace', 'drivethru', 'rose', 'chessbook', 'uptown', 'cards', 'glass', 'neon', 'dino']);
  assert.deepEqual(SKIN_CHOICES, SKIN_ORDER);
  assert.ok(PIECE_STYLE_ORDER.includes('neonPalms') && PIECE_STYLE_ORDER.includes('stainedGlass'));
  assert.ok(PIECE_THEMES.includes('neon'), 'a pick is kept for Grand Theft');
  // the cards and the set buttons are drawn from those lists
  const view = read('../src/views/SettingsView.jsx');
  assert.match(view, /\{SKIN_CHOICES\.map\(\(id\) => \(/);
  assert.doesNotMatch(view, /SKIN_ORDER/);
  assert.match(view, /\{PIECE_STYLE_ORDER\.map\(\(key\) => \(/);
});

test('a saved Grand Theft (this device, a synced setting) is worn, with its own marks, set and sounds', () => {
  const saved = Object.freeze({ skin: 'neon', backgrounds: Object.freeze({ neon: 'data:image/png;base64,AAAA', felt: 'data:image/png;base64,BBBB' }) });
  assert.equal(skinId(saved), 'neon');
  assert.equal(skinOf(saved), SKINS.neon);
  assert.deepEqual(skinMarks(saved), { corners: true });
  for (const face of ['light', 'dark']) assert.equal(boardPieces(saved, face).set, 'neonPalms', face);
  assert.equal(pieceStyleOf(saved), 'neonPalms');
  assert.equal(backgroundFor(saved), 'data:image/png;base64,AAAA', 'its own picture');
  assert.equal(SKIN_SOUNDS.neon.move, '/sounds/themes/neon/move.mp3');
  assert.notDeepEqual(boardColors(saved, 'dark'), boardColors({ skin: 'felt' }, 'dark'), 'its own board colors');
  assert.equal(skinId({ skin: 'nope' }), 'custom');
  assert.equal(skinId({}), 'custom');
});

test('the Neon Palms set can be picked for any theme', () => {
  for (const skin of PIECE_THEMES) {
    const s = { skin, pieceStyleBySkin: { [skin]: 'neonPalms' } };
    if (skin === 'custom') delete s.skin;
    assert.equal(pieceStyleOf(s), 'neonPalms', skin);
  }
  assert.deepEqual(withPieceStyle({ skin: 'glass', pieceStyleBySkin: {} }, 'glass', 'neonPalms'), { glass: 'neonPalms' });
});

test('the page and the Game Review frame wear it: <html> and the frame\'s look say Grand Theft', () => {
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
      const saved = { skin: 'neon', theme: face };
      root.dataset.theme = face;
      applySkin(saved, face);
      assert.equal(root.dataset.skin, 'neon', face);
      assert.equal(root.dataset.pset, 'neonPalms', face);
      for (const [k, v] of Object.entries(SKINS.neon[face])) if (k.startsWith('--')) assert.equal(props.get(k), v, `${face} ${k}`);
      const look = currentLook(saved);
      assert.equal(look.skin, 'neon', `${face}: the frame is handed Grand Theft`);
      assert.equal(look.pieces, 'neonPalms', `${face}: and its set`);
    }
  } finally {
    delete globalThis.document;
    delete globalThis.getComputedStyle;
  }
});

test('offline: a held theme\'s drawings would not be pinned; Grand Theft\'s photographs are fetched when worn', () => {
  const src = read('../scripts/precache.mjs');
  assert.match(src, /for \(const s of Object\.values\(SKINS\)\) if \(s\.held === true\) SKIP_PATTERNS\.push\(new RegExp\(`\^\/themes\/\$\{s\.id\}\/`\)\);/);
  assert.match(src, /SKIP_PATTERNS\.push\(\/\^\\\/themes\\\/neon\\\/gt\\\/\/\);/);
});
