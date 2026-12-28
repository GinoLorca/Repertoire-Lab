// Lines from your repertoire, or from one student's, into another's —
// src/lib/give.js. Everybody in here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  giveSources, giveInto, asGiven, nameMentions, sayInstead, lineUp,
} from '../src/lib/give.js';
import { subsetOf } from '../src/lib/cloud/share.js';
import { mergeBackup } from '../src/lib/backup.js';
import { isKidArt } from '../src/lib/kidArtwork.js';

const line = (id, name, moves, extra = {}) => ({
  id, name, moves: moves.split(' '), comments: {}, badges: {}, tags: [], learned: false, srs: null, starred: false, ...extra,
});
const chapter = (id, name, variations, extra = {}) => ({
  id, name, section: null, subsection: null, courseId: null, tags: [], variations, ...extra,
});
const opening = (id, name, ownerId, chapters, extra = {}) => ({
  id, name, color: 'white', ownerId, tags: [], artwork: null, chapters, ...extra,
});
const players = [
  { id: 'me', name: 'The Coach', kind: 'self' },
  { id: 'robin', name: 'Robin Older', kind: 'student' },
  { id: 'alex', name: 'Alex Newer', kind: 'student' },
  { id: 'kim', name: 'Kim Nothing', kind: 'student' },
];
const names = { was: 'Robin Older', now: 'Alex Newer' };

// Robin's: a guide in two openings, half learned, with notes, a theme, a star.
const robins = () => [
  opening('r1', 'Jobava London', 'robin', [
    chapter('r1c', 'Quickstarter Guide', [
      line('r1a', 'Bishop out', 'd4 d5 Nc3 Nf6 Bf4', {
        learned: true, starred: true, srs: { level: 5, lastReview: 9 }, tags: ['f4 bishop'],
        comments: { 4: '[%cal Gf4c7] The bishop looks at c7.' }, badges: { 4: 'good' },
      }),
      line('r1b', 'Early c5', 'd4 d5 Nc3 c5 e4'),
    ], { curated: true, starred: true }),
  ], { starred: true, artwork: 'data:image/png;base64,AAAA' }),
  opening('r2', 'Caro-Kann', 'robin', [
    chapter('r2c', 'Quickstarter Guide', [
      line('r2a', 'Exchange', 'e4 c6 d4 d5 exd5 cxd5', { comments: { 5: 'Robin, take back with the c-pawn.' } }),
    ], { curated: true }),
  ], { color: 'black' }),
];
const mine = () => [opening('m1', 'Slav Defense', null, [chapter('m1c', 'Main', [line('m1a', 'Main line', 'd4 d5 c4 c6')])], { color: 'black' })];

let n = 0;
const newId = () => { n += 1; return `new${n}`; };
const all = (openings, owner) => openings.filter((o) => (o.ownerId ?? null) === owner);
const lines = (openings) => openings.flatMap((o) => o.chapters.flatMap((c) => c.variations));
const give = (openings, extra) => giveInto(openings, { to: 'alex', ...extra }, newId);
const said = (text) => text.map((x) => x.text).join('');
const marked = (text) => text.filter((x) => x.kind).map((x) => x.text);

// ---------- Whose ----------

test('whose lines: the student’s own first, then yours, then every other student’s', () => {
  const openings = [...robins(), ...mine(), opening('a1', 'English', 'alex', [chapter('a1c', 'One', [line('a1a', 'One', 'c4')])])];
  const from = giveSources(openings, players, 'alex');
  assert.deepEqual(from.map((s) => [s.id, s.own, s.openings.map((o) => o.id)]), [
    ['alex', true, ['a1']], [null, false, ['m1']], ['robin', false, ['r1', 'r2']],
  ], 'and nobody with nothing to pick from');
  assert.deepEqual(giveSources(openings, players, 'robin').map((s) => s.id), ['robin', null, 'alex']);
  assert.deepEqual(giveSources(openings, players).map((s) => s.id), [null, 'robin', 'alex'], 'no student in particular');
});

test('an opening with no lines in it isn’t offered, nor one whose student is gone', () => {
  const openings = [
    opening('x', 'Empty', null, [chapter('xc', 'Nothing', [])]),
    opening('y', 'Left behind', 'somebody-deleted', [chapter('yc', 'One', [line('ya', 'One', 'e4')])]),
  ];
  assert.deepEqual(giveSources(openings, players, 'alex'), []);
  assert.deepEqual(giveSources(null, null), []);
});

// ---------- The copy ----------

test('one student’s guides onto a new student’s card: everything but the progress', () => {
  const before = [...mine(), ...robins()];
  const as = JSON.stringify(before);
  const got = give(before, { variationIds: ['r1a', 'r1b', 'r2a'] });
  assert.equal(JSON.stringify(before), as, 'nobody else’s repertoire is touched');
  assert.deepEqual(got.lines.map((l) => [l.name, l.was]), [['Bishop out', 'new'], ['Early c5', 'new'], ['Exchange', 'new']]);
  const theirs = all(got.openings, 'alex');
  assert.deepEqual(theirs.map((o) => [o.name, o.color, o.starred]), [['Jobava London', 'white', false], ['Caro-Kann', 'black', false]]);
  assert.ok(theirs.every((o) => isKidArt(o.artwork)), 'a kid card for a cover, never somebody’s own picture');
  assert.deepEqual(theirs.map((o) => o.chapters.map((c) => [c.name, c.curated, c.starred])), [
    [['Quickstarter Guide', true, false]], [['Quickstarter Guide', true, false]],
  ]);
  const [v] = theirs[0].chapters[0].variations;
  assert.deepEqual([v.learned, v.srs, v.starred], [false, null, false]);
  assert.deepEqual([v.tags, v.comments, v.badges], [['f4 bishop'], { 4: '[%cal Gf4c7] The bishop looks at c7.' }, { 4: 'good' }]);
  // New ids throughout, and nothing shared underneath: editing one never
  // reaches the other.
  const ids = new Set(before.flatMap((o) => [o.id, ...o.chapters.flatMap((c) => [c.id, ...c.variations.map((x) => x.id)])]));
  for (const o of theirs) for (const id of [o.id, ...o.chapters.flatMap((c) => [c.id, ...c.variations.map((x) => x.id)])]) assert.ok(!ids.has(id));
  assert.notEqual(v.moves, lines(before)[1].moves);
});

test('only what’s picked goes, with the course it’s in and no other', () => {
  const o = opening('m2', 'London', null, [
    chapter('c1', 'Basics', [line('v1', 'One', 'd4 d5'), line('v2', 'Two', 'd4 Nf6')], { courseId: 'k1' }),
    chapter('c2', 'More', [line('v3', 'Three', 'd4 f5')], { courseId: 'k2' }),
  ], { courses: [{ id: 'k1', name: 'First course', artwork: 'data:x' }, { id: 'k2', name: 'Second course' }] });
  const [theirs] = all(give([o], { variationIds: ['v2'] }).openings, 'alex');
  assert.deepEqual(theirs.courses.map((k) => k.name), ['First course']);
  assert.ok(isKidArt(theirs.courses[0].artwork));
  assert.deepEqual(theirs.chapters.map((c) => [c.name, c.courseId === theirs.courses[0].id, c.variations.map((v) => v.name)]), [['Basics', true, ['Two']]]);
});

test('the same ids make the same copy: what the window sends is what the card gets', () => {
  const openings = robins();
  const first = give(openings, { variationIds: ['r1a', 'r2a'] });
  const again = give(openings, { variationIds: ['r1a', 'r2a'], ids: first.ids });
  assert.deepEqual(again.openings, first.openings);
});

test('given again, nothing is copied twice, and nothing at all changes', () => {
  const once = give(robins(), { variationIds: ['r1a', 'r1b', 'r2a'] });
  const twice = give(once.openings, { variationIds: ['r1a', 'r1b', 'r2a'], replace: true, names });
  assert.equal(twice.openings, once.openings);
  assert.deepEqual(twice.lines.map((l) => l.was), ['same', 'same', 'same']);
  assert.deepEqual(twice.lines.map((l) => l.to), once.lines.map((l) => l.to), 'their own copies, by the ids they have');
});

test('more of an opening they have goes into their chapter of that name', () => {
  const once = give(robins(), { variationIds: ['r1a'] });
  const more = give(once.openings, { variationIds: ['r1a', 'r1b'] });
  assert.deepEqual(more.lines.map((l) => l.was), ['same', 'new']);
  const [o] = all(more.openings, 'alex');
  assert.equal(all(more.openings, 'alex').length, 1);
  assert.deepEqual(o.chapters.map((c) => c.variations.map((v) => v.name)), [['Bishop out', 'Early c5']]);
});

test('a line they have in another chapter of that opening is theirs already', () => {
  const card = opening('a1', 'jobava london', 'alex', [chapter('a1c', 'My favourites', [line('a1a', 'bishop out', 'd4 d5 Nc3 Nf6 Bf4', {
    comments: { 4: '[%cal Gf4c7] The bishop looks at c7.' }, badges: { 4: 'good' },
  })])]);
  const got = give([card, ...robins()], { variationIds: ['r1a'] });
  assert.deepEqual(got.lines.map((l) => [l.was, l.to, l.in]), [['same', 'a1a', 'My favourites']]);
  assert.equal(got.openings[0], card);
});

test('another version of a line: theirs is kept, or takes the moves and notes given', () => {
  const card = opening('a1', 'Jobava London', 'alex', [chapter('a1c', 'Quickstarter Guide', [
    line('a1a', 'Bishop out', 'd4 d5 Nc3 Nf6 Bf4', { comments: { 0: 'Alex’s own note' }, learned: true, starred: true, srs: { level: 3 }, tags: ['mine'], videoTimestamp: 12 }),
    line('a1b', 'Early c5', 'd4 d5 Nc3 c5 dxc5'),
  ])]);
  const openings = [card, ...robins()];
  const kept = give(openings, { variationIds: ['r1a', 'r1b'] });
  assert.deepEqual(kept.lines.map((l) => [l.was, l.to]), [['differs', 'a1a'], ['differs', 'a1b']], 'other notes, and other moves from the same start');
  assert.equal(kept.openings, openings, 'nothing changes unless it’s asked for');
  const [o] = all(give(openings, { variationIds: ['r1a', 'r1b'], replace: true }).openings, 'alex');
  const [a, b] = o.chapters[0].variations;
  assert.deepEqual([a.id, a.comments, a.badges], ['a1a', { 4: '[%cal Gf4c7] The bishop looks at c7.' }, { 4: 'good' }]);
  assert.deepEqual([a.learned, a.starred, a.srs, a.tags, a.videoTimestamp], [true, true, { level: 3 }, ['mine'], 12], 'and how far they are stays theirs');
  assert.deepEqual([b.id, b.moves.join(' ')], ['a1b', 'd4 d5 Nc3 c5 e4']);
  assert.equal(o.chapters[0].variations.length, 2);
});

test('two different lines that share a name are two lines', () => {
  const card = opening('a1', 'Jobava London', 'alex', [chapter('a1c', 'Quickstarter Guide', [line('a1b', 'Early c5', 'e4 e5 Nf3 Nc6')])]);
  const got = give([card, ...robins()], { variationIds: ['r1b'], replace: true });
  assert.deepEqual(got.lines.map((l) => l.was), ['new']);
  assert.deepEqual(all(got.openings, 'alex')[0].chapters[0].variations.map((v) => v.moves.length), [4, 5]);
  // The same moves from another position are another line too.
  const setUp = opening('a2', 'Jobava London', 'alex', [chapter('a2c', 'Quickstarter Guide', [
    line('a2b', 'Early c5', 'd4 d5 Nc3 c5 e4', { startFen: '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1' })])]);
  assert.deepEqual(give([setUp, ...robins()], { variationIds: ['r1b'] }).lines.map((l) => l.was), ['new']);
});

test('chapters of one name in two courses: each line to its own', () => {
  const two = (owner, at) => opening(`${at}o`, 'Caro-Kann', owner, [
    chapter(`${at}1`, 'Exchange Variation', [line(`${at}1a`, 'A', 'e4 c6 d4 d5 exd5')], { courseId: `${at}k1` }),
    chapter(`${at}2`, 'Exchange Variation', [line(`${at}2a`, 'B', 'e4 c6 exd5')], { courseId: `${at}k2` }),
  ], { courses: [{ id: `${at}k1`, name: 'First author' }, { id: `${at}k2`, name: 'Second author' }] });
  const card = two('alex', 'a');
  card.chapters[1].variations = [];
  const got = give([card, two(null, 'm')], { variationIds: ['m1a', 'm2a'] });
  assert.deepEqual(got.lines.map((l) => l.was), ['same', 'new']);
  assert.deepEqual(all(got.openings, 'alex')[0].chapters.map((c) => c.variations.map((v) => v.name)), [['A'], ['B']]);
});

test('a line linked to a moment in a video keeps it only where that video is', () => {
  const video = { kind: 'youtube', id: 'aaaaaaaaaaa' };
  const from = opening('m3', 'London', null, [chapter('c', 'Basics', [line('v', 'One', 'd4 d5', { videoTimestamp: 30 })], { video })]);
  const [fresh] = all(give([from], { variationIds: ['v'] }).openings, 'alex');
  assert.deepEqual([fresh.chapters[0].video, fresh.chapters[0].variations[0].videoTimestamp], [video, 30]);
  const card = opening('a', 'London', 'alex', [chapter('ac', 'Basics', [line('av', 'Two', 'd4 Nf6')])]);
  const [joined] = all(give([card, from], { variationIds: ['v'] }).openings, 'alex');
  assert.equal(joined.chapters[0].variations[1].videoTimestamp, undefined);
});

test('nothing picked, or nobody to give it to: nothing happens', () => {
  const openings = robins();
  assert.equal(give(openings, { variationIds: [] }).openings, openings);
  assert.equal(giveInto(openings, { to: null, variationIds: ['r1a'] }, newId).openings, openings);
  assert.equal(giveInto(openings, { to: 'robin', variationIds: ['r1a'] }, newId).openings, openings, 'never from themselves');
});

test('straight to the app, no copy on the card: no stars, and no course nothing is going from', () => {
  const o = {
    ...robins()[0], courses: [{ id: 'k1', name: 'Used' }, { id: 'k2', name: 'Robin’s other course' }],
  };
  o.chapters[0].courseId = 'k1';
  const [out] = asGiven(subsetOf([o], new Set(['r1a'])));
  assert.deepEqual(out.courses.map((k) => k.name), ['Used']);
  assert.ok(!('starred' in out) && !('starred' in out.chapters[0]) && !('starred' in out.chapters[0].variations[0]));
  assert.equal(o.starred, true, 'theirs is as it was');
  const [caro] = asGiven(subsetOf(robins(), new Set(['r2a'])), { names, swap: true });
  assert.equal(caro.chapters[0].variations[0].comments[5], 'Alex, take back with the c-pawn.');
});

// ---------- Names ----------

const noting = (text) => [opening('o', 'Slav', 'robin', [chapter('c', 'Main', [line('v', 'One', 'd4 d5 c4', { comments: { 2: text } })])])];
const found = (text, name = 'Robin Older', except = '') => nameMentions(noting(text), name, except).flatMap((m) => marked(m.text));

test('a name in the notes is found as people write it', () => {
  assert.deepEqual(found('Robin, take back.'), ['Robin']);
  assert.deepEqual(found('This is Robin’s favourite, and ROBIN knows it.'), ['Robin', 'ROBIN']);
  assert.deepEqual(found('Robin Older and Mr Older'), ['Robin Older', 'Older']);
  assert.deepEqual(found('Robins robin arobin robinson'), [], 'whole words, written as a name');
  assert.deepEqual(found('José, look', 'José Luis Peña Jr.'), ['José']);
  assert.deepEqual(found('sunny, look', 'sunny99'), []);
  assert.deepEqual(found('Go Sunny99!', 'sunny99'), ['Sunny99'], 'an account name for a card name');
  assert.deepEqual(found('Robin knows', ''), []);
});

test('a name that’s also a chess word or a plain one isn’t seen everywhere', () => {
  assert.deepEqual(found('Black wants the c-file. King to g1.', 'King Black'), []);
  assert.deepEqual(found('King Black, castle.', 'King Black'), ['King Black']);
  assert.deepEqual(found('Mark this square. Will it hold? Then mark that one.', 'Mark Will'), []);
  assert.deepEqual(found('Mark, look. Here Mark takes. Mark’s move!', 'Mark Will'), ['Mark', 'Mark', 'Mark']);
  assert.deepEqual(found('In the London, play Bf4. London System again.', 'London Smith'), []);
  assert.deepEqual(found('The Smith-Morra Gambit, by Smith', 'Jo Smith'), []);
  assert.deepEqual(found('Max Lange Attack. Max, look!', 'Max Lopez'), ['Max']);
  assert.deepEqual(found('A Ruy Lopez.', 'Max Lopez'), []);
});

test('two students who share a first name: only what tells them apart', () => {
  assert.deepEqual(found('Robin, take back. Robin Older said so.', 'Robin Older', 'Robin Newer'), ['Robin Older']);
});

test('where it’s said: names of things, themes, videos and notes, each once and in order', () => {
  const o = opening('o', 'Robin’s Slav', 'robin', [
    chapter('c1', 'Plans for Robin', [
      line('v1', 'Robin 1', 'd4 d5 c4 c6', { tags: ['Robin likes'], comments: { '-1': 'Hello Robin', 3: '[%csl Gc6] Robin [%cal Gd5c4] and nobody' } }),
      line('v2', 'Two', 'd4 d5'),
    ], { section: 'Robin folder', video: { kind: 'youtube', id: 'x', title: 'Robin explains' } }),
    chapter('c2', 'Quiet', [line('v3', 'Three', 'd4')], { section: 'Robin folder' }),
  ], { courses: [{ id: 'k', name: 'Robin course' }] });
  const got = nameMentions([o], 'Robin Older');
  assert.deepEqual(got.map((m) => [m.kind, m.move, said(m.text).trim()]), [
    ['opening', undefined, 'Robin’s Slav'], ['course', undefined, 'Robin course'], ['folder', undefined, 'Robin folder'],
    ['chapter', undefined, 'Plans for Robin'], ['video', undefined, 'Robin explains'], ['line', undefined, 'Robin 1'],
    ['theme', undefined, 'Robin likes'], ['note', null, 'Hello Robin'], ['note', '2...c6', got[8] && said(got[8].text).trim()],
  ]);
  assert.match(said(got[8].text), /Robin\s+and nobody/, 'the words of a note, without its arrows');
  assert.deepEqual(got[8].where, ['Robin’s Slav', 'Plans for Robin', 'Robin 1']);
});

test('one name for the other: first for first, last for last, in capitals where it was', () => {
  const say = (text, now = 'Alex Newer') => sayInstead(noting(text)[0], { was: 'Robin Older', now }).chapters[0].variations[0].comments[2];
  assert.equal(say('Robin, ROBIN! Mr Older, Robin Older’s idea.'), 'Alex, ALEX! Mr Newer, Alex Newer’s idea.');
  assert.equal(say('[%cal Ga1h8] Robin looks at [%csl Rd4] d4'), '[%cal Ga1h8] Alex looks at [%csl Rd4] d4', 'arrows and squares as they were');
  assert.equal(say('Robin Older', 'Alex'), 'Alex', 'someone with one name');
  assert.equal(say('Nobody here'), 'Nobody here');
});

test('“say Alex instead”: in the copy, never in Robin’s', () => {
  const openings = robins();
  const got = give(openings, { variationIds: ['r2a'], names, swap: true });
  const [theirs] = all(got.openings, 'alex');
  assert.equal(theirs.chapters[0].variations[0].comments[5], 'Alex, take back with the c-pawn.');
  assert.equal(all(got.openings, 'robin')[1].chapters[0].variations[0].comments[5], 'Robin, take back with the c-pawn.');
  // …and it’s the same line when it’s given again, either way it’s asked.
  assert.deepEqual(give(got.openings, { variationIds: ['r2a'], names }).lines.map((l) => l.was), ['same']);
  assert.deepEqual(give(got.openings, { variationIds: ['r2a'], names, swap: true }).lines.map((l) => l.was), ['same']);
});

test('a copy that still says Robin, from before: put right when it’s asked for, only in the lines going', () => {
  const card = opening('a1', 'Caro-Kann', 'alex', [chapter('a1c', 'Quickstarter Guide', [
    line('a1a', 'Exchange', 'e4 c6 d4 d5 exd5 cxd5', { comments: { 5: 'Robin, take back with the c-pawn.' }, learned: true }),
    line('a1b', 'Not picked', 'e4 c6', { comments: { 0: 'Robin again' } }),
  ])], { color: 'black' });
  const openings = [card, ...robins()];
  assert.equal(give(openings, { variationIds: ['r2a'], names }).openings, openings);
  const [o] = all(give(openings, { variationIds: ['r2a'], names, swap: true }).openings, 'alex');
  assert.deepEqual(o.chapters[0].variations.map((v) => [v.id, v.learned, Object.values(v.comments)[0]]), [
    ['a1a', true, 'Alex, take back with the c-pawn.'], ['a1b', false, 'Robin again'],
  ]);
});

test('names of chapters and lines change with the notes, and are found again after', () => {
  const o = opening('r3', 'Robin’s Slav', 'robin', [chapter('c', 'Robin’s plans', [line('v', 'Robin 1', 'd4 d5')])]);
  const got = give([o], { variationIds: ['v'], names, swap: true });
  const [theirs] = all(got.openings, 'alex');
  assert.deepEqual([theirs.name, theirs.chapters[0].name, theirs.chapters[0].variations[0].name], ['Alex’s Slav', 'Alex’s plans', 'Alex 1']);
  const again = give(got.openings, { variationIds: ['v'], names, swap: true });
  assert.deepEqual(again.lines.map((l) => l.was), ['same']);
  assert.equal(all(again.openings, 'alex').length, 1);
  assert.deepEqual(nameMentions(all(again.openings, 'alex'), 'Robin Older'), []);
});

// ---------- The other end: the student's app ----------

const app = (openings) => ({ openings, players: [], categories: [], playlists: [] });
const taking = (state, openings) => mergeBackup(state, { openings: lineUp(state.openings, openings) }, { structure: 'incoming' });

test('an opening they have under other ids is added to, not doubled', () => {
  const had = opening('m1', 'Caro-Kann', null, [
    chapter('m1c', 'Everything', [
      line('m1a', 'Exchange', 'e4 c6 d4 d5 exd5 cxd5', { learned: true, srs: { level: 4, lastReview: 5 }, starred: true, comments: { 0: 'My own note', 5: 'Old words' }, badges: { 0: 'good' } }),
      line('m1b', 'Advance', 'e4 c6 d4 d5 e5'),
    ], { section: 'My folder', video: { kind: 'youtube', id: 'theirs' } }),
  ], { color: 'black', artwork: 'their picture', courses: [{ id: 'k', name: 'Course' }] });
  const sent = opening('s1', 'caro-kann', null, [
    chapter('s1c', 'everything', [
      line('s1a', 'Exchange', 'e4 c6 d4 d5 exd5 cxd5', { comments: { 5: 'New words' } }),
      line('s1z', 'Fantasy', 'e4 c6 d4 d5 f3'),
    ]),
    chapter('s2c', 'Quickstarter Guide', [line('s2a', 'Classical', 'e4 c6 d4 d5 Nc3')], { curated: true, courseId: 'sk' }),
  ], { color: 'black', artwork: 'a kid card', collapsed: true, freeChapterOrder: true, courses: [{ id: 'sk', name: 'course' }] });
  delete sent.chapters[0].variations[0].starred;
  const next = taking(app([had]), [sent]);
  assert.equal(next.openings.length, 1);
  const [o] = next.openings;
  assert.deepEqual([o.id, o.name, o.artwork, o.collapsed], ['m1', 'Caro-Kann', 'their picture', undefined]);
  assert.deepEqual(o.courses.map((k) => k.id), ['k']);
  assert.deepEqual(o.chapters.map((c) => [c.id, c.section, c.courseId, c.variations.map((v) => v.name)]), [
    ['m1c', 'My folder', null, ['Exchange', 'Advance', 'Fantasy']], ['s2c', null, 'k', ['Classical']],
  ]);
  assert.equal(o.chapters[0].video.id, 'theirs');
  const [v] = o.chapters[0].variations;
  assert.deepEqual([v.id, v.learned, v.srs.level, v.starred], ['m1a', true, 4, true], 'their progress, and their star');
  assert.deepEqual([v.comments, v.badges], [{ 0: 'My own note', 5: 'New words' }, { 0: 'good' }]);
});

test('taking the same delivery twice changes nothing the second time', () => {
  const had = opening('m1', 'Caro-Kann', null, [chapter('m1c', 'Quickstarter Guide', [line('m1a', 'Exchange', 'e4 c6')])], { color: 'black' });
  const sent = robins()[1];
  const once = taking(app([had]), [{ ...sent, ownerId: null }]);
  assert.deepEqual(taking(once, [{ ...sent, ownerId: null }]).openings, once.openings);
  assert.deepEqual(once.openings[0].chapters.map((c) => c.variations.map((v) => v.id)), [['m1a', 'r2a']]);
});

test('another side’s opening of that name, or one they have by its id, is left as it is', () => {
  const had = opening('m1', 'Caro-Kann', null, [chapter('m1c', 'A', [line('m1a', 'One', 'e4 c6')])], { color: 'white' });
  assert.equal(taking(app([had]), [{ ...robins()[1], ownerId: null }]).openings.length, 2);
  const known = [{ ...robins()[1], ownerId: null }];
  assert.equal(lineUp(known, known)[0], known[0]);
});

test('two arriving under one name stay two', () => {
  const had = opening('m1', 'Caro-Kann', null, [chapter('m1c', 'A', [line('m1a', 'One', 'e4 c6')])]);
  const twins = [opening('x1', 'Caro-Kann', null, [chapter('x1c', 'A', [line('x1a', 'One', 'e4 c6')])]),
    opening('x2', 'Caro-Kann', null, [chapter('x2c', 'A', [line('x2a', 'One', 'e4 c6')])])];
  assert.deepEqual(lineUp([had], twins).map((o) => o.id), ['m1', 'x2']);
  // The one they have by its id is that one; a namesake beside it is another.
  assert.deepEqual(lineUp([had], [twins[0], { ...had }]).map((o) => o.id), ['x1', 'm1']);
  // Chapters and lines the same: one of theirs stands for one arriving.
  const doubled = opening('y', 'Caro-Kann', null, [chapter('y1', 'A', [line('y1a', 'One', 'e4 c6')]), chapter('y2', 'A', [line('y2a', 'One', 'e4 c6')])]);
  const [o] = lineUp([had], [doubled]);
  assert.deepEqual(o.chapters.map((c) => [c.id, c.variations.map((v) => v.id)]), [['m1c', ['m1a']], ['y2', ['y2a']]]);
});
