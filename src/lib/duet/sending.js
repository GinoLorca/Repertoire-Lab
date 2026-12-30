// Larry-Duet for Repertoire Lab: which games go to the Mac, in what order, as
// what request, and where each one stands (docs/2026-12-14-larry-duet-
// contract.md, section 3). Pure: tests/duetSending.test.mjs.
//
// Every over-the-board game in the library — the coach's own and every
// student's card — goes to the Mac once for Larry-Duet's full analysis: as
// soon as it's added, and the library already there in one scan. What was
// sent is kept in the coach's settings (settings.duetGames: { id: { a, s, p }
// — asked at, the moves' hash then, prioritised at —, r (asked again this many
// times since it was turned down) and, once a delivery came: x, t, c, d (the
// packet added, when, its chapter, the prints of its suggestions the coach
// accepted: lib/duet/suggest), y (every one of them accepted), n (the prints
// of those the coach dismissed), u, ut (one
// undone), f, fc, ft (one refused), w (marks waiting for room)), so the
// coach's devices agree and nothing of it reaches a student.

import { Chess } from 'chess.js';
import { arcadeId } from '../gameReviewBridge';
import { isStandardStart } from '../startPos';
import { isoDay, localMoment } from '../gameDate';
import { sideFromNames } from '../pov';
import { fnvHex, requestLine, levelLine, isGameId } from './protocol';
import { answered, lastOf } from './receiving';

export const MIN_PLIES = 4;
export const MAX_PLIES = 600;
export const DESK_ROOM = 30; // requests waiting in the desk at once (contract 3)
export const DESK_CHAPTERS = 58; // …and all its chapters: the check-in, the switch, a request's older copy (Lichess holds 64)
export const PER_LOOK = 10; // sent in one look at most (the games the coach wants next: all there's room for)
export const SETTLE_MS = 2 * 60e3; // a game's moves unchanged this long before it goes (typing a scoresheet in)
export const AGAIN_AFTER = 60 * 60e3; // one that couldn't be done is asked for once more, on its own, this long after
const LOST_AFTER = 2 * 3600e3; // asked for this long, and nowhere to be found

// ---------- A game, as the Mac reads it ----------

// Its moves in UCI and their hash, or why it can't go: { ok, uci, n, s } | { ok: false, why }.
// Kept per moves list (the store never changes one in place): the whole
// library is looked at again whenever anything in it changes.
const MOVES_SEEN = new WeakMap();
export function gameMoves(game) {
  const moves = Array.isArray(game?.moves) ? game.moves : [];
  const start = game?.startFen ?? game?.meta?.fen ?? null;
  const kept = MOVES_SEEN.get(moves);
  if (kept && kept.start === start) return kept.out;
  const out = readMoves(moves, start);
  MOVES_SEEN.set(moves, { start, out });
  return out;
}
function readMoves(moves, start) {
  if (moves.length < MIN_PLIES) return { ok: false, why: 'short' };
  if (moves.length > MAX_PLIES) return { ok: false, why: 'long' };
  if (!isStandardStart(start)) return { ok: false, why: 'start' };
  const c = new Chess();
  const uci = [];
  for (const san of moves) {
    let m = null;
    try { m = c.move(String(san)); } catch { m = null; }
    if (!m) return { ok: false, why: 'illegal' };
    uci.push(m.from + m.to + (m.promotion ?? ''));
  }
  const joined = uci.join(' ');
  return { ok: true, uci, san: moves.map(String), n: uci.length, s: fnvHex(joined) };
}

// The side of the player whose game it is: the card's player. 'w' or 'b'.
export function gameSide(game, player, players = []) {
  const c = game?.meta?.color;
  if (c === 'white') return 'w';
  if (c === 'black') return 'b';
  const names = { white: game?.meta?.white, black: game?.meta?.black };
  if ((player?.kind ?? 'self') === 'self') {
    const s = sideFromNames(names, players);
    if (s) return s === 'black' ? 'b' : 'w';
  } else {
    const mine = new Set([player?.name, player?.profile?.chesscom, player?.profile?.lichess]
      .filter(Boolean).map((n) => String(n).trim().toLowerCase()));
    const is = (n) => !!n && mine.has(String(n).trim().toLowerCase());
    if (is(names.black) && !is(names.white)) return 'b';
  }
  return 'w';
}

// The game's date as a moment (noon that day), 0 when it has none.
export function gameDateMs(game) {
  const t = localMoment(game?.date ?? game?.meta?.date);
  return Number.isFinite(t) ? t : 0;
}

const tag = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"').trim().slice(0, 80);
const pgnResult = (r) => (r === '1-0' || r === '0-1' ? r : r === '½-½' || r === '1/2-1/2' ? '1/2-1/2' : '*');
const elo = (v) => (/^\d{2,4}$/.test(String(v ?? '').trim()) ? String(v).trim() : '');

// The request's chapter: the game itself as PGN, the request line before its
// moves — and what the student already knows after it, where that's given.
export function requestPgn({ game, player, id, req, moves, level = '' }) {
  const m = game?.meta ?? {};
  const me = req.me;
  const cardName = (player?.kind ?? 'self') === 'self' ? '' : player?.name;
  const white = m.white || (me === 'w' && cardName) || '?';
  const black = m.black || (me === 'b' && cardName) || '?';
  const day = isoDay(game?.date ?? m.date);
  const result = pgnResult(m.result);
  const head = [
    ['Event', m.event || 'Repertoire Lab game'],
    ['Site', 'OTB'],
    ['Date', day ? day.replace(/-/g, '.') : '????.??.??'],
    ...(m.round ? [['Round', m.round]] : []),
    ['White', white],
    ['Black', black],
    ...(elo(m.whiteElo) ? [['WhiteElo', elo(m.whiteElo)]] : []),
    ...(elo(m.blackElo) ? [['BlackElo', elo(m.blackElo)]] : []),
    ['Result', result],
    ['ChapterName', `rq-${id}`],
  ].map(([k, v]) => `[${k} "${tag(v)}"]`);
  const body = [];
  moves.san.forEach((san, i) => body.push(i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san));
  const said = [requestLine(req), levelLine(level)].filter(Boolean).join(' ');
  return `${head.join('\n')}\n\n{ ${said} } ${body.join(' ')} ${result}\n`;
}

// ---------- What was sent, as kept in settings ----------

const isInt = (v) => Number.isInteger(v) && v > 0 && v < 1e15;
export function duetGamesOf(settings) {
  const raw = settings?.duetGames;
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, v] of Object.entries(raw)) {
    if (!isGameId(id) || !v || typeof v !== 'object') continue;
    if (!isInt(v.a) || !/^[0-9a-f]{8}$/.test(String(v.s ?? ''))) continue;
    const m = { a: v.a, s: v.s };
    for (const k of ['p', 'r', 'x', 't', 'u', 'ut', 'f', 'ft']) if (isInt(v[k])) m[k] = v[k];
    if (typeof v.c === 'string' && /^\w{8}\/\w{8}$/.test(v.c)) m.c = v.c;
    if (typeof v.d === 'string' && /^(?:[0-9a-f]{5}){0,400}$/.test(v.d)) m.d = v.d;
    if (typeof v.fc === 'string' && /^[a-z]{2,8}$/.test(v.fc)) m.fc = v.fc;
    if (v.w === 'long' || v.w === 'full') m.w = v.w;
    if (v.y === 1) m.y = 1;
    if (typeof v.n === 'string' && /^(?:[0-9a-f]{5}){1,400}$/.test(v.n)) m.n = v.n;
    out[id] = m;
  }
  return out;
}

// What the coach accepted of the delivery that's on (its suggestions' prints), as a list.
export const printsOf = (mark) => (mark?.d ?? '').match(/[0-9a-f]{5}/g) ?? [];
// …and what the coach dismissed of it.
export const dismissedOf = (mark) => (mark?.n ?? '').match(/[0-9a-f]{5}/g) ?? [];

// The library's games that can go, newest first: [{ id, game, player, moves, side, dt }].
export function libraryGames(players) {
  const out = [];
  for (const player of players ?? []) {
    for (const game of player.games ?? []) {
      const moves = gameMoves(game);
      if (!moves.ok) continue;
      out.push({ id: arcadeId(game.id), game, player, moves, side: gameSide(game, player, players), dt: gameDateMs(game) });
    }
  }
  return out.sort((a, b) => b.dt - a.dt || (a.id < b.id ? -1 : 1));
}

// Whether a game was asked for with these very moves.
const askedAsIs = (mark, s) => !!mark && mark.s === s;

// What to send now: games never asked for (or asked with other moves — the
// scoresheet was corrected since), not already in the desk or the Mac's
// line, settled; the newest first, as many as the desk has room for.
// `seen`: id -> [s, first seen at] (the moves' hash as first seen, kept by the caller).
export function toSend({ games, marks, desk, seen, now, room = DESK_ROOM, per = PER_LOOK }) {
  const inDesk = desk?.rq ?? new Map();
  const inLine = new Map((desk?.hb?.q ?? []).map((x) => [x[0], x]));
  const free = Math.max(0, Math.min(per, room - inDesk.size));
  const out = [];
  for (const g of games ?? []) {
    if (out.length >= free) break;
    if (askedAsIs(marks?.[g.id], g.moves.s)) continue;
    if (inDesk.has(g.id) && inDesk.get(g.id).s === g.moves.s) continue;
    // In the Mac's line with no mark here: asked from another of the coach's
    // devices whose settings haven't arrived yet. Never sent twice for that
    // (one that failed there: from its button, as nothing here says whether
    // it was asked for again already).
    if (inLine.has(g.id) && !marks?.[g.id]) continue;
    const first = seen?.get?.(g.id);
    if (!first || first[0] !== g.moves.s || now - first[1] < SETTLE_MS) continue;
    out.push(g);
  }
  return out;
}

// The moves' hash as first seen, per game (for the settle wait): the old
// entries kept while the hash is the same, a changed game seen anew.
export function updateSeen(seen, games, now) {
  const next = new Map();
  for (const g of games ?? []) {
    const was = seen?.get?.(g.id);
    next.set(g.id, was && was[0] === g.moves.s ? was : [g.moves.s, now]);
  }
  return next;
}

// The request for a game: its line's fields.
export function requestFor(g, { at, by, pri = 0 }) {
  return { id: g.id, at, pk: 'deep', me: g.side, n: g.moves.n, s: g.moves.s, dt: g.dt, pri: pri ? 1 : 0, by };
}

// The moment an ask made now counts as made: after every answer it's made in
// spite of, by whatever clock that has (the Mac's, another device's). An ask
// that read as older than the failure it follows would change nothing.
export function askMoment(g, marks, desk, now) {
  const m = marks?.[g.id];
  const q = (desk?.hb?.q ?? []).find((x) => x[0] === g.id);
  const end = q?.[1] === 'failed' || q?.[1] === 'done' ? q[2] : 0;
  return Math.max(now, 1 + Math.max(m?.a ?? 0, lastOf(m), end));
}

// The marks after sending: each sent game asked at `at` with its moves' hash.
export function withAsked(marks, sent, at, { pri = false } = {}) {
  const out = { ...(marks ?? {}) };
  for (const g of sent) {
    const was = out[g.id] ?? {};
    const keep = {};
    for (const k of ['x', 't', 'c', 'd', 'y', 'n', 'u', 'ut', 'f', 'fc', 'ft', 'w']) if (was[k] !== undefined) keep[k] = was[k];
    out[g.id] = { ...keep, a: at, s: g.moves.s, ...(pri ? { p: at } : {}) };
  }
  return out;
}

// Where a game waits for the Mac, and where it stopped without an analysis.
export const WAITING = ['soon', 'changed', 'sent', 'queued'];
export const STOPPED = ['failed', 'refused', 'lost'];

// How many times a game has been asked for again, once this ask goes: one more
// after the Mac couldn't (or the door refused what it sent), as it was while
// it's still waiting (moved up the line), none for a fresh start (its moves
// changed, or an analysis that was hidden asked for anew). null: none.
export function againCount(g, mark, key) {
  if (STOPPED.includes(key)) return (mark?.s === g.moves.s ? mark.r ?? 0 : 0) + 1;
  if (mark?.s === g.moves.s && ['sent', 'queued', 'working'].includes(key)) return mark.r ?? null;
  return null;
}

// Why an ask that was pressed never left, in words for the game's card: the
// Mac knows nothing of it. `e`: 'signin' | 'desk' | 'game', or what Lichess's call threw.
export function askMiss(e) {
  const say = (why, then) => `Not sent: ${why}. ${then}`;
  if (e === 'game') return say('Larry-Duet can’t use this game’s moves as they are', 'Your Mac wasn’t asked.');
  if (e === 'desk') return say('the Larry-Duet studies aren’t on your Lichess account', 'Your Mac wasn’t asked.');
  if (e === 'signin' || e?.status === 401) return say('your Lichess sign-in on this device has expired', 'Sign in again in Settings → Larry-Duet, then ask again.');
  if (e?.status === 429) return say('Lichess asked to slow down', 'Your Mac wasn’t asked. Try again in a couple of minutes.');
  if (e?.status) return say(`Lichess didn’t take it (error ${e.status})`, 'Your Mac wasn’t asked. Try again in a few minutes.');
  return say('Lichess couldn’t be reached', 'Your Mac wasn’t asked. Try again in a moment.');
}

// ---------- Where a game stands ----------

// The checks only the Mac makes; the rest have the door's own words (door.js SAY).
const MAC_CHECKS = {
  links: 'a move in its text is not legal in this game',
  live: 'the game had not ended',
  eval: 'an engine number in its text doesn’t match',
  board: 'something it says about the board isn’t right',
  clock: 'it talks about time on the clock',
  outside: 'it names something outside this game',
  edits: 'Larry’s text was changed more than allowed',
};
// Which check it was, when the Mac says: " (it has too many marks)".
function checkText(q, sayWords) {
  const w = q[3] === 'checks' && q[5] ? MAC_CHECKS[q[5]] ?? sayWords[q[5]] : null;
  return w ? ` (${w}${q[6] ? `: ${q[6]}` : ''})` : '';
}

// Asked for, and nobody has it: gone from the desk, not in the Mac's line —
// the Mac has nothing left to do — and not in the reviews studies either, once
// they were looked through (`searched`: DuetProvider's receive).
function isLost(mark, q, desk) {
  const hb = desk?.hb;
  if (!desk?.searched || hb?.st !== 'idle') return false;
  if (hb.q.some((x) => x[1] === 'asked' || x[1] === 'queued' || x[1] === 'working')) return false;
  const since = doneSince(mark, q) ? q[2] : mark?.a;
  return !!since && hb.at - since > LOST_AFTER;
}
// The Mac says it's done, and that's its answer to the last ask.
const doneSince = (mark, q) => q?.[1] === 'done' && (!mark || q[2] >= mark.a);

// { key, text } — key: 'none' (can't go), 'soon' (not sent yet), 'sent' (in the
// desk), 'queued', 'working', 'failed', 'done' (the Mac finished; on its way),
// 'lost' (nobody has it: isLost), 'changed' (asked with other moves: going
// again), and once an answer came 'added', 'undone' (hidden) or 'refused'.
// A failure has `at` too, when the Mac gave up — what tells a new one from the
// old — and its `code`.
export function statusOf(g, marks, desk, whyWords = {}, sayWords = {}) {
  if (!g) return { key: 'none', text: '' };
  const mark = marks?.[g.id];
  const q = (desk?.hb?.q ?? []).find((x) => x[0] === g.id);
  const rq = desk?.rq?.get?.(g.id);
  if (mark && mark.s !== g.moves.s) return { key: 'changed', text: 'Larry-Duet: the moves changed, sending again' };
  // A delivery's fate, when that's the newest thing that happened (an ask after it starts over).
  if (answered(mark)) {
    const last = lastOf(mark);
    if (last === mark.t) return { key: 'added', text: 'Larry-Duet’s analysis is ready' };
    if (last === mark.ut) return { key: 'undone', text: 'Larry-Duet’s analysis is hidden on this game' };
    return { key: 'refused', text: `Larry-Duet’s analysis wasn’t added: ${sayWords[mark.fc] ?? 'it didn’t pass a check'}` };
  }
  if (q?.[1] === 'working') return { key: 'working', text: 'Larry-Duet: analysing it now' };
  // (failed or done since the last ask — as Chess Arcade reads it: asked again after, it's the new ask that stands)
  if (q?.[1] === 'failed' && (!mark || q[2] >= mark.a)) {
    const why = `${whyWords[q[3]] ?? 'it stopped'}${checkText(q, sayWords)}`;
    return {
      key: 'failed', text: `Larry-Duet ${mark?.r ? 'tried again and ' : ''}couldn’t: ${why}`, at: q[2], code: q[3],
    };
  }
  if (!rq && isLost(mark, q, desk)) {
    return { key: 'lost', text: `Larry-Duet: ${doneSince(mark, q) ? 'your Mac finished it, but its analysis isn’t on Lichess' : 'your Mac doesn’t have this game any more'}` };
  }
  if (doneSince(mark, q)) return { key: 'done', text: 'Larry-Duet: done, on its way' };
  if (q?.[1] === 'queued' || q?.[1] === 'asked') return { key: 'queued', text: 'Larry-Duet: in line on your Mac' };
  if (rq || mark) return { key: 'sent', text: `Larry-Duet: sent to your Mac${mark?.r ? ' again' : ''}` };
  return { key: 'soon', text: 'Larry-Duet: sending soon' };
}

// ---------- What goes to the Mac now ----------

// Those to ask for once more, on their own: the Mac couldn't, or what it sent
// was refused, or it's lost — once only (r), an hour later, so that whatever
// was the matter has had time to pass. Not one whose moves the Mac can't use
// ('game': they're the same moves), nor one made for another account.
export function toAskAgain({ games, marks, desk, now }) {
  return (games ?? []).filter((g) => {
    const m = marks?.[g.id];
    if (!m || m.r || m.s !== g.moves.s || desk?.rq?.has?.(g.id)) return false;
    const st = statusOf(g, marks, desk);
    if (st.key === 'failed') return st.code !== 'game' && now - st.at >= AGAIN_AFTER;
    if (st.key === 'refused') return m.fc !== 'acct' && now - m.ft >= AGAIN_AFTER;
    return st.key === 'lost';
  });
}

// Analyse next: whose games the coach wants done first, as kept in settings
// (settings.duetNext) until all of them have gone: { the card's id: asked at }.
export function wishesOf(settings) {
  const raw = settings?.duetNext;
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [who, at] of Object.entries(raw)) if (isInt(at)) out[who] = at;
  return out;
}
export function withWish(settings, who, at) {
  const now = wishesOf(settings);
  if (!who || (now[who] ?? null) === (at ?? null)) return settings;
  const next = { ...now };
  if (at) next[who] = at; else delete next[who];
  return { ...settings, duetNext: next };
}

// Of these games, the ones Analyse next moves to the front of the Mac's line:
// those that wait, unless that's where they are (p), and those that stopped.
export function upNext(games, marks, desk) {
  return (games ?? []).filter((g) => {
    const { key } = statusOf(g, marks, desk);
    const m = marks?.[g.id];
    return STOPPED.includes(key) || (WAITING.includes(key) && !(m?.p && m.s === g.moves.s));
  });
}
// …and those of them not asked for since the button was pressed.
export const stillToGo = (games, marks, desk, who, at) => (
  upNext((games ?? []).filter((g) => g.player.id === who), marks, desk).filter((g) => !(marks?.[g.id]?.a >= at)));

// Everything to send in this look, in order: the games wanted next (the last
// button pressed first), then those never sent, then those to ask for once
// more — as many as the desk has room for: [{ g, pri, r }].
export function planSend({
  games, marks, desk, seen, now, wishes = {},
}) {
  const list = [];
  const taken = new Set();
  const waiting = new Set(desk?.rq?.keys?.() ?? []);
  let chapters = Math.max(desk?.n ?? 0, waiting.size);
  const add = (g, pri) => {
    if (taken.has(g.id) || chapters >= DESK_CHAPTERS || (!waiting.has(g.id) && waiting.size >= DESK_ROOM)) return false;
    list.push({ g, pri, r: againCount(g, marks?.[g.id], statusOf(g, marks, desk).key) });
    taken.add(g.id);
    waiting.add(g.id);
    chapters += 1;
    return true;
  };
  for (const [who, at] of Object.entries(wishes).sort((p, q) => q[1] - p[1])) {
    for (const g of stillToGo(games, marks, desk, who, at)) add(g, true);
  }
  const rest = [
    ...toSend({ games: (games ?? []).filter((g) => !taken.has(g.id)), marks, desk, seen, now }),
    ...toAskAgain({ games, marks, desk, now }),
  ];
  for (const g of rest) { if (list.length >= PER_LOOK) break; add(g, false); }
  return list;
}
