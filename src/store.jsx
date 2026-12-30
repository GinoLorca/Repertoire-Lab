import React, { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { get, set } from 'idb-keyval';
import { movetextToLines, validateLine } from './lib/pgn';
import { setCustomSounds, setVolume, setSoundSkin, primeSounds } from './lib/sound';
import { defaultMonsterId } from './lib/monsters';
import { DEFAULT_SETTINGS } from './lib/settingsDefaults';
import { watchSystemTheme } from './lib/theme';
import { mergeLinkedGames, undoCoachChanges } from './lib/cloud/gameLink';
import { foldInFlight } from './lib/cloud/merge3';
import { stampChanges } from './lib/settingStamps';
import { withWish } from './lib/duet/sending';
import {
  sendLines, makeSub, leaveFolder, withFolderMates,
} from './lib/subVariations';
import { arrangeTop, arrangeFolder, gatherIntoFolder } from './lib/chapterOrder';
import { sendToChapter } from './lib/chapterTransfer';
import { curateInto, reorganise } from './lib/curate';
import { collectionPlan } from './lib/collectionCopy';
import { giveInto } from './lib/give';
import { withSpot } from './lib/videoSpots';
import {
  videosOf, addVideo, replaceVideo, removeVideo, withVideoCloud, withVideoTitle, linkLine,
} from './lib/chapterVideos';
import { kidArtwork, kidArtForStudents, isKidArt } from './lib/kidArtwork';
import { cleanGameReview, sameGameReview } from './lib/analysisDoc';
import { tidied } from './lib/duet/noName';
import { withLevel } from './lib/duet/level';
import { parseMarks, withText, withMarks } from './lib/marks';
import { canonicalStartFen, fen4 } from './lib/startPos';
import {
  addPosition, renamePosition, setFolder, movePosition,
  recyclePositions, folderOrderFor, withFolderOrder,
} from './lib/savedPositions';
import { cleanDrill } from './lib/drills';
import { moveFolder, moveFolderInOrder, arrangeItems } from './lib/folderTree';
import { startReview, touchReview, endReview } from './lib/reviewsInProgress';
import { loadSession, splitDrafts } from './lib/session';

const STORAGE_KEY = 'repertoire-lab-state-v1';

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

// ---------- Seed data (Caro-Kann Fantasy chapter from the reference screenshots) ----------

function seedVariation(name, movetext) {
  const line = movetextToLines(movetext)[0] ?? { moves: [], comments: {} };
  const result = validateLine(line.moves);
  return {
    id: uid(),
    name,
    moves: result.ok ? result.moves : [],
    comments: line.comments ?? {},
    learned: false,
    srs: null,
  };
}

export { DEFAULT_SETTINGS };

export function emptyState() {
  return {
    openings: [],
    players: [],
    // Your own game categories, for openings the repertoire doesn't cover.
    categories: [],
    // Hand-picked practice sets, cutting across whatever openings/chapters
    // the lines actually live in — see the Playlists cases below.
    playlists: [],
    // The Lab: saved analysis sessions — notes, the moves, and the arrows and
    // highlights drawn on each position. Independent of the repertoire, but a
    // session started from a repertoire line remembers where it came from.
    labEntries: [],
    // The Analysis board's unsaved, in-progress session — see 'setAnalysisDraft'.
    analysisDraft: null,
    // Any other analysis board's work (a game, a line, a Lab entry), under
    // what it's the board of — see AnalysisView and lib/session.js. This
    // device's own, like analysisDraft: never synced.
    analysisSessionDraft: null,
    // The same two for Studio, a board of its own: what's on it never shows
    // up on the analysis board, or the other way round.
    studioDraft: null,
    studioSessionDraft: null,
    // Board Editor positions saved for reuse — an endgame set up for a class,
    // a recurring structure, whatever's worth not rebuilding by hand again.
    // One filed for a student carries their card id as ownerId, and its
    // folder is one of that student's lessons (lib/savedPositions.js).
    savedPositions: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

// Kept for reference — the app now starts empty so it's ready to share.
// eslint-disable-next-line no-unused-vars
function demoState() {
  return {
    openings: [
      {
        id: uid(),
        name: 'Caro-Kann',
        color: 'black',
        chapters: [
          {
            id: uid(),
            name: '4a) Caro-Kann: Fantasy Variation',
            variations: [
              seedVariation('Caro-Kann Fantasy Variation: 5.dxe5',
                '1.e4 c6 2.d4 d5 3.f3 dxe4 4.fxe4 e5 5.dxe5 Qh4+'),
              seedVariation('Caro-Kann Fantasy Variation: 5.Nf3 with 7.Bxf7+',
                '1.e4 c6 2.d4 d5 3.f3 dxe4 4.fxe4 e5 5.Nf3 Bg4 6.Bc4 Nd7 7.Bxf7+ Kxf7 8.Ng5+ Qxg5 9.Bxg5 Bxd1 10.Kxd1 exd4'),
              seedVariation('Caro-Kann Fantasy Variation: 5.Nf3 with 7.c3',
                '1.e4 c6 2.d4 d5 3.f3 dxe4 4.fxe4 e5 5.Nf3 Bg4 6.Bc4 Nd7 7.c3 Bd6 8.Qb3 Qe7 9.Qxb7 Rb8 10.Qxc6 Bxf3 11.gxf3 Ngf6'),
              seedVariation('Caro-Kann Fantasy Variation: 5.Nf3 with 7.O-O',
                '1.e4 c6 2.d4 d5 3.f3 dxe4 4.fxe4 e5 5.Nf3 Bg4 6.Bc4 Nd7 7.O-O Ngf6 8.dxe5 Bxf3 9.Qxf3 Nxe5 10.Qb3 Qd4+ 11.Kh1 Qxc4 12.Qxc4 Nxc4'),
            ].filter((v) => v.moves.length > 0),
          },
        ],
      },
    ],
    players: [],
    settings: { anthropicKey: '', ocrEngine: 'tesseract' },
  };
}

// ---------- Reducer ----------

// The part of the state that syncs — the analysis draft and the like are
// this device's own. Kept in step with syncableHash in lib/cloud/useCloud.js.
const syncableJson = (st) => JSON.stringify({
  openings: st?.openings, players: st?.players, categories: st?.categories,
  playlists: st?.playlists, labEntries: st?.labEntries,
  savedPositions: st?.savedPositions, settings: st?.settings,
});

function findOpening(state, openingId) {
  return state.openings.find((o) => o.id === openingId);
}

// (As mapPlayer below: nothing changed is the same state.)
function mapOpening(state, openingId, fn) {
  let changed = false;
  const openings = state.openings.map((o) => {
    if (o.id !== openingId) return o;
    const next = fn(o);
    if (next !== o) changed = true;
    return next;
  });
  return changed ? { ...state, openings } : state;
}

// (A chapter `fn` hands back as it was leaves the opening — and so the state
// — as it was: nothing to redraw, save or sync.)
function mapChapter(state, openingId, chapterId, fn) {
  return mapOpening(state, openingId, (o) => {
    let changed = false;
    const chapters = o.chapters.map((c) => {
      if (c.id !== chapterId) return c;
      const next = fn(c);
      if (next !== c) changed = true;
      return next;
    });
    return changed ? { ...o, chapters } : o;
  });
}

// ---------- Ordering helpers ----------

const swap = (arr, i, j) => {
  const next = [...arr];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
};

function moveInArray(arr, id, dir) {
  const i = arr.findIndex((x) => x.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= arr.length) return arr;
  return swap(arr, i, j);
}

// Chapters live in one flat array but display grouped by section/sub-section,
// so a chapter only moves past its neighbours inside the same group.
const groupKey = (c) => `${c.section ?? ''}|${c.subsection ?? ''}`;

function moveChapterInGroup(chapters, chapterId, dir) {
  const i = chapters.findIndex((c) => c.id === chapterId);
  if (i < 0) return chapters;
  const key = groupKey(chapters[i]);
  for (let j = i + dir; j >= 0 && j < chapters.length; j += dir) {
    if (groupKey(chapters[j]) === key) return swap(chapters, i, j);
  }
  return chapters;
}

// Groups keep first-appearance order; moving one shifts its whole block.
function orderedGroups(chapters) {
  const groups = [];
  const index = new Map();
  for (const c of chapters) {
    const key = groupKey(c);
    if (!index.has(key)) {
      index.set(key, groups.length);
      groups.push({ key, items: [] });
    }
    groups[index.get(key)].items.push(c);
  }
  return groups;
}

function moveGroup(chapters, key, dir) {
  const groups = orderedGroups(chapters);
  const i = groups.findIndex((g) => g.key === key);
  if (i < 0) return chapters;
  // A sub-variation moves among the sub-variations of its own folder — past
  // the next one of them, not past whatever group happens to sit next to it
  // in the flat list (another folder's, which changed nothing on screen or
  // moved a whole folder). The chapter the folder is of stays first.
  const bar = key.indexOf('|');
  const section = key.slice(0, bar);
  if (section && key.slice(bar + 1)) {
    let j = i + dir;
    while (j >= 0 && j < groups.length && !groups[j].key.startsWith(`${section}|`)) j += dir;
    if (j < 0 || j >= groups.length || groups[j].key === `${section}|`) return chapters;
    return swapGroups(chapters, groups[i], groups[j], dir);
  }
  const j = i + dir;
  if (j < 0 || j >= groups.length) return chapters;
  return swapGroups(chapters, groups[i], groups[j], dir);
}

// Two groups trade places using only the slots their own chapters hold —
// rebuilding the whole array group by group would gather every loose chapter
// of the opening into one block, scrambling an arrangement made by hand.
function swapGroups(chapters, moving, other, dir) {
  const ids = new Set([...moving.items, ...other.items].map((c) => c.id));
  const sequence = dir < 0 ? [...moving.items, ...other.items] : [...other.items, ...moving.items];
  let next = 0;
  return chapters.map((c) => (ids.has(c.id) ? sequence[next++] : c));
}

// Actions on one line name the chapter it was in when the screen was drawn.
// A line can move chapter underneath that — sent to a sub-variation, here or
// on another device while a practice session stayed open — and the action
// would then find nothing and quietly do nothing (a practice result lost).
// So an action whose chapter no longer holds its line is pointed at the
// chapter that does.
const FOLLOWS_LINE = new Set([
  'recordPractice', 'toggleStar', 'setVariationTags', 'setMoveBadge', 'setMoveComment', 'setMoveMarks',
  'renameVariation', 'setVariationTimestamp', 'deleteVariation', 'moveVariation', 'addToPlaylist',
]);
function followLine(state, action) {
  const opening = state?.openings?.find((o) => o.id === action.openingId);
  const chapter = opening?.chapters.find((c) => c.id === action.chapterId);
  if (chapter?.variations.some((v) => v.id === action.variationId)) return action;
  for (const o of state?.openings ?? []) {
    const home = o.chapters.find((c) => c.variations.some((v) => v.id === action.variationId));
    if (home) return { ...action, openingId: o.id, chapterId: home.id };
  }
  return action;
}

// Nothing changed — the card isn't there, or `fn` handed it back as it was —
// is the state as it was, the very same: leaving a student's page ("mark
// their new games seen") used to count as a change every time, redrawing
// every screen and saving the whole library again for nothing.
function mapPlayer(state, playerId, fn) {
  let changed = false;
  const players = state.players.map((p) => {
    if (p.id !== playerId) return p;
    const next = fn(p);
    if (next !== p) changed = true;
    return next;
  });
  return changed ? { ...state, players } : state;
}

// Every action that edits a game as a person would — as opposed to sync or a
// restore, which carry games in from elsewhere and must leave their
// timestamps exactly as they were.
const GAME_EDITS = new Set([
  'setGameCategory', 'setGameNotes', 'setGameMoveComment', 'setGameMoveBadge',
  'setGameBadges', 'setGameComments', 'setGameAnnotations', 'setGameTree',
  'setGameFlags', 'setGameTags', 'setGamePhoto', 'moveGameToPlayer',
  'addGame', 'updateGame', 'renameGame', 'undoCoachChanges',
  'mergeGameAnalysis', 'setGameReview', 'setGameReviewRecords',
]);

// Games carry `updatedAt`: when anyone last changed them, on any device. It's
// what settles a clash when the same game was edited in two places — the
// coach's copy against the student's, or the Mac's against the iPad's — see
// lib/cloud/merge3.js. Stamped here, once, rather than in each of fifteen
// reducer cases: a game an action changed is a new object (every case above
// updates immutably), so identity is enough to tell which ones.
function stampEditedGames(before, after) {
  if (before === after || !after?.players) return after;
  const old = new Map();
  for (const p of before?.players ?? []) for (const g of p.games ?? []) old.set(g.id, g);
  const now = Date.now();
  let changed = false;
  const players = after.players.map((p) => {
    let touched = false;
    const games = (p.games ?? []).map((g) => {
      if (old.get(g.id) === g) return g;
      touched = true;
      return { ...g, updatedAt: now };
    });
    if (!touched) return p;
    changed = true;
    return { ...p, games };
  });
  return changed ? { ...after, players } : after;
}

function reducer(state, incoming) {
  const action = FOLLOWS_LINE.has(incoming.type) && incoming.variationId ? followLine(state, incoming) : incoming;
  // Before the saved library has loaded there is nothing to act on — and the
  // sync and the coach-games listeners can wake up before it has. Only the
  // load itself applies.
  if (state == null && action.type !== 'hydrate') return state;
  const next = reduce(state, action);
  const out = GAME_EDITS.has(action.type) ? stampEditedGames(state, next) : next;
  // A setting changed by something done here is stamped with when
  // (lib/settingStamps): it's what lets the sync tell a decision from a
  // device's older copy. Settings that only arrived — the saved library
  // loading, a sync landing — keep the stamps they came with.
  if (!state || !out || out.settings === state.settings || ARRIVALS.has(action.type)) return out;
  const settings = stampChanges(state.settings, out.settings);
  return settings === out.settings ? out : { ...out, settings };
}
const ARRIVALS = new Set(['hydrate', 'syncResult', 'setSyncGen']);

function reduce(state, action) {
  switch (action.type) {
    // Which sync this state came from — see syncOnce in lib/cloud/sync.js.
    // Its own action so that recording it doesn't replace anything a view is
    // holding on to.
    case 'setSyncGen':
      return state.syncGen === action.syncGen ? state : { ...state, syncGen: action.syncGen };
    // A finished sync. It started from `started`; anything done here since
    // is folded back over its result, with `started` as the common ancestor,
    // and goes out on the next sync. Done here rather than by the caller so
    // it's measured against the state as it really is at this moment.
    case 'syncResult': {
      const next = foldInFlight(action.started, state, action.synced);
      // Nothing of substance changed: only record the sync's generation (it
      // entitles the next sync to read "missing here" as "deleted here"),
      // so no view restarts — mid-practice included.
      if (syncableJson(next) === syncableJson(state)) {
        return next.syncGen === state.syncGen ? state : { ...state, syncGen: next.syncGen };
      }
      return reducer(state, { type: 'hydrate', state: next });
    }
    case 'hydrate': {
      // Older saved states may predate newer top-level fields.
      const next = {
        ...action.state,
        players: action.state.players ?? [],
        categories: action.state.categories ?? [],
        playlists: action.state.playlists ?? [],
        labEntries: action.state.labEntries ?? [],
      };
      // Once: students' openings swap the coach's artwork they were copied
      // with for their kid cards (lib/kidArtwork.js). Remembered in settings,
      // which sync, so a picture put on one deliberately later is kept.
      if (next.settings?.kidArtDone || !Array.isArray(next.openings)) return next;
      return {
        ...next,
        openings: kidArtForStudents(next.openings),
        settings: { ...(next.settings ?? {}), kidArtDone: true },
      };
    }
    // ---------- Handing a repertoire to students ----------
    // A coach's students often play the coach's own lines. This copies chosen
    // openings onto one or more students, with the moves and the teaching
    // intact but the progress reset — recall is the student's own, and
    // inheriting someone else's schedule would tell the trainer they already
    // know lines they've never seen.
    //
    // Openings and chapters already there by name are merged into rather than
    // duplicated, so re-sending an updated repertoire tops it up instead of
    // leaving two copies side by side.
    case 'copyOpeningsToPlayers': {
      // The selection is a set of individual lines, which is the finest thing a
      // coach might want to hand over — one line, a chapter's worth, or a whole
      // opening are all just different sized sets of the same unit.
      const wanted = new Set(action.variationIds ?? []);
      if (wanted.size === 0) return state;

      // A real copy, not a shared reference. The arrays and objects inside a
      // variation have to be cloned too: spreading the variation alone would
      // leave the student's moves, comments and badges pointing at the coach's,
      // so editing one repertoire could reach into the other. The two are
      // separate from this moment on — nothing done to either side touches the
      // other again.
      // `themes: 'none'`: the lines come without their themes (a collection
      // copied — copyCollection — brings its own and nothing else).
      const keepThemes = action.themes !== 'none';
      const fresh = (variation) => ({
        ...variation,
        id: uid(),
        moves: [...(variation.moves ?? [])],
        comments: { ...(variation.comments ?? {}) },
        badges: { ...(variation.badges ?? {}) },
        tags: keepThemes ? [...(variation.tags ?? [])] : [],
        learned: false,
        srs: null,
        starred: false,
      });
      const freshChapter = (chapter, courseIds) => ({
        ...chapter,
        id: uid(),
        tags: keepThemes ? [...(chapter.tags ?? [])] : [],
        courseId: chapter.courseId ? (courseIds.get(chapter.courseId) ?? null) : null,
        variations: chapter.variations.map(fresh),
        starred: false,
      });
      const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

      let openings = state.openings;
      for (const targetId of action.playerIds) {
        // Only the openings that actually hold a selected line, trimmed to just
        // those lines.
        // From your repertoire, or another student's — never from theirs.
        const sources = openings
          .filter((o) => (o.ownerId ?? null) !== targetId)
          .map((o) => ({
            ...o,
            chapters: o.chapters
              .map((c) => ({ ...c, variations: c.variations.filter((v) => wanted.has(v.id)) }))
              .filter((c) => c.variations.length > 0),
          }))
          .filter((o) => o.chapters.length > 0);

        for (const source of sources) {
          const existing = openings.find((o) => (o.ownerId ?? null) === targetId
            && sameName(o.name, source.name));

          const courseIds = new Map();
          if (!existing) {
            // Into your own library (targetId null: a student's collection
            // copied to yours), no kid card: your openings' covers are yours.
            const toMe = targetId == null;
            const courses = (source.courses ?? []).map((c) => {
              const id = uid();
              courseIds.set(c.id, id);
              // Never the coach's own pictures: a kid card for a cover.
              return { ...c, id, artwork: c.artwork && !toMe ? kidArtwork(c.name) : null };
            });
            openings = [...openings, {
              ...source,
              id: uid(),
              ownerId: targetId,
              tags: keepThemes ? [...(source.tags ?? [])] : [],
              artwork: toMe ? null : kidArtwork(source.name),
              starred: false,
              courses,
              chapters: source.chapters.map((ch) => freshChapter(ch, courseIds)),
            }];
            continue;
          }

          // Courses the student doesn't have yet, so a chapter arriving under
          // one still lands in the right place.
          const addedCourses = [];
          for (const c of source.courses ?? []) {
            const match = (existing.courses ?? []).find((e) => sameName(e.name, c.name));
            if (match) { courseIds.set(c.id, match.id); continue; }
            const id = uid();
            courseIds.set(c.id, id);
            addedCourses.push({ ...c, id, artwork: c.artwork && targetId != null ? kidArtwork(c.name) : null });
          }

          // Chapter by chapter: a chapter they don't have arrives whole; one
          // they do have gains only the lines whose names aren't in it yet.
          // Anything they've already got is left exactly as it is, so a
          // student's own work on a line is never overwritten by a re-send.
          const newChapters = [];
          let chapters = existing.chapters;
          // A line the student already has anywhere in this opening — the
          // same name and moves — isn't sent again: after the coach moves
          // lines to a sub-variation, a re-send would otherwise hand the
          // student a second copy in the new chapter.
          // (Where it starts counts too: the same moves from a set-up
          // position are a different line.)
          const lineKey = (v) => `${v.name.trim().toLowerCase()}|${v.startFen ? fen4(v.startFen) : ''}|${(v.moves ?? []).join(' ')}`;
          const haveAnywhere = new Set(existing.chapters.flatMap((c) => c.variations.map(lineKey)));
          for (const ch of source.chapters) {
            const mine = chapters.find((c) => sameName(c.name, ch.name));
            const arriving = ch.variations.filter((v) => !haveAnywhere.has(lineKey(v)));
            if (!mine) {
              if (arriving.length) newChapters.push(freshChapter({ ...ch, variations: arriving }, courseIds));
              continue;
            }
            const have = new Set(mine.variations.map((v) => v.name.trim().toLowerCase()));
            const missing = arriving.filter((v) => !have.has(v.name.trim().toLowerCase()));
            if (missing.length === 0) continue;
            chapters = chapters.map((c) => (c.id === mine.id
              ? { ...c, variations: [...c.variations, ...missing.map(fresh)] }
              : c));
          }

          openings = openings.map((o) => (o.id === existing.id ? {
            ...o,
            courses: [...(o.courses ?? []), ...addedCourses],
            chapters: [...chapters, ...newChapters],
          } : o));
        }
      }
      return { ...state, openings };
    }
    // A collection — a theme on lines (lib/collectionCopy) — from one
    // repertoire to another (`from`, `to`: a student's card id, or null for
    // yours). Each of its lines that's there already joins it there; one that
    // isn't is copied in first when `addMissing` (into the same opening and
    // chapter, fresh progress, none of its other themes), then joins it.
    case 'copyCollection': {
      const tag = String(action.tag ?? '').trim();
      const from = action.from ?? null;
      const to = action.to ?? null;
      if (!tag || from === to) return state;
      let s = state;
      const missing = collectionPlan(s.openings, { tag, from, to }).lines.filter((l) => !l.there).map((l) => l.variation.id);
      if (action.addMissing !== false && missing.length) {
        s = reduce(s, { type: 'copyOpeningsToPlayers', variationIds: missing, playerIds: [to], themes: 'none' });
      }
      const items = collectionPlan(s.openings, { tag, from, to }).lines.filter((l) => l.there)
        .map((l) => ({ chapterId: l.there.chapter.id, variationId: l.there.variation.id }));
      return items.length ? reduce(s, { type: 'tagLines', tag, items }) : s;
    }
    // Picked lines into a student's repertoire from yours, or from another
    // student's (lib/give.js — the Send window, the Library's Copy from…):
    // like copyOpeningsToPlayers, but a line they have in another version can
    // be brought up to date (`replace`), and the other student's name in the
    // notes can become this one's (`names`, `swap`). `ids`: the ids the window
    // gave things when it worked the copy out — what it sends to their app.
    case 'giveLines': {
      const { openings } = giveInto(state.openings, action, uid);
      return openings === state.openings ? state : { ...state, openings };
    }
    case 'importOpeningsForPlayer': {
      const arriving = action.openings.map((o) => {
        const courseIds = new Map();
        const courses = (o.courses ?? []).map((c) => {
          const id = uid();
          courseIds.set(c.id, id);
          return { ...c, id, artwork: c.artwork ? kidArtwork(c.name) : null };
        });
        return {
          ...o,
          id: uid(),
          ownerId: action.playerId,
          artwork: kidArtwork(o.name),
          courses,
          chapters: (o.chapters ?? []).map((ch) => ({
            ...ch,
            id: uid(),
            courseId: ch.courseId ? (courseIds.get(ch.courseId) ?? null) : null,
            variations: (ch.variations ?? []).map((v) => ({
              ...v,
              id: uid(),
              moves: [...(v.moves ?? [])],
              comments: { ...(v.comments ?? {}) },
              badges: { ...(v.badges ?? {}) },
            })),
          })),
        };
      });
      return { ...state, openings: [...state.openings, ...arriving] };
    }
    // Badge one move of one variation — the glyph a coach puts on a move.
    case 'setMoveBadge':
      return mapChapter(state, action.openingId, action.chapterId, (c) => ({
        ...c,
        variations: c.variations.map((v) => {
          if (v.id !== action.variationId) return v;
          const badges = { ...(v.badges ?? {}) };
          if (action.badge) badges[action.ply] = action.badge;
          else delete badges[action.ply];
          return { ...v, badges };
        }),
      }));
    // (Move comments already have their own case further down — see
    // 'setMoveComment', which keys on moveIndex.)
    // ---------- The Lab (saved analysis sessions) ----------
    case 'saveLabEntry': {
      const existing = (state.labEntries ?? []).find((e) => e.id === action.entry.id);
      const now = new Date().toISOString();
      if (existing) {
        return {
          ...state,
          labEntries: state.labEntries.map((e) => (
            e.id === action.entry.id ? { ...e, ...action.entry, updatedAt: now } : e)),
        };
      }
      return {
        ...state,
        labEntries: [{ ...action.entry, createdAt: now, updatedAt: now }, ...(state.labEntries ?? [])],
      };
    }
    case 'deleteLabEntry':
      return { ...state, labEntries: (state.labEntries ?? []).filter((e) => e.id !== action.id) };
    case 'renameLabEntry':
      return {
        ...state,
        labEntries: (state.labEntries ?? []).map((e) => (
          e.id === action.id ? { ...e, title: action.title, updatedAt: new Date().toISOString() } : e)),
      };
    // ---------- Courses (a repertoire by one author, inside an opening) ----------
    case 'addCourse': {
      const course = { id: action.id ?? uid(), name: action.name, artwork: null, collapsed: true };
      return mapOpening(state, action.openingId, (o) => ({
        ...o,
        courses: [...(o.courses ?? []), course],
      }));
    }
    case 'renameCourse':
      return mapOpening(state, action.openingId, (o) => ({
        ...o,
        courses: (o.courses ?? []).map((c) => (c.id === action.courseId
          ? { ...c, name: action.name, ...(isKidArt(c.artwork) ? { artwork: kidArtwork(action.name) } : {}) }
          : c)),
      }));
    case 'deleteCourse':
      // The chapters stay; they just come back out to the opening's top level.
      return mapOpening(state, action.openingId, (o) => ({
        ...o,
        courses: (o.courses ?? []).filter((c) => c.id !== action.courseId),
        chapters: o.chapters.map((c) => (
          c.courseId === action.courseId ? { ...c, courseId: null } : c)),
      }));
    case 'setCourseArtwork':
      return mapOpening(state, action.openingId, (o) => ({
        ...o,
        courses: (o.courses ?? []).map((c) => (
          c.id === action.courseId ? { ...c, artwork: action.artwork } : c)),
      }));
    case 'toggleCourseCollapse':
      return mapOpening(state, action.openingId, (o) => ({
        ...o,
        courses: (o.courses ?? []).map((c) => (
          c.id === action.courseId ? { ...c, collapsed: !c.collapsed } : c)),
      }));
    case 'moveCourse':
      return mapOpening(state, action.openingId, (o) => ({
        ...o,
        courses: moveInArray(o.courses ?? [], action.courseId, action.dir),
      }));
    // A chapter heading a folder takes the folder along (lib/subVariations.js).
    case 'setChapterCourse':
      return mapOpening(state, action.openingId, (o) => {
        const ids = new Set(withFolderMates(o, action.chapterId));
        return {
          ...o,
          chapters: o.chapters.map((c) => (ids.has(c.id) ? { ...c, courseId: action.courseId || null } : c)),
        };
      });
    case 'addOpening': {
      const opening = {
        id: action.id ?? uid(),
        name: action.name,
        color: action.color ?? 'white',
        // null = your own; a student's player id = built for them. Whichever
        // scope the Library was showing when you hit "+ Add Opening" decides
        // this — see Library.jsx.
        ownerId: action.ownerId ?? null,
        // A student's starts with its kid card (lib/kidArtwork.js).
        ...(action.ownerId ? { artwork: kidArtwork(action.name) } : {}),
        chapters: [],
      };
      return { ...state, openings: [...state.openings, opening] };
    }
    case 'renameOpening':
      return mapOpening(state, action.openingId, (o) => ({
        ...o,
        name: action.name,
        ...(isKidArt(o.artwork) ? { artwork: kidArtwork(action.name) } : {}),
      }));
    case 'setOpeningColor':
      return mapOpening(state, action.openingId, (o) => ({ ...o, color: action.color }));
    case 'toggleOpeningCollapse':
      return mapOpening(state, action.openingId, (o) => ({ ...o, collapsed: !o.collapsed }));
    case 'setOpeningArtwork':
      return mapOpening(state, action.openingId, (o) => ({ ...o, artwork: action.artwork }));
    case 'setChapterSection': {
      const next = mapChapter(state, action.openingId, action.chapterId, (c) => ({
        ...c,
        section: action.section || null,
        // Sub-sections only make sense inside a section.
        subsection: action.section ? (action.subsection ?? c.subsection ?? null) : null,
      }));
      // Into a folder that's already there: in with it, so it keeps its place.
      if (!action.section) return next;
      return mapOpening(next, action.openingId, (o) => {
        const chapters = gatherIntoFolder(o.chapters, [action.chapterId]);
        return chapters === o.chapters ? o : { ...o, chapters };
      });
    }
    // The videos at the top of a chapter (lib/chapterVideos.js: the first in
    // `video`, where a chapter's one video has always been; any others in
    // `moreVideos`). A `video` is metadata only (see lib/videoStore.js for the
    // actual file). The caller is responsible for deleting a stored blob
    // first, since the reducer has no way to run that async cleanup itself.
    //
    // The chapter's one video, set outright — null to remove it. (How it was
    // done while a chapter had one: kept for that, and it still means "the
    // first video".)
    case 'setChapterVideo':
      return mapChapter(state, action.openingId, action.chapterId, (c) => {
        const first = videosOf(c)[0];
        if (!action.video) return first ? removeVideo(c, first.id) : c;
        return first ? replaceVideo(c, first.id, action.video) : addVideo(c, action.video);
      });
    // Another video for the chapter: a second course's, a second part.
    case 'addChapterVideo':
      return mapChapter(state, action.openingId, action.chapterId, (c) => addVideo(c, action.video));
    // One of them replaced by another, in its place; the lines linked to
    // moments in it stay linked, in case the new one runs the same way.
    case 'replaceChapterVideo':
      return mapChapter(state, action.openingId, action.chapterId,
        (c) => replaceVideo(c, action.videoId, action.video));
    // One of them taken out. Lines linked to it lose that link while other
    // videos remain; the last video leaves its moments for a replacement.
    case 'removeChapterVideo':
      return mapChapter(state, action.openingId, action.chapterId, (c) => removeVideo(c, action.videoId));
    // A video's own name, to tell them apart ("Simon's course", "Part 2").
    case 'setChapterVideoTitle':
      return mapChapter(state, action.openingId, action.chapterId,
        (c) => withVideoTitle(c, action.videoId, action.title));
    // A chapter's video, now in the cloud too (lib/cloud/videos.js) — only if
    // it's still one of the chapter's videos by the time the upload finishes.
    case 'setChapterVideoCloud':
      return mapChapter(state, action.openingId, action.chapterId,
        (c) => withVideoCloud(c, action.videoId, action.cloud));
    // The moment in a video where a variation's explanation starts, and which
    // of the chapter's videos it's in (`videoId`; none: the first). A stray
    // timestamp with nothing to seek in is silently ignored rather than
    // tracked as an error.
    case 'setVariationTimestamp':
      return mapChapter(state, action.openingId, action.chapterId, (c) => {
        // (The line went to another chapter while this one's page stayed
        // open — FOLLOWS_LINE — and that chapter doesn't have this video: a
        // moment in a film it can't play is no link at all.)
        if (action.seconds != null && action.videoId && !videosOf(c).some((x) => x.id === action.videoId)) return c;
        return {
          ...c,
          variations: c.variations.map((v) => (
            v.id === action.variationId ? linkLine(v, action.seconds, action.videoId ?? null) : v)),
        };
      });
    case 'moveOpening':
      return { ...state, openings: moveInArray(state.openings, action.openingId, action.dir) };
    case 'moveChapter':
      return mapOpening(state, action.openingId, (o) => ({
        ...o,
        chapters: moveChapterInGroup(o.chapters, action.chapterId, action.dir),
      }));
    case 'moveSection':
      return mapOpening(state, action.openingId, (o) => ({
        ...o,
        chapters: moveGroup(o.chapters, action.key, action.dir),
      }));
    // A whole new order at once, from the Reorder sheet. Anything the list
    // doesn't mention (a line added on another device while the sheet was
    // open) keeps its place at the end rather than vanishing.
    case 'setVariationOrder':
      return mapChapter(state, action.openingId, action.chapterId, (c) => {
        const pos = new Map(action.ids.map((id, i) => [id, i]));
        const variations = [...c.variations]
          .sort((a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9));
        return variations.every((v, i) => v === c.variations[i]) ? c : { ...c, variations };
      });
    case 'moveVariation':
      return mapChapter(state, action.openingId, action.chapterId, (c) => ({
        ...c,
        variations: moveInArray(c.variations, action.variationId, action.dir),
      }));
    case 'renameSection':
      return mapOpening(state, action.openingId, (o) => {
        const renamed = o.chapters.filter((c) => c.section === action.from).map((c) => c.id);
        const chapters = o.chapters.map((c) => (c.section === action.from
          ? { ...c, section: action.to || null, subsection: action.to ? c.subsection : null }
          : c));
        // Renamed onto a folder that already exists: the two become one,
        // where that one was.
        return { ...o, chapters: action.to ? gatherIntoFolder(chapters, renamed) : chapters };
      });
    case 'toggleGroupCollapse':
      return mapOpening(state, action.openingId, (o) => {
        const collapsed = { ...(o.collapsedGroups ?? {}) };
        if (collapsed[action.key]) delete collapsed[action.key];
        else collapsed[action.key] = true;
        return { ...o, collapsedGroups: collapsed };
      });
    // Turn a whole top-level section into a sub-section of another one.
    case 'nestSection':
      return mapOpening(state, action.openingId, (o) => {
        const moved = o.chapters.filter((c) => c.section === action.from).map((c) => c.id);
        // Its sub-variations keep their own names; only its loose chapters
        // take the folder's name as their sub-section. They go in behind the
        // folder they join, which keeps its place.
        const chapters = o.chapters.map((c) => (c.section === action.from
          ? { ...c, section: action.under, subsection: c.subsection || action.from }
          : c));
        return { ...o, chapters: gatherIntoFolder(chapters, moved) };
      });
    // Promote a sub-section back to being its own section.
    case 'unnestSubsection':
      return mapOpening(state, action.openingId, (o) => ({
        ...o,
        chapters: o.chapters.map((c) => (c.section === action.section && c.subsection === action.subsection
          ? { ...c, section: action.subsection, subsection: null }
          : c)),
      }));
    case 'renameSubsection':
      return mapOpening(state, action.openingId, (o) => ({
        ...o,
        chapters: o.chapters.map((c) => (c.section === action.section && c.subsection === action.from
          ? { ...c, subsection: action.to || null }
          : c)),
      }));
    case 'deleteOpening':
      return { ...state, openings: state.openings.filter((o) => o.id !== action.openingId) };
    case 'addChapter': {
      const chapter = {
        id: action.id ?? uid(),
        name: action.name,
        section: action.section ?? null,
        subsection: action.section ? (action.subsection ?? null) : null,
        courseId: action.courseId ?? null,
        ...(action.curated ? { curated: true } : {}),
        variations: [],
      };
      return mapOpening(state, action.openingId, (o) => ({ ...o, chapters: [...o.chapters, chapter] }));
    }
    // Curated chapters (lib/curate.js): lines of the coach's own repertoire
    // copied into a student's chapter, with fresh progress.
    case 'curateLines': {
      const { openings, added } = curateInto(state.openings, action, uid);
      return added ? { ...state, openings } : state;
    }
    // The one-time change to students' openings: each one as a single
    // "Quickstarter Guide". Playlists name a line by its chapter, so they follow.
    case 'reorganiseGuides': {
      const { openings, moved } = reorganise(state.openings, { openingIds: action.openingIds ?? null, name: action.name }, uid);
      if (!moved.size && openings.every((o, i) => o === state.openings[i])) return state;
      return {
        ...state,
        openings,
        playlists: (state.playlists ?? []).map((pl) => (pl.items.some((it) => moved.has(`${it.chapterId}|${it.variationId}`))
          ? { ...pl, items: pl.items.map((it) => { const to = moved.get(`${it.chapterId}|${it.variationId}`); return to ? { ...it, chapterId: to } : it; }) }
          : pl)),
      };
    }
    // Sub-variations (lib/subVariations.js): a chapter's lines sent to a
    // sub-variation of it, a chapter filed under another, and back out.
    case 'sendToSubVariation': {
      const target = action.toChapterId ?? action.newChapterId ?? uid();
      const next = mapOpening(state, action.openingId, (o) => sendLines(o, {
        fromId: action.chapterId,
        ids: action.variationIds,
        toId: action.toChapterId ?? null,
        newId: action.toChapterId ? null : target,
        name: action.name,
      }));
      // Playlists name a line by its chapter too: moved lines stay in them.
      const moved = new Set(action.variationIds);
      const landed = next.openings.find((o) => o.id === action.openingId)
        ?.chapters.find((c) => c.id === target)?.variations.some((v) => moved.has(v.id));
      if (!landed) return next;
      return {
        ...next,
        playlists: (next.playlists ?? []).map((p) => (p.items.some((it) => moved.has(it.variationId) && it.chapterId === action.chapterId)
          ? {
            ...p,
            items: p.items.map((it) => (moved.has(it.variationId) && it.chapterId === action.chapterId
              ? { ...it, chapterId: target } : it)),
          }
          : p)),
      };
    }
    // Lines copied or moved to another chapter (lib/chapterTransfer.js). A
    // moved line stays in its playlists, which name its chapter too.
    case 'sendToChapter': {
      const openings = sendToChapter(state.openings, action, uid);
      if (openings === state.openings || action.mode !== 'move') return { ...state, openings };
      const moved = new Set(action.ids);
      const still = new Set(openings.find((o) => o.id === action.from.openingId)
        ?.chapters.find((c) => c.id === action.from.chapterId)?.variations.map((v) => v.id) ?? []);
      const went = (it) => moved.has(it.variationId) && !still.has(it.variationId)
        && it.chapterId === action.from.chapterId;
      return {
        ...state,
        openings,
        playlists: (state.playlists ?? []).map((pl) => (pl.items.some(went)
          ? { ...pl, items: pl.items.map((it) => (went(it) ? { ...it, openingId: action.to.openingId, chapterId: action.to.chapterId } : it)) }
          : pl)),
      };
    }
    // Chapter cards arranged by hand (lib/chapterOrder.js): a course's grid
    // of folders and chapters, or the sub-variations inside one folder.
    case 'arrangeChapters':
      return mapOpening(state, action.openingId, (o) => arrangeTop(o, action.courseId ?? null, action.order));
    case 'arrangeFolder':
      return mapOpening(state, action.openingId, (o) => arrangeFolder(o, action.courseId ?? null, action.section, action.order));
    case 'makeSubVariation':
      return mapOpening(state, action.openingId, (o) => makeSub(o, {
        chapterId: action.chapterId, parentId: action.parentId ?? null, section: action.section ?? null,
      }));
    case 'leaveFolder':
      return mapOpening(state, action.openingId, (o) => leaveFolder(o, action.chapterId));
    case 'renameChapter':
      return mapChapter(state, action.openingId, action.chapterId, (c) => ({ ...c, name: action.name }));
    case 'deleteChapter':
      return mapOpening(state, action.openingId, (o) => ({
        ...o,
        chapters: o.chapters.filter((c) => c.id !== action.chapterId),
      }));
    case 'addVariations': {
      const fresh = action.variations.map((v) => {
        // A line set up from a position keeps where it starts (lib/startPos).
        const startFen = canonicalStartFen(v.startFen);
        return {
          id: uid(),
          name: v.name || 'Variation',
          moves: v.moves,
          comments: v.comments ?? {},
          badges: v.badges ?? {},
          ...(startFen ? { startFen } : {}),
          learned: false,
          srs: null,
        };
      });
      return mapChapter(state, action.openingId, action.chapterId, (c) => ({
        ...c,
        variations: [...c.variations, ...fresh],
      }));
    }
    case 'deleteVariation':
      return mapChapter(state, action.openingId, action.chapterId, (c) => ({
        ...c,
        variations: c.variations.filter((v) => v.id !== action.variationId),
      }));
    case 'deleteVariations': {
      const gone = new Set(action.variationIds);
      return mapChapter(state, action.openingId, action.chapterId, (c) => ({
        ...c,
        variations: c.variations.filter((v) => !gone.has(v.id)),
      }));
    }
    case 'renameVariation':
      return mapChapter(state, action.openingId, action.chapterId, (c) => ({
        ...c,
        variations: c.variations.map((v) => (v.id === action.variationId ? { ...v, name: action.name } : v)),
      }));
    // A move's words. The arrows and squares drawn on it live in the same
    // comment (lib/marks.js) and are kept — unless the new text brings its
    // own, as a pasted PGN comment does.
    case 'setMoveComment':
      return mapChapter(state, action.openingId, action.chapterId, (c) => ({
        ...c,
        variations: c.variations.map((v) => {
          if (v.id !== action.variationId) return v;
          const comments = { ...(v.comments ?? {}) };
          const typed = String(action.text ?? '').trim();
          const own = parseMarks(typed);
          const next = own.cal.length || own.csl.length ? typed : withText(comments[action.moveIndex], typed);
          if (next) comments[action.moveIndex] = next;
          else delete comments[action.moveIndex];
          return { ...v, comments };
        }),
      }));
    // The arrows and squares drawn on a move (or, at -1, on the starting
    // position): { cal: [{ c, from, to }], csl: [{ c, sq }] }. The words are
    // kept.
    case 'setMoveMarks':
      return mapChapter(state, action.openingId, action.chapterId, (c) => ({
        ...c,
        variations: c.variations.map((v) => {
          if (v.id !== action.variationId) return v;
          const comments = { ...(v.comments ?? {}) };
          const next = withMarks(comments[action.moveIndex], action.marks);
          if (next) comments[action.moveIndex] = next;
          else delete comments[action.moveIndex];
          return { ...v, comments };
        }),
      }));
    case 'recordPractice':
      return mapChapter(state, action.openingId, action.chapterId, (c) => ({
        ...c,
        variations: c.variations.map((v) =>
          v.id === action.variationId ? { ...v, learned: true, srs: action.srs } : v),
      }));
    case 'addCategory': {
      const name = action.name.trim();
      if (!name) return state;
      return { ...state, categories: [...(state.categories ?? []), { id: uid(), name }] };
    }
    case 'renameCategory':
      return {
        ...state,
        categories: (state.categories ?? []).map((c) => (
          c.id === action.categoryId ? { ...c, name: action.name } : c)),
      };
    case 'deleteCategory':
      return {
        ...state,
        categories: (state.categories ?? []).filter((c) => c.id !== action.categoryId),
        // Games filed under it fall back to automatic classification.
        players: state.players.map((p) => ({
          ...p,
          games: p.games.map((g) => (g.meta?.categoryId === `custom:${action.categoryId}`
            ? { ...g, meta: { ...g.meta, categoryId: null } }
            : g)),
        })),
      };
    // ---------- Playlists (hand-picked practice sets, cutting across
    // whatever openings/chapters the lines actually live in) ----------
    case 'addPlaylist': {
      const name = action.name.trim();
      if (!name) return state;
      const playlist = { id: action.id ?? uid(), name, items: [], shuffle: false };
      return { ...state, playlists: [...(state.playlists ?? []), playlist] };
    }
    case 'renamePlaylist':
      return {
        ...state,
        playlists: (state.playlists ?? []).map((p) => (
          p.id === action.playlistId ? { ...p, name: action.name } : p)),
      };
    case 'deletePlaylist':
      return { ...state, playlists: (state.playlists ?? []).filter((p) => p.id !== action.playlistId) };
    case 'setPlaylistShuffle':
      return {
        ...state,
        playlists: (state.playlists ?? []).map((p) => (
          p.id === action.playlistId ? { ...p, shuffle: action.shuffle } : p)),
      };
    case 'addToPlaylist':
      return {
        ...state,
        playlists: (state.playlists ?? []).map((p) => {
          if (p.id !== action.playlistId) return p;
          if (p.items.some((it) => it.variationId === action.variationId)) return p;
          return {
            ...p,
            items: [...p.items, {
              openingId: action.openingId, chapterId: action.chapterId, variationId: action.variationId,
            }],
          };
        }),
      };
    case 'removeFromPlaylist':
      return {
        ...state,
        playlists: (state.playlists ?? []).map((p) => (
          p.id === action.playlistId
            ? { ...p, items: p.items.filter((it) => it.variationId !== action.variationId) }
            : p)),
      };
    case 'movePlaylistItem':
      return {
        ...state,
        playlists: (state.playlists ?? []).map((p) => {
          if (p.id !== action.playlistId) return p;
          const i = p.items.findIndex((it) => it.variationId === action.variationId);
          const j = i + action.dir;
          if (i < 0 || j < 0 || j >= p.items.length) return p;
          const items = [...p.items];
          [items[i], items[j]] = [items[j], items[i]];
          return { ...p, items };
        }),
      };
    case 'setGameCategory':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => (g.id === action.gameId
          ? { ...g, meta: { ...(g.meta ?? {}), categoryId: action.categoryId } }
          : g)),
      }));
    // Quick in-context editing from the analysis board — what a coach jots
    // down while going over a game with a student. Notes are free text;
    // flags are a fixed, separate vocabulary (blunder, hung mate, time
    // trouble…) — see lib/gameFlags.js — deliberately not the repertoire's
    // free-form Themes, so scanning several games for a common pattern
    // means comparing the same handful of words every time, not whatever
    // synonym got typed that day.
    case 'setGameNotes':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => (g.id === action.gameId
          ? { ...g, meta: { ...(g.meta ?? {}), notes: action.notes } }
          : g)),
      }));
    // A game's own per-move comment/badge — the same idea as a repertoire
    // variation's, so editing one from its own viewer works the same way
    // wherever the moves came from.
    case 'setGameMoveComment':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => {
          if (g.id !== action.gameId) return g;
          const comments = { ...(g.comments ?? {}) };
          if (action.text?.trim()) comments[action.ply] = action.text.trim();
          else delete comments[action.ply];
          return { ...g, comments };
        }),
      }));
    case 'setGameMoveBadge':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => {
          if (g.id !== action.gameId) return g;
          const badges = { ...(g.badges ?? {}) };
          if (action.badge) badges[action.ply] = action.badge;
          else delete badges[action.ply];
          return { ...g, badges };
        }),
      }));
    // The whole result of a Game Review in one go, rather than one dispatch
    // per move — badges keyed by ply, replacing whatever badges (hand-placed
    // or from an earlier review) were there before.
    // What Game Review (Chess Arcade's review — lib/gameReviewBridge) wrote
    // on a game: its Notes card and the analysis on its board, as Chess
    // Arcade saved them, the moment it saved them.
    case 'setGameReviewRecords':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => {
          if (g.id !== action.gameId) return g;
          const rec = cleanGameReview(action.records);
          const was = g.gameReview ?? null;
          if (sameGameReview(rec, was)) return g;
          const next = { ...g };
          if (rec) next.gameReview = rec; else delete next.gameReview;
          return next;
        }),
      }));
    // The assistant's name taken out of reviews kept before that was the rule
    // (lib/duet/noName tidy). Not one of GAME_EDITS: it's no one's edit, so the
    // games keep their timestamps, and a change someone made to a review on
    // another device still wins over it.
    case 'tidyReviews':
      return (action.list ?? []).reduce((st, x) => mapPlayer(st, x.playerId, (p) => {
        const games = (p.games ?? []).map((g) => (g.id === x.gameId ? tidied(g, x) : g));
        return games.some((g, i) => g !== p.games[i]) ? { ...p, games } : p;
      }), state);
    case 'setGameBadges':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => (g.id === action.gameId ? { ...g, badges: action.badges } : g)),
      }));
    // The whole comment map in one go — "Save changes" in Studio, alongside
    // setGameBadges above, rather than one dispatch per note.
    case 'setGameComments':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => (g.id === action.gameId ? { ...g, comments: action.comments } : g)),
      }));
    // Arrows and square highlights drawn on the board, keyed by FEN the same
    // way a Lab entry's are — a game had nowhere to keep these until "Save
    // changes" gave it one.
    case 'setGameAnnotations':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => (g.id === action.gameId ? { ...g, annotations: action.annotations } : g)),
      }));
    // The full move tree, alongside the flat `moves` every other feature
    // (the card preview, opening match, VariationViewer) already relies on —
    // this is purely additive, so it's the one thing "Save changes" writes
    // that nothing but Studio itself ever reads back. Set only once a game
    // actually has a variation worth keeping: without it, reopening in
    // Studio just rebuilds a trunk-only tree from `moves` as it always has.
    // variationHighlights rides along on the same dispatch since a
    // highlighted branch is meaningless without the tree it points into —
    // saving one without the other would leave them able to drift apart.
    case 'setGameTree':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => (g.id === action.gameId
          ? { ...g, tree: action.tree, variationHighlights: action.variationHighlights }
          : g)),
      }));
    // A Studio save onto a game's own fields: only the entries that changed
    // since the board opened (lib/analysisDoc diffGameFields), so a note
    // changed elsewhere meanwhile — the student's, on a move the coach never
    // touched — survives it. `tree` present replaces the tree, its coloured
    // branches and its Before & After moments together (null removes them).
    case 'mergeGameAnalysis':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => {
          if (g.id !== action.gameId) return g;
          const next = { ...g };
          for (const k of ['comments', 'badges', 'annotations']) {
            const set = action.set?.[k] ?? {};
            const del = action.del?.[k] ?? [];
            if (!Object.keys(set).length && !del.length) continue;
            const m = { ...(g[k] ?? {}) };
            for (const key of del) delete m[key];
            Object.assign(m, set);
            next[k] = m;
          }
          if (action.tree) {
            if (action.tree.tree) next.tree = action.tree.tree; else delete next.tree;
            if (action.tree.variationHighlights) next.variationHighlights = action.tree.variationHighlights;
            else delete next.variationHighlights;
            if (action.tree.moments?.length) next.moments = action.tree.moments;
            else delete next.moments;
          }
          return next;
        }),
      }));
    // A coach's review of a linked student's own game (lib/analysisDoc): the
    // whole document as one string, so two devices' copies can never be
    // merged into a mix of both. Kept as the coach types; `savedAt` moves
    // only when they save (or leave the board), and that is what sends it to
    // the student — see GameLinkProvider.
    case 'setGameReview':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => {
          if (g.id !== action.gameId) return g;
          const prev = g.review ?? {};
          if (prev.body === action.body && !action.publish) return g;
          const now = Date.now();
          const next = {
            ...g,
            review: {
              v: 1, body: action.body, editedAt: now, savedAt: action.publish ? now : (prev.savedAt ?? 0),
            },
          };
          // An older app of the coach's drops a student's game it has sent
          // nothing from when the student deletes it — review and all. Marked
          // sent from the first review on, it's kept instead (see
          // markReviewSent).
          if (g.link?.origin === 'student' && !g.link.sent) {
            next.link = { ...g.link, sent: { rev: 0, ph: null, h: {}, review: true } };
          }
          return next;
        }),
      }));
    case 'setGameFlags':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => (g.id === action.gameId
          ? { ...g, meta: { ...(g.meta ?? {}), flags: action.flags } }
          : g)),
      }));
    // Free-form themes on a game, same idea (and the same TagEditor) as a
    // repertoire opening/chapter/variation's — search matches them too, so
    // "tag every game where the student missed a fork" makes them findable
    // as a set later.
    case 'setGameTags':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => (g.id === action.gameId ? { ...g, tags: action.tags } : g)),
      }));
    // A photo of the scoresheet — quick to grab in the moment (or for a game
    // there's no time to sit down and analyze), for reference later even
    // when there isn't time to enter and analyze the whole thing.
    case 'setGamePhoto':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => (g.id === action.gameId
          ? { ...g, meta: { ...(g.meta ?? {}), photo: action.photo } }
          : g)),
      }));
    case 'moveGameToPlayer': {
      const from = state.players.find((p) => p.id === action.fromPlayerId);
      const game = from?.games.find((g) => g.id === action.gameId);
      if (!game) return state;
      return {
        ...state,
        players: state.players.map((p) => {
          if (p.id === action.fromPlayerId) {
            return { ...p, games: p.games.filter((g) => g.id !== action.gameId) };
          }
          if (p.id === action.toPlayerId) return { ...p, games: [...p.games, game] };
          return p;
        }),
      };
    }
    case 'addPlayer': {
      const id = action.id ?? uid();
      const player = {
        id,
        name: action.name,
        // 'self' (your own games) or 'student' (Coaches tab). Defaults to
        // 'self' for the ad-hoc "+ New group" spots that don't ask.
        kind: action.kind ?? 'self',
        // Who this person is elsewhere — used to fill in game details later.
        profile: action.profile ?? { uscf: '', fide: '', chesscom: '', lichess: '', rating: '' },
        // { kind: 'monster', variant } or { kind: 'photo', data }. Defaults to
        // a monster picked stably from their id — see lib/monsters.js.
        avatar: action.avatar ?? { kind: 'monster', variant: defaultMonsterId(id) },
        games: [],
      };
      return { ...state, players: [...state.players, player] };
    }
    // What a player's Openings tab is based on (lib/openingsBasis.js): the
    // openings picked, White and Black — null goes back to the default.
    case 'setOpeningsBasis':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        openingsBasis: Array.isArray(action.ids) ? { ids: [...new Set(action.ids)] } : null,
      }));
    case 'updatePlayer':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        name: action.name ?? p.name,
        profile: { ...(p.profile ?? {}), ...(action.profile ?? {}) },
        avatar: action.avatar ?? p.avatar,
      }));
    case 'renamePlayer':
      return mapPlayer(state, action.playerId, (p) => ({ ...p, name: action.name }));
    // Set from the one-time migration prompt (existing players predate the
    // self/student split) and from the Coaches/Games "move to the other tab"
    // action.
    case 'setPlayerKind':
      return mapPlayer(state, action.playerId, (p) => ({ ...p, kind: action.kind }));
    case 'deletePlayer':
      // Openings this student owned aren't deleted with them — they'd just be
      // silently unreachable otherwise. They stay in state.openings, orphaned
      // (ownerId pointing at a gone player), until reassigned or removed by
      // hand from the Library. Their lessons in the Board Editor (saved
      // positions with their ownerId) are kept the same way unless the coach
      // says to delete them too (`dropPositions` — asked when there are
      // any): kept, they're still in state.savedPositions but nobody's on
      // screen — not in the coach's own list, and with no student left to
      // pick, not in anyone's — and still taking up room in the one document
      // every saved position syncs in (listsBytes in lib/savedPositions.js).
      return {
        ...state,
        settings: withLevel(state.settings, action.playerId, ''), // their level note goes with the card
        players: state.players.filter((p) => p.id !== action.playerId),
        ...(action.dropPositions ? {
          savedPositions: (state.savedPositions ?? []).filter((p) => p.ownerId !== action.playerId),
        } : {}),
      };
    case 'addGame': {
      // An id can come with it (Game Review saving a pasted game opens it
      // straight after) — only a fresh one, never one already in use.
      const wanted = typeof action.game.id === 'string' && /^[a-z0-9]{6,24}$/.test(action.game.id)
        && !state.players.some((p) => p.games?.some((g) => g.id === action.game.id));
      const review = cleanGameReview(action.game.gameReview);
      const game = {
        id: wanted ? action.game.id : uid(),
        name: action.game.name || 'Game',
        moves: action.game.moves,
        comments: action.game.comments ?? {},
        badges: action.game.badges ?? {},
        date: action.game.date ?? Date.now(),
        // OTB details worth keeping with a digitised scoresheet.
        meta: action.game.meta ?? null,
        ...(review ? { gameReview: review } : {}),
      };
      return mapPlayer(state, action.playerId, (p) => {
        // A game added to a student's card while that card is linked to
        // their real account is a game for their account too. Marking it
        // here covers every way a game gets added — the editor, a scanned
        // scoresheet, an import, the analysis board — in one place. The
        // GameLinkProvider sends it; see lib/cloud/gameLink.js.
        const linkedUid = p.kind === 'student' ? p.profile?.linkedUid : null;
        const next = linkedUid
          ? { ...game, link: { uid: linkedUid, base: {}, seen: false, sent: null } }
          : game;
        return { ...p, games: [...p.games, next] };
      });
    }
    case 'updateGame':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => {
          if (g.id !== action.gameId) return g;
          const next = {
            ...g,
            ...action.game,
            // The editor only knows some of meta — the scoresheet fields.
            // Replacing meta whole wiped everything else on save: the flags
            // set on the analysis board, anything added since. Merged instead.
            meta: action.game.meta ? { ...(g.meta ?? {}), ...action.game.meta } : g.meta,
          };
          // A saved variation tree built on the old moves is left alone: the
          // analysis board ignores a tree whose main line isn't the game's
          // moves (treeFor in AnalysisView). Deleting it here instead would,
          // on a game shared with a student, delete theirs too.
          return next;
        }),
      }));
    case 'renameGame':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => (g.id === action.gameId ? { ...g, name: action.name } : g)),
      }));
    case 'deleteGame':
      return mapPlayer(state, action.playerId, (p) => {
        const doomed = p.games.find((g) => g.id === action.gameId);
        const next = { ...p, games: p.games.filter((g) => g.id !== action.gameId) };
        // A linked game removed from the coach's card stays in the student's
        // account, and must not be folded straight back in by the next
        // snapshot of it. Remembered here, on the card, so every one of the
        // coach's devices knows.
        if (doomed?.link) {
          next.hiddenLinkedGames = { ...(p.hiddenLinkedGames ?? {}), [action.gameId]: Date.now() };
        }
        return next;
      });
    // ---------- Games shared with a linked student -------------------------
    // None of these are edits in GAME_EDITS: they record where a game stands
    // between two accounts, not a change anyone made to the game, so they
    // must not bump its updatedAt.
    case 'mergeLinkedGames': {
      const card = state.players.find((p) => p.id === action.cardId);
      if (!card) return state;
      const { card: next } = mergeLinkedGames(card, action.input);
      return next === card ? state : mapPlayer(state, action.cardId, () => next);
    }
    case 'markLinkSent':
      return mapPlayer(state, action.cardId, (p) => ({
        ...p,
        games: p.games.map((g) => {
          if (g.id !== action.gameId || !g.link) return g;
          // A resend stays marked until the game is back in their account
          // (mergeLinkedGames clears it) — until then its absence there is
          // expected, not a removal.
          return { ...g, link: { ...g.link, sent: action.sent } };
        }),
      }));
    case 'shareGamesWithStudent':
      return mapPlayer(state, action.cardId, (p) => {
        const uidTo = p.profile?.linkedUid;
        if (!uidTo) return p;
        const ids = new Set(action.gameIds);
        return {
          ...p,
          // A game linked to some other account — this card was linked to
          // someone else before — is re-armed for this one, from scratch.
          games: p.games.map((g) => (ids.has(g.id) && (!g.link || g.link.uid !== uidTo)
            ? { ...g, link: { uid: uidTo, base: {}, seen: false, sent: null } }
            : g)),
        };
      });
    case 'resendLinkedGame':
      return mapPlayer(state, action.cardId, (p) => ({
        ...p,
        games: p.games.map((g) => (g.id === action.gameId && g.link
          ? { ...g, link: { uid: g.link.uid, base: {}, seen: false, sent: null, resend: true } }
          : g)),
      }));
    // The coach has looked at the card: its new games are no longer news.
    // (Not in GAME_EDITS — seeing a game isn't editing it.)
    // The coach's review of a linked student's own game went out
    // (lib/cloud/reviews). On a student's own game `link.sent` is otherwise
    // never set — and an app from before reviews drops such a game's copy
    // when the student deletes it, unless something was sent from it; so it's
    // marked sent too, and the coach's review is kept, marked gone.
    case 'markReviewSent':
      return mapPlayer(state, action.cardId, (p) => ({
        ...p,
        games: p.games.map((g) => {
          if (g.id !== action.gameId || !g.link) return g;
          const link = { ...g.link, reviewSent: action.sent };
          if (link.origin === 'student' && !link.sent) link.sent = { rev: 0, ph: null, h: {}, review: true };
          return { ...g, link };
        }),
      }));
    // The student read a review (or a coach's changes to a game they typed in).
    // Never goes backwards; kept on the game, so the bell clears on every
    // device. Not a GAME_EDIT: reading changes nothing in the game.
    case 'markReviewSeen':
    case 'removeReview':
      return {
        ...state,
        players: state.players.map((p) => {
          if (!(p.games ?? []).some((g) => g.id === action.gameId)) return p;
          return {
            ...p,
            games: p.games.map((g) => {
              if (g.id !== action.gameId || !action.coachUid) return g;
              const C = action.coachUid;
              const prevSeen = g.reviewSeen?.[C]?.rev ?? 0;
              const rev = Math.max(prevSeen, action.rev ?? g.reviews?.[C]?.rev ?? g.coachNews?.[C]?.rev ?? 0);
              let next = g;
              // updatedAt is the review's own number, so when two devices
              // merge their read state the later review wins, not the later
              // clock.
              if (rev > prevSeen) next = { ...next, reviewSeen: { ...(g.reviewSeen ?? {}), [C]: { rev, updatedAt: rev } } };
              // Removed by the student: a marker in its place, so a copy of
              // it still on its way can't bring it back — a newer review can.
              if (action.type === 'removeReview' && g.reviews?.[C]) {
                const r = g.reviews[C];
                next = { ...next, reviews: { ...g.reviews, [C]: { rev: r.rev, removed: true, updatedAt: (r.updatedAt ?? r.rev ?? 0) + 1 } } };
              }
              return next;
            }),
          };
        }),
      };
    case 'markLinkedGamesSeen':
      return mapPlayer(state, action.cardId, (p) => {
        if (!p.games.some((g) => g.link?.unseen)) return p;
        return {
          ...p,
          games: p.games.map((g) => {
            if (!g.link?.unseen) return g;
            const link = { ...g.link };
            delete link.unseen;
            return { ...g, link };
          }),
        };
      });
    case 'dismissLinkLost':
      return mapPlayer(state, action.cardId, (p) => ({
        ...p,
        games: p.games.map((g) => {
          if (g.id !== action.gameId || !g.link?.lost) return g;
          const link = { ...g.link };
          delete link.lost;
          return { ...g, link };
        }),
      }));
    case 'undoCoachChanges':
      return mapPlayer(state, action.playerId, (p) => ({
        ...p,
        games: p.games.map((g) => (g.id === action.gameId ? undoCoachChanges(g) : g)),
      }));
    // ---------- Tags & favorites ----------
    // Tags work the same way at every level; a tag on a variation doubles as
    // the "nickname" that groups it with others ("bishop attacking plan").
    case 'setOpeningTags':
      return mapOpening(state, action.openingId, (o) => ({ ...o, tags: action.tags }));
    case 'setChapterTags':
      return mapChapter(state, action.openingId, action.chapterId, (c) => ({ ...c, tags: action.tags }));
    case 'setVariationTags':
      return mapChapter(state, action.openingId, action.chapterId, (c) => ({
        ...c,
        variations: c.variations.map((v) => (v.id === action.variationId ? { ...v, tags: action.tags } : v)),
      }));
    case 'toggleStar':
      return mapChapter(state, action.openingId, action.chapterId, (c) => ({
        ...c,
        variations: c.variations.map((v) => (v.id === action.variationId ? { ...v, starred: !v.starred } : v)),
      }));
    // Openings and chapters can be starred too; starring a container marks
    // everything inside it as a favorite for practice and for the Collections tab.
    case 'toggleChapterStar':
      return mapChapter(state, action.openingId, action.chapterId, (c) => ({ ...c, starred: !c.starred }));
    case 'toggleOpeningStar':
      return mapOpening(state, action.openingId, (o) => ({ ...o, starred: !o.starred }));
    // A theme (a collection) handed lines all at once — Collections' picker.
    case 'tagLines': {
      const tag = String(action.tag ?? '').trim();
      const want = new Set((action.items ?? []).map((it) => `${it.chapterId}|${it.variationId}`));
      if (!tag || !want.size) return state;
      return {
        ...state,
        openings: state.openings.map((o) => (!o.chapters.some((c) => c.variations.some((v) => want.has(`${c.id}|${v.id}`))) ? o : {
          ...o,
          chapters: o.chapters.map((c) => (!c.variations.some((v) => want.has(`${c.id}|${v.id}`)) ? c : {
            ...c,
            variations: c.variations.map((v) => (want.has(`${c.id}|${v.id}`) && !(v.tags ?? []).includes(tag)
              ? { ...v, tags: [...(v.tags ?? []), tag] } : v)),
          })),
        })),
      };
    }
    // Renamed everywhere — or, given an owner (null for your own), only in
    // that repertoire: a student's theme is theirs.
    case 'renameTag':
      return {
        ...state,
        openings: state.openings.map((o) => (action.ownerId !== undefined && (o.ownerId ?? null) !== action.ownerId ? o : {
          ...o,
          tags: (o.tags ?? []).map((t) => (t === action.from ? action.to : t)),
          chapters: o.chapters.map((c) => ({
            ...c,
            tags: (c.tags ?? []).map((t) => (t === action.from ? action.to : t)),
            variations: c.variations.map((v) => ({
              ...v,
              tags: (v.tags ?? []).map((t) => (t === action.from ? action.to : t)),
            })),
          })),
        })),
      };
    case 'setSettings':
      return { ...state, settings: { ...state.settings, ...action.settings } };
    // What a student already knows, for their coach alone (lib/duet/level):
    // in the coach's settings by the student's card, never on the card.
    case 'setLevelNote': {
      const settings = withLevel(state.settings, action.playerId, action.text);
      return settings === state.settings ? state : { ...state, settings };
    }
    // Larry-Duet's bookkeeping (components/DuetProvider, lib/duet/sending):
    // each game's entry merged in on its own — a key set to null goes — so
    // two writes close together never undo each other.
    case 'setDuetGames': {
      const cur = state.settings?.duetGames && typeof state.settings.duetGames === 'object' && !Array.isArray(state.settings.duetGames)
        ? state.settings.duetGames : {};
      const next = { ...cur };
      for (const [id, patch] of Object.entries(action.games ?? {})) {
        if (!patch || typeof patch !== 'object') continue;
        const entry = { ...(cur[id] ?? {}) };
        for (const [k, v] of Object.entries(patch)) { if (v === null || v === undefined) delete entry[k]; else entry[k] = v; }
        next[id] = entry;
      }
      return { ...state, settings: { ...state.settings, duetGames: next } };
    }
    // Whose games the coach wants analysed next (lib/duet/sending wishesOf),
    // until they've all gone to the Mac: at: null takes it out.
    case 'setDuetNext': {
      const settings = withWish(state.settings, action.playerId, action.at);
      return settings === state.settings ? state : { ...state, settings };
    }
    // Where you left off in a chapter's video (lib/videoSpots.js) — set when
    // you pause or leave it, cleared (null) when it's watched to the end.
    // Unchanged state when it's already that, so a repeat isn't a sync.
    case 'setVideoSpot': {
      const now = state.settings?.videoSpots?.[action.key];
      const next = action.spot ?? null;
      if (!action.key) return state;
      if (now && next && now.at === next.at) return state;
      if (now && !next && now.at == null) return state;
      if (!now && !next) return state;
      return {
        ...state,
        settings: { ...state.settings, videoSpots: withSpot(state.settings?.videoSpots, action.key, next, action.t) },
      };
    }
    // Coaches Corner's "Reviews in progress" (lib/reviewsInProgress.js). Each
    // returns the state untouched when nothing changes, so Studio can say
    // "started" on every save without a write or a sync to show for it.
    case 'reviewStarted':
    case 'reviewLeft':
    case 'reviewDone': {
      const cur = state.settings?.reviewsInProgress ?? {};
      const next = action.type === 'reviewStarted'
        ? startReview(cur, action.playerId, action.gameId)
        : action.type === 'reviewLeft'
          ? touchReview(cur, action.playerId, action.gameId, action.path)
          : endReview(cur, action.playerId, action.gameId);
      return next === cur ? state : { ...state, settings: { ...state.settings, reviewsInProgress: next } };
    }
    // Whatever's on the Analysis board right now, unsaved — so a backgrounded
    // tab that iOS reloads from scratch (a real risk on a phone or iPad,
    // switching apps mid-session) comes back exactly where it was instead of
    // a blank board. Overwritten on every change; cleared once the session
    // is explicitly saved to the Lab or abandoned with Reset.
    // `board: 'studio'` for Studio's own.
    case 'setAnalysisDraft':
      return action.board === 'studio'
        ? { ...state, studioDraft: action.draft }
        : { ...state, analysisDraft: action.draft };
    case 'setAnalysisSessionDraft':
      return action.board === 'studio'
        ? { ...state, studioSessionDraft: action.draft }
        : { ...state, analysisSessionDraft: action.draft };
    // A saved position keeps the arrows and highlighted squares drawn on it
    // in the Board Editor, in the same form Analysis draws in ([[from, to,
    // colour]] and { square: colour }) so they go straight across. Positions
    // saved before there was anything to draw simply have none.
    // Filed in `folder` ('' for none) and added at the bottom of it — see
    // lib/savedPositions.js for how folders and order work.
    case 'savePosition':
      return {
        ...state,
        savedPositions: addPosition(state.savedPositions, {
          id: action.id ?? uid(),
          name: action.name,
          fen: action.fen,
          arrows: action.arrows ?? [],
          squares: action.squares ?? {},
          ...(action.folder ? { folder: action.folder } : {}),
          // Saved while a student's lessons are open in the editor: theirs.
          ...(action.ownerId ? { ownerId: action.ownerId } : {}),
          // A drill: the line recorded from `fen` (lib/drills.js).
          ...(cleanDrill(action.drill) ? { drill: cleanDrill(action.drill) } : {}),
          createdAt: new Date().toISOString(),
        }),
      };
    case 'renamePosition':
      return { ...state, savedPositions: renamePosition(state.savedPositions, action.id, action.name) };
    case 'setPositionFolder':
      return { ...state, savedPositions: setFolder(state.savedPositions, action.id, action.folder) };
    case 'movePosition':
      return { ...state, savedPositions: movePosition(state.savedPositions, action.id, action.dir) };
    // …and it keeps its place among the folders as they've been arranged.
    // `ownerId` is whose folder it is — the coach's own (null) or a
    // student's lesson — and nobody else's folder of the same name changes.
    // A folder's sub-folders go with it (lib/folderTree.js), and `to` may
    // put a folder inside another ("Openings › Italian") or a sub-folder out
    // on its own. A move that would make a third level changes nothing.
    case 'renamePositionFolder': {
      const owner = action.ownerId ?? null;
      const before = folderOrderFor(state.settings, owner);
      const moved = moveFolder(state.savedPositions, action.from, action.to, owner, Date.now());
      if (moved === state.savedPositions) return state;
      return {
        ...state,
        savedPositions: moved,
        // Never arranged: A–Z, with nothing to keep a place in.
        settings: before.length
          ? {
            ...state.settings,
            ...withFolderOrder(state.settings, owner, moveFolderInOrder(before, action.from, action.to)),
          }
          : state.settings,
      };
    }
    // A folder's own positions in the order given (`ids`), each into a
    // place one of them had.
    case 'arrangePositions': {
      const next = arrangeItems(state.savedPositions, action.ids);
      return next === state.savedPositions ? state : { ...state, savedPositions: next };
    }
    // Recycle: copies of saved positions, filed at the bottom of one lesson —
    // the coach's own (ownerId null) or a student's. `items` is
    // [{ srcId, id }], the new ids chosen by the caller so it can send the
    // very same copies on to the student's app; `now` likewise, so the copies
    // made here and the ones sent match. The originals don't change.
    case 'recyclePositions':
      return {
        ...state,
        savedPositions: recyclePositions(state.savedPositions, action.items, {
          ownerId: action.ownerId ?? null, folder: action.folder, now: action.now ?? Date.now(),
        }),
      };
    // The same position with the board as it is now — the marks drawn since
    // it was loaded, or the pieces moved. updatedAt is what lets sync tell a
    // fresh edit from a stale copy on another device. `drill`, when given, is
    // its recorded line now (null: it's no longer a drill); left out, the
    // line stays as it was.
    case 'updatePosition':
      return {
        ...state,
        savedPositions: (state.savedPositions ?? []).map((p) => {
          if (p.id !== action.id) return p;
          const { drill: _was, ...rest } = p;
          const drill = action.drill === undefined ? p.drill : cleanDrill(action.drill);
          return {
            ...rest,
            ...(action.fen ? { fen: action.fen } : {}),
            arrows: action.arrows ?? [],
            squares: action.squares ?? {},
            ...(drill ? { drill } : {}),
            updatedAt: Date.now(),
          };
        }),
      };
    case 'deletePosition':
      return { ...state, savedPositions: (state.savedPositions ?? []).filter((p) => p.id !== action.id) };
    default:
      return state;
  }
}

// ---------- Context / persistence ----------

const StoreContext = createContext(null);
// The settings alone (useSettings): the same object until a setting changes,
// where the state is a new one for every move saved and game synced.
const SettingsContext = createContext(null);

export function StoreProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, null, () => null);
  // Development only: lets a test drive the store from the console, the way
  // a sync or a listener would. Stripped from production builds.
  if (import.meta.env.DEV) window.__repertoireDispatch = dispatch;
  const [loaded, setLoaded] = useState(false);
  const saveTimer = useRef(null);

  useEffect(() => {
    (async () => {
      let saved = null;
      try { saved = await get(STORAGE_KEY); } catch { saved = null; }
      // Drafts saved when Studio and the analysis board were one board go to
      // the board they were on (lib/session.js) — once.
      const base = { ...(saved ?? emptyState()), ...(splitDrafts(saved, loadSession().nav) ?? {}) };
      const settings = { ...DEFAULT_SETTINGS, ...(base.settings ?? {}) };
      // There was a time before themes, and a state saved then has no `skin`
      // at all. Filling that gap from the defaults would hand a theme to
      // someone who never picked one — which is exactly what they'd notice on
      // opening the app one morning. An install with history gets what it has
      // always had; only a first run gets the new default.
      if (saved && base.settings?.skin === undefined) settings.skin = 'custom';
      dispatch({ type: 'hydrate', state: { ...base, settings } });
      setLoaded(true);
    })();
  }, []);

  // Keep the audio layer in step with whatever sounds are configured — both
  // your own uploads and the set that came with the chosen theme.
  useEffect(() => {
    if (state?.settings) setCustomSounds(state.settings.customSounds);
  }, [state?.settings?.customSounds]);

  useEffect(() => {
    setSoundSkin(state?.settings?.skin);
    // Decode the new set now rather than on the first move that needs it.
    // Priming already runs when a session opens, but that happens before this
    // effect has told the audio layer which theme is on, so without this the
    // first themed move of the app's life arrives behind a fetch.
    primeSounds().catch(() => { /* no audio yet — the first play will fetch */ });
  }, [state?.settings?.skin]);

  useEffect(() => {
    if (state?.settings) setVolume(state.settings.volume ?? 1);
  }, [state?.settings?.volume]);

  // Asked for by saveNow (below): the next change is written straight away.
  const urgent = useRef(false);
  useEffect(() => {
    if (!loaded || !state) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const write = () => set(STORAGE_KEY, state).catch((err) => console.error('Failed to save state:', err));
    // With the page hidden iOS can suspend it at any moment, and a timer may
    // never run: what's dispatched as it goes to the background — Studio
    // saving its last edits, say — is written now.
    if (urgent.current || document.hidden) {
      urgent.current = false;
      write();
      return;
    }
    saveTimer.current = setTimeout(() => { saveTimer.current = null; write(); }, 400);
  }, [state, loaded]);

  // The 400ms debounce above is fine while the app stays open, but iOS can
  // (and does) suspend or fully discard a backgrounded tab/home-screen app
  // within that window — a move played right before switching apps, locking
  // the screen, or letting the device sleep would otherwise vanish with no
  // pending write to fall back on. `visibilitychange` fires reliably the
  // instant the page is hidden (app-switch, screen lock, sleep); `pagehide`
  // covers the same moment on browsers that skip it. Both flush immediately
  // instead of waiting on the timer, using a ref so this listener — set up
  // once — always writes whatever state is current, not what was current
  // when it was registered.
  const stateRef = useRef(state);
  stateRef.current = state;
  // For a Save button, called just after its dispatch: what's waiting on
  // the pause above is written now, and so is the change the dispatch makes
  // — not left for a timer that a tab switch or a closed app might stop.
  const saveNow = useRef(() => {
    urgent.current = true;
    if (saveTimer.current == null) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    set(STORAGE_KEY, stateRef.current).catch((err) => console.error('Failed to save state:', err));
  }).current;
  useEffect(() => {
    if (!loaded) return undefined;
    const flush = () => {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
      set(STORAGE_KEY, stateRef.current).catch((err) => console.error('Failed to save state:', err));
    };
    const onVisibility = () => { if (document.hidden) flush(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
    };
  }, [loaded]);

  // The theme 'system': the settings stay the same when the device turns light
  // or dark, but what they mean doesn't, so everything drawn from them (boards,
  // mini boards, Settings) is drawn again then, as if a setting had changed.
  const [turns, turned] = useReducer((n) => n + 1, 0);
  const followsDevice = state?.settings?.theme === 'system';
  useEffect(() => (followsDevice ? watchSystemTheme(turned) : undefined), [followsDevice]);
  const settings = useMemo(() => (turns ? { ...state?.settings } : state?.settings), [state?.settings, turns]);

  if (!loaded || !state) {
    return <div className="loading-screen">Loading…</div>;
  }
  return (
    <StoreContext.Provider value={{ state, dispatch, saveNow }}>
      <SettingsContext.Provider value={settings}>
        {children}
      </SettingsContext.Provider>
    </StoreContext.Provider>
  );
}

// The fallback keeps a missing provider (only really possible mid hot-reload)
// from taking the whole app down while destructuring.
const NO_STORE = { state: null, dispatch: () => {}, saveNow: () => {} };

export function useStore() {
  return useContext(StoreContext) ?? NO_STORE;
}

// Just the settings — for a part that reads nothing else of the library (a
// board, a move list): it's drawn again when a setting changes, and not for
// every change to the library around it (useStore's `state` is a new one
// each time: a board on useStore was redrawn, all sixty-four squares, for
// each move's autosave).
const NO_SETTINGS = {};
export function useSettings() {
  return useContext(SettingsContext) ?? NO_SETTINGS;
}

export function useOpening(openingId) {
  const { state } = useStore();
  return findOpening(state, openingId);
}
