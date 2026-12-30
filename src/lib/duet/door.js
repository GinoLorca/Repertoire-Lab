// Larry-Duet's deliveries for Repertoire Lab, at the door: a packet unpacked
// (gzip, base64url, JSON — as the Mac writes it for Chess Arcade), read field
// by field, and checked against the game it's for before anything of it is
// added (docs/2026-12-14-larry-duet-contract.md, section 6). The checks are
// Chess Arcade's (dzForm, dzDoorGen), the first that fails refusing the whole
// packet: marks and review. Pure — tests/duetDoor.test.mjs.

import { gunzipSync, strFromU8 } from 'fflate';
import { Chess } from 'chess.js';
import { BADGE_OF_CODE, CLAMP, TACTIC_NAMES, LINE_COLOR, PEN_HEX } from '../reviewOnBoard';
import { fnvHex, isGameId } from './protocol';

export const RAW_MAX = 40000; // the JSON, unpacked
export const SLOTS_MAX = 9000; // mk's JSON
export const RV_MIN = 200;
export const RV_MAX = 10000;
const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const SQ = /^[a-h][1-8]$/;
const FIELDS = ['l', 'c', 'm', 'b', 'k', 'q', 'o', 't', 'h'];

export const SAY = {
  size: 'it is too long',
  form: 'it is not in the form Repertoire Lab reads',
  acct: 'it was made for another Lichess account',
  game: 'it is for the other side of this game',
  moves: 'its moves are not this game’s moves',
  ply: 'it marks a move the game does not have',
  line: 'a side line has an illegal move',
  marks: 'a CLAMP letter or tactic is not in the form Repertoire Lab reads',
  codes: 'it uses a mark Repertoire Lab does not have',
  squares: 'a square is not possible',
  count: 'it has too many marks',
  text: 'it has characters that are not allowed',
  html: 'it contains a link or code',
  unread: 'it could not be read on Lichess', // (tried a few times: lib/duet/receiving)
};
const no = (code, more = '') => ({ ok: false, code, say: SAY[code] + (more ? `: ${more}` : '') });

// ---------- Unpacking ----------

// base64url → bytes → gunzip → JSON, no more than RAW_MAX of it; null when it isn't.
export function unpack(d) {
  if (typeof d !== 'string' || !/^[A-Za-z0-9_-]{20,}$/.test(d)) return null;
  try {
    const bin = atob(d.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const raw = gunzipSync(bytes);
    if (raw.length > RAW_MAX) return null;
    return JSON.parse(strFromU8(raw));
  } catch {
    return null;
  }
}

// ---------- The form (dzForm), a full analysis only ----------

const isInt = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
const ref = (r) => Array.isArray(r) && r.length >= 2 && r.length <= 13 && isInt(r[0], 0, 3000) && r.every((u, i) => !i || (typeof u === 'string' && UCI.test(u)));
const note = (s) => s === undefined || typeof s === 'string';
const ROW = {
  l: (x) => ref(x),
  h: (x) => x.length === 2 && ref(x[0]) && typeof x[1] === 'string',
  c: (x) => x.length === 2 && (isInt(x[0], 1, 3000) || ref(x[0])) && typeof x[1] === 'string' && !!x[1].trim(),
  m: (x) => x.length === 3 && isInt(x[0], 0, 3000) && /^(?:[A-Z][a-h][1-8][a-h][1-8](?: (?=[A-Z])|$))*$/.test(x[1]) && /^(?:[A-Z][a-h][1-8](?: (?=[A-Z])|$))*$/.test(x[2]) && !!(x[1] || x[2]),
  b: (x) => x.length === 2 && isInt(x[0], 1, 3000) && typeof x[1] === 'string' && x[1].length === 1,
  k: (x) => x.length <= 3 && isInt(x[0], 1, 3000) && typeof x[1] === 'string' && note(x[2]),
  q: (x) => x.length === 3 && isInt(x[0], 1, 3000) && typeof x[1] === 'string' && typeof x[2] === 'string',
  o: (x) => x.length <= 5 && isInt(x[0], 1, 3000) && typeof x[1] === 'string' && x.slice(2).every(note),
  t: (x) => x.length >= 6 && x.length <= 8 && (isInt(x[0], 1, 3000) || (Array.isArray(x[0]) && x[0].length >= 1 && x[0].length <= 6 && x[0].every((p) => isInt(p, 1, 3000)))) && x.slice(1).every((s) => typeof s === 'string'),
};
const str = (v, re) => typeof v === 'string' && re.test(v);

// A marker's packet ({ v, id, x, h, d } from markersOf), read: { P } or { bad }.
export function readPacket(rec) {
  const R = unpack(rec?.d);
  if (!R || typeof R !== 'object' || Array.isArray(R) || R.v !== 1 || R.id !== rec.id || R.x !== rec.x || !isGameId(R.id)) return { bad: no('form') };
  if (rec.v !== 1 || R.pk !== 'deep') return { bad: no('form') };
  if (typeof R.rv !== 'string' || R.rv.length < RV_MIN || R.rv.length > RV_MAX) return { bad: no('size') };
  let slots = '';
  try { slots = JSON.stringify(R.mk); } catch { return { bad: no('form') }; }
  if (slots.length > SLOTS_MAX) return { bad: no('size') };
  const M = R.mk;
  const ok = str(R.ac, /^[a-z0-9_-]{2,30}$/) && (R.me === 'w' || R.me === 'b') && isInt(R.n, 1, 600)
    && str(R.mv, /^[a-h][1-8][a-h][1-8][qrbn]?(?: [a-h][1-8][a-h][1-8][qrbn]?)*$/) && R.mv.split(' ').length === R.n
    && str(R.s, /^[0-9a-f]{8}$/) && fnvHex(R.mv) === R.s && str(R.en, /^[\x20-\x7e]{1,40}$/) && !hasCode(R.en)
    && isInt(R.at, 1, 1e14) && (R.rq == null || isInt(R.rq, 0, 1e14))
    && !!M && typeof M === 'object' && !Array.isArray(M) && Object.keys(M).every((f) => FIELDS.includes(f))
    && FIELDS.every((f) => M[f] === undefined || (Array.isArray(M[f]) && M[f].length <= 200 && M[f].every((x) => Array.isArray(x) && ROW[f](x))));
  if (!ok) return { bad: no('form') };
  const mk = {};
  for (const f of FIELDS) mk[f] = (M[f] ?? []).map((x) => x.map((y) => (Array.isArray(y) ? y.slice() : y)));
  return {
    P: {
      id: R.id, x: R.x, ac: R.ac, me: R.me, n: R.n, mv: R.mv, s: R.s, pk: R.pk, en: R.en, at: R.at, rq: R.rq ?? 0, rv: R.rv, mk,
    },
  };
}

// ---------- The text ----------

// Chess Arcade's characters for Larry-Duet's words (DZ_RV_RE).
const TEXT_OK = /^[\n -~À-ɏ·±¼-¾‐-—‘’“”•…→−≤≥]*$/;
const TLD = /[a-z0-9-]\.(?:com|org|net|io|ai|app|co|dev|gg|tv|me|info|biz|xyz|ly|us|uk|edu|gov|link|site|online|shop|be)\b/i;
// A link or code in it (dzCode); chess.com and lichess.org named in passing are fine.
export function hasCode(s) {
  const t = String(s ?? '');
  return /<[a-z/!]/i.test(t) || /&#?\w{1,12};/.test(t) || /\]\(|!\[|```|~~~/.test(t) || /:\/\/|www\.|mailto:|javascript:/i.test(t)
    || TLD.test(t.replace(/\b(?:chess\.com|lichess\.org)\b(?![/\w])/gi, ' '));
}

// ---------- The door (dzDoorGen) ----------

const toks = (s) => String(s ?? '').split(' ').filter(Boolean);
const key = (r) => (Array.isArray(r) ? r.join('.') : String(r));
const startsWith = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length <= b.length && a.every((v, i) => b[i] === v);
const once = (a) => new Set(a).size === a.length;
const sideOfPly = (p) => (p % 2 ? 'w' : 'b');

// Packet P against the game it's for: its moves (SAN, from the start) and the
// side whose game it is ('w' | 'b'); `account`: the coach's Lichess username.
// { ok: true } or { ok: false, code, say }.
export function doorCheck(P, { moves, me, account }) {
  const D = P.mk;
  if (account && P.ac !== String(account).toLowerCase()) return no('acct');
  if (P.me !== me) return no('game');
  // the moves
  const c = new Chess();
  const fens = [c.fen()];
  const uci = [];
  for (const san of moves ?? []) {
    let m = null;
    try { m = c.move(String(san)); } catch { m = null; }
    if (!m) return no('moves');
    uci.push(m.from + m.to + (m.promotion ?? ''));
    fens.push(c.fen());
  }
  if (uci.length !== P.n || uci.join(' ') !== P.mv) return no('moves');
  const N = P.n;
  // plies
  const plies = [...D.c, ...D.b, ...D.k, ...D.q, ...D.o].map((x) => x[0]).concat(D.t.flatMap((x) => (Array.isArray(x[0]) ? x[0] : [x[0]])));
  if (plies.some((p) => !Array.isArray(p) && p > N) || D.m.some((x) => x[0] > N) || D.l.some((L) => L[0] > N - 1)
    || [...D.c, ...D.h].some((x) => Array.isArray(x[0]) && x[0][0] > N - 1)) return no('ply');
  // side lines: legal, and not the game's own move
  for (const L of D.l) {
    if (L[1] === uci[L[0]]) return no('line', `move ${L[0] + 1}`);
    const g = new Chess(fens[L[0]]);
    for (let i = 1; i < L.length; i += 1) {
      let m = null;
      try { m = g.move({ from: L[i].slice(0, 2), to: L[i].slice(2, 4), promotion: L[i][4] || undefined }); } catch { m = null; }
      if (!m) return no('line', `move ${L[0] + i}`);
    }
  }
  const on = (r) => D.l.some((L) => startsWith(r, L));
  if (D.c.some((x) => Array.isArray(x[0]) && !on(x[0])) || D.h.some((x) => x[0].length !== 2 || !on(x[0]))) return no('line');
  // marks: a slot once; letters of yours on your moves, of theirs on theirs; a tactic on the moves before its side's chance
  const them = P.me === 'w' ? 'b' : 'w';
  if (!once(D.l.map(key)) || D.l.some((a, i) => D.l.some((b, j) => i !== j && startsWith(a, b))) || !once(D.c.map((x) => key(x[0])))
    || !once(D.m.map((x) => x[0])) || !once(D.b.map((x) => x[0])) || !once(D.h.map((x) => key(x[0])))
    || !once(D.k.map((x) => `${x[0]}${x[1]}`)) || !once(D.o.map((x) => `${x[0]}${x[1]}`)) || !once(D.q.map((x) => `${x[0]}${x[1]}${x[2]}`))
    || D.m.some((x) => !once(toks(x[1]).map((t) => t.slice(1))) || !once(toks(x[2]).map((t) => t.slice(1))))
    || D.k.some((x) => sideOfPly(x[0]) !== P.me) || D.q.some((x) => sideOfPly(x[0]) !== P.me) || D.o.some((x) => sideOfPly(x[0]) !== them)
    || D.q.some((x) => !D.k.some((k) => k[0] === x[0] && k[1] === x[1]))) return no('marks');
  const tl = D.t.map((x) => ({ plies: Array.isArray(x[0]) ? x[0] : [x[0]], keys: toks(x[1]), side: x[2], out: x[3], arrows: toks(x[4]), squares: toks(x[5]), note: x[6] ?? '' }));
  if (tl.some((t) => t.side !== 'w' && t.side !== 'b') || tl.some((t) => t.plies.some((p) => sideOfPly(p) === t.side))
    || !once(tl.flatMap((t) => t.plies))) return no('marks');
  // codes
  const BADGES = Object.keys(BADGE_OF_CODE).filter((k) => !'segk'.includes(k));
  if (D.b.some((x) => !BADGES.includes(x[1])) || D.m.some((x) => [...toks(x[1]), ...toks(x[2])].some((t) => !'ROYGBPW'.includes(t[0]) || !PEN_HEX[t[0]]))
    || D.h.some((x) => !LINE_COLOR[x[1]]) || [...D.k, ...D.o, ...D.q].some((x) => !CLAMP[x[1]])
    || D.o.some((x) => x[3] !== undefined && x[3] !== '' && x[3] !== 'p' && x[3] !== 'm')
    || tl.some((t) => !t.keys.length || t.keys.length > 3 || t.keys.some((k) => !TACTIC_NAMES[k]) || !['p', 'm', 'e'].includes(t.out)
      || (t.out === 'e' ? t.plies[t.plies.length - 1] !== N : t.plies[t.plies.length - 1] === N))) return no('codes');
  // squares
  if (D.m.some((x) => toks(x[1]).some((t) => t.slice(1, 3) === t.slice(3))) || D.q.some((x) => toks(x[2]).some((s) => !SQ.test(s)))
    || D.o.some((x) => toks(x[4]).some((s) => !SQ.test(s)))
    || tl.some((t) => t.arrows.some((a) => !UCI.test(a) || a.slice(0, 2) === a.slice(2, 4)) || t.squares.some((s) => !SQ.test(s)))) return no('squares');
  // counts (Chess Arcade's door)
  const nA = D.m.map((x) => toks(x[1]).length);
  const nQ = D.m.map((x) => toks(x[2]).length);
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  if (D.c.length > 20 || nA.some((x) => x > 3) || nQ.some((x) => x > 4) || sum(nA) + sum(nQ) > 40 || D.b.length > 20
    || D.k.length + D.o.length > 60 || D.t.length > 8 || D.l.length > 10 || D.h.length > 20) return no('count');
  // the words
  const com = D.c.map((x) => x[1]);
  const notes = [...D.k, ...D.o].map((x) => x[2] || '').concat(tl.map((t) => t.note)).filter(Boolean);
  if (!TEXT_OK.test(P.rv) || [...com, ...notes].some((s) => !TEXT_OK.test(s) || s.includes('\n'))
    || com.some((s) => s.length > 600 || s !== s.trim()) || notes.some((s) => s.length > 140)) return no('text');
  if ([P.rv, ...com, ...notes].some(hasCode)) return no('html');
  const lines = P.rv.split('\n').map((s) => s.trim()).filter(Boolean);
  if (!lines.length || !lines.some((s) => /^\*\*White:\*\* \S/.test(s))) return no('form');
  return { ok: true, code: '', say: '' };
}
