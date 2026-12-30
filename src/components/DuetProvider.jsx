import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import {
  createStore, setMany, entries, clear,
} from 'idb-keyval';
import { useStore } from '../store';
import { useMe } from '../lib/cloud/useMe';
import { useCloud } from '../lib/cloud/useCloud';
import { readAuth, clearAuth, AUTH_EVENT } from '../lib/duet/lichessAuth';
import { makeLichess, ourStudies } from '../lib/duet/lichessStudies';
import { readDesk, fnvHex, markersOf, WHY } from '../lib/duet/protocol';
import {
  libraryGames, gameMoves, planSend, updateSeen, requestFor, requestPgn, duetGamesOf, statusOf, againCount, askMiss,
  askMoment, wishesOf, upNext, stillToGo, DESK_ROOM, SETTLE_MS,
} from '../lib/duet/sending';
import {
  toFetch, findIn, ofStudy, fateOf, takenMark, refusedMark, lostMarks, tried, givenUp, newestOf, lastOf, wholeOf, ROWS_PER_LOOK,
} from '../lib/duet/receiving';
import {
  asked, standingOf, standingText, standingNote, lettersWhy,
} from '../lib/duet/standing';
import { readPacket, doorCheck, SAY } from '../lib/duet/door';
import {
  openItems, dismissedItems, reviewOpen, packetOf, accept as acceptInto, dismiss as dismissOf,
} from '../lib/duet/suggest';
import {
  unsigned, unnamed, tidy, gameNames, withoutName,
} from '../lib/duet/noName';
import { forgetRewrites } from '../lib/duet/rewrites';
import { peopleIn } from '../lib/duet/rewrite';
import { levelOf, levelToSend } from '../lib/duet/level';
import { recordsFor } from '../lib/gameReviewBridge';

// Larry-Duet, for the whole app (docs/2026-12-14-larry-duet-contract.md): a
// coach's feature: a student sees what the coach accepted, as the coach's
// review, and nothing else of it — not its name either, which comes off
// everything here (lib/duet/noName). Headless, mounted once; on a student's
// device it shows nothing, and only takes that name off reviews already there.
//
// On the coach's device signed in to Lichess (Settings → Larry-Duet), every
// few minutes while the app is open it reads Repertoire Lab's desk study:
//   · sending — the library's games that haven't gone yet: every game added
//     by hand, and the library already there once, newest first, as many at
//     a time as the desk has room for; one that couldn't be done, once more;
//     and before those, a player's games the coach wants next;
//   · receiving — every delivery of the Mac's there is, listed in its check-in
//     or not (lib/duet/receiving), each checked at the door, then kept
//     ON THIS DEVICE ONLY (IndexedDB, 'rl-duet'), and shown beside the game
//     on the coach's devices as suggestions (useSuggestions: Game Review, the
//     analysis board; useDuetLayer: a player's CLAMP and Tactics). Only what
//     the coach accepts is written into the game's review, which reaches a
//     linked student. Another of the coach's devices fetches it from Lichess.
// What was sent, added, refused or undone is kept in the coach's settings
// (settings.duetGames), which no student reads.
//
// The rules are in lib/duet (tested); this only wires them to Lichess and the store.

const DuetContext = createContext(null);
export const useDuet = () => useContext(DuetContext);

const LOOK_EVERY = 5 * 60e3;
const TICK = 20e3;
const STUDIES_FOR = 6 * 3600e3; // the studies' ids, read again after this
const SOON = 20e3; // the next look, when there's more to take in than one look reads
const CATCH_UP = 30e3; // a look waits this long at most for the account's settings
const FORGET = 30 * 864e5; // what's remembered of a delivery that can't be read, or a wish for a card that isn't here
const SEEN_KEY = 'rl.duet.seen';
const READ_KEY = 'rl.duet.read';

const loadSeen = () => {
  try { return new Map(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch { return new Map(); }
};
const keepSeen = (m) => { try { localStorage.setItem(SEEN_KEY, JSON.stringify([...m])); } catch { /* not kept: a game waits its settle again */ } };

// What this device has read of the account's reviews studies (lib/duet/
// receiving): { u: whose, w: { study: [chapters, newest, read at] }, t: {
// 'chapter|x': [tries, first, last] } — those it couldn't read }.
const loadRead = (user) => {
  try {
    const v = JSON.parse(localStorage.getItem(READ_KEY) || 'null');
    if (v?.u === user && v.w && v.t) return v;
  } catch { /* unreadable: as if nothing was read yet */ }
  return { u: user, w: {}, t: {} };
};
const keepRead = (v) => {
  const t = Object.fromEntries(Object.entries(v.t).filter(([, x]) => Date.now() - x[2] < FORGET));
  try { localStorage.setItem(READ_KEY, JSON.stringify({ ...v, t })); } catch { /* not kept: read again next time */ }
};

// The packets kept on this device, by account and game: { x, P, c }.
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
  const suggested = useRef(new WeakMap()); // game -> its suggestions, as last worked out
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
  const strangers = useRef(new Set()); // reviews studies the check-in names and the account's list doesn't have
  // Analyse next's requests on their way: { who: whose games, n: how many went, of }.
  const [sending, setSending] = useState(null);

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
      if (wasUser.current && !readAuth()) {
        const s = packets();
        forgetRewrites();
        if (s) clear(s).catch(() => {});
        try { localStorage.removeItem(READ_KEY); } catch { /* fine */ }
      }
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

  // The reviews kept before the name came off them (lib/duet/noName tidy): this
  // account's own copies, a student's included. Once this device is up to date
  // with its account — an older copy tidied here could bring back a review
  // since taken off — or right away where there's no account to sync with.
  const cloud = useCloud();
  const startedAt = useRef(Date.now());
  const upToDate = cloud.user
    ? cloud.status === 'idle' && (cloud.lastSync ?? 0) > startedAt.current
    : cloud.ready && cloud.lastAccount == null;
  const tidying = useRef({ layers: null, seen: null });

  // An app just opened, or back in front after a day: what it knows of the
  // coach's games — accepted, dismissed, asked for — may be older than the
  // account's until it has synced. A look waits for that, so that nothing old
  // is written over it; not for ever: there may be no signal for the account.
  const inFront = useRef(startedAt.current);
  const cloudRef = useRef(cloud);
  cloudRef.current = cloud;
  const caughtUp = () => {
    const c = cloudRef.current;
    return c.user ? c.status === 'idle' && (c.lastSync ?? 0) > inFront.current : c.ready;
  };
  const catchUp = async () => {
    const from = Date.now();
    while (!caughtUp() && Date.now() - from < CATCH_UP) await new Promise((r) => { setTimeout(r, 400); });
  };

  // The library's games that can go, by their Larry-Duet id (only on a coach's signed-in device).
  const games = useMemo(() => (auth ? libraryGames(state.players) : []), [auth, state.players]);
  const gamesRef = useRef(games);
  gamesRef.current = games;
  const byGameId = useMemo(() => new Map(games.map((g) => [g.game.id, g])), [games]);
  const marks = useMemo(() => duetGamesOf(state.settings), [state.settings]);
  const wishes = useMemo(() => wishesOf(state.settings), [state.settings]);

  useEffect(() => {
    if (!upToDate) return;
    // (an analysis new here can tell more of a game's comments apart: all looked at again)
    if (tidying.current.layers !== layers) tidying.current = { layers, seen: new WeakSet() };
    const packet = (game) => { const g = byGameId.get(game.id); return (g && layers.get(g.id)?.P) || null; };
    const list = tidy(state.players, { seen: tidying.current.seen, packetOf: packet });
    if (list.length) dispatch({ type: 'tidyReviews', list });
  }, [upToDate, state.players, layers, byGameId, dispatch]);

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

  const listStudies = async (li, a) => {
    const ours = ourStudies(await li.studies(a.user));
    studies.current = { user: a.user, desk: ours.desk[0] ?? null, reviews: ours.reviews, at: Date.now() };
  };
  // The desk's id (the account's studies read now and then), or null.
  const deskOf = async (li, a) => {
    const s = studies.current;
    if (!(s.user === a.user && s.desk && Date.now() - s.at < STUDIES_FOR)) await listStudies(li, a);
    return studies.current.desk;
  };

  const setMarks = (all) => dispatch({ type: 'setDuetGames', games: all });
  const setMark = (id, entry) => setMarks({ [id]: entry });
  const marksNow = () => duetGamesOf(stateRef.current.settings);
  // A mark with its new fields over it, as the store writes them (null: gone).
  const withFields = (mark, patch) => Object.fromEntries(Object.entries({ ...(mark ?? {}), ...patch }).filter(([, v]) => v != null));

  // What a student already knows, in the coach's words, sent with their games
  // to a Mac whose check-in says it reads it; never with the student's name.
  const levelFor = (g, hb) => (hb?.lv >= 1 && g.player.kind === 'student'
    ? levelToSend(levelOf(stateRef.current.settings, g.player.id), peopleIn(g.game, g.player, g.side).student) : '');

  // Requests written into the desk and marked as asked, a few at a time: list:
  // [{ g, pri, r }] (r: a game's count of asks since it was turned down);
  // marks: the games' as they are now; hb: the Mac's check-in; onSent(n): how
  // many so far. How many went: fewer than all when Lichess stopped taking
  // them, which is shown; it throws when it took none.
  const send = async (li, deskId, list, { marks: known, hb = null, onSent = null }) => {
    const a = readAuth();
    const by = fnvHex(`${a?.token ?? ''}${navigator.userAgent}`).slice(0, 6);
    let batch = [];
    const note = () => {
      if (!batch.length) return;
      const now = batch;
      batch = [];
      setMarks(Object.fromEntries(now.map(({ g, req, r }) => [g.id, { a: req.at, s: g.moves.s, p: req.pri ? req.at : null, r }])));
      setLook((l) => {
        if (!l?.rq) return l;
        const rq = new Map(l.rq);
        for (const { req } of now) rq.set(req.id, req);
        return { ...l, rq, n: (l.n ?? 0) + now.length };
      });
    };
    let last = 0;
    let n = 0;
    for (const { g, pri = false, r = null } of list) {
      const at = askMoment(g, known, { hb }, Math.max(Date.now(), last + 1));
      last = Math.max(last + 1, Date.now());
      const req = requestFor(g, { at, by, pri });
      try {
        await li.addChapter(deskId, requestPgn({ ...g, req, level: levelFor(g, hb) }));
      } catch (e) {
        note();
        if (!n) throw e;
        failed(e);
        return n;
      }
      batch.push({ g, req, r });
      n += 1;
      onSent?.(n);
      if (batch.length === 5) note();
    }
    note();
    return n;
  };

  // A chapter's deliveries, as they stand in it: [{ id, x, c, rec }].
  const deliveriesIn = (body, studyId, chapterId) => markersOf(body, 'dzp').map((rec) => ({
    id: rec.id, x: rec.x, c: chapterId, s: studyId, rec,
  }));
  // Analyses kept on this device: [[id, { x, P, c }]].
  const keep = async (a, list) => {
    if (!list.length) return;
    setLayers((m) => new Map([...m, ...list]));
    const s = packets();
    if (s) await setMany(list.map(([id, v]) => [`${a.user.toLowerCase()}|${id}`, v]), s).catch(() => {});
  };
  // A moment for the page between two that take a while to check.
  const breath = () => new Promise((r) => { setTimeout(r, 0); });

  // Everything the Mac has delivered that isn't here: what its check-in lists,
  // what fell off that list, and what another of the coach's devices took in
  // (lib/duet/receiving says which, and where to read it). Each is checked at
  // the door and kept here. The games' marks after it, and whether there's
  // nowhere left to look.
  const receive = async (li, a, desk) => {
    const list = gamesRef.current;
    const byId = new Map(list.map((g) => [g.id, g]));
    const held = new Map(layersRef.current);
    const read = loadRead(a.user);
    // The marks at this moment: the store's — another device's may arrive
    // while Lichess answers — with those written here that aren't in it yet.
    const mine = new Map();
    const age = (m) => Math.max(m?.a ?? 0, lastOf(m));
    const marksHere = () => {
      const out = marksNow();
      for (const [id, m] of mine) if (age(m) >= age(out[id])) out[id] = m;
      return out;
    };
    const write = (patches) => {
      if (!Object.keys(patches).length) return;
      const all = marksHere();
      setMarks(patches);
      for (const [id, p] of Object.entries(patches)) mine.set(id, withFields(all[id], p));
    };
    write(lostMarks({ games: list, marks: marksHere(), held, desk, now: Date.now() }));

    // Taken in, refused or left, each of them: { id, x, s, c, known, rec }.
    const takeIn = async (rows) => {
      const all = marksHere();
      const marked = {};
      const kept = [];
      let t0 = performance.now();
      for (const r of rows) {
        const g = byId.get(r.id);
        const got = readPacket(r.rec);
        const v = got.bad ?? doorCheck(got.P, { moves: g.game.moves, me: g.side, account: a.user });
        const now = Date.now();
        const it = { s: g.moves.s, x: r.x, rq: got.P?.rq ?? 0, c: `${r.s}/${r.c}`, code: v.code };
        const fate = fateOf({ ok: v.ok, code: v.code, known: r.known, x: r.x, rq: it.rq }, all[r.id]);
        if (fate === 'take') {
          kept.push([r.id, { x: r.x, P: got.P, c: it.c }]);
          if (!r.known) marked[r.id] = takenMark(all[r.id], it, now);
        } else if (fate === 'refuse') marked[r.id] = refusedMark(all[r.id], it, now);
        else read.t = tried(read.t, r, now);
        if (performance.now() - t0 > 12) { await breath(); t0 = performance.now(); }
      }
      for (const [id, v] of kept) held.set(id, v);
      await keep(a, kept);
      // Not over what another device noted of the same one meanwhile.
      const now = marksHere();
      write(Object.fromEntries(Object.entries(marked).filter(([id, m]) => newestOf(now[id]) < (m.x ?? m.f))));
    };
    // One that isn't where it should be: looked for again next time, until it's
    // given up on — then its game says so, unless another device has it.
    const missed = (r) => {
      const now = Date.now();
      read.t = tried(read.t, r, now);
      const m = marksHere()[r.id];
      if (!r.known && givenUp(read.t, r) && newestOf(m) < r.x) write({ [r.id]: refusedMark(m, { s: byId.get(r.id).moves.s, x: r.x, code: 'unread' }, now) });
    };
    // Lichess couldn't give one of them: the rest are read all the same, and
    // it's tried again. Not when it asks for a rest, or the sign-in is over.
    let trouble = null;
    const or = (nothing) => (e) => {
      if (e?.status === 401 || e?.status === 429) throw e;
      trouble = e;
      return nothing;
    };

    const plan = () => toFetch({
      games: list, marks: marksHere(), held, desk, studies: studies.current.reviews, read, now: Date.now(),
    });
    let p = plan();
    if (p.strangers.some((s) => !strangers.current.has(s))) { // a reviews study newer than the list here
      for (const s of p.strangers) strangers.current.add(s);
      await listStudies(li, a);
      p = plan();
    }
    const single = [...p.rows];
    try {
      for (const { s, rows } of p.whole) {
        const got = await li.whole(s).catch(or({ chapters: [], all: false }));
        if (!got) studies.current.at = 0; // gone: the account's list again, next time
        const here = (got?.chapters ?? []).flatMap((ch) => deliveriesIn(ch.body, s, ch.chapterId));
        await takeIn(ofStudy(here, { games: list, marks: marksHere(), held }));
        if (got?.all) for (const r of rows) if (!findIn(here, r)) missed(r);
        // Cut off, or nothing at all: what came counts, what's listed of the
        // rest is read one by one, and it's read whole again — a few times, no
        // more: nothing waits for it after that.
        if (!got?.all) {
          if (got) single.push(...rows.filter((r) => !findIn(here, r)));
          read.t = tried(read.t, wholeOf(s), Date.now());
          if (!givenUp(read.t, wholeOf(s))) continue;
        }
        const part = desk.hb?.parts?.find((q) => q[0] === s);
        read.w = { ...read.w, [s]: part ? [part[1], part[2], Date.now()] : [got?.chapters.length ?? 0, Math.max(0, ...here.map((r) => r.x)), Date.now()] };
      }
      for (const r of single.slice(0, ROWS_PER_LOOK)) {
        const body = await li.chapter(r.s, r.c).catch(or(null));
        const it = findIn(deliveriesIn(body ?? '', r.s, r.c), r);
        if (it) await takeIn([{ ...it, known: r.known }]);
        else if (body === null) read.t = tried(read.t, r, Date.now());
        else missed(r);
      }
    } finally {
      keepRead(read);
    }
    if (trouble) failed(trouble);
    if (p.more || single.length > ROWS_PER_LOOK) wantAt.current = Date.now() + SOON;
    return { marks: marksHere(), searched: !plan().whole.length };
  };

  // Larry-Duet's analysis off a game (on all the coach's devices): hidden, kept for Ask again.
  const undo = useCallback((game) => {
    const g = gamesRef.current.find((y) => y.game.id === game?.id);
    const m = g ? marksNow()[g.id] : null;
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
      await catchUp();
      const li = makeLichess(a.token);
      const deskId = await deskOf(li, a);
      if (!deskId) { setLook({ desk: false, at: Date.now() }); return; }
      const desk = readDesk(await li.chapters(deskId));
      setLook((l) => ({
        desk: true, deskId, ...desk, at: Date.now(), searched: Boolean(l?.searched && l.hb?.at === desk.hb?.at),
      }));
      seen.current = updateSeen(seen.current, gamesRef.current, Date.now());
      keepSeen(seen.current);
      const got = await receive(li, a, desk);
      if (got.searched) { desk.searched = true; setLook((l) => l && { ...l, searched: true }); }
      if (desk.pz?.on === 1) return; // reviews paused: nothing sent
      // What this library doesn't know was asked may be there already: not
      // asked for (again) before every study was looked through.
      const wanted = wishesOf(stateRef.current.settings);
      const list = got.searched
        ? planSend({ games: gamesRef.current, marks: got.marks, desk, seen: seen.current, now: Date.now(), wishes: wanted }) : [];
      const first = list.filter((x) => x.pri);
      if (first.length) {
        const whose = first.map((x) => x.g.player.id);
        const show = (n) => {
          const who = whose[Math.min(n, whose.length - 1)];
          setSending({ who, n: whose.slice(0, n).filter((w) => w === who).length, of: whose.filter((w) => w === who).length });
        };
        show(0);
        await send(li, deskId, first, { marks: got.marks, hb: desk.hb, onSent: show });
      }
      const rest = list.filter((x) => !x.pri);
      if (rest.length) await send(li, deskId, rest, { marks: got.marks, hb: desk.hb });
    } catch (e) {
      failed(e);
    } finally {
      setLooking(false);
      setSending(null);
    }
  }), [coach]); // eslint-disable-line react-hooks/exhaustive-deps

  // Analyse next has done its part for a player once all their games that wait
  // have gone to the front (on whichever device sent them). A card that isn't
  // here may still be on its way from the device where it was pressed.
  useEffect(() => {
    if (!auth || !look?.desk || !look.searched) return;
    for (const [who, at] of Object.entries(wishes)) {
      const here = state.players.some((p) => p.id === who);
      if (here ? !stillToGo(games, marks, look, who, at).length : Date.now() - at > FORGET) {
        dispatch({ type: 'setDuetNext', playerId: who, at: null });
      }
    }
  }, [auth, look, wishes, games, marks, state.players, dispatch]);

  // Analyse next: this player's waiting games to the front of the Mac's line,
  // those that couldn't be done with them. What the desk has no room for now
  // goes in later looks.
  const analyseNext = useCallback((player) => {
    if (!player?.id) return;
    dispatch({ type: 'setDuetNext', playerId: player.id, at: Date.now() });
    lookNow();
  }, [dispatch, lookNow]);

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
      const now = marksNow();
      const r = againCount(g, now[g.id], statusOf(g, now, lookRef.current).key);
      if (!(await send(li, deskId, [{ g, pri, r }], { marks: now, hb: lookRef.current?.hb }))) return miss(null);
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
    const now = marksNow();
    const m = now[g.id];
    const st = statusOf(g, now, look);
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
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      inFront.current = Date.now(); // (the account syncs now: catchUp)
      if (Date.now() - lastLook.current >= LOOK_EVERY) lookNow();
    };
    document.addEventListener('visibilitychange', back);
    return () => { clearTimeout(first); clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, [auth?.token]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo(() => {
    const on = Boolean(auth && look?.desk);
    // A game's whole analysis: on, kept here, of these very moves — without the
    // name, the same object each time for the same delivery.
    const deliveryOf = (game) => {
      if (!auth) return null;
      const g = byGameId.get(game?.id);
      const m = g ? marks[g.id] : null;
      const v = g ? layers.get(g.id) : null;
      if (!m?.x || !v || v.x !== m.x || v.P.s !== g.moves.s) return null;
      if (Math.max(m.ut ?? 0, m.ft ?? 0) > (m.t ?? 0)) return null; // undone or refused since
      return unsigned(v.P, gameNames(g.game, g.player));
    };
    // What of it is still a suggestion (lib/duet/suggest): beside the game's
    // review as it is now, without what the coach accepted or dismissed. Kept by the game,
    // which is a new object whenever anything on it changes.
    const suggestionsFor = (game) => {
      const P = deliveryOf(game);
      if (!P) return null;
      const g = byGameId.get(game.id);
      const mark = marks[g.id];
      const was = suggested.current.get(g.game);
      if (was && was.P === P && was.kind === g.player.kind && was.d === mark.d && was.y === mark.y && was.n === mark.n) return was.v;
      const names = gameNames(g.game, g.player);
      const records = unnamed(recordsFor(g.game, g.player), names);
      const items = openItems(P, records?.an, mark);
      const v = {
        P, mark, names, records, items, dismissed: dismissedItems(P, records?.an, mark).length, review: reviewOpen(P, records, mark), packet: packetOf(P, items),
      };
      suggested.current.set(g.game, { P, kind: g.player.kind, d: mark.d, y: mark.y, n: mark.n, v });
      return v;
    };
    // The analysis to show with a game: what of it isn't in its review yet.
    const layerOf = (game) => suggestionsFor(game)?.packet ?? null;
    const counts = { games: games.length, sent: 0, left: 0, on: 0 };
    for (const g of games) {
      const m = marks[g.id];
      if (m?.s === g.moves.s) counts.sent += 1;
      else counts.left += 1;
      if (m?.t && m.t >= Math.max(m.ut ?? 0, m.ft ?? 0)) counts.on += 1;
    }
    // The coach works with Larry-Duet: here, or on another device (its marks say).
    const uses = coach && (on || Object.keys(marks).length > 0);
    const seenFrom = on ? look : null;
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
      analyseNext,
      undo,
      layerOf,
      suggestionsFor,
      // How a player's games stand, for their page (lib/duet/standing): the
      // counts, in words, what holds them up; next: how many Analyse next
      // would move; left: how many it still has to; sending: as they go.
      standingFor: (player) => {
        const s = uses && player ? standingOf(player.games, marks, seenFrom) : null;
        if (!s?.games) return null;
        const theirs = on ? games.filter((g) => g.player.id === player.id) : [];
        const at = wishes[player.id];
        return {
          ...s,
          text: standingText(s),
          note: standingNote(s, { auth, look, now: Date.now() }),
          next: at ? 0 : upNext(theirs, marks, look).length,
          left: at ? stillToGo(theirs, marks, look, player.id, at).length : 0,
          sending: sending?.who === player.id ? sending : null,
        };
      },
      // Why a game's CLAMP letters are empty, on its card ('' where there's nothing to say).
      lettersWhy: (game, whose) => {
        if (!uses) return '';
        const moves = gameMoves(game);
        const key = moves.ok ? statusOf(asked(game, moves), marks, seenFrom).key : 'none';
        const P = key === 'added' ? deliveryOf(game) : null;
        return lettersWhy({
          key, moves, whose, found: P?.mk.k.length > 0, where: P ? null : !auth ? 'signin' : look?.desk === false ? 'account' : 'fetch',
        });
      },
      // What the coach has accepted or dismissed of it, remembered (lib/duet/suggest's marks).
      remember: (game, mark) => {
        const g = byGameId.get(game?.id);
        if (g) dispatch({ type: 'setDuetGames', games: { [g.id]: mark } });
      },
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
  }, [coach, auth, look, looking, games, byGameId, marks, wishes, sending, layers, misses, lookNow, ask, prioritize, analyseNext, undo]); // eslint-disable-line react-hooks/exhaustive-deps

  return <DuetContext.Provider value={value}>{children}</DuetContext.Provider>;
}

// A game's suggestions, on a screen that can put them in its review (Game
// Review, the analysis board): null where there are none to give (a student's
// app, a device not signed in, a game without an analysis).
//   read()  — the game's review records as they are there this moment
//   write(records) — keeps them, as the screen keeps the coach's own changes
//                    (and sends them to a linked student); false: it couldn't;
//                    else the records as kept, where the screen lays them out anew
// accept('all' | 'review' | [ids]) → { took, left } or null; accept('review',
// { text }): a version of it rewritten for the student; dismiss([ids]);
// bringBack() (all those dismissed). The last one accepted or dismissed can be
// undone until something else is changed on the game: undo is null then.
export function useSuggestions(game, { read, write }) {
  const duet = useDuet();
  const s = duet?.suggestionsFor?.(game) ?? null;
  const [last, setLast] = useState(null);
  const text = (r) => `${r?.an ?? ''}|${r?.lr ?? ''}`;
  // What's remembered, with what was pressed since the last draw: two quick
  // presses each count.
  const ahead = useRef(null);
  if (!s) return null;
  const markNow = () => (ahead.current?.from === s.mark ? ahead.current.mark : s.mark);
  const remember = (patch) => {
    ahead.current = { from: s.mark, mark: { ...markNow(), ...patch } };
    duet.remember(game, patch);
  };
  const dismiss = (ids) => {
    const mark = markNow();
    const records = read();
    const r = dismissOf(records, s.P, mark, ids);
    if (!r) return;
    remember(r.mark);
    setLast({ game: game.id, after: text(records), was: { n: mark.n ?? null }, which: 'dismiss', took: r.took, left: 0 });
  };
  const bringBack = () => { remember({ n: null }); setLast(null); };
  const accept = (which, { text: own = null } = {}) => {
    const mark = markNow();
    const before = read();
    const r = acceptInto(before, s.P, mark, which, own == null ? {} : { text: withoutName(own, s.names, { title: true }) });
    if (!r) return null;
    let kept = r.records;
    if (r.took) {
      const w = write(r.records);
      if (w === false) return { took: 0, left: r.took + r.left };
      if (w && typeof w === 'object') kept = w;
      remember(r.mark);
    }
    setLast({
      game: game.id, before, after: text(kept), was: { d: mark.d ?? null, y: mark.y ?? null }, which, took: r.took, left: r.left, rewrite: own != null,
    });
    return { took: r.took, left: r.left };
  };
  const here = last && last.game === game.id && last.after === text(s.records) ? last : null;
  const undo = here?.took ? () => {
    if (here.which === 'dismiss') { remember(here.was); setLast(null); return; }
    if (text(read()) !== here.after) { setLast(null); return; } // changed this moment: the change stays
    if (write(here.before ?? { note: '', an: '' }) === false) return;
    remember(here.was);
    setLast(null);
  } : null;
  return {
    ...s, accept, dismiss, bringBack, undo, last: here ? { which: here.which, took: here.took, left: here.left, rewrite: here.rewrite } : null,
  };
}

// A game's Larry-Duet analysis to show with it, on the coach's device: null
// anywhere else (a student's app never has one). Only what isn't in the
// game's review yet: an accepted mark is the review's.
export function useDuetLayer(game) {
  const duet = useDuet();
  return duet?.layerOf?.(game) ?? null;
}
