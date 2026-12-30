// The coach's notes about games and students where two devices' settings meet
// (src/lib/duet/joining.js) — and with them the real sync engine: a brand-new
// device, one with a look of its own, somebody else signing in.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  joinMark, joinNotes, holdsNotes, withoutNotes, NOTES,
} from '../src/lib/duet/joining.js';
import { answered } from '../src/lib/duet/receiving.js';
import { stampChanges, STAMPS } from '../src/lib/settingStamps.js';
import { DEFAULT_SETTINGS, APP_NOTES } from '../src/lib/settingsDefaults.js';
import { syncNow } from '../src/lib/cloud/sync.js';
import {
  asDevice, resetServer, server, signInAs,
} from './fakes/firebase.mjs';
import { resetDevices } from './fakes/idb.mjs';

beforeEach(() => { resetServer(); resetDevices(); });

const S = '0a1b2c3d';
const C = 'RevAAAA1/Chap0001';
const sorted = (v) => (v ?? '').match(/.{5}/g)?.sort().join('') ?? '';

test('one analysis noted on two devices: as it was first taken in, with everything decided about it', () => {
  // Taken in, one suggestion accepted, one dismissed, then hidden; the other device only just found it.
  const known = { a: 1000, s: S, p: 1000, x: 1500, t: 2000, c: C, d: 'aaaaa', n: 'bbbbb', u: 1500, ut: 5000 };
  const found = { a: 1500, s: S, x: 1500, t: 9000, c: C };
  assert.deepEqual(joinMark(found, known), known);
  assert.deepEqual(joinMark(known, found), known);
  // Decided about on both: both.
  const also = { ...found, d: 'ccccc', n: 'ddddd' };
  for (const m of [joinMark(also, known), joinMark(known, also)]) {
    assert.equal(sorted(m.d), 'aaaaaccccc');
    assert.equal(sorted(m.n), 'bbbbbddddd');
    assert.equal(m.t, 2000);
  }
  assert.equal(joinMark({ ...found, y: 1 }, known).y, 1, 'every one of them accepted there');
  // Clocks apart: the Mac's ahead of the device that took it in first. Still answered.
  const early = { a: 1000, s: S, x: 1500, t: 1200, c: C };
  assert.ok(answered(joinMark(found, early)) && answered(joinMark(early, found)));
});

test('asked for on one, answered on the other; asked again since; a newer one on one of them', () => {
  const asked = { a: 1000, s: S };
  const done = { a: 1000, s: S, x: 1500, t: 2000, c: C, d: 'aaaaa' };
  assert.deepEqual(joinMark(asked, done), done);
  assert.deepEqual(joinMark(done, asked), done);
  // Asked again after that answer: still asked for, and what's on stays on.
  const again = { a: 7000, s: S, r: 1 };
  for (const m of [joinMark(again, done), joinMark(done, again)]) {
    assert.deepEqual([m.a, m.r, m.x, m.d], [7000, 1, 1500, 'aaaaa']);
    assert.equal(answered(m), false);
  }
  // A newer analysis on one: that one, with what was decided about it alone.
  const newer = { a: 7000, s: S, x: 7500, t: 8000, c: 'RevAAAA1/Chap0002', n: 'eeeee' };
  for (const m of [joinMark(newer, done), joinMark(done, newer)]) assert.deepEqual(m, newer);
  // Turned down on one, asked for on the other.
  const no = { a: 1000, s: S, f: 1500, fc: 'rules', ft: 2000 };
  assert.deepEqual(joinMark({ a: 1000, s: S }, no), no);
  assert.equal(answered(joinMark({ a: 3000, s: S }, no)), false);
  // Its moves corrected in between: the one that heard last.
  const fixed = { a: 9000, s: 'ffffffff' };
  assert.equal(joinMark(done, fixed), fixed);
  assert.equal(joinMark(fixed, done), fixed);
});

test('the lists: every game and student of both, nothing made up where there are none', () => {
  const mac = { skin: 'walnut', duetGames: { r_g00001: { a: 10, s: S }, r_g00002: { a: 10, s: S, x: 15, t: 20, c: C, d: 'aaaaa' } }, duetNext: { st1: 50 }, levelNotes: { st1: 'Knows forks.', st2: 'First grader.' }, [STAMPS]: { duetGames: 100, levelNotes: 300 } };
  const pad = { skin: 'bauhaus', duetGames: { r_g00002: { a: 15, s: S, x: 15, t: 90, c: C }, r_g00003: { a: 60, s: S } }, duetNext: { st1: 40, st3: 70 }, levelNotes: { st2: 'Second grader.', st4: 'New.' }, [STAMPS]: { duetGames: 200, levelNotes: 200 } };
  const out = joinNotes({ skin: 'bauhaus' }, pad, mac);
  assert.equal(out.skin, 'bauhaus', 'nothing else is touched');
  assert.deepEqual(out.duetGames, { r_g00001: { a: 10, s: S }, r_g00002: mac.duetGames.r_g00002, r_g00003: { a: 60, s: S } });
  assert.deepEqual(out.duetNext, { st1: 50, st3: 70 });
  assert.deepEqual(out.levelNotes, { st1: 'Knows forks.', st2: 'First grader.', st4: 'New.' }, 'one written on both: the later');
  assert.deepEqual(out[STAMPS], { duetGames: 200, levelNotes: 300 });
  // A student's own settings have none, and get none.
  const plain = { skin: 'felt' };
  assert.equal(joinNotes(plain, { skin: 'felt' }, { skin: 'walnut' }), plain);
});

test('what this device had after its last sync: what was done here since stands', () => {
  const had = { duetGames: { r_g00001: { a: 10, s: S, x: 15, t: 20, c: C, n: 'aaaaabbbbb' }, r_g00002: { a: 10, s: S } }, levelNotes: { st1: 'Knows forks.', st2: 'First grader.', st3: 'Only here.' } };
  // Here: one suggestion brought back, one student's note cleared. The account: that note as it was, another's changed.
  const here = { duetGames: { ...had.duetGames, r_g00001: { ...had.duetGames.r_g00001, n: 'bbbbb' } }, levelNotes: { st2: 'First grader.', st3: 'Only here.' }, [STAMPS]: { duetGames: 300, levelNotes: 300 } };
  const there = { duetGames: { ...had.duetGames, r_g00002: { a: 10, s: S, x: 30, t: 40, c: C } }, levelNotes: { st1: 'Knows forks.', st2: 'Second grader.' }, [STAMPS]: { duetGames: 200, levelNotes: 200 } };
  const out = joinNotes({}, here, there, had);
  assert.equal(out.duetGames.r_g00001.n, 'bbbbb');
  assert.equal(out.duetGames.r_g00002.x, 30, 'and theirs is taken');
  assert.deepEqual(out.levelNotes, { st2: 'First grader.', st3: 'Only here.' }, 'cleared here; one the account never had stays');
  assert.deepEqual(joinNotes({}, { levelNotes: {} }, { levelNotes: { st1: 'Knows forks.' } }, had).levelNotes, {}, 'the last one, too');
  // Cleared here, rewritten there meanwhile: that's news.
  assert.equal(joinNotes({}, here, { levelNotes: { st1: 'Knows pins.' } }, had).levelNotes.st1, 'Knows pins.');
  // Nothing known of before: nothing is lost.
  assert.equal(joinNotes({}, here, there).levelNotes.st1, 'Knows forks.');
});

test('taken out of a student’s account: every list empty, everything else and every stamp as it was', () => {
  const st = { skin: 'walnut', duetGames: { r_g00001: { a: 1, s: S } }, duetNext: {}, levelNotes: { st1: 'x' }, [STAMPS]: { skin: 5, duetGames: 6, levelNotes: 7 } };
  const before = structuredClone(st);
  assert.equal(holdsNotes(st), true);
  const out = withoutNotes(st);
  assert.deepEqual(out, { ...st, duetGames: {}, levelNotes: {} });
  assert.deepEqual(st, before, 'the ones given are left alone');
  assert.equal(holdsNotes(out), false);
  assert.deepEqual(withoutNotes({ skin: 'felt' }), { skin: 'felt' }, 'none there, none made up');
  for (const none of [undefined, null, {}, { duetGames: {} }, { duetGames: null }]) assert.equal(holdsNotes(none), false);
});

// ---------- Whole devices ----------

const pause = () => new Promise((r) => { setTimeout(r, 2); });
const sync = async (device, state) => { await pause(); return (await asDevice(device, () => syncNow(state))).state; };
const library = (settings) => ({
  openings: [], players: [{ id: 'st1', kind: 'student', name: 'Student One', games: [] }], categories: [], playlists: [], labEntries: [], savedPositions: [], settings,
});
const empty = (settings) => ({ ...library(settings), players: [] });
// The store's own work: a change made by a person, or by Larry-Duet on their behalf.
const change = (st, settings) => ({ ...st, settings: stampChanges(st.settings, { ...st.settings, ...settings }) });
// A fresh install as the app leaves it the first time it opens (sync-matrix-structure checks that's all it does).
const freshSettings = () => ({ ...DEFAULT_SETTINGS, ...Object.fromEntries(APP_NOTES.map((k) => [k, true])) });
const GAMES = Object.fromEntries(Array.from({ length: 56 }, (_, i) => [`r_g000${String(i).padStart(2, '0')}`, i < 20
  ? { a: 1000 + i, s: S, x: 2000 + i, t: 3000 + i, c: C, ...(i === 0 ? { u: 2000, ut: 4000 } : {}), ...(i === 1 ? { n: 'bbbbb' } : {}), ...([2, 3, 4].includes(i) ? { d: 'aaaaa' } : {}) }
  : { a: 1000 + i, s: S }]));
const LEVELS = { st1: 'Knows forks.', st2: 'First grader.' };
const coach = () => change(library(freshSettings()), { skin: 'walnut', theme: 'light', duetGames: GAMES, levelNotes: LEVELS });
const inAccount = (uid = 'student1') => server.get(`users/${uid}/singletons/settings`)?.value;
// What the last version did on a device that knew nothing: three analyses found, noted as new.
const three = Object.fromEntries(Object.entries(GAMES).slice(1, 4).map(([id, m]) => [id, { a: m.x, s: S, x: m.x, t: 9000, c: C }]));

test('a brand-new device takes the account’s settings, its look and every note', async () => {
  let mac = await sync('mac', coach());
  let pad = await sync('ipad', empty(freshSettings()));
  assert.equal(pad.settings.skin, 'walnut');
  assert.equal(pad.settings.theme, 'light');
  assert.deepEqual(pad.settings.duetGames, GAMES);
  assert.deepEqual(pad.settings.levelNotes, LEVELS);
  // What it notes from then on goes to the others, and theirs to it.
  pad = await sync('ipad', change(pad, { duetGames: { ...pad.settings.duetGames, r_g00020: { ...GAMES.r_g00020, x: 5000, t: 6000, c: C } } }));
  mac = change(mac, { duetGames: { ...mac.settings.duetGames, r_g00001: { ...GAMES.r_g00001, n: 'bbbbbccccc' } } });
  mac = await sync('mac', mac);
  pad = await sync('ipad', pad);
  for (const st of [mac, pad]) {
    assert.equal(Object.keys(st.settings.duetGames).length, 56);
    assert.equal(st.settings.duetGames.r_g00020.x, 5000);
    assert.equal(st.settings.duetGames.r_g00001.n, 'bbbbbccccc');
    assert.equal(st.settings.duetGames.r_g00002.d, 'aaaaa');
  }
});

test('a device with a look of its own keeps it, has every note, and never writes its few over them', async () => {
  // One that signed in with its own look before there were any notes — or with the version before this
  // one, which brought none across: as far as it knows, there are none.
  let mac = await sync('mac', change(library(freshSettings()), { skin: 'walnut', theme: 'light' }));
  let phone = await sync('iphone', change(empty(freshSettings()), { skin: 'gameboy' }));
  assert.equal('duetGames' in phone.settings, false);
  mac = await sync('mac', change(mac, { duetGames: GAMES, levelNotes: LEVELS }));

  let pad = await sync('ipad', change(empty(freshSettings()), { skin: 'bauhaus' }));
  assert.equal(pad.settings.skin, 'bauhaus');
  assert.deepEqual(pad.settings.duetGames, GAMES);
  assert.deepEqual(pad.settings.levelNotes, LEVELS);
  assert.equal(inAccount().skin, 'walnut', 'and its look is its own');
  mac = await sync('mac', mac);
  assert.equal(mac.settings.skin, 'walnut');

  // The first thing done on such a device: a student's note cleared, a dismissed suggestion brought back.
  let tab = await sync('tablet', change(empty(freshSettings()), { skin: 'hustler' }));
  const { n: gone, ...back } = tab.settings.duetGames.r_g00001;
  assert.equal(gone, 'bbbbb');
  tab = await sync('tablet', change(tab, { duetGames: { ...tab.settings.duetGames, r_g00001: back }, levelNotes: { st2: LEVELS.st2 } }));
  mac = await sync('mac', mac);
  for (const st of [tab, mac]) {
    assert.deepEqual(st.settings.levelNotes, { st2: LEVELS.st2 });
    assert.deepEqual(st.settings.duetGames, { ...GAMES, r_g00001: back });
  }
  mac = await sync('mac', change(mac, { skin: 'walnut', theme: 'light', duetGames: GAMES, levelNotes: LEVELS })); // (as they were)
  pad = await sync('ipad', pad);

  // And the one that knew of none: three found by its first look, one note written.
  phone = await sync('iphone', change(phone, { duetGames: three, levelNotes: { st3: 'New.' } }));
  mac = await sync('mac', mac);
  pad = await sync('ipad', pad);
  for (const [who, settings] of Object.entries({ account: inAccount(), phone: phone.settings, mac: mac.settings, pad: pad.settings })) {
    assert.deepEqual(settings.duetGames, GAMES, `${who}: every game as it was`);
    assert.deepEqual(settings.levelNotes, { ...LEVELS, st3: 'New.' }, who);
  }
});

test('they stay with their account: somebody else signing in here gets none of them, and the coach gets them back', async () => {
  signInAs('coach');
  let here = await sync('classroom', coach());
  // A student who never used this device, one who has, and one who signs up on it.
  for (const uid of ['anna', 'ben']) { signInAs(uid); await sync(`${uid}s own`, { ...empty({ ...freshSettings(), skin: 'hustler' }) }); }
  signInAs('ben'); here = await sync('classroom', here);
  signInAs('coach'); here = await sync('classroom', here);
  assert.deepEqual(here.settings.duetGames, GAMES);
  assert.deepEqual(here.settings.levelNotes, LEVELS);
  for (const uid of ['anna', 'ben', 'carla']) {
    signInAs(uid); here = await sync('classroom', here);
    here = await sync('classroom', change(here, { volume: 0.4 })); // (what sends a device's settings up)
    assert.equal(inAccount(uid).volume, 0.4, `${uid}: their settings went up`);
    for (const key of NOTES) {
      assert.equal(key in here.settings, false, `${uid}, on the device: no ${key}`);
      assert.equal(key in inAccount(uid), false, `${uid}, in their account: no ${key}`);
    }
    assert.equal(JSON.stringify([...server].filter(([path]) => path.startsWith(`users/${uid}/`))).includes('Knows forks'), false);
    signInAs('coach'); here = await sync('classroom', here);
    assert.deepEqual(here.settings.duetGames, GAMES, `after ${uid}: the coach’s again`);
    assert.deepEqual(here.settings.levelNotes, LEVELS);
    assert.deepEqual(inAccount('coach').duetGames, GAMES);
  }
});
