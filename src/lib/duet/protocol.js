// Larry-Duet for Repertoire Lab: what the app and the Mac write to each other
// in the coach's two private Lichess studies (docs/2026-12-14-larry-duet-
// contract.md). Pure: no page, no network — tests/duetProtocol.test.mjs.
//
// The forms are Chess Arcade's (its dz* code), read the same way, so the Mac
// writes for Repertoire Lab exactly as it writes for Chess Arcade; only the
// studies' names, the games' ids and the request (which carries the game) are
// Repertoire Lab's own.

export const DESK_NAME = 'Repertoire Lab Larry-Duet';
export const REVIEWS_NAME = 'Repertoire Lab Larry-Duet reviews';

// The reviews study, then " (2)", " (3)" … as each fills up.
export function reviewsPart(name) {
  if (name === REVIEWS_NAME) return 1;
  const m = typeof name === 'string' && name.startsWith(`${REVIEWS_NAME} (`) ? /^ \((\d{1,3})\)$/.exec(name.slice(REVIEWS_NAME.length)) : null;
  return m && Number(m[1]) >= 2 ? Number(m[1]) : 0;
}

// A Repertoire Lab game's id over there: Game Review's (gameReviewBridge's arcadeId).
export const GAME_ID = /^r_[0-9a-z]{6}$/;
export const isGameId = (id) => GAME_ID.test(String(id ?? ''));

// FNV-1a, 32 bits, over UTF-16 code units, as 8 hex digits: Chess Arcade's gnFnv.
export function fnvHex(s) {
  let h = 0x811c9dc5;
  const t = String(s ?? '');
  for (let i = 0; i < t.length; i += 1) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const isInt = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;

// ---------- A study's PGN, as chapters ----------

// The study's export, one game a chapter: { studyId, chapterId, name, body }
// (body: the chapter without its tag lines).
export function chaptersOf(text) {
  const out = [];
  String(text ?? '').replace(/\r\n/g, '\n').trim().split(/\n\n(?=\[)/).forEach((game) => {
    const u = /\[ChapterURL "[^"]*\/study\/(\w{8})\/(\w{8})"\]/.exec(game);
    const nm = /\[ChapterName "([^"]*)"\]/.exec(game);
    if (u) out.push({ studyId: u[1], chapterId: u[2], name: nm ? nm[1] : '', body: game.replace(/^\[.*\][ \t]*$/gm, '') });
  });
  return out;
}

// ---------- Markers: `word v=… x=… h=… n=… p=k/K d=… end=1` ----------

export const PART_MAX = 3400; // one part's d
export const PACKET_MAX = 19800; // a whole record's d
const CHAPTER_MAX = 40000; // a chapter of ours is at most 22,000: nothing longer is looked through

// Whole records of one marker word in a chapter: [{ v, id, x, h, d }], its
// parts by their own numbers in whatever order they come; a damaged one never.
export function markersOf(body, word) {
  const G = new Map();
  const out = [];
  const b = String(body ?? '');
  if (b.length > CHAPTER_MAX || !/^[a-z]{2,8}$/.test(word)) return out;
  const re = new RegExp(`\\b${word}\\s+((?:[a-z]+=\\S*\\s+)*?)end=1(?![^\\s}])`, 'g');
  for (const m of b.matchAll(re)) {
    const kv = {};
    m[1].trim().split(/\s+/).forEach((p) => { const i = p.indexOf('='); if (i > 0) kv[p.slice(0, i)] = p.slice(i + 1); });
    const pm = /^([1-6])\/([1-6])$/.exec(kv.p || '');
    if (!pm || !/^\d{1,3}$/.test(kv.v || '') || !/^\d{1,15}$/.test(kv.x || '') || !/^[0-9a-f]{8}$/.test(kv.h || '')
      || !/^\d{1,5}$/.test(kv.n || '') || (kv.d || '').length > PART_MAX) continue;
    const key = [kv.v, kv.id || '', kv.x, kv.h, kv.n, pm[2]].join('|');
    if (!G.has(key)) G.set(key, { v: +kv.v, id: kv.id || '', x: +kv.x, h: kv.h, n: +kv.n, k: +pm[2], parts: {} });
    G.get(key).parts[+pm[1]] = kv.d || '';
  }
  G.forEach((g) => {
    let d = '';
    for (let i = 1; i <= g.k; i += 1) { if (g.parts[i] == null) return; d += g.parts[i]; }
    if (Object.keys(g.parts).length !== g.k || d.length !== g.n || d.length > PACKET_MAX || fnvHex(d) !== g.h) return;
    out.push({ v: g.v, id: g.id, x: g.x, h: g.h, d });
  });
  return out;
}

// ---------- The Mac's check-in (hb-mac) ----------

// Why the Mac couldn't finish a game, in a few words.
export const WHY = {
  engine: 'Stockfish stopped',
  larry: 'Larry did not answer',
  claude: 'Claude did not answer',
  checks: 'the review did not pass the Mac’s checks',
  lichess: 'Lichess did not take it',
  game: 'the Mac could not use the game’s moves',
};
const QUEUE_STATES = ['asked', 'queued', 'working', 'failed', 'done'];
const SID = /^\w{8}$/;
// Which of its checks a review failed (after 'checks'): the check's code, and
// the move it was about if there was one ("23...Qxe4"). From a Mac that says.
const CHECK = /^[a-z]{2,8}$/;
const CHECK_AT = /^[A-Za-z0-9 .+#=-]{1,24}$/;
const checkOf = (x) => (x[1] === 'failed' && x[3] === 'checks' && typeof x[5] === 'string' && CHECK.test(x[5])
  ? [x[5], typeof x[6] === 'string' && CHECK_AT.test(x[6]) ? x[6].trim() : ''] : []);

// A check-in as the Mac writes it (cv ≥ 1: the line holds queued games too),
// kept field by field, Repertoire Lab's games only; null when it isn't one.
export function cleanCheckIn(o) {
  if (!o || typeof o !== 'object' || o.v !== 1 || !isInt(o.at, 1, 1e14)) return null;
  const rows = (a, n) => (Array.isArray(a) ? a.filter(Array.isArray).slice(0, n) : []);
  const known = (k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(WHY, k);
  const st = ['idle', 'working', 'paused'].includes(o.st) ? o.st : 'idle';
  const h = {
    v: 1,
    at: o.at,
    st,
    g: isGameId(o.g) ? String(o.g) : '',
    since: isInt(o.since, 0, 1e14) ? o.since : 0,
    cv: isInt(o.cv, 1, 999) ? o.cv : 0,
    q: rows(o.q, 200)
      .filter((x) => isGameId(x[0]) && QUEUE_STATES.includes(x[1]) && isInt(x[2], 0, 1e14))
      .map((x) => [x[0], x[1], x[2], known(x[3]) ? x[3] : '', x[4] === 'deep' || x[4] === 'light' ? x[4] : '', ...checkOf(x)]),
    d: rows(o.d, 200)
      .filter((x) => isGameId(x[0]) && isInt(x[1], 1, 1e15) && SID.test(String(x[2])) && SID.test(String(x[3])))
      .map((x) => x.slice(0, 4)),
    pr: st === 'paused' && /^[a-z-]{1,16}$/.test(String(o.pr || '')) ? String(o.pr) : '',
    pu: isInt(o.pu, 0, 1e14) ? o.pu : 0,
    lv: isInt(o.lv, 1, 999) ? o.lv : 0, // it reads what a student already knows (levelLine)
    // each reviews study: its chapters, and the newest delivery in it (the list d is only the last few)
    parts: rows(o.parts, 200).filter((x) => SID.test(String(x[0])) && isInt(x[1], 0, 999) && isInt(x[2], 0, 1e15)).map((x) => x.slice(0, 3)),
  };
  return h;
}

// ---------- The pause switch (pz-mac) ----------

export function readPause(ch) {
  const m = ch?.name === 'pz-mac' && String(ch.body).length < 4000
    && /\bduet-pause v=1 on=([01]) at=(\d{1,15}) by=([a-z0-9]{1,12}) h=([0-9a-f]{8}) end=1/.exec(ch.body);
  return m && fnvHex(`pause|${m[1]}|${m[2]}`) === m[4] ? { at: Number(m[2]), on: Number(m[1]) } : null;
}

// ---------- The request (rq-<id>) ----------

const REQ_RE = /\brl-request v=1 id=(\S+) at=(\d{1,15}) pk=(deep) me=([wb]) n=(\d{1,4}) s=([0-9a-f]{8}) dt=(\d{1,15}) pri=([01]) by=([a-z0-9]{1,12}) h=([0-9a-f]{8}) end=1/;
export const requestHash = ({ id, at, pk, me, s }) => fnvHex(`${id}|${at}|${pk}|${me}|${s}`);

// The request line a chapter holds: { id, at, pk, me, n, s, dt, pri, by }, or null.
export function readRequest(ch) {
  const body = String(ch?.body ?? '');
  const m = body.length < 30000 && REQ_RE.exec(body);
  if (!m || !isGameId(m[1]) || ch.name !== `rq-${m[1]}`) return null;
  const r = { id: m[1], at: Number(m[2]), pk: m[3], me: m[4], n: Number(m[5]), s: m[6], dt: Number(m[7]), pri: Number(m[8]), by: m[9] };
  return requestHash(r) === m[10] ? r : null;
}

export function requestLine(r) {
  return `rl-request v=1 id=${r.id} at=${r.at} pk=${r.pk ?? 'deep'} me=${r.me} n=${r.n} s=${r.s} dt=${r.dt || 0} pri=${r.pri ? 1 : 0} by=${r.by} h=${requestHash({ ...r, pk: r.pk ?? 'deep' })} end=1`;
}

// What the student already knows (lib/duet/level), for a Mac that reads it
// (its check-in's lv): a marker of its own beside the request line, which
// stays exactly as it is. '' when there's nothing to say.
export function levelLine(level) {
  const t = encodeURIComponent(String(level ?? '').trim());
  return t ? `rl-level v=1 h=${fnvHex(t)} t=${t} end=1` : '';
}

// ---------- The desk, read ----------

// Every chapter of the desk: the newest check-in, the requests waiting there
// (id -> the newest one), the pause switch, and how many chapters it has.
export function readDesk(chapters) {
  let hb = null;
  let pz = null;
  const rq = new Map();
  for (const ch of chapters ?? []) {
    const z = readPause(ch);
    if (z && (!pz || z.at > pz.at)) pz = z;
    for (const r of markersOf(ch.body, 'dzh')) {
      if (r.v !== 1) continue;
      let o = null;
      try { o = cleanCheckIn(JSON.parse(decodeURIComponent(r.d.replace(/\+/g, ' ')))); } catch { o = null; }
      if (o && (!hb || o.at > hb.at)) hb = o;
    }
    const q = readRequest(ch);
    if (q) {
      const c = rq.get(q.id);
      if (!c || c.at < q.at) rq.set(q.id, { ...q, chapterId: ch.chapterId, studyId: ch.studyId });
    }
  }
  return {
    hb, rq, pz, n: chapters?.length ?? 0,
  };
}

// ---------- The Mac's line, in words ----------

export const IDLE_GAP = 35 * 60e3; // the Mac checks in every 30 minutes when idle
export const LATE_GAP = 60 * 60e3;

const clock = (ms) => {
  try { return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); } catch { return ''; }
};
export function ago(ms, now) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 90) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  return `${d} days ago`;
}

// What the check-in says, for the Settings line: { text, late, counts }.
// nameOf(id): the game's name here, '' when it isn't one of this library's.
export function macLine(hb, now, nameOf = () => '') {
  if (!hb) return { text: 'Your Mac hasn’t checked in for Repertoire Lab yet.', late: true, counts: null };
  const counts = { waiting: 0, working: 0, failed: 0, done: 0 };
  for (const x of hb.q) {
    if (x[1] === 'asked' || x[1] === 'queued') counts.waiting += 1;
    else counts[x[1]] += 1;
  }
  const late = now - hb.at > LATE_GAP;
  let text;
  if (late) text = `Your Mac last checked in ${ago(hb.at, now)}. It works on your games when it’s on.`;
  else if (hb.st === 'working') {
    const name = hb.g ? nameOf(hb.g) : '';
    text = `Your Mac is analysing ${name ? `“${name}”` : 'a game'}${hb.since ? `, since ${clock(hb.since)}` : ''}.`;
  } else if (hb.st === 'paused') {
    text = `Your Mac has paused reviews${hb.pu ? ` until ${clock(hb.pu)}` : ''}.`;
  } else text = `Your Mac is on and waiting for games (checked in ${ago(hb.at, now)}).`;
  return { text, late, counts };
}
