// Drills: the Board Editor's move trainer (its Trainer mode, and the eye that
// plays a drill back — Lichess's "Preview").
//
// A drill is a saved position that carries a recorded line. The position's
// own `fen` is where the line starts, and its arrows and squares are what's
// drawn there — so a drill lives in the same folders, links, syncs and goes
// to a student in the same lessons as any saved position, and a build from
// before drills simply opens its start. What the line adds:
//
//   drill: {
//     side:  'white' | 'black'   the side the student plays
//     moves: ['e4', 'e5', …]     the line, in SAN, from `fen`
//     notes: { [ply]: { c, h, a, s } }
//   }
//
// A note belongs to a position of the line: ply 0 is the start, ply 1 the
// position after the first move, and so on. `c` is what's said when the
// board gets there (at the start: the first thing the student reads); `h` a
// hint, asked for, to find the move that's played from there (only the
// student's own moves have one); `a` and `s` the arrows and squares drawn
// on it ([from, to, colour] and { square: colour }, as everywhere else).
// Ply 0's arrows and squares are the position's own (`arrows`, `squares`).
//
// Playing one back: the student plays their side's moves; the other side's
// are played for them. The right move goes on, anything else is put back.
// Each drill's last result is kept on the device (doneOf, markDone): a tick
// in the list, nothing more.
import { Chess } from 'chess.js';

export const DRILL_MAX_PLIES = 300;
export const COMMENT_MAX = 1200;
export const HINT_MAX = 400;
const MARKS_MAX = 64;

const SQUARE_RE = /^[a-h][1-8]$/;
const SAN_RE = /^(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)[+#]?$/;
const isColour = (c) => typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c);
const text = (v, max) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');

export const sideOf = (v) => (v === 'black' ? 'black' : 'white');

// Arrows and squares, as a lesson or a sync may carry them: only what can be drawn.
export function cleanArrows(list) {
  return (Array.isArray(list) ? list : [])
    .filter((a) => Array.isArray(a) && SQUARE_RE.test(a[0]) && SQUARE_RE.test(a[1]) && a[0] !== a[1] && isColour(a[2]))
    .slice(0, MARKS_MAX)
    .map(([from, to, colour]) => [from, to, colour]);
}
export function cleanSquares(obj) {
  return Object.fromEntries(Object.entries(obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {})
    .filter(([sq, colour]) => SQUARE_RE.test(sq) && isColour(colour))
    .slice(0, MARKS_MAX));
}

// One note, cleaned: null when there's nothing in it.
export function cleanNote(n) {
  if (!n || typeof n !== 'object' || Array.isArray(n)) return null;
  const out = {};
  const c = text(n.c, COMMENT_MAX);
  const h = text(n.h, HINT_MAX);
  const a = cleanArrows(n.a);
  const s = cleanSquares(n.s);
  if (c) out.c = c;
  if (h) out.h = h;
  if (a.length) out.a = a;
  if (Object.keys(s).length) out.s = s;
  return Object.keys(out).length ? out : null;
}

// A drill as it may be kept or sent: null when it isn't one (no moves). A
// note beyond the line's end is dropped; so is ply 0's drawing, which is the
// position's own.
export function cleanDrill(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  // A move that isn't one ends the line there: nothing after it can be trusted.
  const given = Array.isArray(d.moves) ? d.moves.slice(0, DRILL_MAX_PLIES) : [];
  const bad = given.findIndex((m) => typeof m !== 'string' || !SAN_RE.test(m));
  const moves = bad < 0 ? given : given.slice(0, bad);
  if (!moves.length) return null;
  const notes = {};
  const raw = d.notes && typeof d.notes === 'object' && !Array.isArray(d.notes) ? d.notes : {};
  for (const [k, v] of Object.entries(raw)) {
    if (!/^\d{1,3}$/.test(k)) continue;
    const ply = Number(k);
    if (ply > moves.length) continue;
    const n = cleanNote(ply === 0 ? { c: v?.c, h: v?.h } : v);
    if (n) notes[ply] = n;
  }
  return { side: sideOf(d.side), moves, notes };
}

export const isDrill = (p) => Array.isArray(p?.drill?.moves) && p.drill.moves.length > 0;

// ---------- The line ----------

// Every position of a line, as full FENs (fens[0] the start), the moves as
// played ({ from, to, san }) — as far as they can be played: a move that
// can't be (an edited start, say) ends the line there. Never throws.
export function lineOf(startFen, moves) {
  let game;
  try { game = new Chess(startFen); } catch { return { fens: [], played: [] }; }
  const fens = [game.fen()];
  const played = [];
  for (const san of Array.isArray(moves) ? moves : []) {
    let mv = null;
    try { mv = game.move(san); } catch { mv = null; }
    if (!mv) break;
    played.push({ from: mv.from, to: mv.to, san: mv.san, color: mv.color === 'w' ? 'white' : 'black' });
    fens.push(game.fen());
  }
  return { fens, played };
}

// Whose move it is in a FEN.
export const turnOf = (fen) => (String(fen ?? '').split(/\s+/)[1] === 'b' ? 'black' : 'white');

// Whether the move played from `ply` is the student's.
export const studentMoves = (side, fens, ply) => ply < fens.length - 1 && turnOf(fens[ply]) === sideOf(side);

// ---------- Recording ----------

// The notes kept up to `ply` (the line was cut there).
export function notesUpTo(notes, ply) {
  const out = {};
  for (const [k, v] of Object.entries(notes ?? {})) if (Number(k) <= ply) out[k] = v;
  return out;
}

// A move played on the position at `ply` while recording:
//   same     it's the line's own next move: the line stays, the board goes on
//   append   at the line's end: added
//   replace  another move than the line's: the line from here is this move,
//            and what came after it (moves and their notes) is gone
// { moves, notes, how, dropped (moves taken off) }.
export function recordMove({ moves = [], notes = {} } = {}, ply, san) {
  const at = Math.max(0, Math.min(ply, moves.length));
  if (moves[at] === san) return { moves, notes, how: 'same', dropped: 0 };
  if (at === moves.length) return { moves: [...moves, san], notes, how: 'append', dropped: 0 };
  return {
    moves: [...moves.slice(0, at), san],
    notes: notesUpTo(notes, at),
    how: 'replace',
    dropped: moves.length - at,
  };
}

// The line with its last move taken back (and that position's note).
export function takeBack({ moves = [], notes = {} } = {}) {
  if (!moves.length) return { moves, notes };
  return { moves: moves.slice(0, -1), notes: notesUpTo(notes, moves.length - 1) };
}

// One position's note changed: `patch` holds the fields given (c, h, a, s);
// an emptied field goes, and an emptied note. Text is kept as typed (a space
// at the end of what's being written stays): it's cleaned when it's kept
// (cleanDrill).
const emptyField = (k, v) => v == null
  || (typeof v === 'string' && !v.trim())
  || (Array.isArray(v) && !v.length)
  || (k === 's' && typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);
export function withNote(notes, ply, patch) {
  const next = { ...(notes ?? {}) };
  const merged = { ...(next[ply] ?? {}), ...patch };
  for (const k of Object.keys(merged)) if (emptyField(k, merged[k])) delete merged[k];
  if (Object.keys(merged).length) next[ply] = merged; else delete next[ply];
  return next;
}

export const noteAt = (notes, ply) => notes?.[ply] ?? null;
export const marksAt = (notes, ply) => ({ arrows: notes?.[ply]?.a ?? [], squares: notes?.[ply]?.s ?? {} });

// Two drills say the same (for "Update").
export function sameDrill(a, b) {
  const x = cleanDrill(a);
  const y = cleanDrill(b);
  return JSON.stringify(x) === JSON.stringify(y);
}

// ---------- Playing it back ----------

// A move tried on the position `fen` where `expected` (SAN) is the line's:
//   { ok: true, san }        the right move
//   { ok: false, san }       a legal move, the wrong one
//   null                     not a legal move at all (the piece just goes back)
export function judgeMove(fen, expected, from, to, promotion) {
  let game;
  try { game = new Chess(fen); } catch { return null; }
  let mv = null;
  try { mv = game.move({ from, to, promotion: promotion ?? 'q' }); } catch { mv = null; }
  if (!mv) return null;
  return { ok: mv.san === expected, san: mv.san };
}

// Whether a pawn's move to `to` asks which piece it becomes.
export function needsPromotion(fen, from, to) {
  try {
    return new Chess(fen).moves({ square: from, verbose: true }).some((m) => m.to === to && m.promotion);
  } catch { return false; }
}

// Where the play-back stands: the ply to wait at for the student, playing the
// other side's moves on from `ply` (the position after the last one played).
// { ply, auto: [plies played for them], done }.
export function advance(side, fens, ply) {
  const auto = [];
  let at = ply;
  while (at < fens.length - 1 && !studentMoves(side, fens, at)) { auto.push(at); at += 1; }
  return { ply: at, auto, done: at >= fens.length - 1 };
}

// How many of the line's moves are the student's.
export function studentMoveCount(side, fens) {
  let n = 0;
  for (let p = 0; p < fens.length - 1; p += 1) if (studentMoves(side, fens, p)) n += 1;
  return n;
}

// ---------- A folder of drills ----------

const folderName = (p) => (typeof p?.folder === 'string' ? p.folder.trim() : '');
const ownerName = (p) => (typeof p?.ownerId === 'string' && p.ownerId ? p.ownerId : null);

// The drills of `pos`'s folder (the same owner's, in the list's order): what
// "Next drill" goes through.
export function folderDrills(list, pos) {
  if (!pos) return [];
  return (list ?? []).filter((p) => isDrill(p) && ownerName(p) === ownerName(pos) && folderName(p) === folderName(pos));
}

export function nextDrill(list, pos) {
  const all = folderDrills(list, pos);
  const i = all.findIndex((p) => p.id === pos?.id);
  return i >= 0 && i + 1 < all.length ? all[i + 1] : null;
}

// ---------- Done, on this device ----------

const DONE_KEY = 'rl.drills.done';
const DONE_MAX = 2000;

function readAll(store) {
  try {
    const raw = JSON.parse(store?.getItem(DONE_KEY) ?? 'null');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}

const defaultStore = () => (typeof localStorage !== 'undefined' ? localStorage : null);

// Every drill's last finish here: { id: { at, mistakes } }.
export const allDone = (store = defaultStore()) => readAll(store);

// { at, mistakes } of a drill's last finish here, or null.
export function doneOf(id, store = defaultStore()) {
  const d = readAll(store)[id];
  return d && Number.isFinite(d.at) ? { at: d.at, mistakes: Number(d.mistakes) || 0 } : null;
}

export function markDone(id, mistakes, store = defaultStore(), now = Date.now()) {
  if (!id || !store) return;
  const all = readAll(store);
  delete all[id];
  all[id] = { at: now, mistakes: Math.max(0, Number(mistakes) || 0) };
  const ids = Object.keys(all);
  for (let i = 0; i < ids.length - DONE_MAX; i += 1) delete all[ids[i]]; // the oldest first
  try { store.setItem(DONE_KEY, JSON.stringify(all)); } catch { /* storage full: no tick */ }
}

// The ticks taken off — `ids` (a folder's studies), or every one: a new
// class starts with none.
export function clearDone(ids = null, store = defaultStore()) {
  if (!store) return;
  const all = readAll(store);
  if (ids) for (const id of ids) delete all[id];
  const next = ids ? all : {};
  try { store.setItem(DONE_KEY, JSON.stringify(next)); } catch { /* nothing kept: nothing to clear */ }
}

// ---------- Shuffle ----------

// The studies in a random order (Fisher–Yates; `random` for the tests): a
// test of the whole folder, where the order gives nothing away. Two or more
// never come back in the order given, unless that's all there is to choose.
export function shuffled(list, random = Math.random) {
  const out = [...(list ?? [])];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  if (out.length > 1 && out.every((x, i) => x === list[i])) out.push(out.shift());
  return out;
}
