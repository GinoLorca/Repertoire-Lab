// No name on a review (src/lib/duet/noName.js): what's accepted from Larry-Duet
// reads as the coach's own, and so do the reviews kept before that rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  withoutName, named, unsigned, asDelivered, unnamed, tidy, tidied, gameNames,
} from '../src/lib/duet/noName.js';
import { withGameReview, recordsFor } from '../src/lib/gameReviewBridge.js';
import {
  applyCoachGames, buildPatch, hashesOf, mergeLinkedGames, needsSend,
} from '../src/lib/cloud/gameLink.js';
import { applyCoachReviews, needsReviewSend, reviewHash } from '../src/lib/cloud/reviews.js';

const ALL = { title: true };
const clean = (s, names = []) => withoutName(s, names, ALL);

// A review as the Mac writes one.
const REVIEW = `Larry’s Game Analysis — Classical Caro-Kann

**White:** your opponent (503)
**Black:** you (663)
**Result:** 1–0 — White won after 7...Nc6. The reason the game ended was not recorded.
**Date:** November 21, 2026
**Opening:** Caro-Kann Defense, Classical Variation (B18)

## Game Summary

You developed your bishop to f5 with an attack on the knight. When the knight retreated, you challenged the center with 5...c5. Your opponent chose 6. dxc5 instead, opening the d-file.

## Overall Assessment

You were fine until 7...Nc6.`;

test('the title keeps everything but the name', () => {
  assert.equal(clean(REVIEW), REVIEW.replace('Larry’s ', ''));
  for (const [was, is] of [
    ["Larry's Game Analysis", 'Game Analysis'],
    ["# Larry's Game Analysis — Italian Game", '# Game Analysis — Italian Game'],
    ["**Larry's Game Analysis — Italian Game**", '**Game Analysis — Italian Game**'],
    ["**Larry's Game Analysis** — Italian Game", '**Game Analysis** — Italian Game'],
    ["LARRY'S GAME ANALYSIS", 'GAME ANALYSIS'],
    ['Larry`s Game Analysis', 'Game Analysis'],
    ['Larry-Duet Review', 'Review'],
    ['Larry-Duet: Italian Game', 'Italian Game'],
    ['Larry‑Duet — Italian Game', 'Italian Game'],
    ['Game Analysis by Larry', 'Game Analysis'],
    ['Game Analysis by Larry-Duet — Italian Game', 'Game Analysis — Italian Game'],
    ['Game Analysis (Larry and Claude)', 'Game Analysis'],
    ['Italian Game · Larry-Duet', 'Italian Game'],
  ]) assert.equal(clean(was), is, was);
});

test('a heading loses the name; one that is only the name goes, its words stay', () => {
  assert.equal(clean("Review\n\n## Larry's Take\n\nCastle early."), 'Review\n\n## Takeaway\n\nCastle early.');
  assert.equal(clean('Review\n\n## From Larry\n\nCastle early.'), 'Review\n\nCastle early.');
  assert.equal(clean("Review\n\n1. Larry's Opening Notes\n\nCastle early."), 'Review\n\n1. Opening Notes\n\nCastle early.');
  assert.equal(clean('Review\n\n**Larry-Duet**\n\nCastle early.'), 'Review\n\nCastle early.');
  // …and one whose words are all gone goes with them, but no other
  assert.equal(clean('Review\n\n## Closing Words\n\nLarry is proud of you.\n\n## Homework\n\n10 forks a day.'), 'Review\n\n## Homework\n\n10 forks a day.');
  assert.equal(clean('Larry-Duet Review\n\n## Empty\n\n## Homework\n\n10 forks a day.'), 'Review\n\n## Empty\n\n## Homework\n\n10 forks a day.');
});

test('a sentence that says the name is left out, and only that one', () => {
  const p = (s) => withoutName(s);
  assert.equal(p('You won a pawn on move 7. Larry noticed that 8. Nf3 keeps it. Then you castled.'), 'You won a pawn on move 7. Then you castled.');
  assert.equal(p('Claude checked this line with Stockfish 18. It holds after 12... Nc6. Good.'), 'It holds after 12... Nc6. Good.');
  assert.equal(p('Larry liked 5...c5. e5 was next.'), 'e5 was next.');
  assert.equal(p('Coach Larry is proud of you.'), '');
  assert.equal(p('- Larry noticed your knight.\n- Castle early.'), '- Castle early.');
  assert.equal(p('**Good. Larry said so.** Castle early.'), 'Good. Castle early.'); // (a bold with its end gone)
});

test('a statement the name was only said around stays', () => {
  for (const [was, is] of [
    ['Larry says that your bishop belongs outside the pawns.', 'Your bishop belongs outside the pawns.'],
    ['Larry thinks you should castle here.', 'You should castle here.'],
    ['Larry thinks a lot of this move.', ''],
    ['According to Larry, 6...e6 was calmer.', '6...e6 was calmer.'],
    ["In Larry's opinion, dxc5 was simpler.", 'dxc5 was simpler.'],
    ['This is, according to Larry, the best move.', 'This is the best move.'],
    ['As Larry would say, checks first!', 'Checks first!'],
    ['“Look at every check,” says Larry.', '“Look at every check.”'],
    ['Nice move (Larry loved this one). Keep going.', 'Nice move. Keep going.'],
    ["**Larry's verdict:** You were better after 12. Nf3.", '**Verdict:** You were better after 12. Nf3.'],
    ["Larry's rule: check every capture. Larry's homework: 10 forks a day.", 'Rule: check every capture. Homework: 10 forks a day.'],
    ["Larry's advice is to castle.", 'The advice is to castle.'],
    ['Larry: play Nf3 next time.', 'Play Nf3 next time.'],
  ]) assert.equal(withoutName(was), is, was);
});

test('who wrote it, on a line of its own, goes', () => {
  const end = (last) => clean(`Review\n\nCastle early.\n\n${last}`);
  for (const last of ['— Larry', 'Your coach, Larry', 'Best wishes, Larry-Duet', 'Reviewed by Larry and Claude', '**Analyst:** Larry (checked by Stockfish 18)', '---\n\nLarry-Duet']) {
    assert.equal(end(last), 'Review\n\nCastle early.', last);
  }
  assert.equal(end('Keep it up! — Larry'), 'Review\n\nCastle early.\n\nKeep it up!');
  assert.equal(clean('Review\n\n**White:** Ana (900) · **Black:** Bo (850) · Analysis by Larry'), 'Review\n\n**White:** Ana (900) · **Black:** Bo (850)');
  assert.equal(clean('Review\n\n| Move | Larry says |\n|---|---|\n| 5...c5 | good |'), 'Review\n\n| Move | |\n|---|---|\n| 5...c5 | good |');
});

test('a text without the name comes back as it is, letter for letter', () => {
  const s = '  Review  \n\n\n\n**White:** Ana\n\n---\n\nA duet of knights. Stockfish 18 gives +1.2. Clarry.  ';
  assert.equal(clean(s), s);
  assert.equal(clean('A Queen and Bishop Duet'), 'A Queen and Bishop Duet');
  assert.equal(clean(''), '');
  assert.equal(clean(null), '');
});

test('a player called Larry is a player', () => {
  const s = "Larry's Game Analysis — Italian Game\n\n**White:** Larry King (900)\n**Black:** you\n\nLarry played 4. Ng5. Larry-Duet found 5...Nxe4. Then Larry lost a knight.";
  const is = 'Game Analysis — Italian Game\n\n**White:** Larry King (900)\n**Black:** you\n\nLarry played 4. Ng5. Then Larry lost a knight.';
  assert.equal(clean(s), is); // (by the review's own heading)
  assert.equal(withoutName('Larry lost a knight. Claude agrees.', ['Larry King']), 'Larry lost a knight.');
  assert.equal(withoutName('Claude lost a knight. Larry agrees.', ['Claude B.']), 'Claude lost a knight.');
  assert.deepEqual(gameNames({ meta: { white: 'Larry K.', black: '' } }, { name: 'Ana' }), ['Larry K.', 'Ana']);
});

test('nothing it gives still says it', () => {
  for (const s of [
    REVIEW, "Larry Larry's Larry", 'Larry\nLarry-Duet\nLARRY', '## Larry ## Larry', 'by Larry by Claude', '(Larry (Larry))', 'x Larry\ty', '**Larry', '|Larry|',
    'Larry,Claude&ChatGPT', "'Larry'", '“Larry”', 'Mr. Larry e.g. Larry vs. Larry', 'GPT-5.2 and AI', '…Larry…', 'larry', "larrys'",
  ]) {
    assert.equal(named(clean(s)), false, s);
    assert.equal(clean(clean(s)), clean(s), s);
  }
});

const P = {
  v: 1,
  id: 'abc',
  x: 5,
  rv: REVIEW,
  mk: {
    l: [[3, 'e2e4']],
    c: [[2, 'Larry says that this hits d5.'], [4, 'Larry liked it.'], [6, 'A calm move.'], [[3, 'e2e4'], 'Claude found this.']],
    m: [[2, 'Ge2e4', '']],
    b: [[2, '!']],
    k: [[2, 'C', 'Larry: loose knight'], [4, 'L', 'Larry-Duet']],
    q: [],
    o: [[5, 'M', 'Larry saw it', 'p', 'e5']],
    t: [[6, 'fork', 'w', 'p', '', '', 'Larry-Duet note']],
    h: [],
  },
};

test('a delivery without the name: its review, comments and notes', () => {
  const C = unsigned(P);
  assert.notEqual(C, P);
  assert.equal(C, unsigned(P)); // the same one every time
  assert.equal(named(JSON.stringify(C)), false);
  assert.ok(C.rv.startsWith('Game Analysis — Classical Caro-Kann'));
  assert.deepEqual(C.mk.c, [[2, 'This hits d5.'], [6, 'A calm move.']]); // one that said nothing else isn't in it
  assert.deepEqual(C.mk.k, [[2, 'C', 'Loose knight'], [4, 'L']]);
  assert.deepEqual(C.mk.o, [[5, 'M', '', 'p', 'e5']]);
  assert.deepEqual(C.mk.t, [[6, 'fork', 'w', 'p', '', '']]);
  for (const f of ['l', 'm', 'b', 'q', 'h']) assert.deepEqual(C.mk[f], P.mk[f]);
  // a row is still known as it was delivered
  assert.equal(asDelivered(C.mk.c[0]), P.mk.c[0]);
  assert.equal(asDelivered(C.mk.c[1]), P.mk.c[2]);
  // the packet itself is never changed, and one without the name is left alone
  assert.equal(P.mk.c.length, 4);
  const plain = { ...P, rv: 'A calm game.', mk: { ...P.mk, c: [], k: [], o: [], t: [] } };
  assert.equal(unsigned(plain), plain);
  assert.equal(unsigned(null), null);
  // the people in the game are read anew when they change
  assert.deepEqual(unsigned(P, ['Larry K.']).mk.c[1], [4, 'Larry liked it.']);
});

test('a game’s records as they are shown', () => {
  const rec = { note: 'Larry (my note)', an: '{"v":1}', lr: REVIEW, at: 7 };
  const out = unnamed(rec);
  assert.deepEqual(out, { ...rec, lr: clean(REVIEW) }); // the Notes card and the analysis are the coach's own
  const plain = { note: '', an: '', lr: 'A calm game.' };
  assert.equal(unnamed(plain), plain);
  assert.equal(unnamed(null), null);
  assert.deepEqual(unnamed({ note: 'a', an: '', lr: 'Larry' }), { note: 'a', an: '' });
});

const MOVES = ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5'];
const game = (over) => ({ id: 'g1', moves: MOVES, meta: { white: 'Ana', black: 'Bo' }, ...over });

test('reviews kept before the rule: the account’s own copies', () => {
  const own = game({ gameReview: { note: '', an: '', lr: REVIEW, at: 7 } });
  const [x, ...more] = tidy([{ id: 'p1', kind: 'student', name: 'Bo', games: [own] }]);
  assert.equal(more.length, 0);
  assert.deepEqual([x.playerId, x.gameId], ['p1', 'g1']);
  assert.equal(x.from.lr, REVIEW);
  assert.equal(x.records.lr, clean(REVIEW));
  assert.equal(x.records.at, 7); // as old as it was: never taken for a newer copy
  // looked at once, until the game changes; nothing to do once it's clean
  const seen = new WeakSet();
  const players = [{ id: 'p1', games: [own] }];
  assert.equal(tidy(players, { seen }).length, 1);
  assert.equal(tidy(players, { seen }).length, 0);
  assert.equal(tidy([{ id: 'p1', games: [{ ...own, gameReview: x.records }] }], { seen }).length, 0);
  // a game without one, or without the name
  assert.deepEqual(tidy([{ id: 'p1', games: [game(), game({ gameReview: { note: 'n', an: '' } })] }, { id: 'p2' }]), []);
  assert.deepEqual(tidy(null), []);
});

test('…in a student’s account, what a coach put there is the coach’s to correct', () => {
  const theirs = game({ addedBy: 'coach', gameReview: { note: '', an: '', lr: REVIEW } });
  const delivered = game({ reviews: { coach: { rev: 1, body: withGameReview(null, game(), { note: '', an: '', lr: REVIEW, at: 9 }) } } });
  const me = { id: 'me', kind: 'self', name: 'Bo' };
  assert.deepEqual(tidy([{ ...me, games: [theirs, delivered] }]), []);
  // …and it's shown without the name all the same
  assert.equal(named(unnamed(recordsFor(delivered, me)).lr), false);
});

test('…a coach’s review of a student’s own game: the coach’s layer, sent again if it was sent', () => {
  const body = withGameReview(null, game(), { note: 'Well played', an: '', lr: REVIEW, at: 9 });
  const g = (review) => game({ link: { uid: 's', origin: 'student' }, gameReview: { note: '', an: '', lr: REVIEW, at: 3 }, review });
  const player = { id: 'p1', kind: 'student', name: 'Bo' };
  const run = (review) => tidy([{ ...player, games: [g(review)] }]);
  const [sent] = run({ v: 1, body, editedAt: 20, savedAt: 20 });
  assert.equal(sent.from, body);
  assert.equal(sent.publish, true);
  const kept = recordsFor(g({ body: sent.body }), player);
  assert.deepEqual(kept, { note: 'Well played', an: '', lr: clean(REVIEW), at: 9 });
  assert.equal(run({ v: 1, body, editedAt: 20, savedAt: 0 })[0].publish, false); // never sent
  assert.equal(run({ v: 1, body, editedAt: 30, savedAt: 20 })[0].publish, false); // changed since: goes when it's saved
  assert.deepEqual(run(undefined), []); // the student's own copy is never the coach's to write
});

test('…and the comments accepted from a delivery kept here, never the coach’s own', () => {
  const an = JSON.stringify({
    v: 1,
    c: [[2, 'My own words.\nLarry says that this hits d5.'], [4, 'Larry liked it.'], [8, 'Larry is a friend of mine.']],
    k: [[2, 'C', 'Larry: loose knight'], [6, 'A', 'Larry']],
  });
  const g = game({ gameReview: { note: '', an, at: 3 } });
  assert.deepEqual(tidy([{ id: 'p1', games: [g] }]), []); // no delivery here: all of it could be the coach's
  const [x] = tidy([{ id: 'p1', games: [g] }], { packetOf: () => P });
  const A = JSON.parse(x.records.an);
  assert.deepEqual(A.c, [[2, 'My own words.\nThis hits d5.'], [8, 'Larry is a friend of mine.']]);
  assert.deepEqual(A.k, [[2, 'C', 'Loose knight'], [6, 'A', 'Larry']]);
});

test('…written: only where the review is still the one that was read', () => {
  const own = game({ updatedAt: 5, gameReview: { note: '', an: '', lr: REVIEW, at: 7 } });
  const [x] = tidy([{ id: 'p1', games: [own] }]);
  const done = tidied(own, x);
  assert.deepEqual(done, { ...own, gameReview: { note: '', an: '', lr: clean(REVIEW), at: 7 } }); // its time stays: no one's edit
  assert.equal(own.gameReview.lr, REVIEW);
  const changed = { ...own, gameReview: { ...own.gameReview, lr: `${REVIEW} More.` } };
  assert.equal(tidied(changed, x), changed);
  const only = game({ gameReview: { note: '', an: '', lr: 'Larry', at: 7 } });
  assert.deepEqual(tidied(only, tidy([{ id: 'p1', games: [only] }])[0]), game());
  // the coach's layer: sent again only where it had been
  const body = withGameReview(null, game(), { note: '', an: '', lr: REVIEW, at: 9 });
  const g = (review) => game({ link: { uid: 's', origin: 'student' }, review });
  const run = (review) => tidied(g(review), tidy([{ id: 'p1', kind: 'student', games: [g(review)] }])[0], 99).review;
  const sent = run({ v: 1, body, editedAt: 20, savedAt: 20 });
  assert.deepEqual([sent.v, sent.editedAt, sent.savedAt, named(sent.body)], [1, 99, 99, false]);
  const draft = run({ v: 1, body, editedAt: 30, savedAt: 20 });
  assert.deepEqual([draft.editedAt, draft.savedAt, named(draft.body)], [30, 20, false]);
  const other = g({ v: 1, body: sent.body, editedAt: 1, savedAt: 1 });
  assert.equal(tidied(other, tidy([{ id: 'p1', kind: 'student', games: [g({ v: 1, body, editedAt: 20, savedAt: 20 })] }])[0]), other);
});

// The two accounts, from an accepted review with the name in it to a student's copy without it.
const S = 'studentuid';
const C = 'coachuid';
const NOW = 1_800_000_000_000;
const SHARED = 'game0001'; // (as long as a real one: a shorter id isn't taken)
const typed = (rev, coachGame) => ({
  id: `lg_${coachGame.id}_${rev}`, fromUid: C, fromName: 'Coach', gameId: coachGame.id, rev, resend: false,
  patch: JSON.stringify(buildPatch(coachGame).patch),
});

test('…on a game the coach typed in: corrected on the coach’s card, sent, and the student’s copy follows', () => {
  const put = (state, d, now) => applyCoachGames(state, [d], { studentUid: S, ledger: { games: {} }, now }).state;
  const theirs = (state) => state.players.flatMap((p) => p.games)[0];
  const records = { note: 'Look at move 2', an: '', lr: REVIEW, at: 7 };
  const mine = { ...game({ id: SHARED, gameReview: records }), link: { uid: S, base: {}, seen: false, sent: null } };
  let student = put({ players: [], openings: [] }, typed(NOW, mine), NOW);
  assert.ok(named(theirs(student).gameReview.lr), 'as it went out before the rule');
  // what the coach's card remembers of that
  const card = { id: 'p1', kind: 'student', linkPrimed: true, games: [{
    ...mine, link: { uid: S, base: hashesOf(theirs(student)), seen: true, sent: { rev: NOW, h: hashesOf(mine), ph: 'x' } },
  }] };
  const fold = (c) => mergeLinkedGames(c, {
    studentUid: S, coachUid: C, games: [theirs(student)], complete: true, ledger: { games: {} }, now: NOW + 5,
  }).card;
  // the student's device leaves a coach's words to the coach
  assert.deepEqual(tidy(student.players), []);
  const [x] = tidy([card]);
  const fixed = { ...card, games: [tidied(card.games[0], x)] };
  assert.equal(fold(fixed).games[0].gameReview.lr, clean(REVIEW), 'the student’s copy, still as it was, doesn’t put it back');
  assert.ok(needsSend(fixed.games[0], { linkActive: true }));
  student = put(student, typed(NOW + 10, fixed.games[0]), NOW + 10);
  const { lr, note, at } = theirs(student).gameReview;
  assert.deepEqual({ lr, note, at }, { lr: clean(REVIEW), note: records.note, at: records.at });
  assert.deepEqual(tidy([fold(fixed)]), [], 'done: nothing left to correct');
});

test('…on a student’s own game: the coach’s review is sent once more, without it', () => {
  const own = game({ id: SHARED });
  const layer = (lr) => withGameReview(null, own, { note: 'Look at move 2', an: '', lr, at: 9 });
  const body = layer(REVIEW);
  const mine = { ...own, link: { uid: S, origin: 'student', base: {}, seen: true, sent: null, reviewSent: { savedAt: 20, ph: reviewHash(body), rev: 1 } }, review: { v: 1, body, editedAt: 20, savedAt: 20 } };
  assert.ok(!needsReviewSend(mine, { linkActive: true }), 'sent already');
  const [x] = tidy([{ id: 'p1', kind: 'student', games: [mine] }]);
  const fixed = tidied(mine, x, NOW);
  assert.ok(needsReviewSend(fixed, { linkActive: true }));
  const d = (rev, review) => ({ id: `lr_${C}_${own.id}_${rev}`, kind: 'game', v: 2, fromUid: C, fromName: 'Coach', gameId: own.id, rev, review });
  let state = { players: [{ id: 'me', kind: 'self', name: 'My games', games: [own] }] };
  for (const [rev, review] of [[10, body], [11, fixed.review.body]]) {
    state = applyCoachReviews(state, [d(rev, review)], { now: NOW + rev }).state;
  }
  const mirror = state.players[0].games[0];
  assert.equal(named(JSON.stringify(mirror.reviews)), false);
  assert.equal(recordsFor(mirror, state.players[0]).lr, clean(REVIEW));
  assert.equal(recordsFor(mirror, state.players[0]).note, 'Look at move 2');
});
