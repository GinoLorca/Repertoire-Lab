// A game's CLAMP letters and ?? on its card (lib/clampCard).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardClamp, moveLabel, letterTitle, CLAMP_K } from '../src/lib/clampCard.js';
import { movesSig } from '../src/lib/reviewOnBoard.js';

const MOVES = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4', 'Nxe5', 'Qg5'];
// The engine's review of MOVES: b is one code a move ('k' book … 'x' blunder).
const rvOf = (b, at = 1000) => JSON.stringify({
  at, n: MOVES.length, h: movesSig(MOVES), d: 15, e: Array(MOVES.length + 1).fill('20').join(','), b, a: [80, 81],
});
const an = (A) => JSON.stringify({ v: 1, ...A });
const self = { id: 'me', name: 'Gino Lorca', kind: 'self' };
const gameWith = (gr, meta = {}) => ({ id: 'g1', moves: MOVES, meta: { white: 'Gino Lorca', black: 'Keith', ...meta }, gameReview: { note: '', ...gr } });

test('moveLabel: numbered as a scoresheet writes it', () => {
  assert.equal(moveLabel(1, 'e4'), '1. e4');
  assert.equal(moveLabel(2, 'e5'), '1... e5');
  assert.equal(moveLabel(23, 'Nbd2'), '12. Nbd2');
});

test('cardClamp: nothing on a game without a review', () => {
  const c = cardClamp({ id: 'g0', moves: MOVES, meta: {} }, self);
  assert.deepEqual(CLAMP_K.map((K) => c.letters[K.ch].length), [0, 0, 0, 0, 0]);
  assert.deepEqual(c.blunders, []);
  assert.equal(letterTitle(CLAMP_K[0], c.letters.C), 'Checks: not marked');
});

test('cardClamp: the letters on the game’s own moves, with notes and squares, in game order', () => {
  const c = cardClamp(gameWith({
    an: an({
      k: [[7, 'L', 'e5 was loose'], [3, 'C'], [7, 'L', 'twice'], [9, 'A'], [0, 'C'], [2, 'Z'], ['3', 'M'], [4, 'P', 'passed']],
      q: [[7, 'L', 'e5'], [7, 'L', 'zz'], [7, 'L', 'e5'], [4, 'P', 'd4']],
    }),
  }), self);
  assert.deepEqual(c.letters.C, [{ ply: 3, san: 'Nf3', note: '', squares: [], by: 'record' }]);
  assert.deepEqual(c.letters.L, [{ ply: 7, san: 'Nxe5', note: 'e5 was loose', squares: ['e5'], by: 'record' }], 'once a move; a bad square left out');
  assert.equal(c.letters.A.length, 0, 'past the last move: not this game’s');
  assert.equal(c.letters.M.length, 0, 'not a whole number: left out');
  assert.deepEqual(c.letters.P.map((x) => [x.ply, x.squares]), [[4, ['d4']]]);
  assert.equal(letterTitle(CLAMP_K[1], c.letters.L), 'Loose pieces & loose squares: 1 move marked');
});

test('cardClamp: the player’s blunders — a badge by hand first, then the engine’s unless taken off', () => {
  // White's moves are 1, 3, 5, 7; the engine calls 3, 5 and 7 blunders, and Black's 6.
  const rv = rvOf('kkxkxxxk');
  const c = cardClamp(gameWith({
    rv,
    an: an({ b: [[3, 'g'], [1, 'x']], n: [7] }),
  }), self);
  assert.deepEqual(c.blunders, [{ ply: 1, san: 'e4', by: 'record' }, { ply: 5, san: 'Bc4', by: 'review' }],
    '1: a ?? by hand; 3: a good move by hand over the engine’s ??; 7: taken off; 6: Black’s');
  assert.equal(c.me, 'white');
  // The same game as Black: its blunders are Black's.
  const b = cardClamp(gameWith({ rv }, { white: 'Keith', black: 'Gino Lorca' }), self);
  assert.deepEqual(b.blunders.map((x) => x.ply), [6]);
  // A review cleared since: its ?? are gone; one for other moves: not read.
  assert.deepEqual(cardClamp(gameWith({ rv, an: an({ rc: 2000 }) }), self).blunders, []);
  assert.deepEqual(cardClamp({ ...gameWith({ rv }), moves: MOVES.slice(0, 6) }, self).blunders, []);
});

test('cardClamp: Larry-Duet’s marks beside the record’s, the record’s standing where both marked', () => {
  const layer = {
    mk: {
      k: [[3, 'C', 'his check'], [5, 'A', 'the pin'], [4, 'P']],
      q: [[5, 'A', 'f7 e8'], [3, 'C', 'e8']],
      b: [[5, 'x'], [1, 'g'], [3, 'x']],
    },
  };
  const g = gameWith({ an: an({ k: [[3, 'C', 'mine']], b: [[3, 's']] }) });
  const c = cardClamp(g, self, layer);
  assert.deepEqual(c.letters.C, [{ ply: 3, san: 'Nf3', note: 'mine', squares: [], by: 'record' }]);
  assert.deepEqual(c.letters.A, [{ ply: 5, san: 'Bc4', note: 'the pin', squares: ['f7', 'e8'], by: 'duet' }]);
  assert.deepEqual(c.letters.P.map((x) => x.by), ['duet']);
  assert.deepEqual(c.blunders, [{ ply: 5, san: 'Bc4', by: 'duet' }], '3: the record’s best move stands over Larry-Duet’s ??');
  // Without the layer (a student's device, or signed out): only the record's.
  const plain = cardClamp(g, self);
  assert.equal(plain.letters.A.length, 0);
  assert.deepEqual(plain.blunders, []);
});

test('cardClamp: a coach’s review of a student’s game is what the card reads', () => {
  const student = { id: 'st', name: 'Keith', kind: 'student' };
  const body = JSON.stringify({ v: 1, gameReview: { note: '', an: an({ k: [[2, 'M', 'boxed in']] }), at: 50 } });
  const game = { id: 'g2', moves: MOVES, meta: { white: 'Gino', black: 'Keith' }, link: { origin: 'student' }, review: { body } };
  const c = cardClamp(game, student);
  assert.deepEqual(c.letters.M.map((x) => [x.ply, x.note]), [[2, 'boxed in']]);
  assert.equal(c.me, 'black');
});
