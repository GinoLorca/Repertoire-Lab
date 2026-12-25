// Larry-Duet's analysis as a layer of the coach's own, shown with a game on
// the coach's devices — Game Review, the analysis board, a player's CLAMP and
// Tactics. Nothing of it is written into a game (whose review reaches a linked
// student) but what the coach accepts, mark by mark or all of it: from then on
// that is the coach's own review (lib/duet/suggest, 2026-12-25).
//
// The layer is the delivered packet itself (lib/duet/door readPacket, checked
// at the door), kept on the coach's devices. These read it. Pure —
// tests/duetDoor.test.mjs.

import { parseAn } from '../reviewOnBoard';

const KNOWN = ['v', 'l', 'c', 'm', 'b', 'k', 'q', 't', 'h', 'o', 'z', 'n'];
const FIELDS = ['l', 'c', 'm', 'b', 'k', 'q', 't', 'h', 'o'];
const key = (r) => (Array.isArray(r) ? r.join('.') : String(r));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const startsWith = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length <= b.length && a.every((v, i) => b[i] === v);
const toks = (s) => String(s ?? '').split(' ').filter(Boolean);
const rows = (A, f) => (Array.isArray(A[f]) ? A[f] : []);
const plyList = (x) => (Array.isArray(x[0]) ? x[0] : [x[0]]);

function close(A) {
  const out = {};
  for (const k of KNOWN) if (k in A) out[k] = A[k];
  for (const k of Object.keys(A)) if (!KNOWN.includes(k)) out[k] = A[k];
  return JSON.stringify(out);
}

// The layer as a game's records read it (lib/reviewOnBoard): its marks as an
// analysis record, its written review as the Larry-Duet Review.
export function duetRecords(P) {
  const A = { v: 1 };
  for (const f of FIELDS) if (P?.mk?.[f]?.length) A[f] = P.mk[f];
  return { note: '', an: close(A), lr: String(P?.rv ?? '') };
}

// One comment, the coach's and Larry-Duet's together (Chess Arcade's HV_COM_MAX).
export const COMMENT_MAX = 2000;

// Marks D added to a record A (as parsed): { A, n } — a new record, A itself
// untouched, and how many went in (0: all of it is there already, or the
// coach's own stand in its places). Add-only: where the coach marked a slot
// the coach's stands, a move with "No badge" stays without one, and a comment
// of the coach's gets Larry-Duet's words after it.
export function mergeMarks(record, D) {
  const A = { ...record };
  let n = 0;
  const put = (f, row) => { A[f] = [...rows(A, f), row]; n += 1; };
  for (const L of D.l) if (!rows(A, 'l').some((x) => startsWith(L, x))) put('l', L);
  for (const [r, text] of D.c) {
    const i = rows(A, 'c').findIndex((x) => Array.isArray(x) && same(x[0], r));
    if (i < 0) { put('c', [r, text]); continue; }
    const was = A.c[i][1];
    if (typeof was !== 'string' || was.includes(text) || was.length + 1 + text.length > COMMENT_MAX) continue;
    A.c = A.c.map((x, j) => (j === i ? [x[0], `${was}\n${text}`, ...x.slice(2)] : x));
    n += 1;
  }
  for (const [ply, arrows, squares] of D.m) {
    const i = rows(A, 'm').findIndex((x) => Array.isArray(x) && same(x[0], ply));
    if (i < 0) { put('m', [ply, arrows, squares]); continue; }
    const have = (s, t) => toks(s).some((x) => x.slice(1) === t.slice(1));
    const ar = toks(arrows).filter((t) => !have(A.m[i][1], t));
    const sq = toks(squares).filter((t) => !have(A.m[i][2], t));
    if (!ar.length && !sq.length) continue;
    A.m = A.m.map((x, j) => (j === i ? [x[0], [...toks(x[1]), ...ar].join(' '), [...toks(x[2]), ...sq].join(' '), ...x.slice(3)] : x));
    n += 1;
  }
  const noBadge = new Set((Array.isArray(A.n) ? A.n : []).map(String));
  for (const row of D.b) if (!noBadge.has(key(row[0])) && !rows(A, 'b').some((x) => Array.isArray(x) && same(x[0], row[0]))) put('b', row);
  const letterAt = (f, ply, letter) => rows(A, f).some((x) => Array.isArray(x) && x[0] === ply && x[1] === letter);
  for (const row of D.k) if (!letterAt('k', row[0], row[1])) put('k', row);
  for (const [ply, letter, sqs] of D.q) {
    for (const s of toks(sqs)) if (!rows(A, 'q').some((x) => Array.isArray(x) && x[0] === ply && x[1] === letter && x[2] === s)) put('q', [ply, letter, s]);
  }
  for (const row of D.o) if (!letterAt('o', row[0], row[1]) && !letterAt('k', row[0], row[1])) put('o', row);
  for (const row of D.t) {
    const ps = plyList(row);
    if (!rows(A, 't').some((x) => Array.isArray(x) && plyList(x).some((p) => ps.includes(p)))) put('t', row);
  }
  for (const row of D.h) if (!rows(A, 'h').some((x) => Array.isArray(x) && same(x[0], row[0]))) put('h', row);
  return { A, n };
}

// A record's text, as a record to add to.
export const openRecord = (an) => ({ v: 1, ...(parseAn(an) ?? {}) });

// A record's text with the layer's marks beside the coach's — for reading a
// game with them (a player's CLAMP and Tactics), and what accepting writes.
export function withLayer(an, P) {
  return P?.mk ? close(mergeMarks(openRecord(an), P.mk).A) : an ?? '';
}

// The side lines it suggests from a position (after `ply` moves): [{ ply, uci: [...], note }].
export function linesFrom(P, ply) {
  const notes = new Map((P?.mk?.c ?? []).filter((x) => Array.isArray(x[0])).map((x) => [key(x[0]), x[1]]));
  return (P?.mk?.l ?? []).filter((L) => L[0] === ply).map((L) => {
    // the comment on the line's furthest move that has one
    let note = '';
    for (let n = L.length; n >= 2 && !note; n -= 1) note = notes.get(key(L.slice(0, n))) ?? '';
    return { ply: L[0], uci: L.slice(1), note };
  });
}

// How many marks a delivery holds (for the card: "24 marks").
export const markCount = (P) => ['l', 'c', 'b', 'k', 'o', 't', 'h'].reduce((n, f) => n + (P?.mk?.[f]?.length ?? 0), 0)
  + (P?.mk?.m ?? []).reduce((n, x) => n + toks(x[1]).length + toks(x[2]).length, 0);
