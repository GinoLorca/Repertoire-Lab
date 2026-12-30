import test from 'node:test';
import assert from 'node:assert/strict';
import {
  standingOf, standingText, standingNote, lettersWhy, asked,
} from '../src/lib/duet/standing.js';
import { gameMoves } from '../src/lib/duet/sending.js';
import { cleanCheckIn } from '../src/lib/duet/protocol.js';

const MOVES = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6'];
const NOW = 1765580000000;
const HOUR = 3600e3;
const games = Array.from({ length: 6 }, (_, i) => ({ id: `g${i}`, moves: MOVES, meta: {} }));
const id = (i) => asked(games[i]).id;
const s = gameMoves(games[0]).s;
const auth = { user: 'TestCoach', token: 'x' };
const desk = (q = [], more = {}) => ({ desk: true, rq: new Map(), hb: cleanCheckIn({ v: 1, at: NOW, st: 'idle', cv: 1, q, d: [], ...more }) });

test('how many of a player’s games are analysed, and where the rest are', () => {
  const marks = {
    [id(0)]: { a: 5, s, x: 6, t: 7 }, // ready
    [id(1)]: { a: 5, s, x: 6, t: 7, u: 6, ut: 8 }, // hidden: analysed all the same
    [id(2)]: { a: 5, s },
    [id(3)]: { a: 5, s },
    [id(4)]: { a: 5, s },
  };
  const look = desk([[id(2), 'working', NOW, '', 'deep'], [id(3), 'failed', NOW, 'checks', 'deep'], [id(4), 'queued', NOW, '', 'deep']]);
  const list = [...games, { id: 'photo', moves: [], meta: {} }, { id: 'short', moves: ['e4', 'e5'], meta: {} }];
  const got = standingOf(list, marks, look);
  assert.deepEqual(got, {
    games: 6, done: 2, working: 1, waiting: 2, front: 0, stopped: 1, cant: 2,
  });
  assert.equal(standingText(got), '2 of 6 analysed · 1 being analysed now · 2 waiting · 1 failed · 2 can’t be analysed');
  // the ones waiting are at the front
  const front = standingOf(games.slice(0, 5), { ...marks, [id(4)]: { a: 5, s, p: 5 } }, look);
  assert.equal(standingText(front), '2 of 5 analysed · 1 being analysed now · 1 waiting, next in line · 1 failed');
  // everything done: only that
  assert.equal(standingText(standingOf(games.slice(0, 2), marks, look)), '2 of 2 analysed');
  // a device that isn't signed in knows what was found, and nothing of the Mac's line
  assert.equal(standingText(standingOf(games, marks, null)), '2 of 6 analysed · 4 waiting');
  // the moves corrected since: to be done again
  assert.equal(standingOf([{ ...games[0], moves: [...MOVES, 'O-O'] }], marks, look).waiting, 1);
});

test('what holds them up, in a line: nothing when nothing does', () => {
  const some = { waiting: 3, working: 0 };
  const note = (look, st = some, a = auth) => standingNote(st, { auth: a, look, now: NOW });
  assert.match(note(null, some, null), /^This device isn’t signed in to Lichess/);
  assert.equal(note(null), '', 'not looked yet');
  assert.match(note({ desk: false }), /aren’t on the Lichess account signed in here \(TestCoach\)\.$/);
  assert.equal(note({ ...desk(), err: 'Lichess asked to slow down.' }), 'Lichess asked to slow down.');
  assert.equal(note(desk()), '', 'the Mac is on: they’re coming');
  assert.match(note(desk([], { at: NOW - 72 * HOUR })), /^Your Mac last checked in 3 days ago\./);
  assert.equal(note(desk([], { at: NOW - 72 * HOUR }), { waiting: 0, working: 0 }), '', 'none waits');
  assert.equal(note({ ...desk(), pz: { on: 1, at: NOW } }), 'Reviews are paused on your Mac’s switch.');
  assert.match(note(desk([], { st: 'paused' })), /^Your Mac has paused reviews/);
  assert.match(note({ desk: true, rq: new Map(), hb: null }), /hasn’t checked in/);
});

test('why a game’s letters are empty', () => {
  const why = (key, more = {}) => lettersWhy({
    key, moves: gameMoves(games[0]), whose: 'Ana’s', ...more,
  });
  for (const k of ['soon', 'sent', 'queued', 'changed']) assert.equal(why(k), 'Not analysed yet', k);
  assert.equal(why('working'), 'Being analysed now');
  assert.equal(why('done'), 'Analysed: on its way here');
  for (const k of ['failed', 'refused', 'lost']) assert.equal(why(k), 'Couldn’t be analysed', k);
  assert.equal(why('undone'), 'You hid its analysis');
  assert.equal(why('added'), 'Analysed: no letters on Ana’s moves');
  assert.equal(why('added', { found: true }), 'Analysed: its letters were taken off');
  assert.match(why('added', { where: 'signin' }), /sign in to Lichess here/);
  assert.match(why('added', { where: 'account' }), /another Lichess account/);
  assert.match(why('added', { where: 'fetch' }), /still to be fetched/);
  const cant = (moves, more = {}) => lettersWhy({ key: 'none', moves: gameMoves({ moves, meta: {}, ...more }), whose: 'your' });
  assert.equal(cant(['e4', 'e5']), 'Too short to analyse');
  assert.equal(cant(['e4', 'e5', 'Ke3', 'Nc6']), 'Not analysed: a move in it isn’t legal');
  assert.equal(cant(MOVES, { startFen: '4k3/8/8/8/8/8/8/4K2R w K - 0 1' }), 'Not analysed: it starts from a set-up position');
});
