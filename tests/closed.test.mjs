// Who can open an account: a coach's closes by itself, a student's stays open
// to their coach, and its owner has the last word (src/lib/cloud/closed.js).
// And the server's rules for it (firebase/firestore.rules), read as text: they
// let a coach read what the app reads of a student's account, and no more.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closesItself, settleClosed, chooseClosed } from '../src/lib/cloud/closed.js';
import { RULES } from '../src/lib/cloud/rules.js';
import { claimScreenName, loadProfile, setRealName } from '../src/lib/cloud/profile.js';
import {
  addLinkedStudent, loadLinkedAccount, watchLinkedPlayers, watchCoachLedger,
} from '../src/lib/cloud/links.js';
import {
  asDevice, cloud, hold, resetServer, server, setOffline,
} from './fakes/firebase.mjs';
import { resetDevices } from './fakes/idb.mjs';

beforeEach(() => { resetServer(); resetDevices(); });

const card = (id, kind, linkedUid) => ({
  id, name: id, kind, games: [], profile: linkedUid ? { linkedUid } : {},
});
const me = card('me', 'self');
const library = (players, settings = {}) => ({ players, settings });
const NOTED = { levelNotes: { st1: 'Knows forks.' } };
const profileOf = (uid) => server.get(`users/${uid}/singletons/profile`);
const opened = (coach, student, status = 'active') => server.set(`links/${coach}_${student}`, {
  coachUid: coach, coachName: coach, studentUid: student, studentName: student, status,
});

test('an account with students of its own closes; one without never does', () => {
  assert.equal(closesItself({ uid: 'a' }, library([me, card('st1', 'student')])), true);
  assert.equal(closesItself({ uid: 'a' }, library([me, card('st1', 'student', 'anna')])), true);
  assert.equal(closesItself({ uid: 'a', role: 'coach' }, library([me])), false);
  assert.equal(closesItself({ uid: 'a' }, library([{ id: 'old', name: 'From before there were kinds' }])), false);
  assert.equal(closesItself({ uid: 'a' }, library([])), false);
  assert.equal(closesItself(null, null), false);
});

test('open to somebody already, it takes more than a student’s card: a child who put a friend in keeps their coach', () => {
  const theirCoach = new Set(['coach']);
  const friend = library([me, card('st1', 'student', 'friend')]);
  assert.equal(closesItself({ uid: 'anna', role: 'student' }, friend, theirCoach), false);
  assert.equal(closesItself({ uid: 'anna' }, friend, theirCoach), false);
  // A coach whose student opened theirs: says Coach, or has a coach's notes.
  assert.equal(closesItself({ uid: 'coach', role: 'coach' }, friend, new Set(['anna'])), true);
  assert.equal(closesItself({ uid: 'coach', role: 'student' }, { ...friend, settings: NOTED }, new Set(['anna'])), true);
  assert.equal(closesItself({ uid: 'coach' }, { ...friend, settings: { levelNotes: {} } }, new Set(['anna'])), false, 'no note in it');
});

test('the coach’s own cards, left in a student’s account by a shared device, don’t close it', () => {
  const left = library([me, card('st1', 'student', 'anna'), card('st2', 'student', 'ben')], NOTED);
  assert.equal(closesItself({ uid: 'anna' }, left), false);
  assert.equal(closesItself({ uid: 'anna' }, left, new Set(['coach'])), false);
  assert.equal(closesItself({ uid: 'coach' }, left), true);
});

test('after a sync a coach’s account is closed, with somebody in it or not, and its profile keeps the rest', async () => {
  for (const inIt of [false, true]) {
    resetServer();
    await claimScreenName('coach', 'the-coach', { role: 'student' }); // (never picked Coach)
    await setRealName('coach', 'The Coach');
    if (inIt) opened('stranger', 'coach');
    assert.equal(await settleClosed('coach', library([me, card('st1', 'student')], NOTED)), true);
    assert.deepEqual(profileOf('coach'), {
      uid: 'coach', screenName: 'the-coach', screenNameKey: 'the-coach', role: 'student', displayName: '',
      realName: 'The Coach', closed: true,
    });
  }
});

test('one with no account name yet closes too, and claiming a name leaves it closed', async () => {
  assert.equal(await settleClosed('coach', library([me, card('st1', 'student')])), true);
  assert.deepEqual(profileOf('coach'), { closed: true });
  await claimScreenName('coach', 'the-coach', { role: 'coach' });
  await claimScreenName('coach', 'another-name', { role: 'student' });
  assert.equal((await loadProfile('coach')).closed, true);
});

test('a student’s stays as it is, and nothing is written', async () => {
  await claimScreenName('anna', 'anna-plays');
  opened('coach', 'anna');
  const before = structuredClone([...server]);
  assert.equal(await settleClosed('anna', library([me])), null);
  assert.equal(await settleClosed('anna', library([me, card('st1', 'student', 'friend')])), null);
  assert.deepEqual([...server], before);
});

test('only a link that’s open, and to this account, counts as somebody in it', async () => {
  const friend = library([me, card('st1', 'student', 'friend')]);
  opened('coach', 'ben');
  opened('coach', 'anna', 'pending');
  assert.equal(await settleClosed('anna', friend), true);
});

test('what its owner said stands: opened, no sync closes it; closed, none opens it', async () => {
  const students = library([me, card('st1', 'student')], NOTED);
  await claimScreenName('coach', 'the-coach', { role: 'coach' });
  await chooseClosed('coach', false);
  assert.equal(await settleClosed('coach', students), false);
  assert.equal(profileOf('coach').closed, false);
  await chooseClosed('coach', true);
  assert.equal(await settleClosed('coach', library([me])), null, 'a library that’s empty for a moment says nothing');
  assert.equal(await settleClosed('coach', students), true);
  assert.equal(profileOf('coach').closed, true);
  assert.equal(profileOf('coach').screenName, 'the-coach');
});

test('said on another device while this one was asking: that stands', async () => {
  hold('ipad', async () => { await chooseClosed('coach', false); });
  assert.equal(await asDevice('ipad', () => settleClosed('coach', library([me, card('st1', 'student')]))), false);
  assert.equal(profileOf('coach').closed, false);
});

test('with no connection nothing is decided, and its owner’s choice fails rather than seem to work', async () => {
  setOffline(true);
  await assert.rejects(settleClosed('coach', library([me, card('st1', 'student')])));
  await assert.rejects(chooseClosed('coach', true));
  assert.equal(profileOf('coach'), undefined);
});

// ---------------------------------------------------------------------------
// The server's rules
// ---------------------------------------------------------------------------

const rules = readFileSync(new URL('../firebase/firestore.rules', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
const block = (path) => {
  const from = rules.indexOf(`match ${path} {`);
  assert.ok(from >= 0, `the rules have a part for ${path}`);
  return rules.slice(from, rules.indexOf('\n    }', from));
};
const listed = (text, name) => [...text.matchAll(new RegExp(`\\b${name} in \\[([^\\]]*)\\]`, 'g'))]
  .flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]));

test('the rules let a linked coach read what the app reads of a student’s account, and nothing else', async () => {
  const c = await cloud();
  const own = { ...c.firestore };
  const read = new Set();
  const note = (ref) => { const m = /^users\/anna\/(.+)$/.exec(ref.path); if (m) read.add(m[1]); };
  try {
    for (const name of ['getDoc', 'getDocs', 'getDocFromServer', 'getDocsFromServer']) {
      c.firestore[name] = async (ref) => { note(ref); return own[name](ref); };
    }
    c.firestore.onSnapshot = (ref) => { note(ref); return () => {}; };
    await claimScreenName('anna', 'anna-plays');
    await addLinkedStudent({ uid: 'coach', screenName: 'the-coach' }, 'anna-plays');
    await loadLinkedAccount('anna');
    await loadProfile('anna');
    await watchLinkedPlayers('anna', () => {}, () => {});
    await watchCoachLedger('anna', () => {});
  } finally { Object.assign(c.firestore, own); delete c.firestore.onSnapshot; }

  const coach = block('/users/{uid}/{kind}/{id}');
  const allowed = [...listed(coach, 'kind'), ...listed(coach, 'id').map((id) => `singletons/${id}`)];
  assert.deepEqual([...read].sort(), allowed.sort());
  assert.ok(read.size >= 7, 'and it was really asked');
  assert.match(coach, /isActiveCoachOf\(uid\)/);
  assert.match(coach, /!isClosed\(uid\)/);
  assert.doesNotMatch(coach, /write|create|update|delete/);
});

test('everything else in an account is its owner’s alone, and a closed one can’t be opened', () => {
  const all = block('/users/{uid}/{document=**}');
  assert.equal(all.match(/allow/g).length, 1);
  assert.match(all, /allow read, write: if request\.auth != null && request\.auth\.uid == uid;/);
  assert.match(block('/links/{id}'), /allow create:[^;]*!isClosed\(request\.resource\.data\.studentUid\);/);
});

test('the rules answer to the name the app asks for', () => {
  assert.ok(listed(block('/rules/{name}'), 'name').includes(RULES));
});
