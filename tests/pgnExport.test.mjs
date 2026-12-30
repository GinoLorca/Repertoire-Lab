// A chapter, a course or an opening saved as a PGN file (src/lib/pgn.js,
// pgnExport.js): nothing on a line is left behind — and the marks PGN has no
// sign for go in as words, which come back as marks here and nowhere else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  movesToMovetext, chapterToPgn, courseToPgn, openingToPgn, pgnCounts, movetextToLines,
} from '../src/lib/pgn.js';
import { pgnTextToEntries, parsePastedLine } from '../src/lib/pgnImport.js';
import { BADGES, markInWords, markFromWords } from '../src/lib/badges.js';
import { chaptersShown } from '../src/lib/chapterOrder.js';
import { countsInWords } from '../src/lib/pgnExport.js';

const MOVES = 'd4 d5 Nc3 Nf6 Bf4 c5 e3 Nc6 Nf3 a6 Bd3'.split(' ');
const line = (id, over = {}) => ({ id, name: `Line ${id}`, moves: MOVES, comments: {}, badges: {}, ...over });
const chapter = (id, over = {}) => ({ id, name: `Chapter ${id}`, courseId: null, variations: [line(`${id}-1`)], ...over });
const opening = (chapters, over = {}) => ({ id: 'o', name: 'Test Opening', color: 'white', chapters, ...over });
const back = (o) => pgnTextToEntries(openingToPgn(o));
const movetextOf = (pgn) => pgn.split('\n\n')[1].trim();

test('every mark there is comes back from the file, with the comments, arrows and squares', () => {
  const badges = Object.fromEntries(BADGES.map((b, i) => [i, b.id]));
  const comments = {
    [-1]: 'What this line is about. [%csl Yd4] [%cal Gd2d4]',
    0: 'Words only.',
    1: '[%cal Rd8d5,Bc7c5]',
    2: 'Best with a note. [%csl Gd5,Re4]',
    5: 'Book with an arrow. [%cal Gc7c5]',
    9: '[%csl Ra6]',
  };
  const [got] = back(opening([chapter('a', { variations: [line('x', { badges, comments })] })]));
  assert.deepEqual(got.moves, MOVES);
  assert.deepEqual(got.badges, badges);
  assert.deepEqual(got.comments, comments);
});

test('Best, Excellent, Good, Book and Miss are said in words, before the note; the rest keep their signs', () => {
  const out = (badges, comments = {}) => movetextOf(chapterToPgn(opening([]), { name: 'C', variations: [line('x', { badges, comments })] }));
  assert.ok(out({ 0: 'best' }, { 0: 'It takes the centre.' }).startsWith('1.d4 {Best move.  It takes the centre.} 1...d5'));
  assert.ok(out({ 0: 'excellent' }).startsWith('1.d4 {Excellent move.  } 1...d5'));
  assert.ok(out({ 0: 'good' }, { 0: '[%cal Gd2d4]' }).startsWith('1.d4 {Good move.  [%cal Gd2d4]} 1...d5'));
  assert.ok(out({ 0: 'book' }).startsWith('1.d4 {Book move.  } 1...d5'));
  assert.ok(out({ 0: 'miss' }).startsWith('1.d4 {Miss.  } 1...d5'));
  assert.ok(out({ 0: 'blunder' }, { 0: 'Drops a pawn.' }).startsWith('1.d4?? $4 {Drops a pawn.} 1...d5'));
  assert.ok(out({}, { 0: 'A note.' }).startsWith('1.d4 {A note.} 1...d5'));
});

test('a note that says it already isn’t made to say it twice', () => {
  for (const [id, note, want] of [
    ['best', 'Best move. It takes the centre.', 'Best move.  It takes the centre.'],
    ['best', 'The best move here, by far.', 'The best move  here, by far.'],
    ['best', 'Best move — it takes the centre.', 'Best move  — it takes the centre.'],
    ['excellent', 'Excellent! Now the knight comes out.', 'Excellent!  Now the knight comes out.'],
    ['good', 'A good move, stopping e5.', 'A good move,  stopping e5.'],
    ['book', 'Book.', 'Book.  '],
    // …but these say something else.
    ['good', 'Good move order matters here.', 'Good move.  Good move order matters here.'],
    ['good', 'Best move? No, but it’s fine.', 'Good move.  Best move? No, but it’s fine.'],
    ['miss', 'Missed a pin.', 'Miss.  Missed a pin.'],
  ]) {
    assert.equal(markInWords(id, note), want);
    const [got] = back(opening([chapter('a', { variations: [line('x', { badges: { 3: id }, comments: { 3: note } })] })]));
    assert.deepEqual(got.badges, { 3: id }, note);
    // The note comes back as it was — less "Best move." when that was the
    // whole of what the mark says anyway.
    assert.deepEqual(got.comments, { 3: note.replace(/^Best move\. /, '') });
  }
});

test('a note that only happens to start with such words stays a note', () => {
  const comments = {
    [-1]: 'Good move.  Two spaces, before any move.',
    0: 'Best move. Typed by hand.',
    1: 'Good move.  Typed with two spaces after the full stop.',
    2: 'Miss.',
    3: 'Excellent!',
  };
  const [got] = back(opening([chapter('a', { variations: [line('x', { comments, badges: { 3: 'mistake' } })] })]));
  assert.deepEqual(got.badges, { 3: 'mistake' });
  assert.deepEqual(got.comments, {
    [-1]: 'Good move. Two spaces, before any move.',
    0: 'Best move. Typed by hand.',
    1: 'Good move. Typed with two spaces after the full stop.',
    2: 'Miss.',
    3: 'Excellent!',
  });
});

test('only a file from here has its words read as marks', () => {
  const movetext = '1.d4 {Best move.  It takes the centre.} 1...d5 {Good move.  } *';
  const from = (site) => pgnTextToEntries(`[Event "x"]\n[Site "${site}"]\n[White "A"]\n[Black "B"]\n\n${movetext}\n`)[0];
  assert.deepEqual(from('https://lichess.org/study/abc').badges, {});
  assert.deepEqual(from('https://lichess.org/study/abc').comments, { 0: 'Best move. It takes the centre.', 1: 'Good move.' });
  assert.deepEqual(from('Repertoire Lab').badges, { 0: 'best', 1: 'good' });
  assert.deepEqual(from('Repertoire Lab').comments, { 0: 'It takes the centre.' });
  assert.deepEqual(pgnTextToEntries(movetext)[0].badges, {});
  // Pasted into Compare or Search, the same.
  const own = chapterToPgn(opening([]), { name: 'C', variations: [line('x', { badges: { 0: 'best' }, comments: { 0: 'Centre.' } })] });
  assert.deepEqual(parsePastedLine(own).line.comments, { 0: 'Centre.' });
  assert.deepEqual(parsePastedLine(own).line.badges, { 0: 'best' });
});

test('text that stays in the app has no words put into it', () => {
  // A game's edit box is filled from this, and read back as typed.
  const text = movesToMovetext(MOVES.slice(0, 2), { 0: 'A  note.' }, { 0: 'best', 1: 'great' });
  assert.equal(text, '1.d4 {A  note.} 1...d5! $1');
  assert.deepEqual(movetextToLines(text)[0].badges, { 1: 'great' });
  assert.equal(markInWords('blunder', 'x'), null);
  assert.equal(markFromWords('A note.'), null);
});

test('another reader takes it: the moves play, and the words are in the comments', () => {
  const pgn = chapterToPgn(opening([]), {
    name: 'C', variations: [line('x', { badges: { 0: 'best', 1: 'book', 2: 'brilliant' }, comments: { 0: 'Centre. [%cal Gd2d4]' } })],
  });
  const chess = new Chess();
  chess.loadPgn(pgn);
  assert.deepEqual(chess.history(), MOVES);
  assert.deepEqual(chess.getComments().map((c) => c.comment.trim()), ['Best move.  Centre. [%cal Gd2d4]', 'Book move.']);
});

test('a course: its own chapters only, in the order the Library shows them', () => {
  const o = opening([
    chapter('loose', { courseId: 'k1' }),
    chapter('other', { courseId: 'k2' }),
    chapter('panov', { courseId: 'k1', section: 'Exchange', subsection: 'Panov' }),
    chapter('late', { courseId: 'k1', section: 'Advance' }),
    chapter('exchange', { courseId: 'k1', section: 'Exchange' }),
    chapter('panov2', { courseId: 'k1', section: 'Exchange', subsection: 'Panov' }),
    chapter('empty', { courseId: 'k1', variations: [] }),
    chapter('none', {}),
  ], { courses: [{ id: 'k1', name: 'First' }, { id: 'k2', name: 'Second' }] });
  // Folders come first, each with the chapter it's of ahead of its sub-variations…
  assert.deepEqual(chaptersShown(o, 'k1').map((c) => c.id), ['exchange', 'panov', 'panov2', 'late', 'loose', 'empty']);
  const events = (pgn) => [...pgn.matchAll(/^\[Event "Test Opening: Chapter (\w+)"\]$/gm)].map((m) => m[1]);
  assert.deepEqual(events(courseToPgn(o, 'k1')), ['exchange', 'panov', 'panov2', 'late', 'loose']);
  // …until the opening has been arranged by hand: then wherever they were put.
  assert.deepEqual(events(courseToPgn({ ...o, freeChapterOrder: true }, 'k1')), ['loose', 'exchange', 'panov', 'panov2', 'late']);
  assert.deepEqual(events(courseToPgn(o, 'k2')), ['other']);
  assert.deepEqual(events(courseToPgn(o, null)), ['none']);
  // Every chapter is somewhere, once.
  assert.deepEqual(['k1', 'k2', null].flatMap((k) => chaptersShown(o, k)).map((c) => c.id).sort(), o.chapters.map((c) => c.id).sort());
});

test('what went into the file is counted from the file', () => {
  const o = opening([
    chapter('a', {
      variations: [
        line('x', {
          name: 'Braces {in} a name',
          comments: { [-1]: 'Start. [%cal Gd2d4]', 0: '[%csl Ye5,Gd4]', 1: 'Two. [%cal Ra1a8,Bb1c3]', 40: 'On a move the line doesn’t have.' },
          badges: { 0: 'best', 1: 'mistake', 4: 'book', 40: 'good' },
        }),
        line('y'),
      ],
    }),
  ]);
  const counts = pgnCounts(openingToPgn(o));
  assert.deepEqual(counts, { lines: 2, comments: 2, arrows: 3, highlights: 2, marks: 3 });
  assert.equal(countsInWords(counts), '2 lines, 2 comments, 3 arrows, 2 highlights and 3 marks');
  assert.equal(
    countsInWords({ lines: 1, comments: 1204, arrows: 0, highlights: 1, marks: 0 }),
    '1 line, 1,204 comments, no arrows, 1 highlight and no marks',
  );
  assert.deepEqual(pgnCounts(''), { lines: 0, comments: 0, arrows: 0, highlights: 0, marks: 0 });
});
