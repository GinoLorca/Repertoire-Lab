import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanAuth, readAuth, saveAuth, clearAuth, hasScopes, randomString, challengeOf, authorizeUrl, redirectUriFor,
  acceptToken, signOut, tokenPageUrl, CLIENT_ID,
} from '../src/lib/duet/lichessAuth.js';
import { makeLichess, ourStudies } from '../src/lib/duet/lichessStudies.js';

const memStore = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
};
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const TOKEN = 'test-token-abcdefghij-1234';

test('the sign-in kept here: only a whole one', () => {
  const s = memStore();
  assert.equal(readAuth(s), null);
  saveAuth({ token: TOKEN, user: 'CoachGino', scopes: ['study:read', 'study:write'], at: 5 }, s);
  assert.deepEqual(readAuth(s), { token: TOKEN, user: 'CoachGino', scopes: ['study:read', 'study:write'], at: 5, how: 'oauth' });
  clearAuth(s);
  assert.equal(readAuth(s), null);
  assert.equal(cleanAuth({ token: 'x', user: 'a' }), null);
  assert.equal(cleanAuth({ token: TOKEN, user: '' }), null);
  assert.equal(cleanAuth({ token: TOKEN, user: 'bad name!' }), null);
  assert.ok(hasScopes(['study:read', 'study:write', 'puzzle:read']));
  assert.ok(!hasScopes(['study:read']));
});

test('PKCE: a verifier, its S256 challenge, the sign-in page’s address', async () => {
  const v = randomString(64);
  assert.match(v, /^[A-Za-z0-9._~-]{64}$/);
  // RFC 7636's own example
  assert.equal(await challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  const url = new URL(authorizeUrl({ challenge: 'CH', state: 'ST', redirectUri: redirectUriFor('https://rl.example') }));
  assert.equal(url.origin + url.pathname, 'https://lichess.org/oauth');
  assert.equal(url.searchParams.get('client_id'), CLIENT_ID);
  assert.equal(url.searchParams.get('scope'), 'study:read study:write');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://rl.example/settings/larry-duet');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('state'), 'ST');
  assert.match(tokenPageUrl(), /scopes\[\]=study%3Aread&scopes\[\]=study%3Awrite/);
});

test('a token: checked with Lichess, kept with its owner; a wrong one says why', async () => {
  const calls = [];
  const fetchFn = async (url, opts = {}) => {
    calls.push([url, opts.method ?? 'GET']);
    if (url.endsWith('/api/token/test')) return json(200, { [TOKEN]: { scopes: 'study:read,study:write', userId: 'coachgino' } });
    if (url.endsWith('/api/account')) return json(200, { id: 'coachgino', username: 'CoachGino' });
    return json(404, {});
  };
  const s = memStore();
  const r = await acceptToken(TOKEN, 'pasted', fetchFn, s);
  assert.equal(r.ok, true);
  assert.equal(readAuth(s).user, 'CoachGino');
  assert.equal(readAuth(s).how, 'pasted');
  assert.deepEqual(calls.map((c) => c[0].replace('https://lichess.org', '')), ['/api/token/test', '/api/account']);

  const narrow = async (url) => (url.endsWith('/api/token/test') ? json(200, { [TOKEN]: { scopes: 'study:read', userId: 'x' } }) : json(200, {}));
  assert.match((await acceptToken(TOKEN, 'pasted', narrow, memStore())).why, /both study permissions/);
  const unknown = async () => json(200, { [TOKEN]: null });
  assert.match((await acceptToken(TOKEN, 'pasted', unknown, memStore())).why, /doesn’t know/);
  assert.match((await acceptToken('no', 'pasted', unknown, memStore())).why, /doesn’t look like/);

  // signing out: gone here, revoked there
  const out = [];
  await signOut(async (url, opts) => { out.push([url, opts.method]); return json(204, {}); }, s);
  assert.equal(readAuth(s), null);
  assert.deepEqual(out, [['https://lichess.org/api/token', 'DELETE']]);
});

test('the studies: ours by name only — never Chess Arcade’s', () => {
  const list = [
    { id: 'Desk0001', name: 'Repertoire Lab Larry-Duet' },
    { id: 'Rev00002', name: 'Repertoire Lab Larry-Duet reviews (2)' },
    { id: 'Rev00001', name: 'Repertoire Lab Larry-Duet reviews' },
    { id: 'CaDesk01', name: 'Chess Arcade Larry-Duet' },
    { id: 'CaRev001', name: 'Chess Arcade Larry-Duet reviews' },
    { id: 'Other001', name: 'Italian Game' },
  ];
  assert.deepEqual(ourStudies(list), { desk: ['Desk0001'], reviews: ['Rev00001', 'Rev00002'] });
});

test('Lichess calls: the token on each, one at a time with a gap, a rest after 429', async () => {
  let t = 0;
  const seen = [];
  const fetchFn = async (url, opts) => {
    seen.push([url.replace('https://lichess.org', ''), opts.headers.Authorization, t]);
    if (url.includes('/api/study/by/')) return json(200, '{"id":"Desk0001","name":"Repertoire Lab Larry-Duet"}\nnot json\n{"id":"Other001","name":"x"}\n');
    if (url.includes('/import-pgn')) return json(429, {});
    return json(200, '');
  };
  const li = makeLichess(TOKEN, { fetchFn, now: () => t, nap: async (ms) => { t += ms; } });
  const [a, b] = await Promise.all([li.studies('CoachGino'), li.chapters('Desk0001')]);
  assert.deepEqual(a, [{ id: 'Desk0001', name: 'Repertoire Lab Larry-Duet' }, { id: 'Other001', name: 'x' }]);
  assert.deepEqual(b, []);
  assert.equal(seen[0][1], `Bearer ${TOKEN}`);
  assert.ok(seen[1][2] - seen[0][2] >= 1500, 'a gap between calls');
  await assert.rejects(li.addChapter('Desk0001', '[Event "x"] *'), /429/);
  await assert.rejects(li.chapters('Desk0001'), /slow down/);
});

test('a reviews study read whole: its chapters, whether all of it came, and one that isn’t there', async () => {
  const text = '[Event "dz-r_aaaaaa"]\n[ChapterName "dz-r_aaaaaa"]\n[ChapterURL "https://lichess.org/study/Reviews1/Chap0001"]\n\n{ words } *';
  const reply = (status, body) => makeLichess(TOKEN, { fetchFn: async () => json(status, body), nap: async () => {} }).whole('Reviews1');
  const got = await reply(200, `${text}\n\n`);
  assert.deepEqual([got.chapters.length, got.chapters[0].chapterId, got.all], [1, 'Chap0001', true]);
  assert.equal((await reply(200, `${text}\n\n${text.slice(0, -4)}`)).all, false, 'cut off half-way');
  assert.deepEqual(await reply(200, ''), { chapters: [], all: true }, 'an empty one');
  assert.equal(await reply(404, ''), null);
  await assert.rejects(reply(503, ''), /503/);
});
