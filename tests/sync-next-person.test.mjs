// What stays with the account it belongs to when somebody else signs in on
// the same device: the keys one person typed in (to the AI services they pay
// for, to Lichess's opening explorer), and a coach's private notes about games
// and students. And the notes that went along before, taken out of a student's
// account again. Whole devices, the real sync.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { syncNow } from '../src/lib/cloud/sync.js';
import { foldInFlight } from '../src/lib/cloud/merge3.js';
import { accountOf, generation } from '../src/lib/cloud/whose.js';
import { stampChanges, STAMPS } from '../src/lib/settingStamps.js';
import { DEFAULT_SETTINGS, APP_NOTES, OWN_KEYS } from '../src/lib/settingsDefaults.js';
import { NOTES } from '../src/lib/duet/joining.js';
import {
  asDevice, resetServer, server, signInAs, cloud, log,
} from './fakes/firebase.mjs';
import { resetDevices } from './fakes/idb.mjs';

beforeEach(() => { resetServer(); resetDevices(); });

const pause = () => new Promise((r) => { setTimeout(r, 2); });
const run = async (device, state) => { await pause(); return asDevice(device, () => syncNow(state)); };
const sync = async (device, state) => (await run(device, state)).state;
const settingsOf = (uid) => server.get(`users/${uid}/singletons/settings`)?.value;
const everything = (uid) => JSON.stringify([...server].filter(([path]) => path.startsWith(`users/${uid}/`)));
// A setting changed by a person, as the store does it.
const change = (st, settings) => ({ ...st, settings: stampChanges(st.settings, { ...st.settings, ...settings }) });

const freshSettings = () => ({ ...DEFAULT_SETTINGS, ...Object.fromEntries(APP_NOTES.map((k) => [k, true])) });
const card = (id, name, kind) => ({ id, name, kind, games: [], profile: {} });
const opening = (id, name) => ({ id, name, chapters: [] });
const library = (settings, { openings = [], players = [] } = {}) => ({
  openings, players, categories: [], playlists: [], labEntries: [], savedPositions: [], settings,
});

// (Not the shape of a real key: made up, and nothing that looks like one.)
const KEYS = { anthropicKey: 'coachs-claude-key', geminiKey: 'coachs-gemini-key', lichessToken: 'coachs-explorer-token' };
const empty = (key) => DEFAULT_SETTINGS[key]; // as if nobody had typed one
const MARKS = { r_g1: { a: 50, s: '0a1b2c3d', x: 60, t: 61, c: 'RevAAAA1/Chap0001', n: 'aaaa1' } };
const NOTED = { duetGames: MARKS, duetNext: { st1: 70 }, levelNotes: { st1: 'Knows forks.' } };
const PRIVATE = ['coachs-claude-key', 'coachs-gemini-key', 'coachs-explorer-token', 'Knows forks', 'RevAAAA1'];
const coachsCards = () => [card('me', 'Coach', 'self'), card('st1', 'Student One', 'student')];
// The keys typed before settings kept the time they were changed, or since.
const coachsLibrary = ({ stamped = true } = {}) => {
  const start = library({ ...freshSettings(), ...(stamped ? {} : { ...KEYS, ...NOTED }) }, {
    openings: [opening('o1', 'The Coach’s Opening')], players: coachsCards(),
  });
  return change(start, { skin: 'walnut', theme: 'light', ...(stamped ? { ...KEYS, ...NOTED } : {}) });
};
const nothingOfTheCoachs = (text, who) => {
  for (const word of [...PRIVATE, 'The Coach’s Opening', 'Student One']) {
    assert.equal(text.includes(word), false, `${who}: no “${word}”`);
  }
};
// The coach's device, synced and signed out of; and an account somebody made
// on a device of their own.
const coachsDevice = async (opts) => { signInAs('coach'); return sync('classroom', coachsLibrary(opts)); };
const theirAccount = async (uid, settings = {}, { players = [card(`${uid}-self`, uid, 'self')], role = 'student' } = {}) => {
  signInAs(uid);
  if (role) server.set(`users/${uid}/singletons/profile`, { uid, screenName: uid, role });
  return sync(`${uid}’s own`, change(library(freshSettings(), { players }), { skin: 'gameboy', ...settings }));
};

for (const stamped of [true, false]) {
  const when = stamped ? 'keys typed since settings are timed' : 'keys from before settings were timed';

  test(`somebody signs up on the coach’s device: no key of the coach’s in their account (${when})`, async () => {
    let here = await coachsDevice({ stamped });
    assert.equal(settingsOf('coach').anthropicKey, KEYS.anthropicKey, 'the coach’s own account has it');

    signInAs('anna'); here = await sync('classroom', here);
    for (const key of OWN_KEYS) {
      assert.equal(here.settings[key], empty(key), `on the device: ${key} is empty`);
      assert.ok(!settingsOf('anna')[key], `in the account: ${key} is empty`);
      assert.equal(here.settings[STAMPS]?.[key], undefined, 'and nothing says it was ever changed');
    }
    assert.equal(here.settings.skin, 'walnut', 'the device keeps its look, as before');
    nothingOfTheCoachs(everything('anna'), 'their account');

    here = await sync('classroom', change(here, { volume: 0.4 }));
    assert.equal(settingsOf('anna').volume, 0.4);
    nothingOfTheCoachs(everything('anna'), 'their account, after a change here');
  });

  test(`a student with an account signs in there: still none, and the coach’s come back to the coach (${when})`, async () => {
    await theirAccount('ben');
    let here = await coachsDevice({ stamped });
    for (let turn = 1; turn <= 2; turn += 1) {
      signInAs('ben'); here = await sync('classroom', here);
      for (const key of OWN_KEYS) assert.equal(here.settings[key], empty(key));
      here = await sync('classroom', change(here, { volume: turn / 10 }));
      assert.equal(settingsOf('ben').volume, turn / 10, 'their settings went up');
      nothingOfTheCoachs(everything('ben'), `their account, turn ${turn}`);

      signInAs('coach'); here = await sync('classroom', here);
      for (const key of OWN_KEYS) {
        assert.equal(here.settings[key], KEYS[key], `turn ${turn}: the coach’s again, on the device`);
        assert.equal(settingsOf('coach')[key], KEYS[key], `turn ${turn}: and never gone from the account`);
      }
      here = await sync('classroom', change(here, { volume: 0.9 }));
      assert.equal(settingsOf('coach').anthropicKey, KEYS.anthropicKey);
      assert.deepEqual(here.settings.duetGames, MARKS);
    }
  });

  test(`somebody with a key of their own: theirs on this device, never the coach’s, never emptied (${when})`, async () => {
    // One typed since settings are timed, one from before.
    const own = await theirAccount('carla', { anthropicKey: 'carlas-own-key' });
    signInAs('carla');
    const bare = { ...own.settings, geminiKey: 'carlas-gemini-key' };
    server.set('users/carla/singletons/settings', { value: bare, at: Date.now(), by: 'an older app' });

    let here = await coachsDevice({ stamped });
    signInAs('carla'); here = await sync('classroom', here);
    assert.equal(here.settings.anthropicKey, 'carlas-own-key');
    assert.equal(here.settings.geminiKey, 'carlas-gemini-key');
    here = await sync('classroom', change(here, { volume: 0.3 }));
    assert.equal(settingsOf('carla').volume, 0.3);
    assert.equal(settingsOf('carla').anthropicKey, 'carlas-own-key');
    assert.equal(settingsOf('carla').geminiKey, 'carlas-gemini-key');
    nothingOfTheCoachs(everything('carla'), 'their account');

    // …and theirs doesn't go to the coach either.
    signInAs('coach'); here = await sync('classroom', here);
    here = await sync('classroom', change(here, { volume: 0.8 }));
    assert.equal(settingsOf('coach').anthropicKey, KEYS.anthropicKey);
    assert.equal(everything('coach').includes('carlas-'), false);
    assert.equal(JSON.stringify(here).includes('carlas-'), false);
  });
}

test('a key emptied by its owner stays emptied, and one typed afresh by the next person is theirs', async () => {
  let here = await coachsDevice();
  here = await sync('classroom', change(here, { geminiKey: '' }));
  signInAs('anna'); here = await sync('classroom', here);
  here = await sync('classroom', change(here, { anthropicKey: 'annas-own-key' }));
  assert.equal(settingsOf('anna').anthropicKey, 'annas-own-key');
  signInAs('coach'); here = await sync('classroom', here);
  assert.equal(here.settings.anthropicKey, KEYS.anthropicKey);
  assert.equal(here.settings.geminiKey, '', 'the coach had emptied it');
  signInAs('anna'); here = await sync('classroom', here);
  assert.equal(here.settings.anthropicKey, 'annas-own-key', 'and theirs is back when they are');
});

test('a person’s own device, signing up for the first time: what they typed before goes with them', async () => {
  signInAs('dana');
  const here = await sync('dana’s own', change(library(freshSettings()), { anthropicKey: 'danas-own-key' }));
  assert.equal(here.settings.anthropicKey, 'danas-own-key');
  assert.equal(settingsOf('dana').anthropicKey, 'danas-own-key');
});

test('a setting touched while that first sync runs doesn’t bring the last person’s back', async () => {
  for (const uid of ['anna', 'ben']) {
    if (uid === 'ben') await theirAccount('ben');
    const started = await coachsDevice();
    signInAs(uid);
    const { state: synced } = await run('classroom', started);
    // (as the store takes a sync's result: folded over what was done meanwhile)
    const landed = foldInFlight(started, change(started, { volume: 0.2 }), synced);
    assert.equal(landed.settings.volume, 0.2, 'what was touched stays touched');
    for (const key of OWN_KEYS) assert.equal(landed.settings[key], empty(key), `${uid}, on the device: ${key}`);
    for (const key of NOTES) assert.equal(landed.settings[key], undefined, `${uid}, on the device: ${key}`);
    const here = await sync('classroom', landed);
    assert.equal(settingsOf(uid).volume, 0.2);
    nothingOfTheCoachs(everything(uid), `${uid}’s account`);
    nothingOfTheCoachs(JSON.stringify(here), `${uid}, on the device`);
  }
});

test('their own key typed while that first sync runs is kept', async () => {
  const started = await coachsDevice();
  signInAs('anna');
  const { state: synced } = await run('classroom', started);
  const landed = foldInFlight(started, change(started, { anthropicKey: 'annas-own-key' }), synced);
  assert.equal(landed.settings.anthropicKey, 'annas-own-key');
  await sync('classroom', landed);
  assert.equal(settingsOf('anna').anthropicKey, 'annas-own-key');
  assert.equal(everything('anna').includes('coachs-'), false);
});

test('a second window left open with the last person’s library hands none of it over', async () => {
  // Two windows of one browser: one storage, two copies of the library.
  const first = await coachsDevice();
  const second = structuredClone(first);
  signInAs('anna');
  await sync('classroom', first); // …signed in, in the first window
  const there = await sync('classroom', second); // the second one hears of it, and syncs too
  nothingOfTheCoachs(everything('anna'), 'their account');
  nothingOfTheCoachs(JSON.stringify(there), 'the second window');

  // The app closed before the first window had saved its new library: the
  // next launch finds the coach's still there.
  const relaunched = await sync('classroom', structuredClone(first));
  nothingOfTheCoachs(everything('anna'), 'their account, after a relaunch');
  nothingOfTheCoachs(JSON.stringify(relaunched), 'the relaunched app');

  // The coach comes back in the second window while the first is theirs still.
  signInAs('coach');
  const back = await sync('classroom', there);
  assert.equal(back.openings[0]?.name, 'The Coach’s Opening');
  assert.equal(settingsOf('coach').anthropicKey, KEYS.anthropicKey);
});

test('signed out and reset before handing it over, another window still open: nothing goes along', async () => {
  for (const name of ['local-reset', 'local-restore']) {
    const first = await coachsDevice();
    const other = structuredClone(first);
    // What Reset leaves (views/DataSection.jsx): no library, the settings as they were.
    const reset = { ...library(first.settings), syncGen: generation(accountOf(first), name) };
    signInAs('anna');
    await sync('classroom', other); // the other window gets there first
    const here = await sync('classroom', reset);
    nothingOfTheCoachs(everything('anna'), `their account (${name})`);
    nothingOfTheCoachs(JSON.stringify(here), `the device (${name})`);
    resetServer(); resetDevices();
  }
});

test('a library says whose it is, through a sync, a reset and a restore', async () => {
  assert.equal(accountOf(library(freshSettings())), null, 'never synced');
  assert.equal(accountOf({ syncGen: 'k3j4h5' }), null, 'synced before libraries said so');
  assert.equal(accountOf({ syncGen: 'local-reset' }), null);
  assert.equal(accountOf(null), null);
  const here = await coachsDevice();
  assert.equal(accountOf(here), 'coach');
  assert.equal(accountOf({ syncGen: generation(accountOf(here), 'local-reset') }), 'coach');
  assert.equal(generation(null, 'local-reset'), 'local-reset');
  assert.equal(accountOf({ syncGen: generation('a:b', 'x1') }), 'a:b');
});

test('the coach’s own window, asleep while somebody else was signed in, still sends what was done in it', async () => {
  const first = await coachsDevice();
  const asleep = { ...structuredClone(first), openings: [...first.openings, opening('o2', 'Written just before')] };
  signInAs('anna'); await sync('classroom', first);
  signInAs('coach');
  const awake = await sync('classroom', asleep);
  assert.deepEqual(awake.openings.map((o) => o.name).sort(), ['The Coach’s Opening', 'Written just before']);
  assert.ok(everything('coach').includes('Written just before'), 'and it reached the account');
  assert.equal(awake.settings.anthropicKey, KEYS.anthropicKey);
  nothingOfTheCoachs(everything('anna'), 'the other account');
});

// ---------------------------------------------------------------------------
// The notes that went along before they were kept apart
// ---------------------------------------------------------------------------

const role = (uid, r) => server.set(`users/${uid}/singletons/profile`, { uid, screenName: uid, ...(r ? { role: r } : {}) });
const docOf = (uid) => structuredClone(server.get(`users/${uid}/singletons/settings`));
// Everything in some settings but the notes and when those were decided.
const theRest = (settings) => {
  const out = structuredClone(settings);
  for (const key of NOTES) { delete out[key]; delete out[STAMPS]?.[key]; }
  return out;
};
const clean = (settings, who) => { for (const key of NOTES) assert.deepEqual(settings[key] ?? {}, {}, `${who}: no ${key}`); };
const whole = (settings, who) => { for (const key of NOTES) assert.deepEqual(settings[key], NOTED[key], `${who}: ${key} as it was`); };
// An account with the coach's notes in it, and that person's devices, each
// synced since: as they are from before. (Signed up as a coach only so that
// setting the scene doesn't clean it.)
const accountWithNotes = async (uid, { players = [card('self', 'Student', 'self')], devices = ['tablet', 'phone'], then = 'student' } = {}) => {
  signInAs(uid);
  role(uid, 'coach');
  const at = {};
  const [first, ...others] = devices;
  at[first] = await sync(`${uid} ${first}`, change(library(freshSettings(), { players }), { skin: 'walnut', volume: 0.7, ...NOTED }));
  for (const d of others) at[d] = await sync(`${uid} ${d}`, library(freshSettings()));
  for (const d of devices) whole(at[d].settings, `to begin with, ${d}`);
  if (then === null) server.delete(`users/${uid}/singletons/profile`); else role(uid, then);
  return at;
};
const commits = () => log.filter((line) => line.includes('committed')).length;
// Reads of the profile, and how to have them fail.
const profileReads = async (fn, { fail = false } = {}) => {
  const c = await cloud();
  const real = c.firestore.getDocFromServer;
  let n = 0;
  c.firestore.getDocFromServer = async (r) => {
    if (r.path.endsWith('/profile')) { n += 1; if (fail) throw new Error('no answer'); }
    return real(r);
  };
  try { await fn(); } finally { c.firestore.getDocFromServer = real; }
  return n;
};

test('a student’s account that has the coach’s notes: gone from it and from their devices, nothing else touched', async () => {
  const at = await accountWithNotes('anna');
  const before = docOf('anna');
  at.tablet = await sync('anna tablet', at.tablet);
  clean(at.tablet.settings, 'the device'); clean(settingsOf('anna'), 'the account');
  for (const word of PRIVATE) assert.equal(everything('anna').includes(word), false, `the account: no “${word}”`);
  assert.deepEqual(theRest(settingsOf('anna')), theRest(before.value), 'every other setting as it was');
  assert.equal(docOf('anna').at, before.at, 'and nothing says their look was changed');

  // Their other device lets go of its copy too, and has nothing to send.
  const sent = commits();
  at.phone = await sync('anna phone', at.phone);
  clean(at.phone.settings, 'the other device');
  assert.deepEqual(theRest(at.phone.settings), theRest(at.tablet.settings));
  at.tablet = await sync('anna tablet', at.tablet);
  at.phone = await sync('anna phone', at.phone);
  assert.equal(commits(), sent, 'nothing written back and forth');

  // …and life goes on: a setting changed on one gets to the other.
  at.phone = await sync('anna phone', change(at.phone, { skin: 'felt' }));
  at.tablet = await sync('anna tablet', at.tablet);
  assert.equal(at.tablet.settings.skin, 'felt');
  clean(settingsOf('anna'), 'the account, later');
});

test('from a device with a look of its own, and onto a new one: the account is cleaned, no look goes anywhere', async () => {
  await accountWithNotes('ben', { devices: ['tablet'] });
  const before = docOf('ben');
  let laptop = await sync('ben laptop', change(library(freshSettings()), { skin: 'gameboy', theme: 'light' }));
  clean(laptop.settings, 'the laptop'); clean(settingsOf('ben'), 'the account');
  assert.equal(laptop.settings.skin, 'gameboy', 'the laptop keeps its look');
  assert.deepEqual(theRest(settingsOf('ben')), theRest(before.value), 'and the account keeps its own');
  assert.equal(docOf('ben').at, before.at);
  const sent = commits();
  laptop = await sync('ben laptop', laptop);
  assert.equal(laptop.settings.skin, 'gameboy');
  assert.equal(commits(), sent, 'nothing more to say');

  // A new phone, nothing set up on it: the account's look, none of the notes.
  await accountWithNotes('carla', { devices: ['tablet'] });
  let phone = await sync('carla phone', library(freshSettings()));
  clean(phone.settings, 'the new phone'); clean(settingsOf('carla'), 'their account');
  assert.equal(phone.settings.skin, 'walnut');
  assert.equal(phone.settings.volume, 0.7);
  phone = await sync('carla phone', change(phone, { volume: 0.2 }));
  assert.equal(settingsOf('carla').volume, 0.2, 'and what’s changed there goes to the account');
  assert.equal(settingsOf('carla').skin, 'walnut');
});

test('a device that keeps a look of its own, with a copy of them still on it: out of there too', async () => {
  const at = await accountWithNotes('ben', { devices: ['tablet'] });
  role('ben', 'coach'); // (as it synced back then)
  at.laptop = await sync('ben laptop', change(library(freshSettings()), { skin: 'gameboy' }));
  whole(at.laptop.settings, 'to begin with, the laptop');
  role('ben', 'student');
  at.tablet = await sync('ben tablet', at.tablet);
  clean(settingsOf('ben'), 'the account');
  const [sent, before] = [commits(), docOf('ben')];
  at.laptop = await sync('ben laptop', at.laptop);
  clean(at.laptop.settings, 'the laptop');
  assert.equal(at.laptop.settings.skin, 'gameboy');
  assert.equal(commits(), sent, 'with nothing to send for it');
  assert.deepEqual(docOf('ben'), before);
});

test('never a coach’s: not by role, not by a student’s card, wherever that card is', async () => {
  const cards = [card('self', 'Coach', 'self'), card('st1', 'Student One', 'student')];
  const cases = [
    ['a coach with no students', { then: 'coach' }],
    ['a coach still down as a student, as everybody is to begin with', { then: 'student', players: cards }],
    ['a coach who never picked an account name', { then: null, players: cards }],
  ];
  for (const [who, opts] of cases) {
    resetServer(); resetDevices();
    const at = await accountWithNotes('coach', opts);
    for (const d of ['tablet', 'phone', 'tablet']) {
      at[d] = await sync(`coach ${d}`, change(at[d], { volume: Math.random() }));
      whole(at[d].settings, `${who}, ${d}`); whole(settingsOf('coach'), `${who}, the account`);
    }
    // A device just reset: no card on it, and none of theirs lost.
    const reset = { ...library(at.phone.settings), syncGen: 'local-reset' };
    const back = await sync('coach phone', reset);
    whole(back.settings, `${who}, after a reset`); whole(settingsOf('coach'), `${who}, the account after a reset`);
    // A new device, before and after its first sync.
    const fresh = await sync('coach new', library(freshSettings()));
    whole(fresh.settings, `${who}, a new device`); whole(settingsOf('coach'), `${who}, the account after a new device`);
  }
  // The very first sync of a library made signed out: the card is only here.
  resetServer(); resetDevices();
  signInAs('coach'); role('coach', 'student');
  const first = await sync('coach mac', change(library(freshSettings(), { players: cards }), NOTED));
  whole(first.settings, 'a first sync'); whole(settingsOf('coach'), 'a first sync, the account');
});

test('while the role can’t be read they stay, and the sync works; the next one takes them out', async () => {
  const at = await accountWithNotes('anna', { devices: ['tablet'] });
  await profileReads(async () => { at.tablet = await sync('anna tablet', change(at.tablet, { volume: 0.1 })); }, { fail: true });
  whole(at.tablet.settings, 'not known: left alone');
  assert.equal(settingsOf('anna').volume, 0.1, 'everything else went up');
  at.tablet = await sync('anna tablet', at.tablet);
  clean(at.tablet.settings, 'the device'); clean(settingsOf('anna'), 'the account');
  assert.equal(settingsOf('anna').volume, 0.1);
});

test('an account that never picked a name or a role, with no student in it: nobody’s coach', async () => {
  for (const then of [null, undefined]) { // no profile at all; one with no role
    resetServer(); resetDevices();
    const at = await accountWithNotes('dana', { devices: ['tablet'], then });
    at.tablet = await sync('dana tablet', at.tablet);
    clean(at.tablet.settings, 'the device'); clean(settingsOf('dana'), 'the account');
  }
});

test('a student whose account has them, on the coach’s own device: out of theirs, back with the coach’s', async () => {
  await accountWithNotes('anna', { devices: ['tablet'] });
  let here = await coachsDevice();
  for (let turn = 1; turn <= 2; turn += 1) {
    signInAs('anna'); here = await sync('classroom', here);
    clean(here.settings, `turn ${turn}, the device`); clean(settingsOf('anna'), `turn ${turn}, their account`);
    here = await sync('classroom', change(here, { volume: turn / 10 }));
    clean(settingsOf('anna'), `turn ${turn}, their account after a change`);

    signInAs('coach');
    const started = here;
    const { state: synced } = await run('classroom', started);
    here = foldInFlight(started, change(started, { volume: 0.6 }), synced); // (touched meanwhile)
    here = await sync('classroom', here);
    whole(here.settings, `turn ${turn}, the coach’s again`); whole(settingsOf('coach'), `turn ${turn}, the coach’s account`);
  }
});

test('the role is asked for only where there’s something to take out', async () => {
  let here = await coachsDevice();
  assert.equal(await profileReads(async () => { here = await sync('classroom', change(here, { volume: 0.5 })); }), 0, 'the coach’s');
  let theirs = await theirAccount('ben');
  signInAs('ben');
  assert.equal(await profileReads(async () => { theirs = await sync('ben’s own', change(theirs, { volume: 0.5 })); }), 0, 'a student’s without any');
  const at = await accountWithNotes('anna', { devices: ['tablet'] });
  assert.equal(await profileReads(async () => {
    at.tablet = await sync('anna tablet', at.tablet);
    at.tablet = await sync('anna tablet', at.tablet);
    at.tablet = await sync('anna tablet', change(at.tablet, { volume: 0.5 }));
  }), 1, 'once, to take them out');
});
