import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toFetch, findIn, ofStudy, fateOf, takenMark, refusedMark, lostMarks, tried, givenUp, newestOf, answered,
  wholeOf, SINGLY, WHOLE_PER_LOOK, ROWS_PER_LOOK, WHOLE_AGAIN, TRIES, TRIED_FOR, TRY_LATER,
} from '../src/lib/duet/receiving.js';
import { libraryGames, statusOf } from '../src/lib/duet/sending.js';
import { cleanCheckIn } from '../src/lib/duet/protocol.js';

// An invented library: Ana's games, newest first.
const MOVES = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6'];
const ana = { id: 'ana', name: 'Ana R.', kind: 'student', profile: {} };
const library = (n) => libraryGames([{ ...ana, games: Array.from({ length: n }, (_, i) => ({ id: `g${i}`, moves: MOVES, date: Date.UTC(2026, 10, 28) - i * 864e5, meta: { color: 'white' } })) }]);
const DAY = 864e5;
const NOW = 1765580000000;
const ASKED = NOW - 5 * DAY;
const S1 = 'Reviews1';
const S2 = 'Reviews2';
const chapter = (i) => `Chap${String(i).padStart(4, '0')}`;
const asked = (games) => Object.fromEntries(games.map((g) => [g.id, { a: ASKED, s: g.moves.s }]));
// The i-th game's delivery, the last the newest.
const row = (g, i, s = S1) => [g.id, NOW - 3 * DAY + i * 6e4, s, chapter(i)];
const desk = ({ d = [], q = [], parts, st = 'idle', at = NOW, rq = new Map() } = {}) => ({ rq, hb: cleanCheckIn({ v: 1, at, st, cv: 1, q, d, ...(parts ? { parts } : {}) }) });
const none = { w: {}, t: {} };
const fetchFor = (o) => toFetch({ held: new Map(), studies: [S1, S2], read: none, now: NOW, ...o });

test('a few deliveries: one by one, the newest first; what is known never again', () => {
  const G = library(6);
  const marks = asked(G);
  const D = G.slice(0, 4).map((g, i) => row(g, i));
  marks[G[0].id] = { ...marks[G[0].id], x: D[0][1], t: NOW }; // added
  marks[G[1].id] = { ...marks[G[1].id], f: D[1][1], ft: NOW, fc: 'form' }; // refused
  const held = new Map([[G[0].id, { x: D[0][1] }]]);
  const p = fetchFor({ games: G, marks, held, desk: desk({ d: D, q: G.slice(4).map((g) => [g.id, 'queued', NOW, '', 'deep']) }) });
  assert.deepEqual(p.rows.map((r) => r.id), [G[3].id, G[2].id]);
  assert.deepEqual(p.rows[0], { id: G[3].id, x: D[3][1], s: S1, c: chapter(3), known: false });
  assert.deepEqual([p.whole, p.more, p.strangers], [[], false, []], 'the rest are in the Mac’s line: nothing to look for');
});

test('many at once: their study read whole, in one go', () => {
  const G = library(SINGLY + 2);
  const few = fetchFor({ games: G, marks: asked(G), desk: desk({ d: G.slice(0, SINGLY).map((g, i) => row(g, i)), q: G.slice(SINGLY).map((g) => [g.id, 'queued', NOW, '', 'deep']) }) });
  assert.equal(few.rows.length, SINGLY);
  const many = fetchFor({ games: G, marks: asked(G), desk: desk({ d: G.map((g, i) => row(g, i)) }) });
  assert.equal(many.rows.length, 0);
  assert.deepEqual(many.whole.map((w) => [w.s, w.rows.length]), [[S1, SINGLY + 2]]);
});

test('finished while the app was closed, and gone from the list: the studies say how many they hold', () => {
  const G = library(56);
  const D = G.map((g, i) => row(g, i));
  const list = D.slice(-30); // the check-in lists the last 30
  const parts = [[S1, 56, D[55][1]]];
  const p = fetchFor({ games: G, marks: asked(G), desk: desk({ d: list, parts }) });
  assert.deepEqual(p.whole.map((w) => w.s), [S1]);
  // read: nothing more until the Mac adds some
  const marks = Object.fromEntries(G.map((g, i) => [g.id, { a: ASKED, s: g.moves.s, x: D[i][1], t: NOW, c: `${S1}/${D[i][3]}` }]));
  const more = [...G, ...libraryGames([{ ...ana, games: [{ id: 'new', moves: MOVES, meta: {} }, { id: 'new2', moves: MOVES, meta: {} }] }])];
  const held = new Map(G.map((g, i) => [g.id, { x: D[i][1] }]));
  for (const g of more.slice(56)) marks[g.id] = { a: ASKED, s: g.moves.s };
  const read = { w: { [S1]: [56, D[55][1], NOW] }, t: {} };
  assert.deepEqual(fetchFor({ games: more, marks, held, read, desk: desk({ d: list, parts }) }).whole, [], 'asked for, nowhere yet: but nothing unread is there');
  // one more, and listed: read by itself
  const one = [more[56].id, NOW - 1e3, S1, 'ChapNew1'];
  const q = fetchFor({ games: more, marks, held, read, desk: desk({ d: [...list.slice(1), one], parts: [[S1, 57, one[1]]] }) });
  assert.deepEqual([q.rows.map((r) => r.id), q.whole], [[more[56].id], []]);
  // two more, one of them not listed: the study again
  const r = fetchFor({ games: more, marks, held, read, desk: desk({ d: [one], parts: [[S1, 58, one[1]]] }) });
  assert.deepEqual(r.whole.map((w) => w.s), [S1]);
  // its count the same (older ones taken out), but something newer in it than is listed
  assert.equal(fetchFor({ games: more, marks, held, read, desk: desk({ d: [], parts: [[S1, 56, NOW]] }) }).whole.length, 1);
  // everything accounted for: nothing read, however many it holds
  assert.equal(fetchFor({ games: G, marks, held, read: none, desk: desk({ d: list, parts }) }).whole.length, 0);
});

test('a check-in that doesn’t count its studies: each read once, then every few hours while a game is missing', () => {
  const G = library(40);
  const D = G.map((g, i) => row(g, i));
  const go = (read, now = NOW, marks = asked(G)) => fetchFor({ games: G, marks, read, now, desk: desk({ d: D.slice(-3) }) }).whole.map((w) => w.s);
  assert.deepEqual(go(none), [S2, S1], 'the newest study first');
  const read = { w: { [S1]: [40, 1, NOW], [S2]: [0, 0, NOW] }, t: {} };
  assert.deepEqual(go(read), []);
  assert.deepEqual(go(read, NOW + WHOLE_AGAIN), [S2, S1]);
  // games never asked for (a new library): looked for once, not every few hours
  assert.deepEqual(go(none, NOW, {}), [S2, S1]);
  assert.deepEqual(go(read, NOW + WHOLE_AGAIN, {}), []);
});

test('no more than a few studies in one look', () => {
  const G = library(3);
  const studies = Array.from({ length: WHOLE_PER_LOOK + 2 }, (_, i) => `Reviews${i + 1}`);
  const p = fetchFor({ games: G, marks: asked(G), studies, desk: desk() });
  assert.equal(p.whole.length, WHOLE_PER_LOOK);
  assert.equal(p.whole[0].s, `Reviews${WHOLE_PER_LOOK + 2}`);
  assert.equal(p.more, true);
});

test('another of the coach’s devices took them in: fetched for this one too, unless hidden since', () => {
  const G = library(4);
  const D = G.map((g, i) => row(g, i));
  const marks = Object.fromEntries(G.map((g, i) => [g.id, { a: ASKED, s: g.moves.s, x: D[i][1], t: NOW - DAY, c: `${S1}/${D[i][3]}` }]));
  marks[G[1].id] = { ...marks[G[1].id], u: D[1][1], ut: NOW };
  marks[G[2].id] = { ...marks[G[2].id], s: 'ffffffff' }; // its moves were changed since
  const held = new Map([[G[3].id, { x: D[3][1] }]]);
  const p = fetchFor({ games: G, marks, held, desk: desk({ d: D }) });
  assert.deepEqual(p.rows, [{ id: G[0].id, x: D[0][1], s: S1, c: chapter(0), known: true }]);
});

test('one that can’t be read never holds up the rest, and is given up on in the end', () => {
  const G = library(5);
  const D = G.map((g, i) => row(g, i));
  const r = { id: G[4].id, x: D[4][1], s: S1, c: D[4][3], known: false };
  let t = {};
  for (let i = 0; i < TRIES; i += 1) {
    assert.equal(fetchFor({ games: G, marks: asked(G), read: { w: {}, t }, desk: desk({ d: D }) }).rows.length, 5, 'the others with it, every time');
    t = tried(t, r, NOW + i * 6e4);
  }
  assert.equal(givenUp(t, r), false, 'three tries, but only minutes apart');
  const last = NOW + TRIED_FOR;
  t = tried(t, r, last);
  assert.equal(givenUp(t, r), true);
  assert.equal(givenUp(t, { ...r, x: r.x + 1 }), false, 'a newer one is another');
  const later = (now) => fetchFor({ games: G, marks: asked(G), read: { w: {}, t }, now, desk: desk({ d: D, q: [[r.id, 'queued', 1, '', 'deep']] }) }).rows.length;
  assert.equal(later(last + 1), 4);
  assert.equal(later(last + TRY_LATER), 5);
});

test('a study that never comes whole: given up on, and what is listed of it read one by one', () => {
  const G = library(ROWS_PER_LOOK + 4);
  const D = G.map((g, i) => row(g, i));
  let t = {};
  for (let i = 0; i < TRIES; i += 1) t = tried(t, wholeOf(S1), NOW + i * TRIED_FOR);
  const last = NOW + (TRIES - 1) * TRIED_FOR;
  const go = (now) => fetchFor({ games: G, marks: asked(G), read: { w: { [S1]: [99, NOW, last] }, t }, now, studies: [S1], desk: desk({ d: D, parts: [[S1, 99, NOW]] }) });
  const p = go(last + 1);
  assert.deepEqual([p.whole.length, p.rows.length, p.more], [0, ROWS_PER_LOOK, true]);
  assert.equal(p.rows[0].id, G[G.length - 1].id, 'the newest first');
  assert.deepEqual(go(last + TRY_LATER).whole.map((w) => w.s), [S1], 'and tried whole again later');
});

test('a reviews study that isn’t in the list: said, and not read', () => {
  const G = library(2);
  const p = fetchFor({ games: G, marks: asked(G), desk: desk({ d: [row(G[0], 0, 'NewStudy')], parts: [['Unknown9', 3, NOW]] }) });
  assert.deepEqual(p.strangers.sort(), ['NewStudy', 'Unknown9']);
  assert.equal(p.rows.length + p.whole.length, 0);
});

test('a study read whole: each game’s newest that is news, and the ones another device has', () => {
  const G = library(5);
  const x = (i) => NOW - DAY + i;
  const marks = asked(G);
  marks[G[1].id] = { ...marks[G[1].id], x: x(1), t: NOW }; // here already
  marks[G[2].id] = { ...marks[G[2].id], x: x(2), t: NOW }; // another device's
  marks[G[3].id] = { ...marks[G[3].id], f: x(3), ft: NOW, fc: 'form' }; // refused
  const held = new Map([[G[1].id, { x: x(1) }]]);
  const all = [
    { id: G[0].id, x: x(0), c: 'a' }, { id: G[0].id, x: x(9), c: 'b' }, { id: G[1].id, x: x(1), c: 'c' }, { id: G[2].id, x: x(2), c: 'd' },
    { id: G[3].id, x: x(3), c: 'e' }, { id: 'r_zzzzzz', x: x(4), c: 'f' },
  ];
  const got = ofStudy(all, { games: G, marks, held });
  assert.deepEqual(got.map((r) => [r.c, r.known]), [['b', false], ['d', true]]);
  assert.equal(findIn(all, { id: G[0].id, x: x(0), known: false }).c, 'a');
  assert.equal(findIn(all, { id: G[0].id, x: x(5), known: false }).c, 'b', 'news: a newer one will do');
  assert.equal(findIn(all, { id: G[0].id, x: x(5), known: true }), null);
  assert.equal(findIn(all, { id: G[4].id, x: x(1), known: false }), null);
});

test('what becomes of one that was read', () => {
  const mark = { a: 1000, s: '0123abcd' };
  assert.equal(fateOf({ ok: true, known: false, x: 500 }, mark), 'take', 'good, whenever it was made');
  assert.equal(fateOf({ ok: false, code: 'form', known: false, x: 2000 }, mark), 'refuse');
  assert.equal(fateOf({ ok: false, code: 'form', known: false, x: 500, rq: 400 }, mark), 'leave', 'the answer to an earlier ask');
  assert.equal(fateOf({ ok: false, code: 'form', known: false, x: 500, rq: 1000 }, mark), 'refuse', 'to this one, by a Mac whose clock is behind');
  assert.equal(fateOf({ ok: false, code: 'form', known: true, x: 2000 }, mark), 'leave');
  assert.equal(fateOf({ ok: false, code: 'moves', known: false, x: 2000 }, undefined), 'leave', 'for the moves as they were: the game goes as it is now');
  assert.equal(fateOf({ ok: false, code: 'count', known: false, x: 2000 }, undefined), 'refuse');
});

test('the marks after it: ready, or refused, whether this library knew it was asked for or not', () => {
  const [g] = library(1);
  const s = g.moves.s;
  const nothing = { rq: new Map(), hb: null };
  const kept = (m) => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== null));
  const ready = kept({ a: ASKED, s, ...takenMark({ a: ASKED, s }, { s, x: NOW - 5, c: `${S1}/Chap0001` }, NOW) });
  assert.deepEqual(ready, { a: ASKED, s, x: NOW - 5, t: NOW, c: `${S1}/Chap0001` });
  assert.equal(statusOf(g, { [g.id]: ready }, nothing).key, 'added');
  const unasked = kept(takenMark(undefined, { s, x: NOW - 5, rq: NOW - 9000 }, NOW));
  assert.deepEqual([unasked.a, unasked.s], [NOW - 9000, s]);
  assert.equal(statusOf(g, { [g.id]: unasked }, nothing).key, 'added');
  assert.equal(answered(kept(takenMark(undefined, { s, x: NOW + 9000 }, NOW))), true, 'a Mac whose clock is ahead');
  const no = { a: ASKED, s, ...refusedMark({ a: ASKED, s }, { s, x: NOW - 5, code: 'unread' }, NOW) };
  assert.equal(newestOf(no), NOW - 5);
  assert.match(statusOf(g, { [g.id]: no }, nothing, {}, { unread: 'it could not be read on Lichess' }).text, /wasn’t added: it could not be read on Lichess$/);
});

test('marks lost while the analyses are here: made again, not those refused, hidden, or of other moves', () => {
  const G = library(5);
  const x = NOW - DAY;
  const held = new Map(G.map((g) => [g.id, { x, P: { s: g.moves.s, rq: ASKED }, c: `${S1}/Chap0001` }]));
  held.set(G[4].id, { x, P: { s: 'ffffffff', rq: ASKED } });
  const marks = {
    [G[1].id]: { a: ASKED, s: G[1].moves.s, x, t: NOW - 5 },
    [G[2].id]: { a: ASKED, s: G[2].moves.s, f: x, ft: NOW - 5 },
    [G[3].id]: { a: NOW - 50, s: G[3].moves.s }, // asked again after its mark was lost
  };
  const out = lostMarks({ games: G, marks, held, desk: desk(), now: NOW });
  assert.deepEqual(Object.keys(out).sort(), [G[0].id, G[3].id].sort());
  assert.deepEqual([out[G[0].id].a, out[G[0].id].x, out[G[0].id].c], [ASKED, x, `${S1}/Chap0001`]);
  assert.equal(out[G[3].id].a, undefined, 'the newer ask stays');
  // kept before its place was: from the check-in's list
  const old = new Map([[G[0].id, { x, P: { s: G[0].moves.s, rq: ASKED } }]]);
  assert.equal(lostMarks({ games: G, marks: {}, held: old, desk: desk({ d: [[G[0].id, x, S2, 'Chap0007']] }), now: NOW })[G[0].id].c, `${S2}/Chap0007`);
});
