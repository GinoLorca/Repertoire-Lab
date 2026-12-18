// A game's CLAMP letters on its card (components/GameClamp) — Chess Arcade's
// row of five letters under a game (ghClampLine) and its ?? badge (blOf),
// read from the game's analysis record:
//
//   · letters: for C, L, A, M and P, the game's own moves marked with it (the
//     record's k rows: [ply, letter, note?]), each with its note and squares
//     (q rows: [ply, letter, square]) — filled on the card once there's one;
//   · blunders: the player's moves that show as ?? — a blunder badge set by
//     hand, else the engine review's blunder where no badge was set and none
//     taken off ("No badge", the record's n).
//
// Larry-Duet's analysis (its delivered packet, lib/duet) counts beside the
// record's on the coach's own devices only, as the CLAMP tab counts it
// (lib/duet/apply withLayer): where the record already has a letter on a move,
// or a badge, the record's stands. Its rows say so (by 'duet'), so the card
// can send them to the analysis board, the one place Larry-Duet's marks show.
// Pure — tests/clampCard.test.mjs.
import { parseAn, parseEngineReview } from './reviewOnBoard';
import { playedMoves, recordsFor, reviewIn, sideFor } from './gameReviewBridge';

// Chess Arcade's letters and colours (CLAMP_K): a white letter reads on each.
export const CLAMP_K = [
  { ch: 'C', name: 'Checks', color: '#d73b33' },
  { ch: 'L', name: 'Loose pieces & loose squares', color: '#be570d' },
  { ch: 'A', name: 'Alignments', color: '#2675cd' },
  { ch: 'M', name: 'Mobility restrictions', color: '#845cdc' },
  { ch: 'P', name: 'Passed pawns', color: '#1b864a' },
];
// Its ?? beside them (BL_K): 'x' is the blunder badge's code.
export const BL_K = { ch: 'x', name: 'Blunders', color: '#d4504a' };

const LETTERS = new Set(CLAMP_K.map((K) => K.ch));
const SQUARE = /^[a-h][1-8]$/;
const rows = (A, f) => (Array.isArray(A?.[f]) ? A[f] : []);
const toks = (s) => String(s ?? '').split(' ').filter(Boolean);

// How a move is written in a list: "12. Nbd2", "12... c5".
export function moveLabel(ply, san) {
  const n = Math.ceil(ply / 2);
  return `${n}${ply % 2 === 1 ? '.' : '...'} ${san ?? ''}`.trim();
}

// [ply, letter, note?] rows that are a letter on one of the game's own moves.
function letterRows(A, n) {
  return rows(A, 'k').filter((x) => (
    Array.isArray(x) && Number.isInteger(x[0]) && x[0] >= 1 && x[0] <= n && LETTERS.has(x[1])));
}

// { [ply|letter]: ['e4', …] } from q rows (Larry-Duet's hold its squares as one 'e4 d5' text).
function squaresOf(A) {
  const out = new Map();
  for (const x of rows(A, 'q')) {
    if (!Array.isArray(x) || !Number.isInteger(x[0]) || !LETTERS.has(x[1])) continue;
    const key = `${x[0]}|${x[1]}`;
    const have = out.get(key) ?? [];
    for (const s of toks(x[2])) if (SQUARE.test(s) && !have.includes(s)) have.push(s);
    out.set(key, have);
  }
  return out;
}

// The hand-set badge on each of the game's own moves: { ply: code }.
function badgesOf(A, n) {
  const out = new Map();
  for (const x of rows(A, 'b')) {
    if (Array.isArray(x) && Number.isInteger(x[0]) && x[0] >= 1 && x[0] <= n
      && typeof x[1] === 'string' && x[1].length === 1 && !out.has(x[0])) out.set(x[0], x[1]);
  }
  return out;
}

// game, player: the card's; layer: Larry-Duet's packet for this game on the
// coach's device (DuetProvider layerOf), null anywhere else.
// → { letters: { C: [{ ply, san, note, squares, by }] … }, blunders: [{ ply, san, by }], me }
//   by: 'record' (the game's analysis record), 'duet' (Larry-Duet's), 'review' (the engine's).
export function cardClamp(game, player, layer = null) {
  const moves = playedMoves(game);
  const n = moves.length;
  const rec = recordsFor(game, player);
  const A = parseAn(rec?.an) ?? {};
  const D = layer?.mk ?? null;
  const me = sideFor(game, player);

  const letters = Object.fromEntries(CLAMP_K.map((K) => [K.ch, []]));
  const seen = new Set();
  const own = squaresOf(A);
  const theirs = squaresOf(D);
  const add = (x, by, sq) => {
    const key = `${x[0]}|${x[1]}`;
    if (seen.has(key)) return;
    seen.add(key);
    letters[x[1]].push({
      ply: x[0],
      san: moves[x[0] - 1],
      note: typeof x[2] === 'string' ? x[2].trim() : '',
      squares: sq.get(key) ?? [],
      by,
    });
  };
  for (const x of letterRows(A, n)) add(x, 'record', own);
  if (D) for (const x of letterRows(D, n)) add(x, 'duet', theirs);
  for (const K of CLAMP_K) letters[K.ch].sort((a, b) => a.ply - b.ply);

  // The ??: a badge by hand decides its move (the record's, else Larry-Duet's);
  // without one, the engine review's — unless the move's badge was taken off.
  const hand = badgesOf(A, n);
  const duetHand = D ? badgesOf(D, n) : new Map();
  const off = new Set(rows(A, 'n').filter((p) => Number.isInteger(p)));
  const engine = parseEngineReview(reviewIn(rec, moves), moves)?.badges ?? [];
  const blunders = [];
  for (let p = 1; p <= n; p += 1) {
    if ((p % 2 === 1) !== (me === 'white')) continue;
    let by = null;
    if (hand.has(p)) by = hand.get(p) === 'x' ? 'record' : null;
    else if (duetHand.has(p)) by = duetHand.get(p) === 'x' ? 'duet' : null;
    else if (!off.has(p) && engine[p - 1] === 'blunder') by = 'review';
    if (by) blunders.push({ ply: p, san: moves[p - 1], by });
  }
  return { letters, blunders, me };
}

// "Checks: 2 moves marked" / "Checks: not marked" — a letter's title.
export function letterTitle(K, list) {
  const n = list?.length ?? 0;
  return `${K.name}: ${n ? `${n} move${n === 1 ? '' : 's'} marked` : 'not marked'}`;
}
