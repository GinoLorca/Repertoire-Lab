// The coach's Lichess sign-in, for Larry-Duet (lib/duet). Only what it needs:
// reading and writing the coach's own studies (study:read, study:write).
//
// Two ways in:
//   · Sign in with Lichess — OAuth with PKCE, the flow made for a static site
//     with no server to keep a secret. The client id is just a name.
//   · A token pasted in, made on lichess.org with those two permissions — for
//     a home-screen app, where the sign-in page can open outside the app and
//     come back somewhere else.
//
// The token is kept on this device only (localStorage): never in the library,
// never synced, never in a backup, never sent anywhere but lichess.org.

export const LICHESS = 'https://lichess.org';
export const CLIENT_ID = 'repertoire-lab';
export const SCOPES = ['study:read', 'study:write'];
export const RETURN_PATH = '/settings/larry-duet';

const AUTH_KEY = 'rl.lichess';
const PENDING_KEY = 'rl.lichess.pending';
const RETURN_KEY = 'rl.lichess.return';

const local = () => { try { return window.localStorage; } catch { return null; } };
const session = () => { try { return window.sessionStorage; } catch { return null; } };
const readJson = (store, key) => { try { const v = store?.getItem(key); return v ? JSON.parse(v) : null; } catch { return null; } };
const writeJson = (store, key, v) => { try { if (v == null) store?.removeItem(key); else store?.setItem(key, JSON.stringify(v)); } catch { /* storage unavailable */ } };

// ---------- The sign-in kept here ----------

const TOKEN = /^[A-Za-z0-9_-]{10,200}$/;
export function cleanAuth(a) {
  if (!a || typeof a !== 'object' || !TOKEN.test(String(a.token ?? ''))) return null;
  const user = typeof a.user === 'string' && /^[A-Za-z0-9_-]{2,30}$/.test(a.user) ? a.user : '';
  if (!user) return null;
  return {
    token: a.token,
    user,
    scopes: Array.isArray(a.scopes) ? a.scopes.filter((s) => typeof s === 'string').slice(0, 20) : [],
    at: Number.isFinite(a.at) ? a.at : 0,
    how: a.how === 'pasted' ? 'pasted' : 'oauth',
  };
}
// A sign-in or a sign-out here is heard app-wide (DuetProvider).
export const AUTH_EVENT = 'rl-lichess-auth';
const told = () => { try { window.dispatchEvent(new Event(AUTH_EVENT)); } catch { /* not in a page */ } };
export const readAuth = (store = local()) => cleanAuth(readJson(store, AUTH_KEY));
export const saveAuth = (a, store = local()) => { writeJson(store, AUTH_KEY, cleanAuth(a)); told(); };
export const clearAuth = (store = local()) => { writeJson(store, AUTH_KEY, null); told(); };
export const hasScopes = (scopes) => SCOPES.every((s) => (scopes ?? []).includes(s));

// ---------- PKCE ----------

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
export function randomString(n, cryptoObj = globalThis.crypto) {
  const bytes = new Uint8Array(n);
  cryptoObj.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}
export function base64Url(buffer) {
  const bytes = new Uint8Array(buffer);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function challengeOf(verifier, cryptoObj = globalThis.crypto) {
  const digest = await cryptoObj.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(digest);
}
export const redirectUriFor = (origin) => `${origin}${RETURN_PATH}`;
export function authorizeUrl({ challenge, state, redirectUri }) {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: redirectUri,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: SCOPES.join(' '),
    state,
  });
  return `${LICHESS}/oauth?${q}`;
}

// Off to Lichess. The verifier waits here (both storages: an app reopened in
// the same place still has it), and the page comes back to Settings.
export async function startSignIn({ origin = window.location.origin, go = (u) => window.location.assign(u) } = {}) {
  const verifier = randomString(64);
  const state = randomString(24);
  const pending = { verifier, state, at: Date.now() };
  writeJson(session(), PENDING_KEY, pending);
  writeJson(local(), PENDING_KEY, pending);
  go(authorizeUrl({ challenge: await challengeOf(verifier), state, redirectUri: redirectUriFor(origin) }));
}

// Lichess's answer in the address, caught before the app reads the address
// (main.jsx): kept for the Larry-Duet settings to finish, and the address
// cleaned so nothing else sees the code.
export function captureReturn(loc = window.location, hist = window.history) {
  if (loc.pathname !== RETURN_PATH || !loc.search) return false;
  const q = new URLSearchParams(loc.search);
  const code = q.get('code');
  const error = q.get('error');
  const state = q.get('state');
  if (!state || (!code && !error)) return false;
  writeJson(session(), RETURN_KEY, { code: code || '', error: error || '', state });
  try { hist.replaceState(hist.state, '', loc.pathname); } catch { /* history unavailable */ }
  return true;
}
export function takeReturn() {
  const r = readJson(session(), RETURN_KEY);
  writeJson(session(), RETURN_KEY, null);
  return r && typeof r.state === 'string' ? r : null;
}
function takePending() {
  const p = readJson(session(), PENDING_KEY) || readJson(local(), PENDING_KEY);
  writeJson(session(), PENDING_KEY, null);
  writeJson(local(), PENDING_KEY, null);
  return p && typeof p.verifier === 'string' && typeof p.state === 'string' && Date.now() - (p.at || 0) < 30 * 60e3 ? p : null;
}

// ---------- Talking to Lichess about the token ----------

// A token's permissions and owner: { scopes, userId } or null (Lichess doesn't know it).
export async function tokenInfo(token, fetchFn = fetch) {
  const res = await fetchFn(`${LICHESS}/api/token/test`, { method: 'POST', body: token });
  if (!res.ok) throw new Error(`Lichess answered ${res.status}`);
  const j = await res.json();
  const t = j?.[token];
  if (!t) return null;
  return { scopes: String(t.scopes || '').split(',').map((s) => s.trim()).filter(Boolean), userId: String(t.userId || '') };
}
export async function accountOf(token, fetchFn = fetch) {
  const res = await fetchFn(`${LICHESS}/api/account`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Lichess answered ${res.status}`);
  const j = await res.json();
  return { id: String(j?.id || ''), username: String(j?.username || j?.id || '') };
}

// A token, checked and kept: { ok, auth } or { ok: false, why }.
export async function acceptToken(token, how, fetchFn = fetch, store = local()) {
  const t = String(token ?? '').trim();
  if (!TOKEN.test(t)) return { ok: false, why: 'That doesn’t look like a Lichess token.' };
  const info = await tokenInfo(t, fetchFn);
  if (!info) return { ok: false, why: 'Lichess doesn’t know that token (it may have been revoked).' };
  if (!hasScopes(info.scopes)) return { ok: false, why: 'The token needs both study permissions: read and write your studies.' };
  const acct = await accountOf(t, fetchFn);
  const auth = cleanAuth({ token: t, user: acct.username, scopes: info.scopes, at: Date.now(), how });
  if (!auth) return { ok: false, why: 'Lichess didn’t say whose token it is.' };
  saveAuth(auth, store);
  return { ok: true, auth };
}

// Back from Lichess's sign-in page: the code for a token.
export async function finishSignIn(ret, { origin = window.location.origin, fetchFn = fetch } = {}) {
  const pending = takePending();
  if (ret.error) return { ok: false, why: ret.error === 'access_denied' ? 'Sign-in was cancelled.' : `Lichess said no (${ret.error}).` };
  if (!pending || pending.state !== ret.state) return { ok: false, why: 'The sign-in got lost on the way back. Try again, or paste a token instead.' };
  const body = new URLSearchParams({
    grant_type: 'authorization_code', code: ret.code, code_verifier: pending.verifier, redirect_uri: redirectUriFor(origin), client_id: CLIENT_ID,
  });
  const res = await fetchFn(`${LICHESS}/api/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (!res.ok) return { ok: false, why: `Lichess didn’t give a token (${res.status}). Try again, or paste a token instead.` };
  const j = await res.json();
  return acceptToken(j?.access_token, 'oauth', fetchFn);
}

// Signed out here, and the token revoked on Lichess (best effort).
export async function signOut(fetchFn = fetch, store = local()) {
  const a = readAuth(store);
  clearAuth(store);
  if (!a) return;
  try { await fetchFn(`${LICHESS}/api/token`, { method: 'DELETE', headers: { Authorization: `Bearer ${a.token}` } }); } catch { /* signed out here all the same */ }
}

// Where to make a token with exactly these permissions.
export const tokenPageUrl = () => `${LICHESS}/account/oauth/token/create?${SCOPES.map((s) => `scopes[]=${encodeURIComponent(s)}`).join('&')}&description=${encodeURIComponent('Repertoire Lab Larry-Duet')}`;
