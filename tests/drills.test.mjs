// Drills — the Board Editor's move trainer: src/lib/drills.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanDrill, cleanNote, isDrill, lineOf, turnOf, studentMoves, recordMove, takeBack, withNote, noteAt, marksAt,
  notesUpTo, sameDrill, judgeMove, needsPromotion, advance, studentMoveCount, folderDrills, nextDrill, doneOf, markDone,
  DRILL_MAX_PLIES, COMMENT_MAX,
} from '../src/lib/drills.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const ITALIAN = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O', 'Nf6', 'd3', 'd6'];
const GREEN = '#2ecc71';

test('a drill is cleaned to what can be kept: side, moves, notes on its positions', () => {
  const d = cleanDrill({
    side: 'black',
    moves: ['e4', 'e5'],
    notes: {
      0: { c: '  Black to answer 1.e4  ', h: 'Mirror it', a: [['e2', 'e4', GREEN]] },
      1: { c: 'Strike the centre', h: 'A pawn', a: [['e7', 'e5', GREEN], ['e7', 'e7', GREEN], ['x', 'e5', GREEN]], s: { e5: GREEN, z9: GREEN } },
      2: { c: '' },
      3: { c: 'past the end' },
      x: { c: 'not a ply' },
    },
    extra: 1,
  });
  assert.deepEqual(d, {
    side: 'black',
    moves: ['e4', 'e5'],
    notes: {
      0: { c: 'Black to answer 1.e4', h: 'Mirror it' }, // ply 0's drawing is the position's own
      1: { c: 'Strike the centre', h: 'A pawn', a: [['e7', 'e5', GREEN]], s: { e5: GREEN } },
    },
  });
  assert.equal(cleanDrill({ moves: [] }), null);
  assert.equal(cleanDrill(null), null);
  assert.equal(cleanDrill({ moves: ['<b>'] }), null);
  assert.equal(cleanDrill({ moves: ['e4'] }).side, 'white', 'white unless it says black');
  // a move that isn't one ends the line there
  assert.deepEqual(cleanDrill({ moves: ['e4', 'e5', 'zz', 'Nf3'] }).moves, ['e4', 'e5']);
  assert.equal(cleanDrill({ moves: Array(DRILL_MAX_PLIES + 50).fill('Nf3') }).moves.length, DRILL_MAX_PLIES);
  assert.equal(cleanNote({ c: 'x'.repeat(COMMENT_MAX + 10) }).c.length, COMMENT_MAX);
  assert.equal(cleanNote({ c: '  ', a: [] }), null);
  assert.ok(isDrill({ drill: { moves: ['e4'] } }));
  assert.ok(!isDrill({ fen: START }));
  assert.ok(!isDrill({ drill: { moves: [] } }));
});

test('every move of SAN the app writes is kept: castling, captures, checks, promotion', () => {
  const moves = ['O-O', 'O-O-O', 'exd5', 'Nbd7', 'R1e2', 'Qh5+', 'Qxf7#', 'e8=Q', 'bxa1=N+', 'Kxe2'];
  assert.deepEqual(cleanDrill({ moves }).moves, moves);
});

test('a line’s positions, and whose move it is', () => {
  const { fens, played } = lineOf(START, ITALIAN);
  assert.equal(fens.length, ITALIAN.length + 1);
  assert.equal(fens[0], START);
  assert.deepEqual(played[0], { from: 'e2', to: 'e4', san: 'e4', color: 'white' });
  assert.deepEqual(played[6], { from: 'e1', to: 'g1', san: 'O-O', color: 'white' });
  assert.equal(turnOf(fens[0]), 'white');
  assert.equal(turnOf(fens[1]), 'black');
  // a move that can't be played ends the line there; a start that isn't a position gives nothing
  assert.equal(lineOf(START, ['e4', 'Nf3', 'e5']).fens.length, 2);
  assert.deepEqual(lineOf('nonsense', ITALIAN), { fens: [], played: [] });
  // the student's moves: White's from the start, Black's from 1.e4
  assert.ok(studentMoves('white', fens, 0));
  assert.ok(!studentMoves('white', fens, 1));
  assert.ok(studentMoves('black', fens, 1));
  assert.ok(!studentMoves('white', fens, fens.length - 1), 'nothing to play at the end');
});

test('recording: the next move of the line goes on, a new one at the end is added, another replaces the rest', () => {
  const notes = { 0: { c: 'start' }, 2: { c: 'after e5' }, 4: { c: 'after Nc6' } };
  let r = recordMove({ moves: ITALIAN, notes }, 2, 'Nf3');
  assert.equal(r.how, 'same');
  assert.equal(r.moves, ITALIAN);
  r = recordMove({ moves: ['e4'], notes }, 1, 'e5');
  assert.equal(r.how, 'append');
  assert.deepEqual(r.moves, ['e4', 'e5']);
  // the Fried Liver instead of 3...Bc5: what came after 3.Bc4 goes, its notes with it
  r = recordMove({ moves: ITALIAN, notes }, 5, 'Nf6');
  assert.equal(r.how, 'replace');
  assert.equal(r.dropped, 5);
  assert.deepEqual(r.moves, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6']);
  assert.deepEqual(r.notes, { 0: { c: 'start' }, 2: { c: 'after e5' }, 4: { c: 'after Nc6' } });
  r = recordMove({ moves: ITALIAN, notes }, 3, 'Bc5');
  assert.deepEqual(r.notes, { 0: { c: 'start' }, 2: { c: 'after e5' } }, 'the note after the move replaced goes');
  // past the end counts as the end
  assert.equal(recordMove({ moves: ['e4'], notes: {} }, 9, 'e5').how, 'append');
  assert.deepEqual(recordMove(undefined, 0, 'e4').moves, ['e4']);
});

test('taking back the last move takes its note too', () => {
  const r = takeBack({ moves: ['e4', 'e5'], notes: { 1: { c: 'a' }, 2: { c: 'b' } } });
  assert.deepEqual(r, { moves: ['e4'], notes: { 1: { c: 'a' } } });
  assert.deepEqual(takeBack({ moves: [], notes: {} }), { moves: [], notes: {} });
  assert.deepEqual(notesUpTo({ 0: 1, 1: 2, 5: 3 }, 1), { 0: 1, 1: 2 });
});

test('notes: a field at a time; an emptied note goes', () => {
  let n = withNote({}, 3, { c: 'Develop' });
  n = withNote(n, 3, { h: 'A knight' });
  n = withNote(n, 3, { a: [['g1', 'f3', GREEN]] });
  assert.deepEqual(noteAt(n, 3), { c: 'Develop', h: 'A knight', a: [['g1', 'f3', GREEN]] });
  assert.deepEqual(marksAt(n, 3), { arrows: [['g1', 'f3', GREEN]], squares: {} });
  assert.deepEqual(marksAt(n, 4), { arrows: [], squares: {} });
  n = withNote(n, 3, { c: '', h: '', a: [] });
  assert.deepEqual(n, {});
  assert.equal(noteAt(n, 3), null);
});

test('two drills are the same when they say the same', () => {
  const a = { side: 'white', moves: ['e4'], notes: { 1: { c: 'x' } } };
  assert.ok(sameDrill(a, { ...a, notes: { 1: { c: ' x ' } } }));
  assert.ok(!sameDrill(a, { ...a, side: 'black' }));
  assert.ok(!sameDrill(a, { ...a, moves: ['d4'] }));
  assert.ok(!sameDrill(a, { ...a, notes: {} }));
});

test('playing back: the right move, a wrong one, and one that isn’t a move', () => {
  const { fens } = lineOf(START, ITALIAN);
  assert.deepEqual(judgeMove(fens[0], 'e4', 'e2', 'e4'), { ok: true, san: 'e4' });
  assert.deepEqual(judgeMove(fens[0], 'e4', 'd2', 'd4'), { ok: false, san: 'd4' });
  assert.equal(judgeMove(fens[0], 'e4', 'e2', 'e5'), null);
  assert.deepEqual(judgeMove(fens[6], 'O-O', 'e1', 'g1'), { ok: true, san: 'O-O' });
  // a promotion: the piece chosen counts
  const promo = '8/4P2k/8/8/8/8/8/K7 w - - 0 1';
  assert.ok(needsPromotion(promo, 'e7', 'e8'));
  assert.ok(!needsPromotion(fens[0], 'e2', 'e4'));
  assert.deepEqual(judgeMove(promo, 'e8=N', 'e7', 'e8', 'n'), { ok: true, san: 'e8=N' });
  assert.equal(judgeMove(promo, 'e8=N', 'e7', 'e8', 'q').ok, false);
});

test('the other side’s moves are played for the student, up to their next one', () => {
  const { fens } = lineOf(START, ITALIAN);
  // White: waits at the start
  assert.deepEqual(advance('white', fens, 0), { ply: 0, auto: [], done: false });
  assert.deepEqual(advance('white', fens, 1), { ply: 2, auto: [1], done: false });
  // Black: 1.e4 is played for them
  assert.deepEqual(advance('black', fens, 0), { ply: 1, auto: [0], done: false });
  // the last move the student's: done once it's played
  assert.deepEqual(advance('black', fens, ITALIAN.length), { ply: ITALIAN.length, auto: [], done: true });
  // the line ends on the other side's move: played, then done
  assert.deepEqual(advance('white', fens, ITALIAN.length - 1), { ply: ITALIAN.length, auto: [ITALIAN.length - 1], done: true });
  assert.equal(studentMoveCount('white', fens), 5);
  assert.equal(studentMoveCount('black', fens), 5);
  // a set-up position with Black to move, played as White
  const setUp = lineOf('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 2 2', ['Nf6', 'Ng5']);
  assert.deepEqual(advance('white', setUp.fens, 0), { ply: 1, auto: [0], done: false });
});

test('a folder’s drills, in order, and the next one', () => {
  const list = [
    { id: 'a', folder: 'Italian', drill: { moves: ['e4'] } },
    { id: 'p', folder: 'Italian', fen: START }, // a plain position: not a drill
    { id: 'b', folder: 'Italian', drill: { moves: ['e4', 'e5'] } },
    { id: 'c', folder: 'Black', drill: { moves: ['d4', 'd5'] } },
    { id: 'd', folder: 'Italian', ownerId: 'wavy', drill: { moves: ['e4'] } }, // a student's
    { id: 'e', folder: ' Italian ', drill: { moves: ['e4'] } },
  ];
  assert.deepEqual(folderDrills(list, list[0]).map((p) => p.id), ['a', 'b', 'e']);
  assert.equal(nextDrill(list, list[0]).id, 'b');
  assert.equal(nextDrill(list, list[2]).id, 'e');
  assert.equal(nextDrill(list, list[5]), null);
  assert.equal(nextDrill(list, list[3]), null);
  assert.deepEqual(folderDrills(list, list[4]).map((p) => p.id), ['d']);
  assert.deepEqual(folderDrills(list, null), []);
});

test('done, on this device: the last finish of each drill', () => {
  const mem = new Map();
  const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  assert.equal(doneOf('a', store), null);
  markDone('a', 2, store, 1000);
  assert.deepEqual(doneOf('a', store), { at: 1000, mistakes: 2 });
  markDone('a', 0, store, 2000);
  assert.deepEqual(doneOf('a', store), { at: 2000, mistakes: 0 });
  // storage that throws, or none: nothing kept, nothing breaks
  markDone('a', 1, { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } });
  markDone('a', 1, null);
  assert.equal(doneOf('a', { getItem: () => '{oops' }), null);
});

// ---------- Two devices, one drill ----------
import { mergeState } from '../src/lib/cloud/merge3.js';

const lib = (savedPositions) => ({
  openings: [], players: [], labEntries: [], categories: [], playlists: [], savedPositions, settings: {},
});
const drillPos = (drill, extra = {}) => ({
  id: 'ital', name: 'Italian — Main line', fen: START, arrows: [], squares: {}, folder: 'Italian', drill, ...extra,
});

test('sync: a drill changed on one device arrives whole on the other; a plain edit elsewhere keeps it', () => {
  const base = lib([drillPos({ side: 'white', moves: ['e4', 'e5'], notes: {} })]);
  // the iPad adds moves and a comment; the Mac renames it
  const ipad = lib([drillPos({ side: 'white', moves: ['e4', 'e5', 'Nf3'], notes: { 3: { c: 'Develop' } } }, { updatedAt: 2000 })]);
  const mac = lib([drillPos({ side: 'white', moves: ['e4', 'e5'], notes: {} }, { name: 'Italian — 1', updatedAt: 1500 })]);
  const merged = mergeState(base, mac, ipad).savedPositions[0];
  assert.deepEqual(merged.drill.moves, ['e4', 'e5', 'Nf3']);
  assert.equal(merged.drill.notes[3].c, 'Develop');
  assert.equal(merged.name, 'Italian — 1');
});

test('sync: a drill made into a plain position on one device stays plain', () => {
  const base = lib([drillPos({ side: 'white', moves: ['e4', 'e5'], notes: {} })]);
  const { drill: _gone, ...plain } = drillPos(null, { updatedAt: 3000 });
  const merged = mergeState(base, lib([plain]), base).savedPositions[0];
  assert.equal(merged.drill ?? null, null);
});

// ---------- Resetting the ticks; shuffling a folder ----------
import { clearDone, shuffled } from '../src/lib/drills.js';

test('the ticks reset: a folder’s, or all of them', () => {
  const mem = new Map();
  const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  markDone('a', 1, store, 1);
  markDone('b', 0, store, 2);
  markDone('c', 2, store, 3);
  clearDone(['a', 'b'], store);
  assert.equal(doneOf('a', store), null);
  assert.equal(doneOf('b', store), null);
  assert.deepEqual(doneOf('c', store), { at: 3, mistakes: 2 });
  clearDone(null, store);
  assert.equal(doneOf('c', store), null);
  clearDone(null, null); // no storage: nothing happens
});

test('a shuffle: every study once, in another order', () => {
  const list = ['a', 'b', 'c', 'd', 'e'];
  for (let k = 0; k < 50; k += 1) {
    const s = shuffled(list);
    assert.deepEqual([...s].sort(), list, 'each once');
    assert.notDeepEqual(s, list, 'never the order given');
  }
  // a random source that would leave the order as it is still moves it
  assert.deepEqual(shuffled(['a', 'b', 'c'], () => 0.9999), ['b', 'c', 'a']);
  assert.deepEqual(shuffled(['a']), ['a']);
  assert.deepEqual(shuffled([]), []);
  assert.deepEqual(list, ['a', 'b', 'c', 'd', 'e'], 'the list itself is untouched');
});
