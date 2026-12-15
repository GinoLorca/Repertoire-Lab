// Larry-Duet's analysis into a game's review — add-only, as Chess Arcade adds
// it (dzAddText): nothing the coach wrote is removed, moved or changed. The
// marks go into the analysis record (an) where their slot is free, a comment
// of the coach's gets Larry-Duet's words after it, and the written review
// goes below whatever the game's Larry-Duet Review tab already holds (lr).
// Adding the same delivery twice (two of the coach's devices at once) adds
// nothing the second time. Undo takes off what is still exactly as
// Larry-Duet wrote it — anything the coach changed since is the coach's.
// Pure — tests/duetApply.test.mjs.

import { parseAn } from '../reviewOnBoard';
import { fnvHex } from './protocol';

export const RECORD_MAX = 10000; // one record (Chess Arcade's GN_MAX)
export const ROOM = 2000; // left free of a record's 10,000 for the coach's own marks
export const COMMENT_MAX = 2000; // one comment, the coach's and Larry-Duet's together
export const LR_SEP = '\n\n---\n\n'; // between what the review tab held and Larry-Duet's review

const KNOWN = ['v', 'l', 'c', 'm', 'b', 'k', 'q', 't', 'h', 'o', 'z', 'n'];
const key = (r) => (Array.isArray(r) ? r.join('.') : String(r));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const startsWith = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length <= b.length && a.every((v, i) => b[i] === v);
const toks = (s) => String(s ?? '').split(' ').filter(Boolean);
const rows = (A, f) => (Array.isArray(A[f]) ? A[f] : []);
const plyList = (x) => (Array.isArray(x[0]) ? x[0] : [x[0]]);

// The record's text in the order Chess Arcade writes its fields; '' when nothing's in it.
function close(A) {
  const out = {};
  for (const k of KNOWN) if (k in A) out[k] = A[k];
  for (const k of Object.keys(A)) if (!KNOWN.includes(k)) out[k] = A[k];
  const empty = Object.entries(out).every(([k, v]) => k === 'v' || (Array.isArray(v) && v.length === 0));
  return empty ? '' : JSON.stringify(out);
}
const open = (an) => {
  const A = parseAn(an) ?? {};
  return { v: 1, ...A };
};

// The marks of packet P added onto a record's text: { an, added, lost } —
// added: how many went in; lost: comments that didn't fit beside the coach's.
export function addMarks(an, P) {
  const A = open(an);
  const D = P.mk;
  let added = 0;
  let lost = 0;
  const units = []; // what went in, one key each (Undo takes off only these)
  const put = (f, row, unit) => { A[f] = [...rows(A, f), row]; added += 1; units.push(unit); };

  for (const L of D.l) {
    if (rows(A, 'l').some((x) => startsWith(L, x))) continue; // that line, or one going further, is there
    put('l', L, `l|${key(L)}`);
  }
  for (const [r, text] of D.c) {
    const i = rows(A, 'c').findIndex((x) => Array.isArray(x) && same(x[0], r));
    if (i < 0) { put('c', [r, text], `c|${key(r)}|${text}`); continue; }
    const u = A.c[i];
    if (typeof u[1] !== 'string' || u[1].includes(text)) continue;
    const t = u[1].trim() ? `${u[1]}\n${text}` : text;
    if (t.length > COMMENT_MAX) { lost += 1; continue; }
    A.c = A.c.map((x, j) => (j === i ? [x[0], t, ...x.slice(2)] : x));
    added += 1;
    units.push(`ca|${key(r)}|${text}`);
  }
  for (const [ply, arrows, squares] of D.m) {
    const i = rows(A, 'm').findIndex((x) => Array.isArray(x) && same(x[0], ply));
    if (i < 0) {
      put('m', [ply, arrows, squares], `m|${ply}`);
      for (const t of [...toks(arrows), ...toks(squares)]) units.push(`m|${ply}|${t}`);
      continue;
    }
    const u = A.m[i];
    const have = (s, t) => toks(s).some((x) => x.slice(1) === t.slice(1)); // a square or arrow already drawn there, in any colour
    const ar = toks(arrows).filter((t) => !have(u[1], t));
    const sq = toks(squares).filter((t) => !have(u[2], t));
    if (!ar.length && !sq.length) continue;
    A.m = A.m.map((x, j) => (j === i ? [x[0], [...toks(x[1]), ...ar].join(' '), [...toks(x[2]), ...sq].join(' '), ...x.slice(3)] : x));
    added += ar.length + sq.length;
    for (const t of [...ar, ...sq]) units.push(`m|${ply}|${t}`);
  }
  for (const row of D.b) {
    if (rows(A, 'b').some((x) => Array.isArray(x) && same(x[0], row[0]))) continue; // the coach's badge stands
    put('b', row, `b|${JSON.stringify(row)}`);
  }
  const letterAt = (f, ply, letter) => rows(A, f).some((x) => Array.isArray(x) && x[0] === ply && x[1] === letter);
  for (const row of D.k) if (!letterAt('k', row[0], row[1])) put('k', row, `k|${JSON.stringify(row)}`);
  for (const [ply, letter, sqs] of D.q) {
    for (const s of toks(sqs)) {
      if (!rows(A, 'q').some((x) => Array.isArray(x) && x[0] === ply && x[1] === letter && x[2] === s)) put('q', [ply, letter, s], `q|${ply}|${letter}|${s}`);
    }
  }
  for (const row of D.o) if (!letterAt('o', row[0], row[1]) && !letterAt('k', row[0], row[1])) put('o', row, `o|${JSON.stringify(row)}`);
  for (const row of D.t) {
    const ps = plyList(row);
    if (rows(A, 't').some((x) => Array.isArray(x) && plyList(x).some((p) => ps.includes(p)))) continue;
    put('t', row, `t|${JSON.stringify(row)}`);
  }
  for (const row of D.h) {
    if (rows(A, 'h').some((x) => Array.isArray(x) && same(x[0], row[0]))) continue;
    put('h', row, `h|${JSON.stringify(row)}`);
  }
  return { an: close(A), added, lost, units };
}

// The review below what the tab holds: { lr, added } (not added: it's there
// already, or there's no room for it — 10,000 characters in all).
export function addReview(lr, rv) {
  const cur = typeof lr === 'string' ? lr : '';
  const text = String(rv ?? '').trim();
  if (!text || cur.includes(text)) return { lr: cur, added: false, full: false };
  const next = cur.trim() ? `${cur.replace(/\s+$/, '')}${LR_SEP}${text}` : text;
  if (next.length > RECORD_MAX) return { lr: cur, added: false, full: true };
  return { lr: next, added: true, full: false };
}

// Packet P added onto a game's records ({ note, an, lr, … }): { records,
// marks: 'added' | 'there' | 'long', review: 'added' | 'there' | 'full', lost }.
// The marks aren't added at all when the record would then leave the coach
// fewer than 2,000 of its 10,000 characters (Chess Arcade's rule).
export function addDelivery(records, P) {
  const rec = { ...(records ?? {}) };
  const m = addMarks(rec.an, P);
  let marks = m.added ? 'added' : 'there';
  if (m.added && m.an.length > RECORD_MAX - ROOM) marks = 'long';
  else if (m.added) rec.an = m.an;
  const r = addReview(rec.lr, P.rv);
  if (r.added) rec.lr = r.lr;
  const units = [...(marks === 'added' ? m.units : []), ...(r.added ? ['r|'] : [])];
  return { records: rec, marks, review: r.added ? 'added' : r.full ? 'full' : 'there', lost: m.lost, prints: units.map(printOf) };
}

// A unit's fingerprint, as kept (settings.duetGames[id].d): 5 hex characters.
export const printOf = (unit) => fnvHex(unit).slice(0, 5);

// ---------- Undo ----------

// Packet P's marks off a record's text: whatever is still exactly as it was
// added. A comment of the coach's loses Larry-Duet's words after it.
// `prints`: the fingerprints of what went in (addDelivery); none given: all of P's.
export function removeMarks(an, P, prints = null) {
  const A = open(an);
  const D = P.mk;
  const went = (unit) => !prints || prints.has(printOf(unit));
  const drop = (f, row, unit) => { if (went(unit)) A[f] = rows(A, f).filter((x) => !same(x, row)); };
  for (const L of D.l) drop('l', L, `l|${key(L)}`);
  for (const [r, text] of D.c) {
    A.c = rows(A, 'c').flatMap((x) => {
      if (!Array.isArray(x) || !same(x[0], r) || typeof x[1] !== 'string') return [x];
      if (x[1] === text && went(`c|${key(r)}|${text}`)) return [];
      if (x[1].endsWith(`\n${text}`) && went(`ca|${key(r)}|${text}`)) return [[x[0], x[1].slice(0, -(text.length + 1)), ...x.slice(2)]];
      return [x];
    });
  }
  for (const [ply, arrows, squares] of D.m) {
    const mine = new Set([...toks(arrows), ...toks(squares)].filter((t) => went(`m|${ply}|${t}`)));
    A.m = rows(A, 'm').flatMap((x) => {
      if (!Array.isArray(x) || !same(x[0], ply)) return [x];
      const ar = toks(x[1]).filter((t) => !mine.has(t));
      const sq = toks(x[2]).filter((t) => !mine.has(t));
      return ar.length || sq.length ? [[x[0], ar.join(' '), sq.join(' '), ...x.slice(3)]] : [];
    });
  }
  for (const row of D.b) drop('b', row, `b|${JSON.stringify(row)}`);
  for (const row of D.k) drop('k', row, `k|${JSON.stringify(row)}`);
  for (const [ply, letter, sqs] of D.q) for (const s of toks(sqs)) drop('q', [ply, letter, s], `q|${ply}|${letter}|${s}`);
  for (const row of D.o) drop('o', row, `o|${JSON.stringify(row)}`);
  for (const row of D.t) drop('t', row, `t|${JSON.stringify(row)}`);
  for (const row of D.h) drop('h', row, `h|${JSON.stringify(row)}`);
  return close(A);
}

// The review off the tab, when it still ends with it exactly.
export function removeReview(lr, rv) {
  const cur = typeof lr === 'string' ? lr : '';
  const text = String(rv ?? '').trim();
  if (!text) return cur;
  if (cur === text) return '';
  if (cur.endsWith(`${LR_SEP}${text}`)) return cur.slice(0, -(LR_SEP.length + text.length));
  return cur;
}

export function undoDelivery(records, P, prints = null) {
  const rec = { ...(records ?? {}) };
  const set = prints ? new Set(prints) : null;
  rec.an = removeMarks(rec.an, P, set);
  if (!set || set.has(printOf('r|'))) rec.lr = removeReview(rec.lr, P.rv);
  if (!rec.lr) delete rec.lr;
  return rec;
}

// How many of Larry-Duet's marks a delivery holds (for the card: "24 marks").
export const markCount = (P) => ['l', 'c', 'b', 'k', 'o', 't', 'h'].reduce((n, f) => n + (P?.mk?.[f]?.length ?? 0), 0)
  + (P?.mk?.m ?? []).reduce((n, x) => n + toks(x[1]).length + toks(x[2]).length, 0);
