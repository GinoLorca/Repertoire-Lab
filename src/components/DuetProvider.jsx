import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import { createStore, set, entries, clear } from 'idb-keyval';
import { useStore } from '../store';
import { useMe } from '../lib/cloud/useMe';
import { readAuth, clearAuth, AUTH_EVENT } from '../lib/duet/lichessAuth';
import { makeLichess, ourStudies } from '../lib/duet/lichessStudies';
import { readDesk, fnvHex, markersOf, WHY } from '../lib/duet/protocol';
import {
  libraryGames, toSend, updateSeen, requestFor, requestPgn, duetGamesOf, statusOf, againCount, askMiss, DESK_ROOM, SETTLE_MS,
} from '../lib/duet/sending';
import { readPacket, doorCheck, SAY } from '../lib/duet/door';

// Larry-Duet, for the whole app (docs/2026-12-14-larry-duet-contract.md): a
// coach's feature, and only ever the coach's. Headless, mounted once; on a
// student's device it does nothing and shows nothing.
//
// On the coach's device signed in to Lichess (Settings → Larry-Duet), every
// few minutes while the app is open it reads Repertoire Lab's desk study:
//   · sending — the library's games that haven't gone yet: every game added
//     by hand, and the library already there once, newest first, as many at
//     a time as the desk has room for;
//   · receiving — the Mac's deliveries, each checked at the door, then kept
//     ON THIS DEVICE ONLY (IndexedDB, 'rl-duet'). Larry-Duet's analysis is
//     never written into a game: a game's review reaches a linked student,
//     and this must not. It's shown beside the game, read-only, on the
//     coach's devices (useDuetLayer: the analysis board, a player's CLAMP
//     and Tactics). Another of the coach's devices fetches it from Lichess.
// What was sent, added, refused or undone is kept in the coach's settings
// (settings.duetGames), which no student reads.
//
// The rules are in lib/duet (tested); this only wires them to Lichess and the store.

const DuetContext = createContext(null);
export const useDuet = () => useContext(DuetContext);

const LOOK_EVERY = 5 * 60e3;
const TICK = 20e3;
const STUDIES_FOR = 6 * 3600e3; // the studies' ids, read again after this
const PER_LOOK_IN = 3; // deliveries read in one look at most
const SEEN_KEY = 'rl.duet.seen';

const loadSeen = () => {
  try { return new Map(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch { return new Map(); }
};
const keepSeen = (m) => { try { localStorage.setItem(SEEN_KEY, JSON.stringify([...m])); } catch { /* not kept: a game waits its settle again */ } };

// The packets kept on this device, by account and game: { x, P }.
let packetStore = null;
const packets = () => {
  try { packetStore ??= createStore('rl-duet', 'packets'); } catch { packetStore = null; }
  return packetStore;
};

// Whether this is a coach's device: the account says Coach, or the library has
// students in it. A student's own app never has either.
export function isCoachSide(me, players) {
  return me?.role === 'coach' || (players ?? []).some((p) => p.kind === 'student');
}

export function DuetProvider({ children }) {
  const { state, dispatch } = useStore();
  const me = useMe();
  const coach = isCoachSide(me, state.players);
  const [signedIn, setSignedIn] = useState(() => readAuth());
  const auth = coach ? signedIn : null;
  // The last look: { desk: bool, deskId, hb, rq, at } — or { err } after one that failed.
  const [look, setLook] = useState(null);
  const lookRef = useRef(look);
  lookRef.current = look;
  const [looking, setLooking] = useState(false);
  // Asks pressed on a card that never reached Lichess: game's own id -> { at, text }.
  const [misses, setMisses] = useState(() => new Map());
  // Larry-Duet's analyses on this device: id -> { x, P }.
  const [layers, setLayers] = useState(() => new Map());
  const stateRef = useRef(state);
  stateRef.current = state;
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const studies = useRef({ user: '', desk: null, reviews: [], at: 0 });
  const seen = useRef(loadSeen());
  const chain = useRef(Promise.resolve());
  const lastLook = useRef(0);
  const wantAt = useRef(0);

  useEffect(() => {
    const on = () => setSignedIn(readAuth());
    window.addEventListener(AUTH_EVENT, on);
    window.addEventListener('storage', on);
    return () => { window.removeEventListener(AUTH_EVENT, on); window.removeEventListener('storage', on); };
  }, []);
  // Signed in: what this device keeps of the account's analyses. Signed out:
  // none of it kept here (but why: an expired sign-in says so).
  const wasUser = useRef('');
  useEffect(() => {
    if (!auth) {
      setLook((l) => (l?.err ? { err: l.err } : null));
      studies.current = { user: '', desk: null, reviews: [], at: 0 };
      setLayers(new Map());
      if (wasUser.current && !readAuth()) { const s = packets(); if (s) clear(s).catch(() => {}); }
      wasUser.current = '';
      return;
    }
    wasUser.current = auth.user;
    const s = packets();
    if (!s) return;
    const mine = `${auth.user.toLowerCase()}|`;
    entries(s).then((all) => {
      const m = new Map();
      for (const [k, v] of all) if (typeof k === 'string' && k.startsWith(mine) && v?.P) m.set(k.slice(mine.length), v);
      setLayers(m);
    }).catch(() => {});
  }, [auth?.user]); // eslint-disable-line react-hooks/exhaustive-deps

  // Signed in (again): what couldn't be sent before says nothing about now.
  useEffect(() => { if (auth?.token) setMisses((m) => (m.size ? new Map() : m)); }, [auth?.token]);

  // The library's games that can go, by their Larry-Duet id (only on a coach's signed-in device).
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
      setSignedIn(null);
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

  const setMark = (id, entry) => dispatch({ type: 'setDuetGames', games: { [id]: entry } });

  // Requests written into the desk, marked as asked (`again`: a game's count of asks since it was turned down).
  const send = async (li, deskId, list, { pri = false, again = null } = {}) => {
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
      const all = {};
      for (const { g, req } of sent) all[g.id] = { a: req.at, s: g.moves.s, p: pri ? req.at : null, r: again };
      dispatch({ type: 'setDuetGames', games: all });
      setLook((l) => {
        if (!l?.rq) return l;
        const rq = new Map(l.rq);
        for (const { req } of sent) rq.set(req.id, req);
        return { ...l, rq };
      });
    }
    return sent.length;
  };

  // A delivery's packet, from its chapter: the one made at x (or the newest after it).
  const packetAt = async (li, studyId, chapterId, id, x) => {
    const body = await li.chapter(studyId, chapterId);
    const recs = markersOf(body, 'dzp').filter((r) => r.id === id && r.x >= x).sort((p, q) => (p.x === x ? -1 : q.x === x ? 1 : q.x - p.x));
    return recs[0] ? readPacket(recs[0]) : null;
  };
  // Kept on this device.
  const keep = async (a, id, P) => {
    const v = { x: P.x, P };
    setLayers((m) => new Map(m).set(id, v));
    const s = packets();
    if (s) await set(`${a.user.toLowerCase()}|${id}`, v, s).catch(() => {});
  };

  // The Mac's deliveries (its check-in lists them), each checked at the door
  // and kept here; and an analysis another of the coach's devices took in,
  // fetched for this one. A few a look.
  const receive = async (li, a, desk) => {
    const reviews = new Set(studies.current.reviews);
    const byId = new Map(gamesRef.current.map((g) => [g.id, g]));
    const all = duetGamesOf(stateRef.current.settings);
    const seenIds = new Set();
    const due = (desk.hb?.d ?? [])
      .filter(([id, x, studyId]) => byId.has(id) && reviews.has(studyId)
        && x > Math.max(all[id]?.x ?? 0, all[id]?.u ?? 0, all[id]?.f ?? 0))
      .sort((p, q) => q[1] - p[1])
      .filter(([id]) => (seenIds.has(id) ? false : seenIds.add(id)))
      .slice(0, PER_LOOK_IN);
    // taken in on another device, not here yet
    const missing = Object.entries(all)
      .filter(([id, m]) => byId.has(id) && m.x && m.c && !seenIds.has(id) && layersRef.current.get(id)?.x !== m.x)
      .slice(0, PER_LOOK_IN)
      .map(([id, m]) => { const [s, c] = m.c.split('/'); return [id, m.x, s, c, true]; });
    for (const [id, x, studyId, chapterId, known] of [...due, ...missing]) {
      if (!reviews.has(studyId)) continue;
      const g = byId.get(id);
      const now = Date.now();
      const read = await packetAt(li, studyId, chapterId, id, x);
      if (!read) continue; // not there yet: the next look
      const P = read.P;
      const verdict = read.bad ?? doorCheck(P, { moves: g.game.moves, me: g.side, account: a.user });
      const base = all[id] ? {} : { a: now, s: g.moves.s }; // a delivery for a game asked from elsewhere
      if (!verdict.ok) {
        if (!known) setMark(id, { ...base, f: P?.x ?? x, fc: verdict.code, ft: now });
        continue;
      }
      if (known && P.x !== x) continue;
      await keep(a, id, P);
      if (!known) setMark(id, { ...base, x: P.x, t: now, c: `${studyId}/${chapterId}`, d: null, w: null, r: null });
    }
  };

  // Larry-Duet's analysis off a game (on all the coach's devices): hidden, kept for Ask again.
  const undo = useCallback((game) => {
    const g = gamesRef.current.find((y) => y.game.id === game?.id);
    const m = g ? duetGamesOf(stateRef.current.settings)[g.id] : null;
    if (!g || !m?.x) return false;
    setMark(g.id, { u: m.x, ut: Date.now() });
    return true;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A look: the desk read, deliveries taken in, whatever is due sent.
  const lookNow = useCallback(() => queue(async () => {
    const a = readAuth();
    if (!a || !coach) return;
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
  }), [coach]); // eslint-disable-line react-hooks/exhaustive-deps

  // One game now — its button, or opened while it waits (pri: it goes first).
  // A pressed one that doesn't get to Lichess says so on the game's card: the
  // Mac's last answer stays there, and would read as its answer to this ask.
  const ask = useCallback((game, { pri = false } = {}) => queue(async () => {
    const miss = (e) => {
      if (!pri && game?.id) setMisses((m) => new Map(m).set(game.id, { at: Date.now(), text: askMiss(e) }));
      return false;
    };
    const a = readAuth();
    const g = gamesRef.current.find((x) => x.game.id === game?.id);
    if (!a) return miss('signin');
    if (!g) return miss('game');
    try {
      const li = makeLichess(a.token);
      const deskId = await deskOf(li, a);
      if (!deskId) return miss('desk');
      const marksNow = duetGamesOf(stateRef.current.settings);
      const again = againCount(g, marksNow[g.id], statusOf(g, marksNow, lookRef.current).key);
      if (!(await send(li, deskId, [g], { pri, again }))) return miss(null);
      setMisses((m) => { if (!m.has(game.id)) return m; const n = new Map(m); n.delete(game.id); return n; });
      return true;
    } catch (e) {
      failed(e);
      return miss(e);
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
    // The analysis to show with a game: on, kept here, of these very moves.
    const layerOf = (game) => {
      if (!auth) return null;
      const g = byGameId.get(game?.id);
      const m = g ? marks[g.id] : null;
      const v = g ? layers.get(g.id) : null;
      if (!m?.x || !v || v.x !== m.x || v.P.s !== g.moves.s) return null;
      if (Math.max(m.ut ?? 0, m.ft ?? 0) > (m.t ?? 0)) return null; // undone or refused since
      return v.P;
    };
    const counts = { games: games.length, sent: 0, left: 0, on: 0 };
    for (const g of games) {
      const m = marks[g.id];
      if (m?.s === g.moves.s) counts.sent += 1;
      else counts.left += 1;
      if (m?.t && m.t >= Math.max(m.ut ?? 0, m.ft ?? 0)) counts.on += 1;
    }
    return {
      coach,
      auth,
      look,
      looking,
      on,
      counts,
      room: look?.rq ? Math.max(0, DESK_ROOM - look.rq.size) : 0,
      lookNow,
      ask,
      prioritize,
      undo,
      layerOf,
      // Where a game stands (null: not one that goes, or Larry-Duet isn't set up here).
      statusFor: (game) => {
        if (!on) return null;
        const g = byGameId.get(game?.id);
        return g ? statusOf(g, marks, look, WHY, SAY) : null;
      },
      // Why the last ask pressed on it never left, in words; null once it's been asked since, from here or another device.
      missFor: (game) => {
        const miss = coach ? misses.get(game?.id) : null;
        const g = miss ? byGameId.get(game.id) : null;
        return miss && !((g && marks[g.id]?.a) > miss.at) ? miss.text : null;
      },
    };
  }, [coach, auth, look, looking, games, byGameId, marks, layers, misses, lookNow, ask, prioritize, undo]);

  return <DuetContext.Provider value={value}>{children}</DuetContext.Provider>;
}

// A game's Larry-Duet analysis to show with it, on the coach's device: null
// anywhere else (a student's app never has one).
export function useDuetLayer(game) {
  const duet = useDuet();
  return duet?.layerOf?.(game) ?? null;
}
