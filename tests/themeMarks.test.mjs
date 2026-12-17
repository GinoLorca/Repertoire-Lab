// The shared ground of the Stained Glass and Grand Theft ports (2026-12-07): LegalDots' `marks` (whose piece is
// picked, captures as corner wedges), the last move's to-square style, SKIN_ORDER that lists every theme there is,
// and skinMarks. Every theme that doesn't ask for them looks exactly as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks, createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Chess } from 'chess.js';
import { LAST_MOVE_STYLE, LAST_MOVE_TO_STYLE, captureCorners } from '../src/lib/legalMoves.js';
import { SKINS, SKIN_ORDER, skinMarks } from '../src/lib/skins.js';

const { transformSync } = createRequire(import.meta.resolve('vite/package.json'))('esbuild');
registerHooks({
  load(url, context, next) {
    if (!url.endsWith('.jsx')) return next(url, context);
    const { code } = transformSync(readFileSync(fileURLToPath(url), 'utf8'), { loader: 'jsx', format: 'esm', jsx: 'transform' });
    return { format: 'module', source: code, shortCircuit: true };
  },
});
const { default: LegalDots } = await import('../src/components/LegalDots.jsx');

const QUEEN = '4k2r/ppp2pbp/1n6/3q4/r2Q4/8/PPP2PPP/R3KBNR w KQk - 0 1';
const draw = (fen, square, marks, boardWidth = 480, orientation = 'white') => renderToStaticMarkup(React.createElement(LegalDots, {
  game: new Chess(fen), square, boardWidth, orientation, marks,
}));
const count = (html, re) => (html.match(re) ?? []).length;

test('marks: the side of the picked piece on the overlay, captures as corner wedges, quiet moves as dots', () => {
  const plain = draw(QUEEN, 'd4', null);
  const html = draw(QUEEN, 'd4', { side: true, corners: true });
  assert.match(html, /^<svg class="legal-dots marked" data-pick="w" width="480"/);
  const g = new Chess(QUEEN);
  const moves = [...new Map(g.moves({ square: 'd4', verbose: true }).map((mv) => [mv.to, mv])).values()];
  const caps = moves.filter((mv) => mv.captured).length;
  assert.ok(caps >= 2);
  assert.equal(count(html, /<g class="ld-cap">/g), caps, 'one group per capture');
  assert.equal(count(html, /<path /g), caps * 2, 'its edge and its glass');
  assert.equal(count(html, /<circle /g), moves.length - caps, 'a dot on each quiet move');
  assert.equal(count(html, /var\(--legal-ring/g), 0, 'no rings');
  assert.equal(count(plain, /<circle /g), moves.length, 'without marks: every move a circle, as before');
  const black = draw(QUEEN.replace(' w ', ' b '), 'd5', { side: true, corners: true }, 362, 'black');
  assert.match(black, /^<svg class="legal-dots marked" data-pick="b"/);
});

test('marks without corners keep the rings; without side there is no data-pick', () => {
  const html = draw(QUEEN, 'd4', { corners: false, side: false });
  assert.match(html, /^<svg class="legal-dots marked" width="480"/);
  assert.equal(count(html, /<path /g), 0);
  assert.ok(count(html, /var\(--legal-ring/g) >= 2);
});

test('marks.foot (Dino Land): a quiet move is a little footprint, toes up, at a third of the square; captures stay corners', () => {
  const html = draw(QUEEN, 'd4', { corners: true, foot: true });
  const g = new Chess(QUEEN);
  const moves = [...new Map(g.moves({ square: 'd4', verbose: true }).map((mv) => [mv.to, mv])).values()];
  const caps = moves.filter((mv) => mv.captured).length;
  assert.equal(count(html, /<g class="ld-foot"/g), moves.length - caps, 'a footprint on each quiet move');
  assert.equal(count(html, /<ellipse /g), (moves.length - caps) * 4, 'a heel and three toes');
  assert.equal(count(html, /<circle /g), 0, 'no dots');
  assert.equal(count(html, /<g class="ld-cap">/g), caps, 'captures: corners');
  assert.match(html, /style="fill:var\(--legal-foot, [^)]+\)\);stroke:var\(--legal-foot-halo, none\)"/);
  // on a 480 board (60 px squares) the print's box is 34% of the square tall: scale 0.7846 (60 * .34 / 26)
  assert.match(html, /scale\(0\.78462\)/);
  // and without foot, a theme's marks draw dots, as before
  assert.equal(count(draw(QUEEN, 'd4', { corners: true }), /<g class="ld-foot"/g), 0);
});

test('captureCorners: four right-angled wedges in the square\'s corners', () => {
  assert.equal(captureCorners(0, 0, 100, 0.3), 'M0 0h30L0 30Z M100 0v30L70 0Z M100 100h-30L100 70Z M0 100v-30L30 100Z');
});

test('the last move\'s to-square: its own wash and edge if a theme sets them, else exactly the last move\'s', () => {
  assert.equal(LAST_MOVE_TO_STYLE.backgroundColor, LAST_MOVE_STYLE.backgroundColor.replace('var(--last-move-wash,', 'var(--last-move-wash-to, var(--last-move-wash,') + ')');
  assert.equal(LAST_MOVE_TO_STYLE.boxShadow, 'var(--last-move-edge-to, var(--last-move-edge, none))');
  // and only the themes that ask for it get it (Board): every other theme's square keeps LAST_MOVE_STYLE's very string
  assert.deepEqual(Object.keys(SKINS).filter((id) => SKINS[id].lastMoveTo), ['glass', 'neon']);
  const board = readFileSync(new URL('../src/components/Board.jsx', import.meta.url), 'utf8');
  assert.match(board, /\[lastMove\.to\]: \{ \.\.\.\(lastToOwn \? LAST_MOVE_TO_STYLE : LAST_MOVE_STYLE\) \}/);
  assert.match(board, /const lastToOwn = !!SKINS\[skinId\(state\.settings\)\]\?\.lastMoveTo;/);
});

test('SKIN_ORDER lists the themes present, in Chess Arcade\'s order; skinMarks is a theme\'s own', () => {
  const ORDER = ['felt', 'hustler', 'bauhaus', 'gameboy', 'outerspace', 'drivethru', 'rose', 'chessbook', 'uptown', 'cards', 'glass', 'neon', 'dino'];
  assert.deepEqual(SKIN_ORDER, ORDER.filter((id) => Object.hasOwn(SKINS, id)));
  for (const id of Object.keys(SKINS)) assert.ok(SKIN_ORDER.includes(id), `${id} is offered`);
  // (a held theme, Grand Theft until its catch-up, is worn as the default theme: tests/heldThemes.test.mjs)
  for (const id of SKIN_ORDER.filter((x) => !SKINS[x].held)) assert.equal(skinMarks({ skin: id }), SKINS[id].marks, id);
  assert.equal(skinMarks({ skin: 'nope' }), undefined);
  for (const id of ['felt', 'hustler', 'bauhaus', 'gameboy', 'outerspace', 'drivethru', 'rose', 'chessbook', 'uptown', 'cards']) {
    assert.equal(SKINS[id].marks, undefined, `${id}: the usual dots and rings`);
    assert.equal(SKINS[id].boardArt, undefined, `${id}: painted squares`);
  }
});
