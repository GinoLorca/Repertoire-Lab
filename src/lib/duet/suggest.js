// Larry-Duet's analysis as suggestions. What the Mac delivers is shown to the
// coach alone, each mark with an Accept; one accepted, or all of them at once,
// goes into the game's review exactly as if the coach had written it, and from
// there wherever that review goes: a linked student's own copy of the game,
// their Game Review and analysis board. What isn't accepted goes nowhere.
// Nothing in it says whose it was: the delivery is handed here without the name
// (lib/duet/noName unsigned), so what the coach reads is what accepting writes.
//
// Accepting is add-only (lib/duet/apply mergeMarks): nothing of the coach's is
// changed or taken off. What was accepted is remembered by its print in the
// coach's settings (settings.duetGames[id].d; y: every mark of it), so one the
// coach has since reworded or deleted isn't suggested again. One dismissed is
// remembered the same way (n): out of sight on the coach's devices, passed over
// by Accept all, and never written anywhere else, until it's brought back.
// Pure — tests/duetSuggest.test.mjs.

import { Chess } from 'chess.js';
import {
  BADGE_OF_CODE, CLAMP, PEN_HEX, TACTIC_NAMES, TACTIC_COLOR, tacticWords,
} from '../reviewOnBoard';
import { fits } from '../reviewEdit';
import { fnvHex } from './protocol';
import { printsOf, dismissedOf } from './sending';
import { mergeMarks, openRecord, withLayer } from './apply';
import { asDelivered } from './noName';

const FIELDS = ['l', 'c', 'm', 'b', 'k', 'q', 'o', 't', 'h'];
const KINDS = ['badge', 'letter', 'tactic', 'comment', 'marks', 'line']; // on one move, in this order
const none = () => ({ l: [], c: [], m: [], b: [], k: [], q: [], o: [], t: [], h: [] });
const toks = (s) => String(s ?? '').split(' ').filter(Boolean);
const plyList = (x) => (Array.isArray(x[0]) ? x[0] : [x[0]]);
const within = (r, L) => Array.isArray(r) && r.length <= L.length && r.every((v, i) => L[i] === v);

export const printOf = (text) => fnvHex(text).slice(0, 5);
export const REVIEW = printOf('r|'); // the written review's print

// ---------- The suggestions in a delivery ----------

// One a mark: a move's comment, its badge, its arrows and squares together, a
// CLAMP letter with its squares, a tactic, a side line with its comments and
// colour. [{ id, kind, at, plies, mk }] in the game's order — at: the move it's
// on (a side line's: the position it starts from); mk: its part of the packet.
const itemsMemo = new WeakMap();
export function itemsOf(P) {
  if (!P?.mk) return [];
  const kept = itemsMemo.get(P);
  if (kept) return kept;
  const D = P.mk;
  const out = [];
  const add = (kind, at, part, plies = [at]) => out.push({ kind, at, plies, mk: { ...none(), ...part } });
  for (const x of D.c) if (!Array.isArray(x[0])) add('comment', x[0], { c: [x] });
  for (const x of D.m) add('marks', x[0], { m: [x] });
  for (const x of D.b) add('badge', x[0], { b: [x] });
  for (const x of D.k) add('letter', x[0], { k: [x], q: D.q.filter((y) => y[0] === x[0] && y[1] === x[1]) });
  for (const x of D.o) add('letter', x[0], { o: [x] });
  for (const x of D.t) add('tactic', plyList(x)[0], { t: [x] }, plyList(x));
  for (const L of D.l) add('line', L[0], { l: [L], c: D.c.filter((x) => within(x[0], L)), h: D.h.filter((x) => within(x[0], L)) });
  out.sort((a, b) => a.at - b.at || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  // its print: what it is and what it says, as it was delivered; two alike by chance told apart
  const used = new Set([REVIEW]);
  for (const x of out) {
    let text = `${x.kind}|${JSON.stringify(FIELDS.map((f) => x.mk[f].map(asDelivered)))}`;
    while (used.has(printOf(text))) text += '+';
    x.id = printOf(text);
    used.add(x.id);
  }
  itemsMemo.set(P, out);
  return out;
}

// Those not accepted before, and with something the review doesn't have (the
// coach's own badge, letter or arrow in its place: nothing to suggest).
function unsettled(P, an, mark) {
  if (!P?.mk || mark?.y) return [];
  const done = new Set(printsOf(mark));
  const A = openRecord(an);
  return itemsOf(P).filter((x) => !done.has(x.id) && mergeMarks(A, x.mk).n > 0);
}

// The ones still to accept, for a game whose review's analysis is `an`; and
// the ones dismissed, which Bring back would show again.
export function openItems(P, an, mark) {
  const no = new Set(dismissedOf(mark));
  return unsettled(P, an, mark).filter((x) => !no.has(x.id));
}
export function dismissedItems(P, an, mark) {
  const no = new Set(dismissedOf(mark));
  return no.size ? unsettled(P, an, mark).filter((x) => no.has(x.id)) : [];
}

// Whether the written review is still to accept.
export function reviewOpen(P, records, mark) {
  const text = String(P?.rv ?? '').trim();
  return Boolean(text) && !printsOf(mark).includes(REVIEW) && !String(records?.lr ?? '').includes(text);
}

// The packet with only these of its marks: what's shown beside the game once
// some are the coach's own. All of them: the packet itself.
export function packetOf(P, items) {
  if (!P?.mk || items.length === itemsOf(P).length) return P;
  const mk = none();
  for (const f of FIELDS) {
    const seen = new Set();
    for (const x of items) {
      for (const row of x.mk[f]) {
        const k = JSON.stringify(row);
        if (!seen.has(k)) { seen.add(k); mk[f].push(row); }
      }
    }
  }
  return { ...P, mk };
}

// ---------- Accepting ----------

const SEP = '\n\n---\n\n'; // between what the review's Written Review tab holds and Larry-Duet's

// Suggestions into a game's review records ({ note, an, lr, … } or null).
// `which`: their ids, 'all' of the marks, or 'review' (the written review).
// { records, mark, took, left } — mark: what to remember ({ d, y }, null to
// clear); left: how many didn't fit (a review holds 10,000 characters). Null
// when there was nothing to accept.
export function accept(records, P, mark, which) {
  const was = printsOf(mark);
  if (which === 'review') {
    if (!reviewOpen(P, records, mark)) return null;
    const cur = String(records?.lr ?? '').replace(/\s+$/, '');
    const lr = cur ? `${cur}${SEP}${P.rv.trim()}` : P.rv.trim();
    if (!fits(lr)) return { records, mark: null, took: 0, left: 1 };
    return { records: { note: '', an: '', ...(records ?? {}), lr }, mark: { d: [...was, REVIEW].join('') }, took: 1, left: 0 };
  }
  const open = openItems(P, records?.an, mark);
  const take = which === 'all' ? open : open.filter((x) => (which ?? []).includes(x.id));
  if (!take.length) return null;
  let an = records?.an ?? '';
  let left = 0;
  const went = [];
  for (const x of take) {
    const next = withLayer(an, { mk: x.mk });
    if (!fits(next)) { left += 1; continue; }
    an = next;
    went.push(x.id);
  }
  if (!went.length) return { records, mark: null, took: 0, left };
  // (with some dismissed, each accepted one is remembered by name: those can still be brought back)
  const every = went.length === open.length && !dismissedOf(mark).length;
  const d = every ? was.filter((x) => x === REVIEW) : [...was, ...went];
  return {
    records: { note: '', ...(records ?? {}), an },
    mark: { d: d.join('') || null, y: every ? 1 : null },
    took: went.length,
    left,
  };
}

// ---------- Dismissing ----------

// Suggestions the coach doesn't want: what to remember ({ n }), and how many
// of `ids` it was. Null when none of them was open. Nothing of the game's
// changes. { n: null } brings them all back.
export function dismiss(records, P, mark, ids) {
  const take = openItems(P, records?.an, mark).filter((x) => (ids ?? []).includes(x.id));
  if (!take.length) return null;
  return { mark: { n: [...dismissedOf(mark), ...take.map((x) => x.id)].join('') }, took: take.length };
}

// ---------- In words ----------

const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

// What a delivery holds, for the game's card: "14 comments · 9 arrows · 2
// tactics" — without what was dismissed of it (`mark`).
export function contentsOf(whole, mark = null) {
  if (!whole?.mk) return '';
  const no = new Set(dismissedOf(mark));
  const P = no.size ? packetOf(whole, itemsOf(whole).filter((x) => !no.has(x.id))) : whole;
  const D = P.mk;
  const n = (i) => D.m.reduce((s, x) => s + toks(x[i]).length, 0);
  return [
    [D.c.length, 'comment'], [n(1), 'arrow'], [n(2), 'square'], [D.b.length, 'badge'],
    [D.k.length + D.o.length, 'CLAMP letter'], [D.t.length, 'tactic'], [D.l.length, 'side line'],
  ].filter(([k]) => k > 0).map(([k, w]) => many(k, w)).join(' · ');
}

// What accepting or dismissing just did, for the screen that did it.
export function acceptedWords(last, student = '') {
  if (!last) return '';
  if (last.which === 'dismiss') return `${many(last.took, 'suggestion')} dismissed.`;
  const sees = student ? `, which ${student} sees` : '';
  const got = !last.took ? '' : last.which === 'review' ? `Its written review is in your review now${sees}.`
    : `${many(last.took, 'suggestion')} added to your review${sees}.`;
  const not = last.left ? `${last.left === 1 ? 'One' : last.left} didn’t fit: a game’s review holds 10,000 characters.` : '';
  return [got, not].filter(Boolean).join(' ');
}

// A side line's moves, from the game's position after `ply` moves, with their
// numbers ("4.d4 exd4"); '' when they don't play.
export function lineSan(game, ply, uci) {
  try {
    const c = new Chess(game?.startFen || undefined);
    for (const san of (game?.moves ?? []).slice(0, ply)) c.move(san);
    const out = [];
    uci.forEach((u, i) => {
      const white = c.turn() === 'w';
      const n = c.moveNumber();
      const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || undefined });
      out.push(white ? `${n}.${m.san}` : i === 0 ? `${n}…${m.san}` : m.san);
    });
    return out.join(' ');
  } catch {
    return '';
  }
}

// A suggestion as it's shown: { id, kind, at, plies, badge?, letter?, tactic?,
// color?, theirs?, title, text, arrows: [[from, to, colour]], squares:
// [[square, colour]], line? }. `side`: whose game it is ('white' | 'black').
export function describe(x, game, side) {
  const out = {
    id: x.id, kind: x.kind, at: x.at, plies: x.plies, title: '', text: '', arrows: [], squares: [],
  };
  if (x.kind === 'comment') out.text = x.mk.c[0][1];
  if (x.kind === 'badge') out.badge = BADGE_OF_CODE[x.mk.b[0][1]];
  if (x.kind === 'marks') {
    const [, arrows, squares] = x.mk.m[0];
    out.arrows = toks(arrows).map((t) => [t.slice(1, 3), t.slice(3, 5), PEN_HEX[t[0]]]);
    out.squares = toks(squares).map((t) => [t.slice(1, 3), PEN_HEX[t[0]]]);
    out.title = [[out.arrows.length, 'arrow'], [out.squares.length, 'square']]
      .filter(([n]) => n > 0).map(([n, w]) => many(n, w)).join(' and ') + ' on the board';
  }
  if (x.kind === 'letter') {
    const theirs = x.mk.o.length > 0;
    const row = theirs ? x.mk.o[0] : x.mk.k[0];
    const how = theirs ? (row[3] === 'p' ? ', punished' : row[3] === 'm' ? ', missed' : '') : '';
    out.letter = row[1];
    out.color = CLAMP[row[1]].color;
    out.theirs = theirs;
    out.title = `${CLAMP[row[1]].name}${theirs ? ` — their slip${how}` : ''}`;
    const sq = theirs ? toks(row[4]) : x.mk.q.flatMap((y) => toks(y[2]));
    out.text = [row[2] || '', sq.length ? `(${[...new Set(sq)].join(', ')})` : ''].filter(Boolean).join(' ');
  }
  if (x.kind === 'tactic') {
    const [, keys, s, how, arrows, squares, note] = x.mk.t[0];
    out.tactic = true;
    out.color = TACTIC_COLOR;
    out.title = toks(keys).map((k) => TACTIC_NAMES[k]).join(', ');
    const mine = side === 'white' || side === 'black' ? s === side[0] : null;
    out.text = [tacticWords({ side: s, out: how }, mine), note].filter(Boolean).join(' ');
    out.arrows = toks(arrows).map((u) => [u.slice(0, 2), u.slice(2, 4), TACTIC_COLOR]);
    out.squares = toks(squares).map((q) => [q, TACTIC_COLOR]);
  }
  if (x.kind === 'line') {
    const L = x.mk.l[0];
    out.line = L.slice(1);
    out.title = lineSan(game, L[0], out.line);
    // its comments, in the line's order
    out.text = [...x.mk.c].sort((a, b) => a[0].length - b[0].length).map((c) => c[1]).join(' ');
  }
  return out;
}
