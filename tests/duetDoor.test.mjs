import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync, strToU8 } from 'fflate';
import { readPacket, doorCheck, unpack, hasCode } from '../src/lib/duet/door.js';
import { duetRecords, withLayer, linesFrom, markCount } from '../src/lib/duet/apply.js';
import { fnvHex } from '../src/lib/duet/protocol.js';
import { insightGames } from '../src/lib/gameReviewBridge.js';

const ITAL = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6'];
const MV = 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6';
const RV = `**White:** Ana R. · **Black:** Theo M. · Spring Scholastic\n\nA calm Italian. After 3.Bc4 the bishop eyes f7, and 4.c3 prepares d4. ${'Both sides developed sensibly; the key moment was choosing between d3 and d4 on move five. '.repeat(2)}`;
const MK = () => ({
  l: [[6, 'd2d4', 'e5d4']],
  c: [[5, 'The bishop aims at f7.'], [[6, 'd2d4'], 'The sharper try.']],
  m: [[5, 'Gc4f7', 'Rf7']],
  b: [[8, 'i']],
  k: [[5, 'A', 'The bishop lines up on f7']],
  q: [[5, 'A', 'f7']],
  o: [[6, 'L', 'f7 is guarded only by the king']],
  t: [[[4], 'fork', 'w', 'm', 'c4f7', 'f7', 'A chance to hit f7']],
  h: [[[6, 'd2d4'], 'g']],
});
const packet = (over = {}) => ({
  v: 1, id: 'r_k3x9q0', x: 1765600000000, ac: 'coachgino', me: 'w', n: 8, mv: MV, s: fnvHex(MV), pk: 'deep', en: 'Stockfish 18', at: 1765599000000, rq: 1765580000000, rv: RV, mk: MK(), ...over,
});
const pack = (o) => {
  const b = gzipSync(strToU8(JSON.stringify(o)));
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const rec = (o, extra = {}) => ({ v: 1, id: o.id, x: o.x, h: '00000000', d: pack(o), ...extra });
const read = (o) => readPacket(rec(o));
const door = (o, opts = {}) => doorCheck(read(o).P, { moves: ITAL, me: 'w', account: 'CoachGino', ...opts });

test('unpacking: gzip in base64url, nothing else', () => {
  assert.deepEqual(unpack(pack({ a: 1, b: 'é' })), { a: 1, b: 'é' });
  assert.equal(unpack('not base64!'), null);
  assert.equal(unpack('aGVsbG8gd29ybGQgaGVsbG8gd29ybGQ'), null, 'not gzip');
});

test('the form: a full analysis only, every field as Chess Arcade writes it', () => {
  const { P } = read(packet());
  assert.equal(P.id, 'r_k3x9q0');
  assert.equal(P.mk.c.length, 2);
  assert.equal(readPacket(rec(packet(), { x: 5 })).bad.code, 'form', 'the marker and the packet disagree');
  assert.equal(read(packet({ pk: 'light' })).bad.code, 'form');
  assert.equal(read(packet({ pk: 'tactics' })).bad.code, 'form');
  assert.equal(read(packet({ rv: 'too short' })).bad.code, 'size');
  assert.equal(read(packet({ s: '00000000' })).bad.code, 'form');
  assert.equal(read(packet({ mk: { ...MK(), z: [] } })).bad.code, 'form', 'a field it doesn’t have');
  assert.equal(read(packet({ mk: { ...MK(), b: [[8, 'xx']] } })).bad.code, 'form');
  assert.equal(read(packet({ id: 'abcdefgh' })).bad.code, 'form', 'not a Repertoire Lab game');
});

test('the door: the right game, its side, legal, known marks, the limits, the words', () => {
  assert.deepEqual(door(packet()), { ok: true, code: '', say: '' });
  assert.equal(door(packet(), { account: 'someoneelse' }).code, 'acct');
  assert.equal(door(packet(), { me: 'b' }).code, 'game');
  assert.equal(door(packet(), { moves: [...ITAL.slice(0, 7), 'd6'] }).code, 'moves');
  assert.equal(door(packet({ mk: { ...MK(), b: [[9, 'x']] } })).code, 'ply');
  assert.equal(door(packet({ mk: { ...MK(), l: [[6, 'd2d5']], c: [[5, 'x']], h: [] } })).code, 'line', 'an illegal side line');
  assert.equal(door(packet({ mk: { ...MK(), l: [[6, 'c2c3']], c: [[5, 'x']], h: [] } })).code, 'line', 'the game’s own move as a side line');
  assert.equal(door(packet({ mk: { ...MK(), k: [[6, 'A']], q: [] } })).code, 'marks', 'a letter of yours on their move');
  assert.equal(door(packet({ mk: { ...MK(), o: [[5, 'L']] } })).code, 'marks', 'a letter of theirs on your move');
  assert.equal(door(packet({ mk: { ...MK(), t: [[[5], 'fork', 'w', 'm', 'c4f7', 'f7', '']] } })).code, 'marks', 'a tactic on its own side’s move');
  assert.equal(door(packet({ mk: { ...MK(), b: [[8, 's']] } })).code, 'codes', '“best” is the engine’s, not Larry-Duet’s');
  assert.equal(door(packet({ mk: { ...MK(), k: [[5, 'Z']], q: [] } })).code, 'codes');
  assert.equal(door(packet({ mk: { ...MK(), t: [[[4], 'notATactic', 'w', 'm', '', '', '']] } })).code, 'codes');
  assert.equal(door(packet({ mk: { ...MK(), m: [[5, 'Gc4c4', '']] } })).code, 'squares');
  assert.equal(door(packet({ mk: { ...MK(), c: [[5, 'one'], [5, 'two']] } })).code, 'marks', 'a slot used twice');
  assert.equal(door(packet({ mk: { ...MK(), m: [[5, 'Gc4f7 Gc4e6 Gc4d5 Gc4b5', '']] } })).code, 'count', 'four arrows on one move');
  assert.equal(door(packet({ mk: { ...MK(), b: [[1, 'x'], [2, 'x'], [3, 'x'], [4, 'x'], [5, 'x'], [6, 'x'], [7, 'x'], [8, 'x']].concat(Array.from({ length: 13 }, (_, i) => [i + 1, 'm'])) } })).code, 'ply', 'badges past the game’s last move');
  assert.equal(door(packet({ mk: { ...MK(), c: [[5, 'See https://example.com']] } })).code, 'html');
  assert.equal(door(packet({ mk: { ...MK(), c: [[5, 'Bad <b>bold</b>']] } })).code, 'html');
  assert.equal(door(packet({ mk: { ...MK(), c: [[5, 'emoji 😀 here']] } })).code, 'text');
  assert.equal(door(packet({ rv: RV.replace('**White:** ', 'White: ') })).code, 'form', 'the review’s heading line');
  assert.ok(!hasCode('Played on lichess.org and chess.com'));
});

test('the layer as records: its marks and its written review, nothing of the game’s', () => {
  const { P } = read(packet());
  const r = duetRecords(P);
  const A = JSON.parse(r.an);
  assert.deepEqual(Object.keys(A), ['v', 'l', 'c', 'm', 'b', 'k', 'q', 't', 'h', 'o']);
  assert.equal(r.lr, RV);
  assert.equal(r.note, '');
  assert.equal(markCount(P), 10);
});

test('beside the coach’s own, for reading: theirs stands, Larry-Duet’s words after a comment, nothing twice', () => {
  const { P } = read(packet());
  const coach = JSON.stringify({ v: 1, l: [], c: [[5, 'My note on Bc4.']], m: [[5, 'Rc4f7', '']], b: [[8, 'x']], k: [], q: [], t: [] });
  const A = JSON.parse(withLayer(coach, P));
  assert.equal(A.c.find((x) => x[0] === 5)[1], 'My note on Bc4.\nThe bishop aims at f7.');
  assert.deepEqual(A.m.find((x) => x[0] === 5), [5, 'Rc4f7', 'Rf7'], 'an arrow already drawn there isn’t drawn again');
  assert.deepEqual(A.b, [[8, 'x']], 'the coach’s badge stands');
  assert.equal(A.k.length, 1);
  assert.equal(A.t.length, 1);
  assert.equal(withLayer(withLayer(coach, P), P), withLayer(coach, P), 'twice: the same');
  assert.equal(withLayer(coach, null), coach, 'no layer: the record as it is');
  // the coach's record itself is untouched
  assert.equal(JSON.parse(coach).c[0][1], 'My note on Bc4.');
});

test('the lines it suggests from a position, with the comment on them', () => {
  const { P } = read(packet());
  assert.deepEqual(linesFrom(P, 6), [{ ply: 6, uci: ['d2d4', 'e5d4'], note: 'The sharper try.' }]);
  assert.deepEqual(linesFrom(P, 5), []);
});

test('a player’s CLAMP and Tactics: Larry-Duet’s with the coach’s on the coach’s device, none without it', () => {
  const { P } = read(packet());
  const player = { id: 'ana', name: 'Ana R.', kind: 'student', profile: {}, games: [{ id: 'a1', name: 'x', moves: ITAL, meta: { color: 'white' }, comments: {}, badges: {} }] };
  assert.equal(insightGames(player).games.length, 0, 'nothing marked: not in the tabs');
  const withIt = insightGames(player, { layerOf: (g) => (g.id === 'a1' ? P : null) });
  assert.equal(withIt.games.length, 1);
  assert.ok(withIt.games[0].clamp && withIt.games[0].tactics);
  assert.equal(player.games[0].gameReview, undefined, 'the game itself untouched');
});
