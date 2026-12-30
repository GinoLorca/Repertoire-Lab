import test from 'node:test';
import assert from 'node:assert/strict';
import {
  gameMoves, gameSide, gameDateMs, requestPgn, duetGamesOf, libraryGames, toSend, updateSeen, requestFor, withAsked, statusOf,
  againCount, askMiss, askMoment, toAskAgain, wishesOf, withWish, upNext, stillToGo, planSend, DESK_ROOM, DESK_CHAPTERS, PER_LOOK, SETTLE_MS, AGAIN_AFTER,
} from '../src/lib/duet/sending.js';
import { readRequest, chaptersOf, fnvHex, cleanCheckIn, WHY } from '../src/lib/duet/protocol.js';
import { SAY } from '../src/lib/duet/door.js';
import { arcadeId } from '../src/lib/gameReviewBridge.js';

const ITAL = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6'];
const game = (id, extra = {}) => ({ id, name: `Game ${id}`, moves: ITAL, comments: {}, badges: {}, date: Date.UTC(2026, 11, 12), meta: { white: 'Ana R.', black: 'Theo M.', result: '0-1', color: 'white' }, ...extra });
const me = { id: 'me', name: 'My games', kind: 'self', profile: { lichess: 'CoachGino' }, games: [] };
const ana = { id: 'ana', name: 'Ana R.', kind: 'student', profile: {}, games: [] };

test('a game’s moves: UCI and their hash, or why it can’t go', () => {
  const m = gameMoves(game('g1'));
  assert.equal(m.ok, true);
  assert.equal(m.n, 8);
  assert.deepEqual(m.uci.slice(0, 3), ['e2e4', 'e7e5', 'g1f3']);
  assert.equal(m.s, fnvHex(m.uci.join(' ')));
  assert.equal(gameMoves(game('g', { moves: ['e4', 'e5'] })).why, 'short');
  assert.equal(gameMoves(game('g', { moves: ['e4', 'e5', 'Ke3', 'Nc6'] })).why, 'illegal');
  assert.equal(gameMoves(game('g', { startFen: '4k3/8/8/8/8/8/8/4K2R w K - 0 1' })).why, 'start');
  assert.equal(gameMoves(game('g', { startFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' })).ok, true);
  // a promotion
  const promo = gameMoves(game('g', { moves: ['a4', 'b5', 'axb5', 'a6', 'bxa6', 'Bb7', 'axb7', 'Nc6', 'bxa8=Q'] }));
  assert.equal(promo.uci.at(-1), 'b7a8q');
});

test('whose side: the colour on record, else the names', () => {
  assert.equal(gameSide(game('g', { meta: { color: 'black' } }), ana), 'b');
  assert.equal(gameSide(game('g', { meta: { white: 'Theo M.', black: 'Ana R.' } }), ana, [me, ana]), 'b');
  assert.equal(gameSide(game('g', { meta: { white: 'Ana R.', black: 'Theo M.' } }), ana, [me, ana]), 'w');
  assert.equal(gameSide(game('g', { meta: { white: 'x', black: 'CoachGino' } }), me, [me, ana]), 'b');
  assert.equal(gameSide(game('g', { meta: {} }), me, [me]), 'w');
});

test('the request: the game itself as PGN, with a request line the Mac can read back', () => {
  const g = libraryGames([{ ...ana, games: [game('g1', { meta: { white: 'Ana "the rook" R.', black: 'Theo M.', whiteElo: '1180', blackElo: 'n/a', result: '½-½', round: '3', event: 'Spring Scholastic', color: 'white' } })] }])[0];
  const req = requestFor(g, { at: 1765580000000, by: 'ab12cd' });
  const pgn = requestPgn({ ...g, req });
  assert.match(pgn, /^\[Event "Spring Scholastic"\]\n\[Site "OTB"\]\n\[Date "2026\.12\.12"\]\n\[Round "3"\]\n/);
  assert.ok(pgn.includes('[White "Ana \\"the rook\\" R."]'));
  assert.ok(pgn.includes('[WhiteElo "1180"]'));
  assert.ok(!pgn.includes('BlackElo'), 'a rating that isn’t one is left out');
  assert.ok(pgn.includes('[Result "1/2-1/2"]'));
  assert.ok(pgn.includes(`[ChapterName "rq-${g.id}"]`));
  assert.match(pgn, /\} 1\. e4 e5 2\. Nf3 Nc6 3\. Bc4 Bc5 4\. c3 Nf6 1\/2-1\/2\n$/);
  // read back as the Mac would (after Lichess's export adds the chapter's address)
  const exported = pgn.replace('[ChapterName', '[ChapterURL "https://lichess.org/study/DeskDesk/Ch000001"]\n[ChapterName');
  const back = readRequest(chaptersOf(exported)[0]);
  assert.deepEqual(back, { id: g.id, at: 1765580000000, pk: 'deep', me: 'w', n: 8, s: g.moves.s, dt: g.dt, pri: 0, by: 'ab12cd' });
  // a card's own name fills an empty side
  const bare = libraryGames([{ ...ana, games: [game('g2', { meta: { color: 'black' } })] }])[0];
  const p2 = requestPgn({ ...bare, req: requestFor(bare, { at: 1, by: 'ab' }) });
  assert.ok(p2.includes('[White "?"]') && p2.includes('[Black "Ana R."]'));
});

test('the request with what the student knows: beside its line, which stays as it was', () => {
  const g = libraryGames([{ ...ana, games: [game('g1', { meta: { color: 'white' } })] }])[0];
  const req = requestFor(g, { at: 1765580000000, by: 'ab12cd' });
  const plain = requestPgn({ ...g, req });
  assert.ok(!plain.includes('rl-level'));
  assert.equal(requestPgn({ ...g, req, level: '' }), plain, 'nothing to say: the very same request');
  const told = requestPgn({ ...g, req, level: 'First grader, knows forks {and} pins' });
  const m = / (rl-level v=1 h=[0-9a-f]{8} t=(\S+) end=1) \}/.exec(told);
  assert.equal(decodeURIComponent(m[2]), 'First grader, knows forks {and} pins');
  assert.equal(told.replace(` ${m[1]}`, ''), plain);
  assert.equal((told.match(/[{}]/g) ?? []).length, 2, 'one comment, still');
  // read back the same by a reader that knows nothing of it
  const exported = told.replace('[ChapterName', '[ChapterURL "https://lichess.org/study/DeskDesk/Ch000001"]\n[ChapterName');
  assert.equal(readRequest(chaptersOf(exported)[0]).s, g.moves.s);
});

test('the library: every card’s games that can go, newest first, by their Larry-Duet id', () => {
  const players = [
    { ...me, games: [game('old', { date: Date.UTC(2026, 0, 5) }), game('short', { moves: ['e4'] })] },
    { ...ana, games: [game('new', { date: Date.UTC(2026, 11, 13) }), game('mid', { date: '2026-06-01' })] },
  ];
  const L = libraryGames(players);
  assert.deepEqual(L.map((g) => g.game.id), ['new', 'mid', 'old']);
  assert.equal(L[0].id, arcadeId('new'));
  assert.equal(L[0].player.id, 'ana');
  assert.ok(gameDateMs(players[1].games[1]) > 0);
});

test('what to send: new games, settled, newest first, as many as the desk has room for', () => {
  const players = [{ ...ana, games: Array.from({ length: 40 }, (_, i) => game(`g${i}`, { date: Date.UTC(2026, 0, 1 + i) })) }];
  const L = libraryGames(players);
  const now = 10 * 60e3;
  let seen = updateSeen(new Map(), L, 0);
  // seen just now: nothing yet (a scoresheet may still be being typed)
  assert.equal(toSend({ games: L, marks: {}, desk: { rq: new Map(), hb: null }, seen: updateSeen(new Map(), L, now), now }).length, 0);
  // settled: the newest ten (one look's worth)
  const first = toSend({ games: L, marks: {}, desk: { rq: new Map(), hb: null }, seen, now });
  assert.equal(first.length, 10);
  assert.equal(first[0].game.id, 'g39');
  // the desk nearly full: only its room
  const rq = new Map(Array.from({ length: DESK_ROOM - 3 }, (_, i) => [`r_x${String(i).padStart(4, '0')}`, { s: 'x' }]));
  assert.equal(toSend({ games: L, marks: {}, desk: { rq, hb: null }, seen, now }).length, 3);
  // asked already (same moves), or waiting in the desk: not again
  const marks = withAsked({}, first, now);
  const next = toSend({ games: L, marks, desk: { rq: new Map(), hb: null }, seen, now });
  assert.equal(next[0].game.id, 'g29');
  assert.ok(!next.some((g) => first.includes(g)));
  // the moves corrected since: going again, once settled
  const fixed = [{ ...ana, games: [game('g39', { moves: [...ITAL, 'O-O', 'O-O'] })] }];
  const F = libraryGames(fixed);
  seen = updateSeen(seen, F, now);
  assert.equal(toSend({ games: F, marks, desk: { rq: new Map(), hb: null }, seen, now }).length, 0, 'seen anew: settling');
  assert.equal(toSend({ games: F, marks, desk: { rq: new Map(), hb: null }, seen, now: now + SETTLE_MS }).length, 1);
  // in the Mac's line already (asked from another device), no mark here yet: never twice
  const hb = { q: [[L[0].id, 'done', now, '', 'deep'], [L[1].id, 'failed', now, 'engine', 'deep']] };
  const other = toSend({ games: L.slice(0, 2), marks: {}, desk: { rq: new Map(), hb }, seen, now });
  assert.equal(other.length, 0);
});

test('the marks: kept in settings, field by field', () => {
  const m = duetGamesOf({ duetGames: { r_aaaaaa: { a: 5, s: '0123abcd', p: 6 }, r_bbbbbb: { a: 'x', s: '0123abcd' }, bad: { a: 5, s: '0123abcd' }, r_cccccc: { a: 5, s: 'nope' } } });
  assert.deepEqual(m, { r_aaaaaa: { a: 5, s: '0123abcd', p: 6 } });
  assert.deepEqual(duetGamesOf({ duetGames: [] }), {});
  assert.deepEqual(duetGamesOf(undefined), {});
  const g = libraryGames([{ ...ana, games: [game('g1')] }])[0];
  assert.deepEqual(withAsked({}, [g], 7, { pri: true })[g.id], { a: 7, s: g.moves.s, p: 7 });
});

test('where a game stands', () => {
  const g = libraryGames([{ ...ana, games: [game('g1')] }])[0];
  const mark = { [g.id]: { a: 1000, s: g.moves.s } };
  const desk = (q, rq = new Map()) => ({ rq, hb: q ? { q: [q] } : null });
  assert.equal(statusOf(g, {}, desk(null)).key, 'soon');
  assert.equal(statusOf(g, mark, desk(null)).key, 'sent');
  assert.equal(statusOf(g, mark, desk([g.id, 'queued', 2000, '', 'deep'])).key, 'queued');
  assert.equal(statusOf(g, mark, desk([g.id, 'working', 2000, '', 'deep'])).key, 'working');
  const f = statusOf(g, mark, desk([g.id, 'failed', 2000, 'engine', 'deep']), WHY);
  assert.equal(f.key, 'failed');
  assert.match(f.text, /Stockfish stopped/);
  assert.equal(statusOf(g, mark, desk([g.id, 'done', 2000, '', 'deep'])).key, 'done');
  // asked again after the failure — even a moment after: sent, not failed
  assert.equal(statusOf(g, { [g.id]: { a: 9e6, s: g.moves.s } }, desk([g.id, 'failed', 2000, 'engine', 'deep'])).key, 'sent');
  assert.equal(statusOf(g, { [g.id]: { a: 2001, s: g.moves.s } }, desk([g.id, 'failed', 2000, 'engine', 'deep'])).key, 'sent');
  assert.equal(statusOf(g, { [g.id]: { a: 1000, s: 'ffffffff' } }, desk(null)).key, 'changed');
});

// ---- Ask again, and what came of it (2026-12-25) ----

const FAIL = 'Larry-Duet couldn’t: the review did not pass the Mac’s checks';
const AGAIN = 'Larry-Duet tried again and couldn’t: the review did not pass the Mac’s checks';
const checkIn = (g, ...row) => ({ hb: cleanCheckIn({ v: 1, at: 9e12, st: 'idle', cv: 1, q: [[g.id, ...row]], d: [] }), rq: new Map() });

test('a failure says when, and a second one that the Mac tried again', () => {
  const g = libraryGames([{ ...ana, games: [game('g1')] }])[0];
  const s = g.moves.s;
  const first = statusOf(g, { [g.id]: { a: 1000, s } }, checkIn(g, 'failed', 2000, 'checks', 'deep'), WHY, SAY);
  assert.deepEqual(first, { key: 'failed', text: FAIL, at: 2000, code: 'checks' });
  // asked again: counted, and sent until the Mac answers this ask, whatever its old answer was
  const r = againCount(g, { a: 1000, s }, first.key);
  assert.equal(r, 1);
  const asked = { [g.id]: { a: 3000, s, r } };
  assert.deepEqual(statusOf(g, asked, checkIn(g, 'failed', 2000, 'checks', 'deep'), WHY, SAY), { key: 'sent', text: 'Larry-Duet: sent to your Mac again' });
  assert.deepEqual(statusOf(g, asked, checkIn(g, 'failed', 4000, 'checks', 'deep'), WHY, SAY), { key: 'failed', text: AGAIN, at: 4000, code: 'checks' });
  assert.equal(againCount(g, asked[g.id], 'failed'), 2);
});

test('the count of asks: kept while it waits, none after a fresh start', () => {
  const g = libraryGames([{ ...ana, games: [game('g1')] }])[0];
  const mark = { a: 1000, s: g.moves.s, r: 2 };
  assert.equal(againCount(g, mark, 'queued'), 2);
  assert.equal(againCount(g, { a: 1000, s: g.moves.s }, 'sent'), null);
  assert.equal(againCount(g, mark, 'undone'), null);
  assert.equal(againCount(g, mark, 'soon'), null);
  assert.equal(againCount(g, { ...mark, s: 'ffffffff' }, 'changed'), null);
  assert.equal(againCount(g, { a: 1000, s: g.moves.s }, 'refused'), 1);
  assert.equal(againCount(g, undefined, 'failed'), 1, 'asked from another device, its mark not here yet');
  assert.equal(duetGamesOf({ duetGames: { [g.id]: mark } })[g.id].r, 2);
  assert.equal(duetGamesOf({ duetGames: { [g.id]: { ...mark, r: 'x' } } })[g.id].r, undefined);
});

test('which check it was, in words, from a Mac that says; one that doesn’t reads as before', () => {
  const g = libraryGames([{ ...ana, games: [game('g1')] }])[0];
  const mark = { [g.id]: { a: 1000, s: g.moves.s } };
  const text = (...more) => statusOf(g, mark, checkIn(g, 'failed', 2000, 'checks', 'deep', ...more), WHY, SAY).text;
  assert.equal(text(), FAIL);
  assert.equal(text('links', '23...Qxe4'), `${FAIL} (a move in its text is not legal in this game: 23...Qxe4)`);
  assert.equal(text('count'), `${FAIL} (it has too many marks)`);
  assert.equal(text('line', '9. O-O-O+'), `${FAIL} (a side line has an illegal move: 9. O-O-O+)`);
  for (const odd of ['nosuch', 'constructor', 'x'.repeat(40), 7, null, '<b>']) assert.equal(text(odd), FAIL, String(odd));
  assert.equal(text('links', '<img src=x>'), `${FAIL} (a move in its text is not legal in this game)`);
  // every check the Mac may name has words
  for (const c of ['size', 'form', 'acct', 'game', 'live', 'moves', 'ply', 'line', 'marks', 'codes', 'squares', 'count', 'text', 'html', 'links',
    'eval', 'board', 'clock', 'outside', 'edits']) {
    assert.match(text(c), /checks \(.+\)$/, c);
  }
  // the two reviews of 2026-12-24, as the card would have said it
  assert.equal(text('eval', '49...Ke4'), `${FAIL} (an engine number in its text doesn’t match: 49...Ke4)`);
  assert.equal(text('clock', '32.Rxf5'), `${FAIL} (it talks about time on the clock: 32.Rxf5)`);
  // only with that failure
  assert.equal(statusOf(g, mark, checkIn(g, 'failed', 2000, 'engine', 'deep', 'links'), WHY, SAY).text, 'Larry-Duet couldn’t: Stockfish stopped');
});

test('an ask that never left says so, and what to do', () => {
  assert.equal(askMiss(new TypeError('Failed to fetch')), 'Not sent: Lichess couldn’t be reached. Your Mac wasn’t asked. Try again in a moment.');
  assert.match(askMiss({ status: 429 }), /asked to slow down.*couple of minutes/);
  assert.match(askMiss({ status: 401 }), /sign-in on this device has expired.*Settings → Larry-Duet/);
  assert.equal(askMiss('signin'), askMiss({ status: 401 }));
  assert.match(askMiss({ status: 400 }), /error 400/);
  assert.match(askMiss('desk'), /studies aren’t on your Lichess account/);
  assert.match(askMiss('game'), /can’t use this game’s moves/);
});

// ---- Once more on its own, and Analyse next (2026-12-30) ----

const HOUR = 3600e3;
const NOW = 1765580000000;
const many = (n, who = ana, from = 0) => Array.from({ length: n }, (_, i) => game(`${who.id}${i}`, { date: Date.UTC(2026, 10, 28) - (from + i) * 864e5 }));
const deskOf = ({ q = [], d = [], st = 'idle', at = NOW, rq = [], searched = true, n } = {}) => {
  const m = new Map(rq.map((id) => [id, { id, s: 'x' }]));
  return { hb: cleanCheckIn({ v: 1, at, st, cv: 1, q, d }), rq: m, n: n ?? m.size + 1, searched };
};
const settled = (G) => new Map(G.map((g) => [g.id, [g.moves.s, 0]]));

test('one that couldn’t be done is asked for once more on its own, an hour later, and never again', () => {
  const G = libraryGames([{ ...ana, games: many(6) }]);
  const s = G[0].moves.s;
  const failed = (g, ago, code = 'checks') => [g.id, 'failed', NOW - ago, code, 'deep'];
  const marks = Object.fromEntries(G.map((g) => [g.id, { a: NOW - 9 * HOUR, s }]));
  const desk = deskOf({ q: [failed(G[0], 5 * HOUR), failed(G[1], AGAIN_AFTER - 1e3), failed(G[2], 5 * HOUR, 'game'), failed(G[3], 5 * HOUR), failed(G[4], 5 * HOUR), [G[5].id, 'queued', NOW, '', 'deep']], rq: [G[4].id] });
  marks[G[3].id].r = 1; // asked again already
  assert.deepEqual(toAskAgain({ games: G, marks, desk, now: NOW }).map((g) => g.id), [G[0].id]);
  const [x] = planSend({ games: G, marks, desk, seen: settled(G), now: NOW });
  assert.deepEqual([x.g.id, x.pri, x.r], [G[0].id, false, 1]);
  // sent, and failed again: the coach's to ask
  marks[G[0].id] = { a: NOW, s, r: 1 };
  assert.deepEqual(toAskAgain({ games: [G[0]], marks, desk: deskOf({ q: [failed(G[0], -2 * HOUR)], at: NOW + 9 * HOUR }), now: NOW + 9 * HOUR }), []);
});

test('one whose analysis was refused, too: not one made for another account', () => {
  const G = libraryGames([{ ...ana, games: many(3) }]);
  const no = (fc, ago) => ({ a: NOW - 9 * HOUR, s: G[0].moves.s, f: NOW - 8 * HOUR, fc, ft: NOW - ago });
  const marks = { [G[0].id]: no('unread', 2 * HOUR), [G[1].id]: no('acct', 2 * HOUR), [G[2].id]: no('count', 60e3) };
  assert.deepEqual(toAskAgain({ games: G, marks, desk: deskOf(), now: NOW }).map((g) => g.id), [G[0].id]);
});

test('one nobody has: said so, once the studies were looked through and the Mac has nothing left to do', () => {
  const [g] = libraryGames([{ ...ana, games: many(1) }]);
  const marks = { [g.id]: { a: NOW - 9 * HOUR, s: g.moves.s } };
  const key = (o, m = marks) => statusOf(g, m, deskOf(o)).key;
  assert.equal(key({}), 'lost');
  assert.match(statusOf(g, marks, deskOf()).text, /your Mac doesn’t have this game any more$/);
  assert.equal(key({ searched: false }), 'sent', 'not looked for yet');
  assert.equal(key({ st: 'working' }), 'sent');
  assert.equal(key({ q: [['r_other0', 'queued', NOW, '', 'deep']] }), 'sent', 'its line may be longer than the list');
  assert.equal(key({ rq: [g.id] }), 'sent', 'in the desk still');
  assert.equal(key({ at: NOW - 8 * HOUR }), 'sent', 'the Mac hasn’t looked in since');
  assert.equal(key({ q: [[g.id, 'done', NOW - 60e3, '', 'deep']] }), 'done', 'just finished');
  assert.equal(key({ q: [[g.id, 'done', NOW - 5 * HOUR, '', 'deep']] }), 'lost');
  assert.equal(key({ q: [[g.id, 'done', NOW - 5 * HOUR, '', 'deep']] }, {}), 'lost', 'whether this library knew it was asked for or not');
  assert.equal(key({}, {}), 'soon');
  assert.deepEqual(toAskAgain({ games: [g], marks, desk: deskOf(), now: NOW }), [g]);
  assert.equal(againCount(g, marks[g.id], 'lost'), 1);
  assert.deepEqual(toAskAgain({ games: [g], marks: { [g.id]: { ...marks[g.id], r: 1 } }, desk: deskOf(), now: NOW }), [], 'once');
});

test('an ask counts as made after the answers it follows, by whatever clock they have', () => {
  const [g] = libraryGames([{ ...ana, games: many(1) }]);
  const s = g.moves.s;
  const ahead = NOW + 3 * HOUR; // the Mac's clock
  const desk = deskOf({ q: [[g.id, 'failed', ahead, 'checks', 'deep']], at: ahead });
  const marks = { [g.id]: { a: NOW - HOUR, s } };
  const at = askMoment(g, marks, desk, NOW);
  assert.equal(at, ahead + 1);
  assert.equal(statusOf(g, { [g.id]: { a: at, s, r: 1 } }, desk).key, 'sent', 'asked again: not the old failure still');
  assert.equal(statusOf(g, { [g.id]: { a: NOW, s, r: 1 } }, desk).key, 'failed', '(as it would read by this device’s clock)');
  assert.equal(askMoment(g, { [g.id]: { a: 5, s, f: 6, ft: NOW + 9 } }, deskOf(), NOW), NOW + 10);
  assert.equal(askMoment(g, {}, deskOf({ q: [[g.id, 'queued', ahead, '', 'deep']] }), NOW), NOW, 'no answer: now');
});

test('Analyse next: whose games, kept until they’ve gone', () => {
  assert.deepEqual(wishesOf({ duetNext: { ana: 5, bo: 'x', cy: null } }), { ana: 5 });
  assert.deepEqual(wishesOf({ duetNext: [5] }), {});
  const s = { theme: 'dark' };
  const w = withWish(s, 'ana', 5);
  assert.deepEqual(w, { theme: 'dark', duetNext: { ana: 5 } });
  assert.equal(withWish(w, 'ana', 5), w);
  assert.equal(withWish(w, 'bo', null), w);
  assert.deepEqual(withWish(w, 'ana', null), { theme: 'dark', duetNext: {} });
});

test('Analyse next moves the games that wait, and those that stopped: not the ones done, on now, or at the front', () => {
  const G = libraryGames([{ ...ana, games: many(8) }]);
  const s = G[0].moves.s;
  const at = NOW - 5 * HOUR;
  const row = (i, st, ...more) => [G[i].id, st, NOW - 60e3, ...more];
  const marks = Object.fromEntries(G.slice(0, 7).map((g) => [g.id, { a: at, s }]));
  marks[G[0].id] = { a: at, s, x: NOW - 9, t: NOW - 5 }; // done
  marks[G[1].id].p = at; // at the front already
  marks[G[2].id] = { a: at, s, u: NOW - 9, ut: NOW - 5, x: NOW - 9, t: NOW - 7 }; // hidden by the coach
  const desk = deskOf({ st: 'working', q: [row(1, 'queued', '', 'deep'), row(3, 'working', '', 'deep'), row(4, 'queued', '', 'deep'), row(5, 'failed', 'checks', 'deep')] });
  assert.deepEqual(upNext(G, marks, desk).map((g) => g.id), [4, 5, 6, 7].map((i) => G[i].id));
  // pressed: they go first, each once, a failed one counted as asked again
  const list = planSend({ games: G, marks, desk, seen: new Map(), now: NOW, wishes: { ana: NOW } });
  assert.deepEqual(list.map((x) => [x.g.id, x.pri, x.r]), [[G[4].id, true, null], [G[5].id, true, 1], [G[6].id, true, null], [G[7].id, true, null]]);
  const after = { ...marks };
  for (const x of list.slice(0, 3)) after[x.g.id] = { a: NOW + 1, s, p: NOW + 1 };
  assert.deepEqual(stillToGo(G, after, desk, 'ana', NOW).map((g) => g.id), [G[7].id]);
  // the failed one's old failure is before this ask: it waits, at the front
  assert.deepEqual(upNext(G, after, desk).map((g) => g.id), [G[7].id]);
});

test('…a player’s, before anyone else’s, as many as the desk has room for; new games and second asks after', () => {
  const bo = { id: 'bo', name: 'Bo K.', kind: 'student', profile: {}, games: many(40, { id: 'bo' }, 50) };
  const G = libraryGames([{ ...ana, games: many(20) }, bo]);
  const theirs = (who) => G.filter((g) => g.player.id === who);
  const s = G[0].moves.s;
  const marks = Object.fromEntries(theirs('bo').map((g) => [g.id, { a: NOW - HOUR, s }]));
  const line = theirs('bo').map((g) => [g.id, 'queued', NOW, '', 'deep']);
  const go = (o, wishes = { bo: NOW }) => planSend({ games: G, marks, desk: deskOf({ q: line, ...o }), seen: settled(G), now: NOW, wishes });
  const list = go({});
  assert.equal(list.length, DESK_ROOM);
  assert.ok(list.every((x) => x.pri && x.g.player.id === 'bo'));
  assert.equal(list[0].g.id, theirs('bo')[0].id, 'their newest first');
  // the desk holds ten already, four of them theirs: those are moved up too, and its room is for the rest
  const rq = [...theirs('bo').slice(0, 4), ...theirs('ana').slice(0, 6)].map((g) => g.id);
  assert.equal(go({ rq }).length, 4 + DESK_ROOM - 10);
  assert.equal(go({ rq, n: DESK_CHAPTERS - 5 }).length, 5, 'never more chapters than the desk can hold');
  assert.equal(go({ n: DESK_CHAPTERS }).length, 0);
  // two players: the last one pressed first
  assert.equal(go({}, { bo: NOW - 5, ana: NOW })[0].g.player.id, 'ana');
  // nobody wanted next: the new games, a look's worth, as before
  const usual = go({}, {});
  assert.equal(usual.length, PER_LOOK);
  assert.ok(usual.every((x) => !x.pri && x.g.player.id === 'ana'));
});
