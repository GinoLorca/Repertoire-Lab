import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import { useStore } from '../store';
import { readAuth, clearAuth, AUTH_EVENT } from '../lib/duet/lichessAuth';
import { makeLichess, ourStudies } from '../lib/duet/lichessStudies';
import { readDesk, fnvHex, markersOf, WHY } from '../lib/duet/protocol';
import {
  libraryGames, toSend, updateSeen, requestFor, requestPgn, duetGamesOf, statusOf, printsOf, DESK_ROOM, SETTLE_MS,
} from '../lib/duet/sending';
import { readPacket, doorCheck, SAY } from '../lib/duet/door';
import { addDelivery, undoDelivery } from '../lib/duet/apply';
import { recordsFor, writesReviewLayer, withGameReview } from '../lib/gameReviewBridge';

// Larry-Duet's sending, for the whole app (docs/2026-12-14-larry-duet-
// contract.md): headless, mounted once, working only on a device signed in to
// Lichess (Settings → Larry-Duet) — the coach's. Every few minutes while the
// app is open it reads Repertoire Lab's desk study (the Mac's check-in, the
// requests still there) and sends the library's games that haven't gone yet:
// every game added by hand, and — the first time — the whole library, newest
// first, as many at a time as the desk has room for. What it sent is kept in
// settings.duetGames, so the coach's devices agree.
//
// The rules are in lib/duet (tested); this only wires them to Lichess and the store.

const DuetContext = createContext(null);
const PER_LOOK_IN = 3; // deliveries read in one look at most
export const useDuet = () => useContext(DuetContext);

const LOOK_EVERY = 5 * 60e3;
const TICK = 20e3;
const STUDIES_FOR = 6 * 3600e3; // the desk's id, read again after this
const SEEN_KEY = 'rl.duet.seen';

const loadSeen = () => {
  try { return new Map(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch { return new Map(); }
};
const keepSeen = (m) => { try { localStorage.setItem(SEEN_KEY, JSON.stringify([...m])); } catch { /* not kept: a game waits its settle again */ } };

export function DuetProvider({ children }) {
  const { state, dispatch } = useStore();
  const [auth, setAuth] = useState(() => readAuth());
  // The last look: { desk: bool, deskId, hb, rq, at } — or { err } after one that failed.
  const [look, setLook] = useState(null);
  const [looking, setLooking] = useState(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const studies = useRef({ user: '', desk: null, reviews: [], at: 0 });
  const seen = useRef(loadSeen());
  const chain = useRef(Promise.resolve());
  const lastLook = useRef(0);
  const wantAt = useRef(0);

  useEffect(() => {
    const on = () => setAuth(readAuth());
    window.addEventListener(AUTH_EVENT, on);
    window.addEventListener('storage', on);
    return () => { window.removeEventListener(AUTH_EVENT, on); window.removeEventListener('storage', on); };
  }, []);
  // Signed out: nothing of the last look kept, but why (an expired sign-in says so).
  useEffect(() => {
    if (auth) return;
    setLook((l) => (l?.err ? { err: l.err } : null));
    studies.current = { user: '', desk: null, reviews: [], at: 0 };
  }, [auth]);

  // The library's games that can go, by their Larry-Duet id (only worked out
  // on a signed-in device).
  const games = useMemo(() => (auth ? libraryGames(state.players) : []), [auth, state.players]);
  const gamesRef = useRef(games);
  gamesRef.current = games;
  const byGameId = useMemo(() => new Map(games.map((g) => [g.game.id, g])), [games]);
  const marks = useMemo(() => duetGamesOf(state.settings), [state.settings]);

  // A game added (or its moves changed): a look once it has settled.
  const known = useRef(null);
  useEffect(() => {
    const ids = new Set(games.map((g) => `${g.id}:${g.moves.s}`));
    if (known.current && [...ids].some((k) => !known.current.has(k))) wantAt.current = Date.now() + SETTLE_MS + 5e3;
    known.current = ids;
  }, [games]);

  // One thing at a time on Lichess, in order.
  const queue = (job) => {
    const p = chain.current.then(job, job);
    chain.current = p.catch(() => {});
    return p;
  };

  const failed = (e) => {
    if (e?.status === 401) {
      clearAuth();
      setAuth(null);
      setLook({ err: 'Your Lichess sign-in has expired or was revoked. Sign in again in Settings → Larry-Duet.' });
    } else if (e?.status === 429) setLook((l) => ({ ...(l ?? {}), err: 'Lichess asked to slow down; trying again in a few minutes.' }));
    else setLook((l) => ({ ...(l ?? {}), err: 'Lichess couldn’t be reached; trying again in a few minutes.' }));
  };

  // The desk's id (the account's studies read now and then), or null.
  const deskOf = async (li, a) => {
    const s = studies.current;
    if (s.user === a.user && s.desk && Date.now() - s.at < STUDIES_FOR) return s.desk;
    const ours = ourStudies(await li.studies(a.user));
    studies.current = { user: a.user, desk: ours.desk[0] ?? null, reviews: ours.reviews, at: Date.now() };
    return studies.current.desk;
  };

  // Requests written into the desk, marked as asked in settings.
  const send = async (li, deskId, list, { pri = false } = {}) => {
    const a = readAuth();
    const by = fnvHex(`${a?.token ?? ''}${navigator.userAgent}`).slice(0, 6);
    const sent = [];
    let at = Date.now();
    for (const g of list) {
      at = Math.max(Date.now(), at + 1);
      const req = requestFor(g, { at, by, pri });
      try {
        await li.addChapter(deskId, requestPgn({ ...g, req }));
      } catch (e) {
        if (sent.length) break;
        throw e;
      }
      sent.push({ g, req });
    }
    if (sent.length) {
      const games = {};
      for (const { g, req } of sent) games[g.id] = { a: req.at, s: g.moves.s, p: pri ? req.at : null };
      dispatch({ type: 'setDuetGames', games });
      setLook((l) => {
        if (!l?.rq) return l;
        const rq = new Map(l.rq);
        for (const { req } of sent) rq.set(req.id, req);
        return { ...l, rq };
      });
    }
    return sent.length;
  };

  // A game's records written back the way Game Review writes them: onto the
  // game, or — a student's own game — into the coach's review layer, sent to them.
  const writeRecords = (g, records) => {
    const stamped = { ...records, at: Date.now() };
    if (writesReviewLayer(g.game, g.player)) {
      const body = withGameReview(g.game.review?.body, g.game, stamped);
      dispatch({ type: 'setGameReview', playerId: g.player.id, gameId: g.game.id, body, publish: true });
    } else {
      dispatch({ type: 'setGameReviewRecords', playerId: g.player.id, gameId: g.game.id, records: stamped });
    }
  };
  const setMark = (id, entry) => dispatch({ type: 'setDuetGames', games: { [id]: entry } });

  // A delivery's packet, from its chapter: the one made at x (or the newest after it).
  const packetAt = async (li, studyId, chapterId, id, x) => {
    const body = await li.chapter(studyId, chapterId);
    const recs = markersOf(body, 'dzp').filter((r) => r.id === id && r.x >= x).sort((p, q) => (p.x === x ? -1 : q.x === x ? 1 : q.x - p.x));
    return recs[0] ? readPacket(recs[0]) : null;
  };

  // The Mac's deliveries (its check-in lists them) into their games: each read
  // once, checked at the door, added add-only — a few a look.
  const receive = async (li, a, desk) => {
    const reviews = new Set(studies.current.reviews);
    const byId = new Map(gamesRef.current.map((g) => [g.id, g]));
    const marks = duetGamesOf(stateRef.current.settings);
    const seenIds = new Set();
    const due = (desk.hb?.d ?? [])
      .filter(([id, x, studyId]) => byId.has(id) && reviews.has(studyId)
        && x > Math.max(marks[id]?.x ?? 0, marks[id]?.u ?? 0, marks[id]?.f ?? 0))
      .sort((p, q) => q[1] - p[1])
      .filter(([id]) => (seenIds.has(id) ? false : seenIds.add(id))) // the newest delivery a game, one a look
      .slice(0, PER_LOOK_IN);
    for (const [id, x, studyId, chapterId] of due) {
      const g = gamesRef.current.find((y) => y.id === id); // as the library is now
      const now = Date.now();
      const read = await packetAt(li, studyId, chapterId, id, x);
      if (!read) continue; // not there yet: the next look
      const P = read.P;
      const verdict = read.bad ?? doorCheck(P, { moves: g.game.moves, me: g.side, account: a.user });
      const base = marks[id] ? {} : { a: now, s: g.moves.s }; // a delivery for a game asked from elsewhere
      if (!verdict.ok) {
        setMark(id, { ...base, f: P?.x ?? x, fc: verdict.code, ft: now });
        continue;
      }
      const res = addDelivery(recordsFor(g.game, g.player) ?? { note: '', an: '' }, P);
      if (res.marks === 'added' || res.review === 'added') writeRecords(g, res.records);
      setMark(id, {
        ...base, x: P.x, t: now, c: `${studyId}/${chapterId}`, d: res.prints.join(''),
        w: res.marks === 'long' ? 'long' : res.review === 'full' ? 'full' : null,
      });
    }
  };

  // Larry-Duet's analysis off a game: what is still exactly as it was added.
  const undo = useCallback((game) => queue(async () => {
    const a = readAuth();
    const g = gamesRef.current.find((y) => y.game.id === game?.id);
    const m = g ? duetGamesOf(stateRef.current.settings)[g.id] : null;
    if (!a || !g || !m?.x || !m.c) return false;
    try {
      const [studyId, chapterId] = m.c.split('/');
      const read = await packetAt(makeLichess(a.token), studyId, chapterId, g.id, m.x);
      if (!read?.P || read.P.x !== m.x) return false;
      const records = recordsFor(g.game, g.player) ?? { note: '', an: '' };
      writeRecords(g, undoDelivery(records, read.P, printsOf(m)));
      setMark(g.id, { u: m.x, ut: Date.now() });
      return true;
    } catch (e) {
      failed(e);
      return false;
    }
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  // A look: the desk read, then whatever is due sent.
  const lookNow = useCallback(() => queue(async () => {
    const a = readAuth();
    if (!a) return;
    lastLook.current = Date.now();
    wantAt.current = 0;
    setLooking(true);
    try {
      const li = makeLichess(a.token);
      const deskId = await deskOf(li, a);
      if (!deskId) { setLook({ desk: false, at: Date.now() }); return; }
      const desk = readDesk(await li.chapters(deskId));
      setLook({ desk: true, deskId, hb: desk.hb, rq: desk.rq, pz: desk.pz, at: Date.now() });
      const now = Date.now();
      seen.current = updateSeen(seen.current, gamesRef.current, now);
      keepSeen(seen.current);
      await receive(li, a, desk);
      if (desk.pz?.on === 1) return; // reviews paused: nothing sent
      const due = toSend({ games: gamesRef.current, marks: duetGamesOf(stateRef.current.settings), desk, seen: seen.current, now });
      if (due.length) await send(li, deskId, due);
    } catch (e) {
      failed(e);
    } finally {
      setLooking(false);
    }
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  // One game now — its button, or opened while it waits (pri: it goes first).
  const ask = useCallback((game, { pri = false } = {}) => queue(async () => {
    const a = readAuth();
    const g = gamesRef.current.find((x) => x.game.id === game?.id);
    if (!a || !g) return false;
    try {
      const li = makeLichess(a.token);
      const deskId = await deskOf(li, a);
      if (!deskId) return false;
      return (await send(li, deskId, [g], { pri })) > 0;
    } catch (e) {
      failed(e);
      return false;
    }
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  // The coach is waiting on this game: to the front of the Mac's line (once).
  const prioritize = useCallback((game) => {
    const g = gamesRef.current.find((x) => x.game.id === game?.id);
    if (!g || !look?.desk) return;
    const m = duetGamesOf(stateRef.current.settings)[g.id];
    const st = statusOf(g, duetGamesOf(stateRef.current.settings), look);
    if (!['soon', 'sent', 'queued'].includes(st.key) || (m?.p && m.s === g.moves.s)) return;
    ask(game, { pri: true });
  }, [look, ask]);

  // Every few minutes while the app is on screen; soon after a game is added.
  useEffect(() => {
    if (!auth) return undefined;
    const first = setTimeout(() => lookNow(), 4000);
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
      const now = Date.now();
      if (now - lastLook.current >= LOOK_EVERY || (wantAt.current && now >= wantAt.current)) lookNow();
    }, TICK);
    const back = () => { if (document.visibilityState === 'visible' && Date.now() - lastLook.current >= LOOK_EVERY) lookNow(); };
    document.addEventListener('visibilitychange', back);
    return () => { clearTimeout(first); clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, [auth?.token]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo(() => {
    const on = Boolean(auth && look?.desk);
    const counts = { games: games.length, sent: 0, left: 0, on: 0 };
    for (const g of games) {
      const m = marks[g.id];
      if (m?.s === g.moves.s) counts.sent += 1;
      else counts.left += 1;
      if (m?.t && m.t >= Math.max(m.ut ?? 0, m.ft ?? 0)) counts.on += 1;
    }
    return {
      auth,
      look,
      looking,
      on,
      counts,
      room: look?.rq ? Math.max(0, DESK_ROOM - look.rq.size) : 0,
      lookNow,
      ask,
      prioritize,
      // Where a game stands (null: not one that goes, or Larry-Duet isn't set up here).
      statusFor: (game) => {
        if (!on) return null;
        const g = byGameId.get(game?.id);
        return g ? statusOf(g, marks, look, WHY, SAY) : null;
      },
      undo,
    };
  }, [auth, look, looking, games, byGameId, marks, lookNow, ask, prioritize, undo]);

  return <DuetContext.Provider value={value}>{children}</DuetContext.Provider>;
}
