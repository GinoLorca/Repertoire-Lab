import test from 'node:test';
import assert from 'node:assert/strict';
import {
  itemsOf, openItems, reviewOpen, packetOf, accept, dismiss, dismissedItems, acceptedWords, contentsOf, describe, lineSan, REVIEW,
  REWRITTEN, reviewPlace, reviewSource, reviewRoom, rewriteIn,
} from '../src/lib/duet/suggest.js';
import { duetGamesOf, withAsked } from '../src/lib/duet/sending.js';
import { withLayer } from '../src/lib/duet/apply.js';
import { unsigned, named } from '../src/lib/duet/noName.js';

const GAME = { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6'] };
const RV = '**White:** Ana R.\n\nA calm Italian.';
const P = {
  id: 'r_k3x9q0', x: 10, me: 'w', n: 8, rv: RV,
  mk: {
    l: [[6, 'd2d4', 'e5d4'], [2, 'b1c3']],
    c: [[5, 'The bishop aims at f7.'], [[6, 'd2d4'], 'The sharper try.'], [3, 'Develops with tempo.']],
    m: [[5, 'Gc4f7 Rc4e6', 'Rf7']],
    b: [[8, 'i'], [5, 't']],
    k: [[5, 'A', 'The bishop lines up on f7']],
    q: [[5, 'A', 'f7 e6']],
    o: [[6, 'L', 'f7 is guarded only by the king', 'm', 'f7']],
    t: [[[4, 6], 'fork', 'w', 'm', 'c4f7', 'f7', 'A chance to hit f7']],
    h: [[[6, 'd2d4'], 'g']],
  },
};
const kinds = (list) => list.map((x) => `${x.at}${x.kind}`);
const id = (kind, at) => itemsOf(P).find((x) => x.kind === kind && x.at === at).id;
const an = (r) => JSON.parse(r.records.an);

test('a delivery as suggestions: one a mark, in the game’s order, each with its own parts', () => {
  const list = itemsOf(P);
  assert.deepEqual(kinds(list), ['2line', '3comment', '4tactic', '5badge', '5letter', '5comment', '5marks', '6letter', '6line', '8badge']);
  assert.equal(new Set(list.map((x) => x.id)).size, list.length);
  assert.ok(list.every((x) => /^[0-9a-f]{5}$/.test(x.id) && x.id !== REVIEW));
  const line = list.find((x) => x.kind === 'line' && x.at === 6);
  assert.deepEqual([line.mk.l.length, line.mk.c.length, line.mk.h.length], [1, 1, 1], 'a side line takes its comment and colour with it');
  assert.deepEqual(list.find((x) => x.at === 5 && x.kind === 'letter').mk.q, [[5, 'A', 'f7 e6']]);
  assert.deepEqual(list.find((x) => x.kind === 'tactic').plies, [4, 6]);
  assert.deepEqual(itemsOf(null), []);
});

test('nothing goes into the review until it is accepted; one accepted goes alone', () => {
  assert.equal(openItems(P, '', {}).length, 10);
  assert.equal(packetOf(P, openItems(P, '', {})), P, 'all of them: the packet itself');
  const r = accept(null, P, {}, [id('comment', 5)]);
  assert.deepEqual(an(r), { v: 1, c: [[5, 'The bishop aims at f7.']] }, 'the comment, and no other mark on that move');
  assert.equal(r.records.lr, undefined);
  assert.deepEqual([r.took, r.left, r.mark.y], [1, 0, null]);
  assert.equal(r.mark.d, id('comment', 5));
  const rest = openItems(P, r.records.an, r.mark);
  assert.equal(rest.length, 9);
  const shown = packetOf(P, rest);
  assert.deepEqual(shown.mk.c.map((x) => x[1]), ['Develops with tempo.', 'The sharper try.'], 'not shown twice');
  assert.equal(shown.rv, RV);
});

test('all of them: every mark, never the written review, which has its own', () => {
  const r = accept({ note: 'Mine', an: '', at: 5 }, P, {}, 'all');
  assert.equal(r.took, 10);
  // the same marks as the whole delivery laid on at once, in the game's order
  const sorted = (s) => Object.fromEntries(Object.entries(JSON.parse(s)).map(([k, v]) => [k, Array.isArray(v) ? v.map((x) => JSON.stringify(x)).sort() : v]));
  assert.deepEqual(sorted(r.records.an), sorted(withLayer('', P)));
  assert.equal(r.records.note, 'Mine');
  assert.equal(r.records.lr, undefined);
  assert.deepEqual(r.mark, { d: null, y: 1 });
  assert.deepEqual(openItems(P, r.records.an, r.mark), []);
  assert.equal(accept(r.records, P, r.mark, 'all'), null, 'nothing left to accept');
  assert.ok(reviewOpen(P, r.records, r.mark));
  const w = accept(r.records, P, r.mark, 'review');
  assert.equal(w.records.lr, RV);
  assert.equal(w.records.an, r.records.an);
  assert.equal(w.mark.d, REVIEW);
  assert.ok(!reviewOpen(P, w.records, { d: REVIEW }));
  assert.equal(accept(w.records, P, { d: REVIEW }, 'review'), null);
  // the written review first, then every mark: both stay remembered
  assert.deepEqual(accept(w.records, P, { d: REVIEW }, 'all'), null, 'they are all in the review already');
  assert.deepEqual(accept({ note: '', an: '', lr: RV }, P, { d: REVIEW }, 'all').mark, { d: REVIEW, y: 1 });
  // below a review of the coach's own
  assert.equal(accept({ an: '', lr: 'My own words.\n' }, P, {}, 'review').records.lr, `My own words.\n\n---\n\n${RV}`);
});

test('the coach’s own always stands', () => {
  const mine = JSON.stringify({
    v: 1, l: [], c: [[5, 'My note on Bc4.']], m: [[5, 'Yc4f7', '']], b: [[8, 'x']], k: [[5, 'A', 'mine']], n: [5],
  });
  const open = openItems(P, mine, {});
  assert.deepEqual(kinds(open), ['2line', '3comment', '4tactic', '5letter', '5comment', '5marks', '6letter', '6line'],
    'no badge where the coach set one, nor on a move with No badge');
  const A = an(accept({ an: mine }, P, {}, 'all'));
  assert.equal(A.c.find((x) => x[0] === 5)[1], 'My note on Bc4.\nThe bishop aims at f7.');
  assert.deepEqual(A.m.find((x) => x[0] === 5), [5, 'Yc4f7 Rc4e6', 'Rf7'], 'the coach’s arrow keeps its colour');
  assert.deepEqual(A.b, [[8, 'x']]);
  assert.deepEqual(A.k, [[5, 'A', 'mine']]);
  assert.deepEqual(A.n, [5]);
  assert.equal(JSON.parse(mine).c[0][1], 'My note on Bc4.');
});

test('one accepted, then reworded or deleted: never suggested again', () => {
  const r = accept(null, P, {}, [id('comment', 5), id('badge', 8)]);
  const edited = r.records.an.replace('The bishop aims at f7.', 'Look at f7!');
  assert.ok(!kinds(openItems(P, edited, r.mark)).includes('5comment'));
  assert.ok(!kinds(openItems(P, '', r.mark)).includes('8badge'));
  // …and in both places it's remembered, through the settings
  const kept = duetGamesOf({ duetGames: { r_k3x9q0: { a: 5, s: '0123abcd', x: 10, t: 6, ...r.mark, y: 1 } } }).r_k3x9q0;
  assert.equal(kept.d, r.mark.d);
  assert.equal(kept.y, 1);
  assert.equal(duetGamesOf({ duetGames: { r_k3x9q0: { a: 5, s: '0123abcd', y: 'yes' } } }).r_k3x9q0.y, undefined);
});

test('a review nearly full: what fits goes in, the rest is still suggested', () => {
  const full = JSON.stringify({ v: 1, c: [[1, 'x'.repeat(1900)], [2, 'x'.repeat(1900)], [3, 'x'.repeat(1900)], [4, 'x'.repeat(1900)], [7, 'x'.repeat(1900)], [8, 'x'.repeat(340)]] });
  const r = accept({ an: full }, P, {}, 'all');
  assert.ok(r.took > 0 && r.left > 0 && r.records.an.length <= 10000);
  assert.equal(r.mark.y, null);
  assert.equal(openItems(P, r.records.an, r.mark).length, r.left);
  const none = accept({ an: JSON.stringify({ v: 1, c: [[1, 'x'.repeat(9960)]] }) }, P, {}, [id('comment', 5)]);
  assert.deepEqual([none.took, none.left, none.mark], [0, 1, null]);
});

test('a suggestion in words', () => {
  const say = (kind, at, side = 'white') => describe(itemsOf(P).find((x) => x.kind === kind && x.at === at), GAME, side);
  assert.equal(say('comment', 5).text, 'The bishop aims at f7.');
  assert.equal(say('badge', 5).badge, 'great');
  assert.equal(say('marks', 5).title, '2 arrows and 1 square on the board');
  assert.deepEqual(say('marks', 5).squares, [['f7', '#e5534b']]);
  assert.deepEqual([say('letter', 5).title, say('letter', 5).text], ['Alignments', 'The bishop lines up on f7 (f7, e6)']);
  assert.deepEqual([say('letter', 6).title, say('letter', 6).theirs], ['Loose pieces & loose squares — their slip, missed', true]);
  assert.equal(say('tactic', 4).title, 'Fork');
  assert.match(say('tactic', 4).text, /^You \(White\) had it and missed it\. A chance to hit f7$/);
  assert.deepEqual([say('line', 6).title, say('line', 6).text], ['4.d4 exd4', 'The sharper try.']);
  assert.equal(lineSan(GAME, 6, ['a1a8']), '');
  assert.equal(contentsOf(P), '3 comments · 2 arrows · 1 square · 2 badges · 2 CLAMP letters · 1 tactic · 2 side lines');
  assert.equal(contentsOf(null), '');
});

test('one dismissed: gone from what is shown, nothing written, and Accept all passes it over', () => {
  const r = dismiss(null, P, {}, [id('comment', 5), id('letter', 5)]);
  assert.deepEqual([r.took, r.records, r.mark.n], [2, undefined, id('letter', 5) + id('comment', 5)], 'only what to remember');
  const open = openItems(P, '', r.mark);
  assert.equal(open.length, 8);
  const shown = packetOf(P, open);
  assert.deepEqual([shown.mk.k, shown.mk.q], [[], []], 'a letter goes with its squares');
  assert.ok(!JSON.stringify(shown.mk).includes('The bishop'));
  assert.equal(dismissedItems(P, '', r.mark).length, 2);
  assert.equal(contentsOf(P, r.mark), '2 comments · 2 arrows · 1 square · 2 badges · 1 CLAMP letter · 1 tactic · 2 side lines');
  assert.equal(accept(null, P, r.mark, [id('comment', 5)]), null, 'nor accepted while it is dismissed');
  const all = accept(null, P, r.mark, 'all');
  assert.deepEqual([all.took, all.mark.y], [8, null]);
  assert.ok(!all.records.an.includes('The bishop') && !an(all).k);
  const mark = { ...r.mark, ...all.mark };
  assert.deepEqual(openItems(P, all.records.an, mark), [], 'all looked over');
  // …and both can still be brought back, the accepted ones staying accepted
  assert.deepEqual(kinds(openItems(P, all.records.an, { ...mark, n: null })), ['5letter', '5comment']);
  assert.deepEqual(kinds(openItems(P, '', { ...mark, n: null })), ['5letter', '5comment'], 'even with the review cleared');
  // dismissed again: nothing; another: beside the first
  assert.equal(dismiss(null, P, r.mark, [id('comment', 5)]), null);
  assert.equal(dismiss(null, P, r.mark, [id('badge', 8)]).mark.n, r.mark.n + id('badge', 8));
  assert.equal(acceptedWords({ which: 'dismiss', took: 1, left: 0 }, 'Cam'), '1 suggestion dismissed.');
});

test('a dismissed one the coach marked themselves since: not counted as dismissed', () => {
  const n = id('badge', 8);
  assert.equal(dismissedItems(P, '', { n }).length, 1);
  assert.equal(dismissedItems(P, JSON.stringify({ v: 1, b: [[8, 'x']] }), { n }).length, 0);
});

test('what was dismissed is kept in the settings, and through an Ask again until the new analysis comes', () => {
  const n = id('badge', 8);
  const base = { a: 5, s: '0123abcd', x: 10, t: 6 };
  const kept = (v) => duetGamesOf({ duetGames: { r_k3x9q0: { ...base, n: v } } }).r_k3x9q0.n;
  assert.equal(kept(n), n);
  for (const bad of ['', 'xyz', n + '1', 5, null]) assert.equal(kept(bad), undefined);
  assert.equal(withAsked({ r_k3x9q0: { ...base, n } }, [{ id: 'r_k3x9q0', moves: { s: '0123abcd' } }], 9).r_k3x9q0.n, n);
});

// What the coach sees and accepts is the delivery without the assistant's name (noName.js); a game's accepted and
// dismissed marks were remembered from the delivery as it came, and have to stay so.
test('the name taken out of a delivery changes nothing that was accepted or dismissed', () => {
  const raw = {
    ...P,
    rv: `Larry's Game Analysis — Italian Game\n\n${RV}\n\nLarry likes your bishop.`,
    mk: { ...P.mk, c: [[5, 'Larry says the bishop aims at f7.'], [3, 'Develops with tempo. Larry-Duet is proud.'], [6, 'Larry!']] },
  };
  const seen = unsigned(raw, []);
  assert.notEqual(seen, raw);
  const ids = (packet) => Object.fromEntries(itemsOf(packet).map((x) => [`${x.at}${x.kind}`, x.id]));
  const [was, is] = [ids(raw), ids(seen)];
  for (const k of Object.keys(is)) assert.equal(is[k], was[k], k);
  assert.ok(was['6comment'] && !is['6comment'], 'a comment that was only the name is no suggestion');
  // accepted from the delivery as it came, on an older version of the app: not suggested again
  const before = accept(null, raw, {}, [was['5comment']]);
  assert.ok(!kinds(openItems(seen, before.records.an, before.mark)).includes('5comment'));
  // accepted now: no name in what's saved, whichever way it goes in
  const all = accept(null, seen, {}, 'all');
  assert.equal(named(all.records.an), false);
  assert.deepEqual(an(all).c.find((x) => x[0] === 3)[1], 'Develops with tempo.');
  const w = accept(all.records, seen, all.mark, 'review');
  assert.equal(w.records.lr, `Game Analysis — Italian Game\n\n${RV}`);
  assert.ok(!reviewOpen(seen, w.records, w.mark));
});

// A version of the written review rewritten for the student (lib/duet/rewrite), read and accepted by the coach.
const MINE = '**White:** Ana R.\n\nYour bishop looks at f7.';
const take = (records, mark, text = MINE) => accept(records, P, mark, 'review', { text });

test('a rewritten review goes where the written review would, and is remembered as one', () => {
  const r = take(null, {});
  assert.deepEqual([r.records.lr, r.took, r.left], [MINE, 1, 0]);
  assert.equal(r.mark.d, REVIEW + REWRITTEN);
  assert.ok(rewriteIn(r.mark) && !reviewOpen(P, r.records, r.mark), 'the original is not offered any more');
  assert.equal(accept(r.records, P, r.mark, 'review'), null);
  assert.equal(take({ lr: 'My own words.' }, {}).records.lr, `My own words.\n\n---\n\n${MINE}`);
  // the marks accepted after it: both still remembered, in the settings too
  const all = accept(r.records, P, r.mark, 'all');
  assert.deepEqual([all.mark.d, all.mark.y], [REVIEW + REWRITTEN, 1]);
  const kept = duetGamesOf({ duetGames: { r_k3x9q0: { a: 5, s: '0123abcd', x: 10, t: 6, ...r.mark } } }).r_k3x9q0;
  assert.ok(rewriteIn(kept));
  assert.ok(!itemsOf(P).some((x) => x.id === REWRITTEN));
  assert.equal(acceptedWords({ which: 'review', took: 1, left: 0, rewrite: true }, 'Cam'), 'The rewritten review is in your review now, which Cam sees.');
  assert.equal(take(null, {}, '  '), null, 'nothing written: nothing accepted');
});

test('one accepted before is replaced where it is, and nothing else on the tab changes', () => {
  const lr = `My own words.\n\n---\n\n${RV}\n\n---\n\nMore of mine.`;
  const r = take({ note: 'n', an: 'a', lr }, { d: REVIEW });
  assert.equal(r.records.lr, `My own words.\n\n---\n\n${MINE}\n\n---\n\nMore of mine.`);
  assert.deepEqual([r.records.note, r.records.an], ['n', 'a']);
  assert.equal(take(r.records, r.mark), null, 'the same words again: nothing to do');
  // and the rewrite replaced by another
  assert.equal(take(r.records, r.mark, `${MINE} Look there first.`).records.lr, `My own words.\n\n---\n\n${MINE} Look there first.\n\n---\n\nMore of mine.`);
});

const LONG = {
  ...P,
  rv: 'Game Analysis — Italian\n\n**White:** Ana R.\n\n## Game Summary\n\nCalm.\n\n---\n\n## Homework\n\nForks.',
};
test('one the coach reworded since is found by its title or its headings, its own rules and all', () => {
  const mine = 'Notes from our lesson.';
  const edited = LONG.rv.replace('Calm.', 'Calm, and well played!');
  const at = reviewPlace({ lr: `${mine}\n\n---\n\n${edited}\n\n---\n\nAsk about chess camp.` }, LONG, { d: REVIEW });
  assert.equal(at.text, edited);
  assert.equal(reviewSource({ lr: `${mine}\n\n---\n\n${edited}` }, LONG, { d: REVIEW }), edited, 'rewritten from the coach’s own version of it');
  assert.equal(reviewSource({ lr: `${mine}\n\n---\n\n${edited}` }, LONG, { d: REVIEW + REWRITTEN }), LONG.rv, 'or from the original, once it was a rewrite');
  assert.equal(reviewSource(null, LONG, {}), LONG.rv);
  const retitled = edited.replace('Game Analysis — Italian', 'Our game');
  assert.equal(reviewPlace({ lr: `${mine}\n\n---\n\n${retitled}` }, LONG, { d: REVIEW }).text, retitled, 'by two of its headings');
  // not accepted, or taken out by the coach since: nothing of theirs is replaced
  assert.equal(reviewPlace({ lr: `${mine}\n\n---\n\n${edited}` }, LONG, {}).text, '');
  assert.equal(reviewPlace({ lr: mine }, LONG, { d: REVIEW }).text, '');
  assert.equal(accept({ lr: mine }, LONG, { d: REVIEW }, 'review', { text: MINE }).records.lr, `${mine}\n\n---\n\n${MINE}`);
});

test('how much room a rewrite has: what a record holds, less the rest of the tab', () => {
  const lr = 'x'.repeat(9000);
  assert.equal(reviewRoom(null, P, {}), 10000);
  const room = reviewRoom({ lr }, P, {});
  assert.equal(room, 10000 - 9000 - '\n\n---\n\n'.length);
  assert.equal(take({ lr }, {}, 'y'.repeat(room)).took, 1);
  assert.deepEqual([take({ lr }, {}, 'y'.repeat(room + 1)).took, take({ lr }, {}, 'y'.repeat(room + 1)).mark], [0, null]);
  assert.equal(reviewRoom({ lr: `Mine.\n\n---\n\n${RV}` }, P, { d: REVIEW }), 10000 - 'Mine.\n\n---\n\n'.length, 'in the place of the one there');
});
