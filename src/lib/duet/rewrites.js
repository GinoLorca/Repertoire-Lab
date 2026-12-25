// The written reviews being rewritten for a student, and those waiting for the
// coach to read them, for the whole app: closing the box (components/
// RewriteReview) doesn't stop the writing, and a version not accepted yet is
// there when the coach comes back. ON THIS DEVICE ONLY, beside the deliveries
// themselves (IndexedDB 'rl-duet', emptied at sign-out): never in the library,
// never synced, never a student's to see. One accepted is the review's, and
// goes with it.
//
// By `<Lichess account>|<game's Larry-Duet id>`: { x (the delivery it's from),
// state: 'writing' | 'ready' | 'failed', part (how much has come, 0–1), text
// (as Claude wrote it), draft (as the coach has it), left (the sentences left
// out: lib/duet/rewrite finish), used (accepted), took (the words accepted
// last: what tells the coach's own changes since), error }.

import { createStore, get, set, del } from 'idb-keyval';
import { askClaude, askProblem, AskError } from './askClaude';
import { finish } from './rewrite';

let kept = null;
const store = () => {
  try { kept ??= createStore('rl-duet', 'packets'); } catch { kept = null; }
  return kept;
};
const place = (key) => `${key}|rewrite`; // (no P in it: not a delivery)

const jobs = new Map();
const running = new Map(); // key -> AbortController
const looked = new Set(); // keys looked up in the store
const later = new Map(); // key -> timer
const listeners = new Set();

export const subscribe = (f) => { listeners.add(f); return () => { listeners.delete(f); }; };
// The rewrite of the delivery made at x: the same object until it changes; null: none.
export const rewriteOf = (key, x) => { const j = key ? jobs.get(key) : null; return j && j.x === x ? j : null; };

const put = (key, job) => { if (job) jobs.set(key, job); else jobs.delete(key); for (const f of [...listeners]) f(); };
const save = (key) => {
  clearTimeout(later.get(key));
  later.delete(key);
  const j = jobs.get(key);
  const s = store();
  if (!s || !j || typeof j.draft !== 'string') return;
  const { x, text, draft, left, used, took } = j;
  set(place(key), { x, text, draft, left, used: Boolean(used), ...(took ? { took } : {}) }, s).catch(() => {});
};

// What this device keeps of it, once a key.
export async function loadRewrite(key, x) {
  if (!key || !x || jobs.has(key) || looked.has(key)) return;
  looked.add(key);
  const s = store();
  const v = s ? await get(place(key), s).catch(() => null) : null;
  if (!v || typeof v.draft !== 'string' || jobs.has(key) || !looked.has(key)) return;
  if (v.x !== x) { del(place(key), s).catch(() => {}); return; }
  put(key, { ...v, left: Array.isArray(v.left) ? v.left : [], state: 'ready' });
}

// Ask for one (ask: lib/duet/rewrite askFor). The version there before stays until the new one is here.
export async function startRewrite(key, x, { ask, apiKey }) {
  if (!key || running.has(key)) return;
  const ac = new AbortController();
  running.set(key, ac);
  const was = rewriteOf(key, x);
  put(key, { ...(was ?? {}), x, state: 'writing', part: 0, error: null });
  const mine = () => running.get(key) === ac;
  let told = 0;
  const onText = (n) => {
    const now = Date.now();
    if (!mine() || now - told < 300) return;
    told = now;
    put(key, { ...jobs.get(key), part: Math.min(0.97, n / Math.max(400, ask.size * 1.2)) });
  };
  let next = null;
  try {
    const answer = await askClaude({ apiKey, system: ask.system, user: ask.user }, { signal: ac.signal, onText });
    const r = finish(ask, answer);
    if (!r) throw new AskError('What came back wasn’t a review. Try again.');
    next = { x, state: 'ready', text: r.text, draft: r.text, left: r.left, took: was?.took };
  } catch (e) {
    const { message, code } = askProblem(e);
    const error = code === 'cancelled' ? null : { say: message, code };
    next = was?.text ? { ...was, error } : error ? { x, state: 'failed', error } : null;
  }
  if (!mine()) return; // signed out since
  running.delete(key);
  put(key, next);
  if (next?.state === 'ready' && !next.error) save(key);
}

export const cancelRewrite = (key) => running.get(key)?.abort();

// The coach's own changes to it, kept as they're typed.
export function setDraft(key, x, draft) {
  const j = rewriteOf(key, x);
  if (j?.state !== 'ready') return;
  put(key, { ...j, draft });
  clearTimeout(later.get(key));
  later.set(key, setTimeout(() => save(key), 400));
}

// Accepted, in these words: in the review now (Undo takes it back out, and it's here still).
export function markUsed(key, x, took = '') {
  const j = rewriteOf(key, x);
  if (!j) return;
  put(key, { ...j, used: true, took });
  save(key);
}

// Signed out of Lichess: nothing kept, nothing running.
export function forgetRewrites() {
  const all = [...running.values()];
  running.clear();
  for (const ac of all) ac.abort();
  for (const t of later.values()) clearTimeout(t);
  later.clear();
  looked.clear();
  jobs.clear();
  for (const f of [...listeners]) f();
}
