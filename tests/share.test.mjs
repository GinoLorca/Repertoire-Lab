// What travels through the deliveries collection — src/lib/cloud/share.js:
// consent for games, whose an opening is, and lessons of Board Editor positions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  eligibleGameDelivery, deliveryPayload, applyDelivery,
  lessonPosition, lessonPositions, lessonDocs, applyLesson, lessonTaken, isLesson, isAnyLesson, LESSON_MAX,
  lessonPlan, takenByLessonApp, lessonRecipient, canSendLesson, sendLessonToStudent, acceptDelivery, sendProblem,
  sendLines, lineDocs, partsOf, joinParts, deliveryIds, PART_BYTES,
} from '../src/lib/cloud/share.js';
import { recycledCopy, groupPositions, renameFolder } from '../src/lib/savedPositions.js';
import { server, resetServer, cloud } from './fakes/firebase.mjs';
import { mergeBackup } from '../src/lib/backup.js';

const d = (extra = {}) => ({ id: 'd1', kind: 'game', v: 1, fromUid: 'x', ...extra });

test('a game from a linked coach applies on its own', () => {
  assert.equal(eligibleGameDelivery(d({ fromUid: 'coach' }), new Set(['coach'])), true);
});

test('a stranger can\'t make their own game count as accepted', () => {
  assert.equal(eligibleGameDelivery(d({ acceptedAt: { seconds: 1 } }), new Set()), false);
});

test('a game the student accepted on this device applies', () => {
  assert.equal(eligibleGameDelivery(d(), new Set(), new Set(['d1'])), true);
});

test('dismissed, unknown kinds and future versions never apply', () => {
  assert.equal(eligibleGameDelivery(d({ fromUid: 'coach', dismissedAt: 1 }), new Set(['coach'])), false);
  assert.equal(eligibleGameDelivery(d({ fromUid: 'coach', kind: 'lines' }), new Set(['coach'])), false);
  assert.equal(eligibleGameDelivery(d({ fromUid: 'coach', v: 2 }), new Set(['coach'])), false);
});

// ---------------------------------------------------------------------------
// Whose an opening is travels no further than the coach's own app.
// ---------------------------------------------------------------------------
const built = (extra = {}) => ({
  id: 'o1', name: 'Jobava', ownerId: 'card-wavy', chapters: [{ id: 'c1', name: 'Main', variations: [{ id: 'v1', name: 'A', moves: ['d4'], learned: true }] }], ...extra,
});

test('an opening built for a student leaves without the coach\'s card id on it', () => {
  const [sent] = deliveryPayload([built()]);
  assert.equal(sent.ownerId ?? null, null);
  assert.equal(sent.chapters[0].variations[0].learned, false, 'and still without the coach\'s progress');
});

test('one that was sent with an owner still lands in the student\'s own repertoire', () => {
  // Deliveries sent before the fix are still sitting in inboxes, owner and all.
  const st = applyDelivery({ openings: [], players: [] }, { openings: [built()] });
  assert.equal(st.openings[0].ownerId ?? null, null);
  // …and accepting again brings back one an earlier accept left hidden.
  const hidden = { openings: [built()], players: [] };
  const healed = applyDelivery(hidden, { openings: deliveryPayload([built()]) });
  assert.equal(healed.openings.length, 1);
  assert.equal(healed.openings[0].ownerId ?? null, null);
});

test('what’s sent says nothing about stars that aren’t there, and holds no undefined', () => {
  const [sent] = deliveryPayload([built({
    starred: false, tags: undefined,
    chapters: [{ id: 'c1', name: 'Main', starred: false, section: undefined, variations: [
      { id: 'v1', name: 'A', moves: ['d4'], starred: false, startFen: undefined },
      { id: 'v2', name: 'B', moves: ['e4'], starred: true, comments: { 0: undefined, 1: 'Hi' } },
    ] }],
  })]);
  const [c] = sent.chapters;
  assert.ok(!('starred' in sent) && !('starred' in c) && !('starred' in c.variations[0]));
  assert.equal(c.variations[1].starred, true, 'a star of the coach’s goes with the line');
  assert.deepEqual(sent, JSON.parse(JSON.stringify(sent)), 'Firestore refuses a whole document over one undefined');
  assert.ok(!('tags' in sent) && !('section' in c) && !('startFen' in c.variations[0]));
  // So a line sent again leaves the star the student has put on it.
  const mineNow = { openings: [{ id: 'o1', name: 'Jobava', starred: true, chapters: [{ id: 'c1', name: 'Main', starred: true, variations: [{ id: 'v1', name: 'A', moves: ['d4'], starred: true }] }] }], players: [] };
  const [o] = applyDelivery(mineNow, { openings: [sent] }).openings;
  assert.deepEqual([o.starred, o.chapters[0].starred, o.chapters[0].variations[0].starred], [true, true, true]);
});

// ---------------------------------------------------------------------------
// A big send goes in parts, and arrives as one.
// ---------------------------------------------------------------------------
const many = (at, k, words = 40) => Array.from({ length: k }, (_, i) => ({
  id: `${at}${i}`, name: `Line ${i}`, moves: ['d4', 'd5'], comments: { 1: 'é'.repeat(words) },
}));
const big = () => [
  { id: 'o1', name: 'Jobava', color: 'white', ownerId: 'card', freeChapterOrder: true, courses: [{ id: 'k', name: 'Course' }], chapters: [
    { id: 'c2', name: 'Second made, first shown', courseId: 'k', variations: many('a', 30) },
    { id: 'c1', name: 'First', variations: many('b', 25) },
  ] },
  { id: 'o2', name: 'Caro-Kann', color: 'black', ownerId: 'card', chapters: [{ id: 'c3', name: 'Main', variations: many('c', 20) }] },
];
const who = { to: { uid: 'student1', name: 'student' }, from: { uid: 'coach1', screenName: 'coach', role: 'coach' } };
const lineIds = (openings) => openings.flatMap((o) => o.chapters.flatMap((c) => c.variations.map((v) => v.id)));
const bytes = (x) => new TextEncoder().encode(JSON.stringify(x)).length;

test('a send that fits is one delivery, exactly as it always was', () => {
  const [doc, ...rest] = lineDocs({ ...who, openings: big(), message: 'Hi' });
  assert.equal(rest.length, 0);
  assert.deepEqual(Object.keys(doc).sort(), ['acceptedAt', 'dismissedAt', 'fromName', 'fromRole', 'fromUid', 'message',
    'openings', 'readAt', 'sentAt', 'summary', 'toName', 'toUid'].sort());
  assert.deepEqual(doc.openings, deliveryPayload(big()));
  assert.equal(doc.summary, '2 openings · 3 chapters · 75 lines');
});

test('one that doesn’t is cut between lines: none lost, none twice, none too big', () => {
  const payload = deliveryPayload(big());
  // (An opening's kid card alone is 6 KB.)
  const parts = partsOf(payload, 9000);
  assert.ok(parts.length > 2 && parts.length < 12);
  assert.ok(parts.every((p) => bytes(p) <= 9000), 'counted in bytes, not letters');
  assert.deepEqual(parts.flatMap(lineIds), lineIds(payload));
  for (const p of parts) for (const o of p) assert.ok(o.chapters.length && o.chapters.every((c) => c.variations.length), 'and no empty shells');
  // Said once: see partsOf.
  assert.deepEqual(parts.map((p) => p.some((o) => o.freeChapterOrder)), parts.map((_, i) => i === 0));
  // A line too big for a part still goes, in one of its own.
  assert.deepEqual(partsOf(payload, 10).map((p) => lineIds(p).length), Array(75).fill(1));
  assert.ok(PART_BYTES < 1048576 * 0.8, 'well inside what a document holds');
});

test('a big send: every part passes the deliveries rules, and says which it is', async () => {
  resetServer();
  // 900 lines with a page of notes each: more than one document holds.
  const openings = [{ ...big()[0], chapters: [{ id: 'c1', name: 'All', variations: many('x', 900, 700) }] }];
  const ids = await sendLines({ ...who, openings, message: 'For the summer' });
  const docs = ids.map((id) => server.get(`deliveries/${id}`));
  assert.equal(docs.length, 2);
  assert.deepEqual(docs.map((x) => [x.part, x.parts, x.summary]), [
    [1, 2, `Part 1 of 2 · 1 opening · 1 chapter · ${lineIds(docs[0].openings).length} lines`],
    [2, 2, `Part 2 of 2 · 1 opening · 1 chapter · ${lineIds(docs[1].openings).length} lines`],
  ]);
  assert.equal(docs[0].batch, docs[1].batch);
  for (const x of docs) {
    assert.ok(Object.keys(x).length < 30 && x.fromUid === 'coach1' && x.toUid === 'student1');
    assert.ok(bytes(x) < 1048576);
    assert.deepEqual([x.readAt, x.acceptedAt, x.dismissedAt], [null, null, null]);
  }
  assert.equal([...server.keys()].length, 2);
});

test('a very big send that fails on the way is taken back: all of it or none', async () => {
  resetServer();
  const { firestore } = await cloud();
  const real = firestore.writeBatch;
  let saves = 0;
  firestore.writeBatch = (db) => {
    const batch = real(db);
    return { ...batch, commit: async () => { saves += 1; if (saves === 2) throw Object.assign(new Error('gone'), { code: 'unavailable' }); await batch.commit(); } };
  };
  try {
    const openings = [{ ...big()[0], chapters: [{ id: 'c1', name: 'All', variations: many('x', 3500, 450) }] }];
    await assert.rejects(sendLines({ ...who, openings, message: '' }), /gone/);
    assert.equal(saves, 2);
    assert.deepEqual([...server.keys()], []);
  } finally { firestore.writeBatch = real; }
});

const parted = (max = 9000) => lineDocs({ ...who, openings: big(), message: 'Hi', batch: 'b1', sentAt: 7, max })
  .map((x, i) => ({ id: `d${i + 1}`, ...x }));

test('the bell shows the parts as the one send they are', () => {
  const docs = parted();
  const other = { id: 'z', fromUid: 'coach1', openings: [built()], summary: 'one more' };
  // (However the server hands them over: they were saved at one moment.)
  const shown = joinParts([docs[2], other, docs[0], docs[1], ...docs.slice(3)]);
  assert.deepEqual(shown.map((x) => x.id), ['d1', 'z']);
  assert.deepEqual(deliveryIds(shown[0]), docs.map((x) => x.id));
  assert.deepEqual(deliveryIds(shown[1]), ['z']);
  assert.deepEqual(shown[0].openings, deliveryPayload(big()));
  assert.deepEqual([shown[0].summary, shown[0].message, shown[0].sentAt, shown[0].acceptedAt], ['2 openings · 3 chapters · 75 lines', 'Hi', 7, null]);
  assert.equal(shown[1], other, 'anything else is as it was');
});

test('parts of somebody else’s are never joined to these, and taken ones stay apart', () => {
  const docs = parted();
  const forged = { ...docs[1], id: 'evil', fromUid: 'stranger' };
  assert.deepEqual(joinParts([docs[0], forged]).map((x) => x.id), ['d1', 'evil']);
  const half = joinParts(docs.map((x, i) => (i === 0 ? { ...x, acceptedAt: 1 } : x)));
  assert.equal(half.length, 2);
  assert.deepEqual([half[0].id, Boolean(half[0].acceptedAt), half[0].summary.startsWith('Part 1')], ['d1', true, true]);
  assert.deepEqual([deliveryIds(half[1]).length, Boolean(half[1].acceptedAt)], [docs.length - 1, false]);
  assert.equal(joinParts(docs.map((x) => ({ ...x, readAt: 3 })))[0].readAt, 3);
  assert.equal(joinParts(docs.map((x, i) => ({ ...x, readAt: i ? 3 : null })))[0].readAt, null, 'read when all of them are');
});

test('taken together or one by one, in either order, it comes to the same', () => {
  const docs = parted();
  const empty = { openings: [], players: [] };
  const once = applyDelivery(empty, joinParts(docs)[0]).openings;
  assert.deepEqual(once.map((o) => o.chapters.map((c) => [c.id, c.variations.length])), [[['c2', 30], ['c1', 25]], [['c3', 20]]]);
  const oneByOne = docs.reduce((st, x) => applyDelivery(st, x), empty).openings;
  assert.deepEqual(oneByOne, once);
  const backwards = [...docs].reverse().reduce((st, x) => applyDelivery(st, x), empty).openings;
  assert.deepEqual(new Set(lineIds(backwards)), new Set(lineIds(once)));
  assert.deepEqual(backwards.find((o) => o.id === 'o1').chapters.map((c) => c.id), ['c2', 'c1'], 'the coach’s order of chapters');
});

test('an opening they were sent before, under other ids: added to in the app, not doubled', () => {
  const before = applyDelivery({ openings: [], players: [] }, { openings: deliveryPayload([built({ ownerId: null })]) });
  const card = built({ id: 'copy', chapters: [{ id: 'copy-c', name: 'main', variations: [
    { id: 'copy-v', name: 'A', moves: ['d4'] }, { id: 'copy-w', name: 'B', moves: ['d4', 'd5'] }] }] });
  const [o, ...rest] = applyDelivery(before, { openings: deliveryPayload([card]) }).openings;
  assert.equal(rest.length, 0);
  assert.deepEqual([o.id, o.chapters.map((c) => [c.id, c.variations.map((v) => v.id)])], ['o1', [['c1', ['v1', 'copy-w']]]]);
});

// ---------------------------------------------------------------------------
// Lessons: recycled Board Editor positions, sent on to a student's app.
// ---------------------------------------------------------------------------

const FEN = '1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1';
const coach = { uid: 'coach1', screenName: 'gino', role: 'coach' };
const wavy = { uid: 'wavy1', name: 'wavy-jr' };
// The coach's copy in Wavy's Lesson 4, as Recycle makes it — at a fixed
// moment (1000), so a later edit on the coach's side (updatedAt) is later.
const copyFor = (id = 'cp1', extra = {}) => recycledCopy({
  id: 'luc', name: 'Lucena', fen: FEN, folder: 'Rook endgames', arrows: [['c1', 'c4', '#15781B']], squares: { b7: '#882020' }, ...extra,
}, {
  ownerId: 'card-wavy', folder: 'Lesson 4', id, now: 1000,
});
// …and the same copy after the coach edits it in the Board Editor.
const editedFor = (id, at, extra = {}) => ({ ...copyFor(id, extra), updatedAt: at });
const lessonFor = (positions, extra = {}) => ({
  id: 'd1', ...lessonDocs({ to: wavy, from: coach, lesson: 'Lesson 4', positions })[0], ...extra,
});
const studentState = (savedPositions = []) => ({
  openings: [], players: [], categories: [], playlists: [], labEntries: [], savedPositions,
});

test('a lesson leaves without the coach\'s owner, source or folder on its positions', () => {
  const [doc] = lessonDocs({ to: wavy, from: coach, lesson: ' Lesson 4 ', positions: [copyFor()] });
  assert.equal(typeof doc.positions, 'string', 'one string: Firestore takes no arrow lists inside a list');
  const [p] = lessonPositions(doc);
  assert.equal(p.id, 'cp1', 'the copy\'s own id travels');
  assert.equal('ownerId' in p, false);
  assert.equal('recycledFrom' in p, false);
  assert.equal('folder' in p, false);
  assert.deepEqual(p.arrows, [['c1', 'c4', '#15781B']]);
  assert.equal(doc.kind, 'lesson');
  assert.equal(doc.v, 1);
  assert.equal(doc.lesson, 'Lesson 4');
  assert.deepEqual(doc.openings, [], 'an app from before lessons finds no lines in it');
  assert.equal(doc.summary, 'A lesson, “Lesson 4” · 1 position — not in your Board Editor? Reload Repertoire Lab to update.');
  assert.equal(isLesson(doc), true);
});

test('a lesson document passes the deliveries rules as they are published', () => {
  // firebase/firestore.rules: sent as yourself, to someone, fewer than 30 fields.
  const [doc] = lessonDocs({ to: wavy, from: coach, lesson: 'Lesson 4', positions: [copyFor()] });
  assert.equal(doc.fromUid, coach.uid);
  assert.equal(typeof doc.toUid, 'string');
  assert.ok(Object.keys(doc).length < 30, `${Object.keys(doc).length} fields`);
  for (const k of ['readAt', 'acceptedAt', 'dismissedAt']) assert.equal(doc[k], null);
});

test('a big lesson goes as several deliveries of at most LESSON_MAX positions', () => {
  const many = Array.from({ length: LESSON_MAX + 5 }, (_, i) => copyFor(`cp${String(i).padStart(3, '0')}`));
  const docs = lessonDocs({ to: wavy, from: coach, lesson: 'Lesson 4', positions: many });
  assert.deepEqual(docs.map((d) => lessonPositions(d).length), [LESSON_MAX, 5]);
  assert.equal(new Set(docs.flatMap((d) => lessonPositions(d).map((p) => p.id))).size, LESSON_MAX + 5, 'none lost, none twice');
  assert.deepEqual(lessonDocs({ to: wavy, from: coach, lesson: 'Empty', positions: [] }), [], 'nothing to send: nothing sent');
});

test('only a real position is let in: shape checked, junk dropped', () => {
  assert.deepEqual(lessonPositions({ positions: '{not json' }), []);
  assert.deepEqual(lessonPositions({ positions: 42 }), []);
  assert.deepEqual(lessonPositions({}), []);
  assert.equal(lessonPosition({ id: 'cp1', name: 'x', fen: 'not a fen' }), null);
  assert.equal(lessonPosition({ id: '../x', name: 'x', fen: FEN }), null, 'an id that can\'t be an address');
  assert.equal(lessonPosition(null), null);
  const p = lessonPosition({
    id: 'cp1', fen: FEN, name: '', arrows: [['c1', 'c4', '#fff'], ['z9', 'c4', '#fff'], 'junk'], squares: { b7: '#fff', q9: '#fff', c3: 7 }, ownerId: 'x', evil: '<script>',
  });
  assert.deepEqual(p, {
    id: 'cp1', name: 'Position', fen: FEN, arrows: [['c1', 'c4', '#fff']], squares: { b7: '#fff' },
  });
});

test('taking a lesson files its positions under the lesson\'s name, as the student\'s own', () => {
  const mine = { id: 'own1', name: 'My own', fen: FEN, folder: 'Openings' };
  const st = applyDelivery(studentState([mine]), lessonFor([copyFor('cp1'), copyFor('cp2', { name: 'Philidor' })]));
  assert.deepEqual(groupPositions(st.savedPositions).map((g) => `${g.folder}:${g.items.map((p) => p.id).join(',')}`), [
    'Lesson 4:cp1,cp2', 'Openings:own1',
  ]);
  for (const p of st.savedPositions) assert.equal(p.ownerId ?? null, null);
  assert.equal(st.savedPositions.find((p) => p.id === 'cp2').name, 'Philidor');
  assert.deepEqual(st.openings, [], 'no lines arrive with it');
});

test('a lesson sent again updates the student\'s copies instead of adding more', () => {
  const first = applyLesson(studentState(), lessonFor([copyFor('cp1')]), 1);
  // The student files it somewhere of their own; the coach then fixes the arrow and sends again.
  const moved = { ...first, savedPositions: first.savedPositions.map((p) => ({ ...p, folder: 'Endgames' })) };
  const again = lessonFor([editedFor('cp1', 5000, { arrows: [['c1', 'c8', '#15781B']] }), copyFor('cp2')], { id: 'd2' });
  const st = applyLesson(moved, again, 2);
  assert.equal(st.savedPositions.length, 2, 'cp1 once, and the new cp2');
  const cp1 = st.savedPositions.find((p) => p.id === 'cp1');
  assert.deepEqual(cp1.arrows, [['c1', 'c8', '#15781B']], 'the coach\'s board');
  assert.equal(cp1.folder, 'Endgames', 'where the student filed it');
  assert.equal(cp1.updatedAt, 2, 'an edit, as far as their own sync is concerned');
  assert.equal(st.savedPositions.find((p) => p.id === 'cp2').folder, 'Lesson 4');
});

test('a lesson is taken once its positions are all here as sent — a bare acceptedAt doesn\'t count', () => {
  const d = lessonFor([copyFor('cp1'), copyFor('cp2')]);
  assert.equal(lessonTaken(d, []), false);
  // An app from before lessons pressed its button: acceptedAt set, nothing kept.
  assert.equal(lessonTaken({ ...d, acceptedAt: { seconds: 1, nanoseconds: 0 } }, []), false);
  const half = applyDelivery(studentState(), lessonFor([copyFor('cp1')]));
  assert.equal(lessonTaken(d, half.savedPositions), false, 'half of it');
  // And a lesson really taken is taken by applying it.
  assert.equal(lessonTaken(d, applyDelivery(studentState(), d).savedPositions), true);
});

test('taken on one of the student\'s devices is taken on all of them, even after deleting a position', () => {
  const d = lessonFor([copyFor('cp1'), copyFor('cp2')]);
  const st = applyDelivery(studentState(), d);
  // Accepted on the phone: the mark only an app that knows lessons leaves.
  const marked = { ...d, acceptedAt: { at: { seconds: 9 }, lessons: 1 } };
  assert.equal(takenByLessonApp(marked), true);
  assert.equal(takenByLessonApp({ ...d, acceptedAt: { seconds: 9, nanoseconds: 0 } }), false, 'a bare time is an old app\'s');
  // cp2 deleted on the phone, synced to the iPad: the lesson doesn't come back to the iPad's bell.
  const iPad = st.savedPositions.filter((p) => p.id !== 'cp2');
  assert.equal(lessonTaken(marked, iPad), true);
  assert.equal(lessonTaken(d, iPad), false, 'without the mark it would have');
});

test('the coach changes a position and sends it again: it waits in the bell, and taking it updates the board', () => {
  const d1 = { ...lessonFor([copyFor('cp1')]), acceptedAt: { lessons: 1 } };
  const st = applyDelivery(studentState(), d1);
  assert.equal(lessonTaken(d1, st.savedPositions), true);
  // Same id, new arrow — an edit-only re-send.
  const d2 = lessonFor([editedFor('cp1', 5000, { arrows: [['c1', 'c8', '#15781B']] })], { id: 'd2' });
  assert.equal(lessonTaken(d2, st.savedPositions), false, 'the change is something to take');
  const plan = lessonPlan(st.savedPositions, d2);
  assert.deepEqual([plan.add.length, plan.update.length, plan.skipped.length], [0, 1, 0]);
  // Taken on a device whose clock runs far behind the coach's: still up to date afterwards.
  const after = applyLesson(st, d2, 1);
  assert.equal(after.savedPositions.length, 1, 'updated, not added again');
  assert.deepEqual(after.savedPositions[0].arrows, [['c1', 'c8', '#15781B']]);
  assert.equal(lessonTaken(d2, after.savedPositions), true);
  // The older delivery has nothing in it to take now — it can't roll the board back.
  assert.equal(lessonTaken({ ...d1, acceptedAt: null }, after.savedPositions), true);
  assert.equal(applyLesson(after, d1, 2), after, 'and applying it anyway changes nothing');
  // Sent again with no change at all: nothing to take, so nothing in the bell.
  assert.equal(lessonTaken(lessonFor([editedFor('cp1', 5000, { arrows: [['c1', 'c8', '#15781B']] })], { id: 'd3' }), after.savedPositions), true);
});

test('a lesson the coach renamed and sent again stays one lesson, except what the student refiled', () => {
  const W = 'card-wavy';
  const a = copyFor('aaa1');
  const b = copyFor('bbb2');
  const st = applyLesson(studentState(), lessonFor([a, b]), 1);
  // The coach renames Wavy's Lesson 4 (which re-dates its positions) and adds a third.
  const renamed = renameFolder([a, b], 'Lesson 4', 'Rook endings', 5000, W);
  const again = lessonFor([...renamed, copyFor('ccc3')], { id: 'd2', lesson: 'Rook endings' });
  const shape = (list) => groupPositions(list).map((g) => `${g.folder}:${g.items.map((p) => p.id).join(',')}`);
  assert.deepEqual(shape(applyLesson(st, again, 2).savedPositions), ['Rook endings:aaa1,bbb2,ccc3']);
  // bbb2 filed by the student somewhere of their own stays there.
  const refiled = { ...st, savedPositions: st.savedPositions.map((p) => (p.id === 'bbb2' ? { ...p, folder: 'Mine' } : p)) };
  assert.deepEqual(shape(applyLesson(refiled, again, 2).savedPositions), ['Mine:bbb2', 'Rook endings:aaa1,ccc3']);
});

test('a lesson can\'t replace a position that didn\'t come from whoever sent it', () => {
  const mine = {
    id: 'own12', name: 'My own', fen: FEN, arrows: [], squares: {}, folder: 'Openings',
  };
  // Ids aren't secret — every Copy link has one — so a stranger can name one of the student's.
  const evil = lessonFor([{ ...copyFor('own12'), name: 'Not yours', updatedAt: 9e12 }, copyFor('new99')], { fromUid: 'stranger' });
  const plan = lessonPlan([mine], evil);
  assert.deepEqual([plan.add.map((p) => p.id), plan.skipped.map((p) => p.id)], [['new99'], ['own12']]);
  const st = applyDelivery(studentState([mine]), evil);
  assert.deepEqual(st.savedPositions.find((p) => p.id === 'own12'), mine, 'theirs, exactly as it was');
  assert.ok(st.savedPositions.some((p) => p.id === 'new99'));
  // …and a position that came from one coach can't be replaced by another.
  const fromCoach = applyDelivery(studentState(), lessonFor([copyFor('cp1')]));
  const other = lessonFor([editedFor('cp1', 9e12, { name: 'Other coach' })], { id: 'd2', fromUid: 'coach2' });
  assert.equal(applyDelivery(fromCoach, other), fromCoach);
  assert.equal(fromCoach.savedPositions[0].received.from, coach.uid, 'it remembers who sent it');
});

test('colours are hex only: a url() square or arrow colour is dropped', () => {
  const p = lessonPosition({
    id: 'cp1',
    fen: FEN,
    name: 'x',
    squares: { b7: 'url(//evil.example/p.gif) #0000', c3: '#2ecc71' },
    arrows: [['c1', 'c4', 'url(//evil.example/a.gif) red'], ['d1', 'd4', '#e5534b'], ['e1', 'e4', 'red']],
  });
  assert.deepEqual(p.squares, { c3: '#2ecc71' });
  assert.deepEqual(p.arrows, [['d1', 'd4', '#e5534b']]);
});

test('a lesson from a newer app waits for this one to update: not taken as lines, not half-taken', () => {
  // (Versions 2 and 3 are lessons of drills and of sub-folders, which this app takes: below.)
  const v4 = { ...lessonFor([copyFor('cp1')]), v: 4 };
  assert.equal(isLesson(v4), false);
  assert.equal(isAnyLesson(v4), true);
  const before = studentState([{ id: 'own1', name: 'Mine', fen: FEN }]);
  assert.equal(applyDelivery(before, v4), before);
});

// ---------------------------------------------------------------------------
// Drills (lib/drills.js): a position with a recorded line, in a lesson.

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const drillFor = (id, extra = {}) => recycledCopy({
  id: 'ital',
  name: 'Italian — Main line',
  fen: START,
  arrows: [],
  squares: {},
  drill: {
    side: 'white',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'],
    notes: { 0: { c: 'Get your pieces out.', h: 'A pawn, two squares' }, 4: { c: 'Now the bishop.', a: [['f1', 'c4', '#2ecc71']] } },
  },
  ...extra,
}, { ownerId: 'card-wavy', folder: 'Italian', id, now: 1000 });

test('a drill travels in a lesson with its line, and a lesson of drills is version 2', () => {
  const [doc] = lessonDocs({ to: wavy, from: coach, lesson: 'Italian', positions: [drillFor('dr1'), copyFor('cp1')] });
  assert.equal(doc.v, 2, 'an app from before drills waits for its update');
  assert.ok(isLesson(doc), 'this app takes it');
  assert.match(doc.summary, /1 study and 1 position/);
  const [d, p] = lessonPositions(doc);
  assert.deepEqual(d.drill.moves, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']);
  assert.equal(d.drill.notes[0].c, 'Get your pieces out.');
  assert.deepEqual(d.drill.notes[4].a, [['f1', 'c4', '#2ecc71']]);
  assert.equal('drill' in p, false, 'a plain position has none');
  // A lesson with no drill in it goes as it always did: an older app takes it.
  const [plain] = lessonDocs({ to: wavy, from: coach, lesson: 'Lesson 4', positions: [copyFor('cp1')] });
  assert.equal(plain.v, 1);
  assert.match(plain.summary, /1 position —/);
});

test('a drill is checked as it arrives: only moves, notes and drawings that can be', () => {
  const bad = drillFor('dr1', {
    drill: {
      side: 'purple', moves: ['e4', '<script>', 'e5'], notes: { 1: { c: 'ok', a: [['e2', 'e4', 'url(x)']] }, 9: { c: 'gone' } },
    },
  });
  const p = lessonPosition(bad);
  assert.deepEqual(p.drill, { side: 'white', moves: ['e4'], notes: { 1: { c: 'ok' } } });
  // no moves at all: it arrives as a plain position
  assert.equal('drill' in lessonPosition(drillFor('dr2', { drill: { moves: [] } })), false);
});

test('taken, a lesson of drills is the student’s, line and all; sent again changed, the line is the coach’s new one', () => {
  const lesson = lessonFor([drillFor('dr1')]);
  const after = applyLesson(studentState(), lesson, 5000);
  const mine = after.savedPositions.find((x) => x.id === 'dr1');
  assert.equal(mine.folder, 'Lesson 4');
  assert.deepEqual(mine.drill.moves, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']);
  assert.ok(mine.received, 'it remembers it came from the coach (it opens to be played)');
  assert.ok(lessonTaken(lesson, after.savedPositions));
  // the coach turns it into the Fried Liver, and sends it again
  const fried = { ...drillFor('dr1'), updatedAt: 9000, drill: { side: 'white', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5'], notes: {} } };
  const again = applyLesson(after, lessonFor([fried]), 9500);
  assert.deepEqual(again.savedPositions.find((x) => x.id === 'dr1').drill.moves.at(-1), 'Ng5');
  // …and then a plain position: the line goes with it
  const plain = { ...drillFor('dr1'), updatedAt: 12000, drill: undefined };
  const third = applyLesson(again, lessonFor([plain]), 12500);
  assert.equal('drill' in third.savedPositions.find((x) => x.id === 'dr1'), false);
});

test('a lesson of long drills goes as several deliveries, none of them too big for a document', () => {
  const long = Array.from({ length: 40 }, (_, i) => drillFor(`dr${String(i).padStart(2, '0')}`, {
    drill: {
      side: 'white',
      moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'],
      notes: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((k) => [k, { c: 'x'.repeat(1200), h: k % 2 ? undefined : 'y'.repeat(400) }])),
    },
  }));
  // many of them: big enough to need splitting
  const many = Array.from({ length: 10 }, () => long).flat().map((d, i) => ({ ...d, id: `dr${String(i).padStart(3, '0')}` }));
  const docs = lessonDocs({ to: wavy, from: coach, lesson: 'Italian', positions: many });
  assert.ok(docs.length > 1);
  for (const d of docs) assert.ok(d.positions.length < 700000, `${d.positions.length} characters`);
  assert.equal(new Set(docs.flatMap((d) => lessonPositions(d).map((p) => p.id))).size, many.length, 'none lost, none twice');
});

test('a lesson goes to the account a linked card was linked with, not whoever has its name now', async () => {
  resetServer();
  const linked = { name: 'Wavy', profile: { linkedUid: 'wavy1', accountName: 'wavy-jr' } };
  const named = { name: 'Bo', profile: { accountName: 'bo-chess' } };
  assert.deepEqual(lessonRecipient(linked), { uid: 'wavy1', name: 'wavy-jr' });
  assert.deepEqual(lessonRecipient(named), { name: 'bo-chess' });
  assert.equal(lessonRecipient({ name: 'Cy', profile: {} }), null);
  assert.equal(canSendLesson({ name: 'Cy' }), false);
  // Wavy renamed their account and someone else took the old name.
  server.set('screenNames/wavy-jr', { uid: 'stranger', name: 'wavy-jr' });
  server.set('screenNames/bo-chess', { uid: 'bo1', name: 'bo-chess' });
  await sendLessonToStudent({
    student: linked, from: coach, lesson: 'Lesson 4', positions: [copyFor('cp1')],
  });
  await sendLessonToStudent({
    student: named, from: coach, lesson: 'Lesson 1', positions: [copyFor('cp2')],
  });
  const sent = [...server.entries()].filter(([path]) => path.startsWith('deliveries/'));
  assert.deepEqual(sent.map(([, doc]) => [doc.toUid, doc.lesson]), [['wavy1', 'Lesson 4'], ['bo1', 'Lesson 1']]);
  // The student takes it: the mark goes on the delivery, for every one of their devices.
  await acceptDelivery(sent[0][0].split('/')[1], { lesson: true });
  assert.equal(takenByLessonApp(server.get(sent[0][0])), true);
  await assert.rejects(sendLessonToStudent({
    student: { name: 'Me', profile: { linkedUid: coach.uid } }, from: coach, lesson: 'x', positions: [copyFor()],
  }), /your own account/);
});

test('a send that didn\'t go says why in plain words', () => {
  assert.match(sendProblem({ code: 'unavailable', message: 'Failed to get document because the client is offline.' }), /offline\. Try again/);
  assert.match(sendProblem({ code: 'permission-denied', message: 'Missing or insufficient permissions.' }), /signed in/);
  assert.equal(sendProblem(new Error('nobody is using the account name “x” now.')), 'nobody is using the account name “x” now.');
  assert.match(sendProblem(null), /Try again/);
});

test('an app from before lessons takes one in without harm: no lines, nothing changed', () => {
  // What applyDelivery did before lessons existed, for any kind it didn't know.
  const before = studentState([{ id: 'own1', name: 'Mine', fen: FEN }]);
  const d = lessonFor([copyFor('cp1')]);
  const old = mergeBackup(before, { openings: d.openings ?? [] }, { structure: 'incoming' });
  assert.deepEqual(old.savedPositions, before.savedPositions);
  assert.deepEqual(old.openings, []);
  // …and once that student updates, the lesson is still waiting for them.
  assert.equal(lessonTaken({ ...d, acceptedAt: { seconds: 1 } }, old.savedPositions), false);
});

test('a folder with sub-folders goes as one lesson, version 3; the student gets the same sub-folders', () => {
  const main = { ...drillFor('dr1'), folder: 'Italian' };
  const fried = { ...drillFor('dr2'), folder: 'Italian › Fried Liver' };
  const greek = { ...drillFor('dr3'), folder: 'Italian›Greek Gift' };
  const [doc] = lessonDocs({ to: wavy, from: coach, lesson: 'Italian', positions: [main, fried, greek] });
  assert.equal(doc.v, 3, 'an app from before sub-folders waits for its update');
  assert.ok(isLesson(doc));
  const sent = lessonPositions(doc);
  assert.deepEqual(sent.map((p) => p.sub ?? ''), ['', 'Fried Liver', 'Greek Gift']);
  const after = applyLesson(studentState(), { id: 'd9', ...doc }, 5000);
  const folders = Object.fromEntries(after.savedPositions.map((p) => [p.id, p.folder]));
  assert.deepEqual(folders, { dr1: 'Italian', dr2: 'Italian › Fried Liver', dr3: 'Italian › Greek Gift' });
  assert.equal('sub' in after.savedPositions[1], false, 'where it goes isn’t kept on the position itself');
  assert.equal(after.savedPositions[1].received.sub, 'Fried Liver');
  // the coach renames the lesson and sends it again: it follows, sub-folders and all…
  const again = lessonDocs({
    to: wavy, from: coach, lesson: 'Giuoco Piano', positions: [{ ...main, folder: 'Giuoco Piano', updatedAt: 9000 }, { ...fried, folder: 'Giuoco Piano › Fried Liver', updatedAt: 9000 }],
  })[0];
  // …except one the student moved themselves
  const moved = { ...after, savedPositions: after.savedPositions.map((p) => (p.id === 'dr1' ? { ...p, folder: 'My favourites' } : p)) };
  const next = applyLesson(moved, { id: 'd10', ...again }, 9500);
  const f2 = Object.fromEntries(next.savedPositions.map((p) => [p.id, p.folder]));
  assert.equal(f2.dr2, 'Giuoco Piano › Fried Liver');
  assert.equal(f2.dr1, 'My favourites');
});

test('a sub-folder sent on its own is a lesson of that name: no deeper', () => {
  const fried = { ...drillFor('dr2'), folder: 'Italian › Fried Liver' };
  const [doc] = lessonDocs({ to: wavy, from: coach, lesson: 'Italian › Fried Liver', positions: [fried] });
  assert.equal(doc.v, 2, 'nothing below it: a lesson of drills');
  const after = applyLesson(studentState(), { id: 'd11', ...doc }, 5000);
  assert.equal(after.savedPositions[0].folder, 'Italian › Fried Liver');
  // a sub-folder name with a separator in it can't make a third level
  const odd = lessonPosition({ ...fried, sub: 'A › B' });
  assert.equal(odd.sub, 'A - B');
});
