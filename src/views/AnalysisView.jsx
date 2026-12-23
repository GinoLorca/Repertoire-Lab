import React, {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import { Chess } from 'chess.js';
import Board from '../components/Board';
import { useStore, uid } from '../store';
import { Engine, formatScore } from '../lib/engine';
import { runGameReview, checkMoves } from '../lib/gameReview';
import {
  buildSimilarIndex, similarOpenings, describeDiff, differingSquares, MIN_PLY,
} from '../lib/similarOpenings';
import { fetchExplorer, explorerTotals, pct } from '../lib/explorer';
import { useViewportWidth, useViewportHeight } from '../components/useViewportWidth';
import {
  topInset, bottomInset, leftInset, rightInset,
} from '../lib/safeArea';
import BoardArrows from '../components/BoardArrows';
import ArrowProfileLabel from '../components/ArrowProfileLabel';
import {
  profileOf, drawArrow as drawProfileArrow, drawSquare as drawProfileSquare, recolorAll, squareMarkStyle,
  reviewPenColor, isReviewPenKey,
  colorOfNext,
} from '../lib/arrowProfiles';
import {
  watchHeldKeys, heldKeys, markDrawn, onRelease,
} from '../lib/penHold';
import { useHoldToDraw } from '../components/useHoldToDraw';
import { movable } from '../lib/grab';
import CompareView from './CompareView';
import GameEditor from '../components/GameEditor';
import EvalBar from '../components/EvalBar';
import MaterialBar from '../components/MaterialBar';
import { materialDiff } from '../lib/material';
import { playMoveSound, playEventSound } from '../lib/sound';
import { tacticCueDue, CUE_AFTER_MS } from '../lib/tacticCue';
import {
  EVENT_TYPES, resultFor, tidyEvent, matchPlayerByName,
} from '../lib/games';
import {
  positionIndexFor, bookMovesAt, matchGameToRepertoire, moveLabel, repertoireSide,
  bookName, REPERTOIRE_SOURCES,
} from '../lib/repertoire';
import { sideOf, sideFromNames } from '../lib/pov';
import { lineFor } from '../lib/curate';
import LegalDots from '../components/LegalDots';
import LinePicker from '../components/LinePicker';
import { useBookIndex } from '../lib/usePositions';
import PromotionPicker from '../components/PromotionPicker';
import BoardEditor from '../components/BoardEditor';
import GameFlagPicker from '../components/GameFlagPicker';
import { lastMoveOf, NOTE_HIGHLIGHT_STYLE, PICKED_STYLE } from '../lib/legalMoves';
import { suitPick } from '../lib/suitMarks';
import { skinId, skinMarks } from '../lib/skins';
import { pieceStyleOf } from '../lib/pieceStyles';
import { useBackGuard } from '../lib/backGuard';
import { parseStudyUrl, fetchStudyPgn } from '../lib/lichess';
import { pgnTextToEntries } from '../lib/pgnImport';
import { BADGES, BADGE_BY_ID } from '../lib/badges';
import MoveBadge from '../components/MoveBadge';
import MoveTree from '../components/MoveTree';
import MoveNote from '../components/MoveNote';
import MiniBoard from '../components/MiniBoard';
import {
  parseMarks, withMarks, drawingOf, marksOfDrawing, START,
} from '../lib/marks';
import {
  startFenOf, newGameAt, canonicalStartFen, isStandardStart, fen4 as positionKey, sideToMove,
} from '../lib/startPos';
import {
  makeTree, lineThrough, nodePath, addMove, promote, promoteOne, removeNode,
  keepMainLineOnly, hasVariations, mainLineFrom, branchRootOf, lastMainLineAncestor, alternativesAt,
  anchorToGame, gameLineOf, withNotesOnNodes, findNode,
} from '../lib/moveTree';
import {
  gameFieldsFromDoc, diffGameFields, serializeDoc, parseDoc, docBytes, docIsEmpty,
  pruneAnnotations, MAX_NOTE, MAX_REVIEW_BYTES,
} from '../lib/analysisDoc';
import { seedFor } from '../lib/studioSeed';
import { cleanMoments, momentMarks } from '../lib/moments';
import MomentsPanel from '../components/MomentsPanel';
import MomentBoards from '../components/MomentBoards';
import MomentPresenter from '../components/MomentPresenter';
import CaptureCalc, { readHideCount, writeHideCount } from '../components/CaptureCalc';
import { useCalcEval } from '../lib/useCalcEval';
import {
  calcLine, calcCount, calcStart, calcPlay, calcStep, calcKeep, calcFollow, startText as calcStartText, moveLabel as calcMoveLabel,
  calcKeepMarks, calcNodeAt, drawingsHere, applyDrawing,
} from '../lib/captureCalc';
import ArchiveDialog from '../components/PgnArchive';
import { readPgnFiles, indexGames, openGame } from '../lib/pgnArchive';
import { DockLayout, WorkspaceBar, useWorkspace } from '../components/Workspace';
import {
  DEFAULT_LAYOUT, PANELS, foldLayout, solveDock, sameLayout, isOpen, groupOf, moveItem, closePanel, openPanel,
  setCollapsed, resizeBetween,
} from '../lib/workspace';
import { reviewKey, pathTo, nodeAtPath } from '../lib/reviewsInProgress';
import { analysisSourceKey, sessionFor, gameMovesKey } from '../lib/session';
import { openReview } from '../components/ReviewReader';
import { holdSends, releaseSends, sendOnce } from '../lib/cloud/sendHold';
import { cardHasRoom } from '../lib/cloud/reviews';
import { recordsFor, cleanRecords, writesReviewLayer, withGameReview } from '../lib/gameReviewBridge';
import { useDuetLayer } from '../components/DuetProvider';
import { duetRecords, linesFrom } from '../lib/duet/apply';
import {
  reviewOnBoard, chipsOf, refOf, marksWith, TACTIC_COLOR,
} from '../lib/reviewOnBoard';
import {
  setMarksAt, setCommentAt, setBadgeAt, setLineColorAt, removeLineFrom, hasLineFrom, fits, reviewBadge, REVIEW_LINE_COLORS,
} from '../lib/reviewEdit';
import { openGameReview } from '../lib/openGameReview';
import {
  BookIcon, PencilIcon, AlertIcon, PlayIcon, SkipStartIcon, SkipEndIcon, DownloadIcon, GearIcon,
  FlaskIcon, CommentIcon, TargetIcon, UploadIcon, CheckIcon, HelpIcon, FolderIcon, ResetIcon, EyeIcon, EyeOffIcon,
  ClipboardIcon,
} from '../components/Icons';
import { treeToPgn } from '../lib/pgn';
import { copyText } from '../lib/clipboard';
import {
  PENS, SHORTCUTS, defaultPen, shortcutKey, shortcutMap, isComboKey, comboMatchesEvent, formatShortcutKey,
  eventKey, keyToken,
} from '../lib/shortcuts';
import { formatGameDate } from '../lib/gameDate';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// The positions a line passes through, from `startFen`: [fen before any move,
// fen after move 1, …] — as far as its moves are legal.
function fensAlong(startFen, sans) {
  const game = new Chess(startFen);
  const out = [game.fen()];
  for (const san of sans) {
    try { if (!game.move(san)) break; } catch { break; }
    out.push(game.fen());
  }
  return out;
}

// A repertoire line's own arrows and squares ([%cal]/[%csl] in its comments),
// as this board's per-position drawing — so they show, and can be changed,
// when the line is analysed.
function drawingsFromComments(sans, comments, startFen = START_FEN) {
  const fens = fensAlong(startFen, sans);
  const out = {};
  fens.forEach((f, i) => {
    const raw = comments?.[i === 0 ? START : i - 1];
    if (!raw) return;
    const d = drawingOf(parseMarks(raw));
    if (d.arrows.length || Object.keys(d.squares).length) out[f] = d;
  });
  return out;
}

const EMPTY_MARKS = { arrows: [], squares: {} };

// A finger is this device's main pointer (an iPad, a phone), not a mouse.
const COARSE = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
const FULL_KEY = 'rl.analysis.full';
// The repertoire's index while it's still being filed (lib/usePositions useBookIndex): nothing in it.
const NO_BOOK_YET = new Map();
const HIDE_MOVES_KEY = 'rl.analysis.full.hideMoves';

// Best move, second, third — three hues rather than three blues, so a glance at
// the board tells you which arrow is which line. Read on light and dark squares.
const ARROW_COLORS = [
  'rgba(56, 176, 120, 0.92)', // green — the engine's first choice
  'rgba(59, 132, 235, 0.85)', // blue
  'rgba(226, 142, 46, 0.85)', // amber
];

// A game's saved variation tree, but only while it still describes this
// game. Its main line must be the game's moves: once the moves change — edited
// here, or corrected by a coach from another account — an old tree would show
// the old game. It isn't deleted for that; it's just not used.
function treeFor(line) {
  if (!line?.tree) return null;
  const trunk = mainLineFrom(line.tree).map((n) => n.san);
  const moves = line.moves ?? [];
  return trunk.length === moves.length && trunk.every((m, i) => m === moves[i]) ? line.tree : null;
}

export default function AnalysisView({
  initialLine, initialLab, coachMode, mode: routeMode, onModeChange, positionId, onPositionChange,
  setupSlug, onSetupChange, editorScope = null, onEditorScopeChange, onBoard, onReset,
  // Set here to "over to the analysis board" (pickTab('engine')): Analysis in
  // the bar at the top, pressed on the Board Editor (App's navTo).
  toEngineRef = null,
}) {
  const { state, dispatch, saveNow } = useStore();
  // Nothing explicit was asked for — a blank "Analysis" open or a Coaches
  // Corner Studio session — so whatever was still on the board last time
  // wins. This is what survives a backgrounded tab: iOS can and does reload
  // an inactive tab or home-screen app from scratch under memory pressure,
  // which would otherwise wipe every move just played with nothing saved.
  // A reload (pull-to-refresh, a new build) keeps it too: none of those is
  // you closing the app (lib/session.js) — and so does going somewhere else
  // in the app and coming back, or over to Studio's board and back. Reset
  // board is how a board starts over (App's resetBoard). Studio (coachMode)
  // is a board of its own, with its own drafts: nothing on it shows up here,
  // or the other way round.
  const blankDraft = (!initialLine && !initialLab)
    ? ((coachMode ? state.studioDraft : state.analysisDraft) ?? null) : null;
  const draftBoard = coachMode ? 'studio' : undefined;
  // Any other board — a game from a student's card, a repertoire line, a Lab
  // entry — keeps its work too, in analysisSessionDraft (Studio's in
  // studioSessionDraft), under what it's the board of: open that same thing
  // again (or come back to it after iOS closed the app) and it's as you left
  // it. In Studio on a game the notes, badges and drawings are already saved
  // on the game as you go, so only where you were comes back — unless the
  // board had been switched to something else, which then comes back whole
  // and not attached to the game.
  // A game's, only while it still belongs to the game (lib/session
  // sessionFor): the game changed since on another device, or opened again
  // from its card after the board was switched to other moves, it opens as
  // it is now.
  const sourceKey = analysisSourceKey(initialLine, initialLab, coachMode);
  const [savedGameNow] = useState(() => (initialLine?.gameId && initialLine?.playerId
    ? state.players.find((p) => p.id === initialLine.playerId)?.games?.find((g) => g.id === initialLine.gameId) ?? null
    : null));
  const [resumed] = useState(() => sessionFor(
    coachMode ? state.studioSessionDraft : state.analysisSessionDraft,
    { sourceKey, line: initialLine, game: savedGameNow },
  ));
  // The game's moves this board was opened on, kept with its work: the next
  // open can tell the game has changed since.
  const [openedOnMoves] = useState(() => resumed?.gameMoves
    ?? (savedGameNow ? gameMovesKey(savedGameNow.moves) : null));
  const studioGame = Boolean(coachMode && initialLine?.gameId && initialLine?.playerId);
  // Detached: the board was a saved game's and has since been switched to
  // something else (see detach below). Up here because the saved session
  // records it.
  const [detached, setDetached] = useState(Boolean(resumed?.detached));
  const detachedRef = useRef(Boolean(resumed?.detached));
  const draft = blankDraft ?? (resumed && (!studioGame || resumed.detached) ? resumed : null);
  // Seeded from the URL (/analysis/editor opens the editor) and reported back
  // as it changes, so the address keeps up. Still local state: this view
  // switches modes in a dozen places and none of them should have to know
  // about routing.
  const [mode, setMode] = useState(routeMode ?? 'engine'); // 'engine' | 'compare' | 'editor'
  // Full screen (the Engine tab): the board as big as the window allows, the
  // moves beside it (or under it, held upright), the rest stepped away — for
  // a lesson on a projector, a board the back of the room can read. Kept on
  // this device, as Game Review's is; on a computer it takes the browser's
  // own full screen too, and leaving that (Esc) leaves this.
  const [fullAsked, setFullAsked] = useState(() => {
    try { return localStorage.getItem(FULL_KEY) === '1'; } catch { return false; }
  });
  const fullOn = fullAsked && mode === 'engine';
  const browserFull = useRef(false);
  const keepFull = (on) => {
    setFullAsked(on);
    try { localStorage.setItem(FULL_KEY, on ? '1' : '0'); } catch { /* not kept: fine */ }
  };
  const enterFull = () => {
    keepFull(true);
    if (COARSE || document.fullscreenElement || !document.documentElement.requestFullscreen) return;
    document.documentElement.requestFullscreen().then(() => { browserFull.current = true; }).catch(() => {});
  };
  const exitFull = () => {
    keepFull(false);
    if (browserFull.current && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    browserFull.current = false;
  };
  useEffect(() => {
    const left = () => {
      if (!document.fullscreenElement && browserFull.current) { browserFull.current = false; keepFull(false); }
    };
    document.addEventListener('fullscreenchange', left);
    return () => document.removeEventListener('fullscreenchange', left);
  }, []);
  // Full screen's moves can be put out of sight (Hide, on their card): in a
  // notation lesson the class reads the move off the board, and the list
  // would say it for them. Only the notation goes: the step buttons and the
  // arrow keys walk the moves as ever. Kept on this device, as full screen
  // is, so a reload in the middle of a lesson doesn't give the moves away.
  const [hideMovesAsked, setHideMovesAsked] = useState(() => {
    try { return localStorage.getItem(HIDE_MOVES_KEY) === '1'; } catch { return false; }
  });
  const movesHidden = fullOn && hideMovesAsked;
  const keepMovesHidden = (on) => {
    setHideMovesAsked(on);
    try { localStorage.setItem(HIDE_MOVES_KEY, on ? '1' : '0'); } catch { /* not kept: fine */ }
  };
  // Set as the Capture Calculator turns on and off (below): with it on, Esc
  // turns it off first (the board's own keys), not full screen with it.
  const calcOnRef = useRef(false);
  useEffect(() => {
    if (!fullOn) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const t = e.target;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(t?.tagName) || t?.isContentEditable) return;
      if (calcOnRef.current) return;
      exitFull();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullOn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onModeChange?.(mode === 'engine' ? null : mode); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  // Back/forward moves the URL without touching this view, so follow it.
  useEffect(() => {
    const wanted = routeMode ?? 'engine';
    if (wanted !== mode) setMode(wanted);
  }, [routeMode]); // eslint-disable-line react-hooks/exhaustive-deps
  // A line set up from a position is analysed from there.
  const [baseFen, setBaseFen] = useState(
    draft?.baseFen ?? initialLab?.baseFen ?? newGameAt(startFenOf(initialLine)).fen(),
  );
  // The game is a tree: playing something else from an earlier move keeps what
  // came after as a variation. `head` is the move the board is sitting on.
  // initialLine?.tree: a game Studio previously ran "Save changes" on keeps
  // its explored variations this way — see setGameTree in store.jsx. Without
  // it, a game only ever has its flat played-moves trunk to rebuild from.
  // A saved game's board opens from the game as the store holds it (seedFor).
  // Studio (coachMode) on a linked student's own game edits the coach's
  // review of it; a plain look at that game shows it as the student has it.
  const [seed] = useState(() => (!blankDraft && !resumed?.detached && !initialLab
    && initialLine?.gameId && initialLine?.playerId
    ? seedFor(state.players, initialLine, { review: Boolean(coachMode) }) : null));
  const [tree, setTree] = useState(() => (
    draft?.tree ?? initialLab?.tree ?? seed?.tree ?? treeFor(initialLine)
    ?? makeTree(initialLab?.moves ?? initialLine?.moves ?? [])));
  // Loaded lines open at the start — except a review being continued from
  // Coaches Corner's "Reviews in progress", which opens where it was left.
  const [head, setHead] = useState(() => {
    if (draft?.head && findNode(draft.tree ?? tree, draft.head)) return draft.head;
    if (seed && resumed?.headPath?.length) return nodeAtPath(seed.tree, resumed.headPath);
    if (seed && initialLine?.resumePath?.length) return nodeAtPath(seed.tree, initialLine.resumePath);
    return 'root';
  });
  const [orientation, setOrientation] = useState(draft?.orientation ?? resumed?.orientation ?? 'white');
  // The engine runs from the moment the board opens unless you've turned that
  // off — arrows and the eval bar are Stockfish's, so nothing to draw until it
  // is thinking.
  const [engineOn, setEngineOn] = useState(state.settings.engineAuto !== false);
  const [engineLines, setEngineLines] = useState({});
  const [engineStatus, setEngineStatus] = useState('off');
  const [db, setDb] = useState('lichess');
  const [explorer, setExplorer] = useState(null);
  const [explorerError, setExplorerError] = useState(null);
  const [fenInput, setFenInput] = useState('');
  // Lab notebook. `labId` is set once this session has been saved, so Save
  // updates that entry instead of quietly making a second copy of it.
  const [labId, setLabId] = useState(draft?.labId ?? initialLab?.id ?? null);
  const [labTitle, setLabTitle] = useState(draft?.labTitle ?? initialLab?.title ?? '');
  const [labNote, setLabNote] = useState(draft?.labNote ?? initialLab?.note ?? '');
  // The notebook's card went with Studio (hidden: see App's noStudio): the
  // analysis board doesn't offer it. Only a saved entry opened from
  // Collections → Lab still brings it, so its notes can be read and kept up.
  const labOffered = Boolean(coachMode || initialLab);
  const [saveLineOpen, setSaveLineOpen] = useState(false);
  // Coach's Corner: a badge and a note on the specific move currently
  // selected, keyed by its node id rather than a ply number — a tree has
  // branches, and a ply number alone can't tell two of them apart.
  const [moveBadges, setMoveBadges] = useState(() => draft?.moveBadges ?? initialLab?.moveBadges ?? seed?.badges ?? {});
  const [moveNotes, setMoveNotes] = useState(() => draft?.moveNotes ?? initialLab?.moveNotes ?? seed?.notes ?? {});
  // A colour on a whole variation, not one move — "this line was the one
  // that should've been played", marked green/blue/yellow for a top-three
  // ranking. Keyed by the branch's own root id (see branchRootOf), so
  // wherever within it the board or a click actually points, the colour
  // always resolves to the same row.
  const [variationHighlights, setVariationHighlights] = useState(
    () => draft?.variationHighlights ?? initialLab?.variationHighlights ?? seed?.highlights
      ?? initialLine?.variationHighlights ?? {},
  );
  // Before & After (lib/moments): critical positions, each with where the
  // game went from it and, sometimes, where it should have gone. Kept by the
  // moves that lead to each place, so they survive the tree being rebuilt.
  const [moments, setMoments] = useState(() => draft?.moments ?? initialLab?.moments ?? seed?.moments ?? []);
  // The note being typed, with the move it belongs to — so moving the board on,
  // or leaving it, saves it to that move and never to the next one.
  const [noteDraft, setNoteDraft] = useState(() => ({ id: 'root', text: moveNotes.root ?? '' }));
  const [studyUrl, setStudyUrl] = useState('');
  const [studyBusy, setStudyBusy] = useState(false);
  const [studyError, setStudyError] = useState(null);
  const [studyGames, setStudyGames] = useState(null); // entries from a fetched study, to pick a chapter from
  // A .pgn or .zip uploaded onto the board (lib/pgnArchive): its games, the
  // list of them open or not, and which one is on the board.
  const [archive, setArchive] = useState(null); // { name, games, skipped, truncated, files }
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveAt, setArchiveAt] = useState(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [dropping, setDropping] = useState(false);
  const uploadRef = useRef(null);
  const [pgnText, setPgnText] = useState(''); // pasted PGN/movetext, loaded straight onto the board
  const [pgnOpen, setPgnOpen] = useState(false);
  const engineRef = useRef(null);
  const viewportWidth = useViewportWidth();
  const viewportHeight = useViewportHeight();

  // ---------- Board annotations (arrows + square highlights) ----------
  // Kept per position, so stepping back and forth keeps each position's marks.
  const [annotations, setAnnotations] = useState(
    () => draft?.annotations ?? initialLab?.annotations ?? seed?.annotations ?? initialLine?.annotations ?? {},
  );
  // The active pen — what a touch drag draws in, and a mouse drag falls back
  // to when no pen key (below) is held. Starts at, and resets to, whatever
  // Settings → default pen colour says; the swatches can still change it
  // in between for a touch user, who has no key to hold.
  const [drawColor, setDrawColor] = useState(() => defaultPen(state.settings).value);
  useEffect(() => {
    setDrawColor(defaultPen(state.settings).value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.settings.defaultPen]);
  const [drawMode, setDrawMode] = useState(false);
  const [drawFrom, setDrawFrom] = useState(null);
  // A finger held on a square and dragged (useHoldToDraw): the square it's over.
  const [holdTo, setHoldTo] = useState(null);
  const [picked, setPicked] = useState(null); // click-to-move: the piece you tapped
  // A square glowed because a move reference in a note was clicked — see
  // MoveNote.jsx. `key` forces the CSS animation to restart even when the
  // same square is clicked again before the last glow finished fading.
  const [noteHighlight, setNoteHighlight] = useState(null); // { square, key }
  useEffect(() => {
    if (!noteHighlight) return undefined;
    const t = setTimeout(() => setNoteHighlight(null), 1100);
    return () => clearTimeout(t);
  }, [noteHighlight]);
  const highlightNoteSquare = (square) => setNoteHighlight({ square, key: Date.now() });
  const [pendingPromotion, setPendingPromotion] = useState(null); // {from, to, color} awaiting a piece choice
  // The Capture Calculator (lib/captureCalc, components/CaptureCalc): null
  // when off. Its moves are its own — the board's tree and `head` stay where
  // it was turned on, so turning it off puts the board back and saves
  // nothing, unless "Keep as a side line" puts them into the tree.
  const [calc, setCalc] = useState(null);
  calcOnRef.current = Boolean(calc);
  const [calcHidden, setCalcHidden] = useState(readHideCount); // "Hide the count", this device only
  // The Board Editor's position as Send to analysis would take it (set by
  // components/BoardEditor while it's open): read when the editor is left
  // for the analysis board, and by the calculator's key there.
  const editorSnapRef = useRef(null);
  const calcCountHidden = Boolean(calc && calcHidden);   // ...and while it's on, the material bars too
  const [saving, setSaving] = useState(false); // "save to Games" dialog
  const [resetOpen, setResetOpen] = useState(false); // "Start a fresh board?"
  // Game Review: a full engine pass over the loaded game, badging every move
  // the way a coach would by hand — see runReview below.
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewProgress, setReviewProgress] = useState(null); // {done, total}
  const [reviewResult, setReviewResult] = useState(null); // {accuracy: {white, black}}
  const [sidePane, setSidePane] = useState(resumed?.sidePane ?? (coachMode ? 'annotate' : 'engine')); // engine | explorer | similar | annotate

  // The saved game this board is showing, if any — initialLine is a snapshot
  // from the moment "Analyze" was pressed, but notes/themes edited here need
  // to read (and write) the live copy, not that snapshot.
  const liveGame = useMemo(() => {
    if (!initialLine?.gameId || !initialLine?.playerId) return null;
    const owner = state.players.find((p) => p.id === initialLine.playerId);
    return owner?.games.find((g) => g.id === initialLine.gameId) ?? null;
  }, [state.players, initialLine?.gameId, initialLine?.playerId]);

  // The game's Game Review (lib/reviewOnBoard): its side lines on the tree,
  // its comments, marks, badges, line colours, CLAMP and tactics with the
  // board's own, the Notes card and a Larry Review beside it. Live: a review
  // that changes elsewhere (the coach's, arriving) shows as it comes.
  //
  // And the board changes it (lib/reviewEdit): on a saved game, what's drawn
  // here, a move's comment and badge, a side line's colour, a side line taken
  // out — all go into the same record Game Review writes, so the two screens
  // never disagree. CLAMP, tactics, the Notes card and Larry Review are
  // changed in Game Review (Edit in Game Review). Only while the tree's main
  // line is the game's moves; a move past the game's end stays the board's.
  const reviewOwner = useMemo(
    () => (initialLine?.playerId ? state.players.find((p) => p.id === initialLine.playerId) ?? null : null),
    [state.players, initialLine?.playerId],
  );
  const reviewRecords = useMemo(
    () => (liveGame && !coachMode ? recordsFor(liveGame, reviewOwner) : null),
    [liveGame, reviewOwner, coachMode],
  );
  const gameMoves = liveGame?.moves;
  const trunkIsGame = useMemo(() => {
    const gm = gameMoves ?? [];
    if (!gm.length) return false;
    const trunk = mainLineFrom(tree);
    return trunk.length >= gm.length && gm.every((m, i) => trunk[i].san === m);
  }, [tree, gameMoves]);
  const reviewEditable = Boolean(liveGame && !coachMode && reviewOwner && trunkIsGame);
  const review = useMemo(() => {
    if (!reviewRecords || !trunkIsGame) return null;
    try {
      return reviewOnBoard({
        tree, moves: liveGame.moves, startFen: liveGame.startFen ?? null, records: reviewRecords, side: liveGame.meta?.color ?? null,
      });
    } catch {
      return null;
    }
  }, [tree, reviewRecords, liveGame, trunkIsGame]);
  // Its side lines, onto the board's tree (a move already there is followed).
  useEffect(() => { if (review && review.tree !== tree) setTree(review.tree); }, [review]); // eslint-disable-line react-hooks/exhaustive-deps
  // Larry-Duet's analysis of the game: the coach's alone, on the coach's own
  // devices (components/DuetProvider) — shown with the game's review, read
  // only, never written into it (a game's review reaches a linked student,
  // and this must not). Its side lines stay in its card, out of the board's
  // tree (a tree saved with the game would carry them to the student too).
  const duetP = useDuetLayer(!coachMode ? liveGame : null);
  const duet = useMemo(() => {
    if (!duetP || !trunkIsGame) return null;
    try {
      return reviewOnBoard({
        tree, moves: liveGame.moves, startFen: liveGame.startFen ?? null, records: duetRecords(duetP), side: liveGame.meta?.color ?? null,
      });
    } catch {
      return null;
    }
  }, [tree, duetP, liveGame, trunkIsGame]);
  const [duetFull, setDuetFull] = useState(false);
  const reviewChips = useMemo(() => {
    const own = chipsOf(review);
    const larry = chipsOf(duet);
    if (!larry) return own;
    const out = { ...(own ?? {}) };
    for (const [id, list] of Object.entries(larry)) {
      const have = new Set((out[id] ?? []).map((c) => c.key));
      out[id] = [...(out[id] ?? []), ...list.filter((c) => !have.has(c.key)).map((c) => ({ ...c, title: `Larry-Duet — ${c.title}` }))];
    }
    return out;
  }, [review, duet]);
  // A move's badge: one set in Game Review (here or there), else one the game
  // already had, else Larry-Duet's (the coach's eyes only), else the engine's.
  const shownBadges = useMemo(
    () => (review || duet ? {
      ...(review?.engineBadges ?? {}), ...(duet?.ownBadges ?? {}), ...moveBadges, ...(review?.ownBadges ?? {}),
    } : moveBadges),
    [review, duet, moveBadges],
  );
  const shownHighlights = useMemo(
    () => (review ? { ...review.lineColors, ...variationHighlights } : variationHighlights),
    [review, variationHighlights],
  );
  // Where a move is in the record (a ply, or [ply, uci…]); null for one past
  // the game's end, which the review can't hold.
  const reviewRefAt = (nodeId) => {
    if (!reviewEditable) return null;
    const r = refOf(tree, nodeId, liveGame.startFen ?? null);
    const n = liveGame.moves.length;
    if (!r) return null;
    if ('ply' in r) return r.ply <= n ? r.ply : null;
    return r.line[0] <= n ? r.line : null;
  };
  // None while the Capture Calculator is on: the board is showing its scratch
  // moves (head stays where it was turned on), so a drawing, comment or badge
  // then must never land on the game's move or reach a student.
  const reviewRefHere = useMemo(() => (calc ? null : reviewRefAt(head)), [reviewEditable, tree, head, Boolean(calc)]); // eslint-disable-line react-hooks/exhaustive-deps
  // What the review says on the move on the board — and, editable, what can be changed there.
  const reviewHere = useMemo(() => {
    if (!review && reviewRefHere == null) return null;
    const note = review?.notes[head] ?? '';
    const clamp = review?.clamp[head] ?? [];
    const tactics = review?.tactics[head] ?? [];
    const own = review?.ownBadges[head] ?? null;
    const badge = own ?? review?.engineBadges[head] ?? null;
    if (reviewRefHere == null && !note && !clamp.length && !tactics.length && !badge) return null;
    return {
      note, clamp, tactics, badge, own, engine: !own, editable: reviewRefHere != null,
    };
  }, [review, head, reviewRefHere]);

  // Writing it: the record as last written here, until the store has it (two
  // changes in a row build on each other); your review of a student's own
  // game goes to them a few seconds after the last change, or on Save, or as
  // the board closes.
  const reviewWritten = useRef(null);
  const reviewPending = useRef(null); // { playerId, gameId, body } not sent yet
  const reviewTimer = useRef(0);
  const [reviewSave, setReviewSave] = useState(null); // null | 'saved' | 'full'
  const latestReview = () => {
    const w = reviewWritten.current;
    return w && (w.at ?? 0) > (reviewRecords?.at ?? 0) ? w : reviewRecords;
  };
  const publishReview = () => {
    clearTimeout(reviewTimer.current);
    const d = reviewPending.current;
    if (!d) return;
    reviewPending.current = null;
    dispatch({ type: 'setGameReview', ...d, publish: true });
  };
  const publishReviewRef = useRef(publishReview);
  publishReviewRef.current = publishReview;
  useEffect(() => () => publishReviewRef.current(), []);
  const writeReview = (mutate) => {
    if (!reviewEditable) return false;
    const base = latestReview();
    const was = base?.an ?? '';
    const an = mutate(was);
    if (an === was) return true;
    if (!fits(an)) { setReviewSave('full'); return false; }
    const at = Date.now();
    const rec = cleanRecords({ note: '', ...(base ?? {}), an, at });
    reviewWritten.current = rec ?? { note: '', an: '', at };
    if (writesReviewLayer(liveGame, reviewOwner)) {
      const body = withGameReview(liveGame.review?.body, liveGame, rec);
      dispatch({ type: 'setGameReview', playerId: reviewOwner.id, gameId: liveGame.id, body, publish: false });
      reviewPending.current = { playerId: reviewOwner.id, gameId: liveGame.id, body };
      clearTimeout(reviewTimer.current);
      reviewTimer.current = setTimeout(() => publishReviewRef.current(), 3000);
    } else {
      dispatch({ type: 'setGameReviewRecords', playerId: reviewOwner.id, gameId: liveGame.id, records: rec });
    }
    setReviewSave('saved');
    return true;
  };
  const reviewToStudent = Boolean(liveGame && reviewOwner && writesReviewLayer(liveGame, reviewOwner));
  const setReviewComment = (text) => {
    if (reviewRefHere == null) return;
    writeReview((an) => setCommentAt(an, reviewRefHere, text));
  };
  const setReviewBadge = (id) => {
    if (reviewRefHere == null || reviewRefHere === 0) return;
    writeReview((an) => setBadgeAt(an, reviewRefHere, id));
  };
  // The same game in Game Review, at the move on the board.
  const editInGameReview = () => {
    if (!initialLine?.gameId || !initialLine?.playerId) return;
    publishReview();
    const at = refOf(tree, head, liveGame?.startFen ?? null);
    openGameReview({ playerId: initialLine.playerId, gameId: initialLine.gameId, reviewOpts: at ? { at } : null });
  };

  // Board options, shared with the Settings tab.
  const showEvalBar = state.settings.evalBar !== false;
  const showEngineLines = state.settings.engineLines !== false;
  const showEngineArrows = state.settings.engineArrows !== false;
  // Settings → Keyboard → Presenter clicker: ↑/↓ step one move, like ←/→.
  const clickerMode = !!state.settings.clickerMode;
  // Each candidate can be drawn or left off on its own — some people only want
  // the best move on the board.
  const arrowOn = [
    state.settings.arrowBest !== false,
    state.settings.arrowSecond !== false,
    state.settings.arrowThird !== false,
  ];
  // E (as on Chess Arcade): the suggested moves — lines and arrows — out of
  // sight, while the engine and the eval bar keep going.
  const hideSuggestions = state.settings.hideSuggestions === true;
  const keyName = (id) => formatShortcutKey(shortcutKey(state.settings, id));
  const soundOn = state.settings.soundEnabled !== false;
  const [boardMenu, setBoardMenu] = useState(false); // the board's own settings

  // A board picking up its own saved work skips the first load of its line:
  // that would put the line back over what was on the board.
  const skipLineLoad = useRef(Boolean(draft && initialLine));
  useEffect(() => {
    if (skipLineLoad.current) { skipLineLoad.current = false; return; }
    // A saved game already opened from the store (seedFor) — rebuilding it
    // here from the snapshot would give its moves new ids and lose the notes.
    if (initialLine && !seed) {
      setBaseFen(newGameAt(startFenOf(initialLine)).fen());
      // A game Studio has already run "Save changes" on carries its explored
      // variations this way (see setGameTree); its trunk is still the same
      // sequence as initialLine.moves, so the ply-keyed comments/badges below
      // still land correctly even though this tree is richer than a fresh one.
      const t = treeFor(initialLine) ?? makeTree(initialLine.moves);
      setTree(t);
      setHead('root');
      // Whatever a coach badged or wrote on this line comes with it — "Analyze
      // this line" is the ordinary way anyone reaches this board, not a
      // Coaches-Corner-only path, so what's shown here can't be gated behind
      // Studio mode or the annotations would only ever be visible to the
      // person who made them.
      setMoveNotes(plyMapToNodeIds(t, initialLine.comments));
      setMoveBadges(plyMapToNodeIds(t, initialLine.badges));
      setVariationHighlights(initialLine.variationHighlights ?? {});
      setMoments([]);
      // A repertoire line keeps its arrows in its comments; a game keeps the
      // ones drawn here in its own annotations.
      if (!initialLine.gameId && !initialLine.annotations) {
        setAnnotations(drawingsFromComments(initialLine.moves ?? [], initialLine.comments, startFenOf(initialLine)));
      }
    }
  }, [initialLine]);

  // Colours the whole variation `nodeId` belongs to, and nothing else —
  // branchRootOf resolves any move inside a branch back to that branch's own
  // root, so the colour lands on the same row whichever move in it was
  // right-clicked. Used by the move list's own menu, where you're already
  // looking at the line you're colouring and being moved somewhere would
  // just be jarring. A node on the main line (branchRootOf → null) has no
  // variation to colour. `color: null` is the menu's Clear; picking the
  // colour already on the line clears it too.
  const assignHighlight = (nodeId, color) => {
    const rootId = branchRootOf(tree, nodeId);
    if (!rootId) return;
    // A saved game's: into its Game Review (the board's own colour on it goes).
    const lineRef = reviewEditable ? reviewRefAt(rootId) : null;
    if (Array.isArray(lineRef)) {
      const next = !color || shownHighlights[rootId] === color ? null : color;
      if (writeReview((an) => setLineColorAt(an, lineRef, next)) && variationHighlights[rootId]) {
        setVariationHighlights((prev) => { const n = { ...prev }; delete n[rootId]; return n; });
      }
      return;
    }
    setVariationHighlights((prev) => {
      const next = { ...prev };
      if (!color || next[rootId] === color) delete next[rootId];
      else next[rootId] = color;
      return next;
    });
  };

  // The keyboard's Shift+1 / 2 / 3: "instead of what was played here, show me the
  // top / second / third alternative" — pressed from the game itself, which
  // is where you actually are when reviewing it. It marks that line and puts
  // the board on its first move, so → walks the rest of the line from there
  // and 9 (backToMainLine) returns to the game.
  //
  // Pressing the same number while already standing in the line it points to
  // is the natural undo: clears the colour and steps back out to the game.
  const SLOT_COLORS = ['green', 'blue', 'yellow'];
  const pickAlternative = (slot) => {
    const color = SLOT_COLORS[slot];
    const currentBranch = branchRootOf(tree, head);
    if (currentBranch && variationHighlights[currentBranch] === color) {
      setVariationHighlights((prev) => {
        const next = { ...prev };
        delete next[currentBranch];
        return next;
      });
      setHead(lastMainLineAncestor(tree, head));
      return;
    }
    const target = alternativesAt(tree, head)[slot];
    if (!target) return; // nothing tried at this point, or fewer than slot+1 of them
    setVariationHighlights((prev) => ({ ...prev, [target.id]: color }));
    setHead(target.id);
  };

  // The line on the board: how you reached this move, then how it carries on.
  const lineNodes = useMemo(() => lineThrough(tree, head), [tree, head]);
  const moves = useMemo(() => lineNodes.map((n) => n.san), [lineNodes]);
  const ply = useMemo(() => nodePath(tree, head).length, [tree, head]);
  const headPath = useMemo(() => pathTo(tree, head), [tree, head]);
  const marksByMove = useMemo(() => momentMarks(tree, moments), [tree, moments]);
  // Puts the board on the move a moment's place is reached by.
  const goToPath = (path) => setHead(nodeAtPath(tree, path));
  // A moment open side by side, in place of the board. Moving the board on —
  // a move clicked, a key pressed — puts the one board back.
  const [splitId, setSplitId] = useState(null);
  const splitIndex = moments.findIndex((m) => m.id === splitId);
  const splitMoment = splitIndex >= 0 ? moments[splitIndex] : null;
  useEffect(() => { setSplitId(null); }, [head]);
  // Presenting (MomentPresenter): which moment it opened on, or null.
  const [presentAt, setPresentAt] = useState(null);
  // Step to a point on the current line by its ply number.
  const setPly = (value) => {
    const n = typeof value === 'function' ? value(ply) : value;
    const clamped = Math.max(0, Math.min(moves.length, n));
    setHead(clamped === 0 ? 'root' : lineNodes[clamped - 1].id);
  };

  // Moving to another move keeps what was typed on the last one, then loads
  // this one's note.
  useEffect(() => {
    const d = noteDraftRef.current;
    if (d.id === head) return;
    commitNote(d.id, d.text);
    setNoteDraft({ id: head, text: moveNotesRef.current[head] ?? '' });
  }, [head]); // eslint-disable-line react-hooks/exhaustive-deps
  // …and a pause in typing keeps it too: nothing typed waits on a button.
  useEffect(() => {
    if (noteDraft.text.trim() === (moveNotes[noteDraft.id] ?? '')) return undefined;
    const t = setTimeout(() => commitNote(noteDraft.id, noteDraft.text), 700);
    return () => clearTimeout(t);
  }, [noteDraft]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the store's copy of this session current, for the initializers
  // above to pick back up if the tab gets reloaded from under us. Only for a
  // session that owns itself — one opened from a specific line or a saved
  // Lab entry has its own source of truth and shouldn't overwrite the draft
  // some other blank board is mid-way through.
  useEffect(() => {
    // Any other board: its work under what it's the board of (see `resumed`).
    if (sourceKey) {
      dispatch({
        type: 'setAnalysisSessionDraft',
        board: draftBoard,
        draft: {
          source: sourceKey,
          opened: initialLine?.opened ?? null,
          gameMoves: openedOnMoves,
          detached,
          baseFen,
          tree,
          head,
          headPath: pathTo(tree, head),
          orientation,
          sidePane,
          moveNotes,
          moveBadges,
          variationHighlights,
          annotations,
          moments,
          labId,
          labTitle,
          labNote,
        },
      });
      return;
    }
    const empty = moves.length === 0
      && Object.keys(moveNotes).length === 0
      && Object.keys(moveBadges).length === 0
      && Object.keys(annotations).length === 0;
    dispatch({
      type: 'setAnalysisDraft',
      board: draftBoard,
      draft: empty ? null : {
        baseFen, tree, head, orientation, moveNotes, moveBadges, variationHighlights, annotations, moments, labId,
        labTitle, labNote,
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseFen, tree, head, orientation, moveNotes, moveBadges, variationHighlights, annotations, moments, labId,
    labTitle, labNote, sidePane, detached]);

  const game = useMemo(() => {
    const c = newGameAt(baseFen);
    // A move that can't be played from here stops the replay instead of
    // throwing while the board is drawn.
    for (let i = 0; i < ply; i += 1) {
      try { if (!c.move(moves[i])) break; } catch { break; }
    }
    return c;
  }, [baseFen, moves, ply]);
  // With the Capture Calculator on, the board shows its sequence: everything
  // that reads the position (the engine, the explorer, legal moves, the
  // material bars, playing a move) follows it.
  const calcData = useMemo(
    () => (calc ? calcLine(calc.anchorFen, calc.sans) : null),
    [calc?.anchorFen, calc?.sans], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const calcAt = calc && calcData ? Math.min(calc.at, calcData.moves.length) : 0;
  const fen = calcData ? calcData.fens[calcAt] : game.fen();
  const calcNow = useMemo(() => (calcData ? calcCount(calcData, calcAt) : null), [calcData, calcAt]);
  // The engine's view of the same position, for the card (and of the start,
  // to set it against): lib/useCalcEval. Not while the count is hidden.
  const calcEval = useCalcEval(
    Boolean(calc && calcData) && !calcHidden, fen, calcData?.fens[0] ?? null, engineOn, engineOn ? engineLines[1] ?? null : null,
  );
  const fenRef = useRef(fen); // read by the engine listener, which is set up once
  fenRef.current = fen;

  // A Board Editor position (or a pasted FEN) rarely starts the game — the
  // move list needs to number and colour from wherever it actually begins,
  // not always assume 1.White, or a mid-game setup reads as a fresh game.
  const baseMeta = useMemo(() => {
    const parts = baseFen.trim().split(/\s+/);
    return { startNumber: Number(parts[5]) || 1, startColor: parts[1] === 'b' ? 'b' : 'w' };
  }, [baseFen]);

  // Keyboard, roughly what chess.com and Lichess use — the letter/digit keys
  // below are rebindable from Settings → Keyboard; lib/shortcuts.js holds the
  // defaults and current bindings.
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // Annotate's "how saving works here" — behind a ? beside its buttons, so
  // the panel itself stays the tools and not a paragraph about them.
  const [annotateHelpOpen, setAnnotateHelpOpen] = useState(false);
  const keyMap = useMemo(() => shortcutMap(state.settings), [state.settings.shortcuts]);
  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      // Typing in an editable box is typing, not a shortcut.
      if (e.target.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Through eventKey (lib/shortcuts) so a numpad digit reaches the
      // shortcuts below as its printed digit whatever Num Lock is doing —
      // otherwise numpad 1 arrives as 'End' and gets swallowed by the
      // jump-to-end case a few lines down, doing nothing visible at all.
      const key = eventKey(e);
      const settings = (patch) => dispatch({ type: 'setSettings', settings: patch });
      // With the Capture Calculator on, the keys step through its moves.
      const now = calc ? calcAt : ply;
      const end = calc ? (calcData?.moves.length ?? 0) : moves.length;
      switch (key) {
        case 'ArrowLeft': e.preventDefault(); stepTo(now - 1); return;
        case 'ArrowRight': e.preventDefault(); stepTo(now + 1); return;
        // A presenter clicker's back/forward buttons send ↑/↓, so with that
        // setting on they step one move; otherwise they jump to first/last,
        // the chess.com/Lichess convention. setPly clamps, so a held button
        // (key-repeat fires keydown again and again) stops at either end.
        case 'ArrowUp': e.preventDefault(); stepTo(clickerMode ? now - 1 : 0); return;
        case 'ArrowDown': e.preventDefault(); stepTo(clickerMode ? now + 1 : end); return;
        // Other clickers send PageUp/PageDown: one move, whatever the setting.
        // Engine mode only — Compare and the Board Editor are taller than the
        // window and these keys should still scroll them. A numpad 9/3 with
        // Num Lock off reports PageUp/PageDown too, but eventKey() has already
        // turned it into its digit by its `code`, so it never lands here.
        case 'PageUp': if (mode !== 'engine') return; e.preventDefault(); stepTo(now - 1); return;
        case 'PageDown': if (mode !== 'engine') return; e.preventDefault(); stepTo(now + 1); return;
        case 'Home': e.preventDefault(); stepTo(0); return;
        case 'End': e.preventDefault(); stepTo(end); return;
        case '?': setShortcutsOpen((o) => !o); return;
        // One thing at a time: the shortcut list or the help first, a piece
        // waiting to promote (the picker cancels it), then the calculator.
        case 'Escape':
          // preventDefault tells full screen's own Esc (above) this one is
          // taken: when this listener runs first, React has already turned
          // calcOnRef off by the time that one runs, so the ref can't tell it.
          if (shortcutsOpen || annotateHelpOpen) { e.preventDefault(); setShortcutsOpen(false); setAnnotateHelpOpen(false); return; }
          if (calc && !pendingPromotion) { e.preventDefault(); calcOff(); }
          return;
        default: break;
      }
      // Pen keys aren't here — they're held during a drag (see currentPenColor
      // above), not pressed once to fire an action.
      // 1 / 2 / 3 while the suggestions are hidden (or the arrows off) bring
      // them back with that arrow on — a toggle there would show nothing.
      const arrowKey = (i) => {
        const id = ['arrowBest', 'arrowSecond', 'arrowThird'][i];
        if (hideSuggestions || !showEngineArrows) settings({ hideSuggestions: false, engineArrows: true, [id]: true });
        else settings({ [id]: !arrowOn[i] });
      };
      const run = (action) => { switch (action) {
        case 'flipBoard': setOrientation((o) => (o === 'white' ? 'black' : 'white')); break;
        case 'toggleEngine': setEngineOn((v) => !v); break;
        case 'hideSuggestions': settings({ hideSuggestions: !hideSuggestions }); break;
        case 'arrowBest': arrowKey(0); break;
        case 'arrowSecond': arrowKey(1); break;
        case 'arrowThird': arrowKey(2); break;
        case 'toggleArrows': settings({ engineArrows: !showEngineArrows }); break;
        case 'toggleLines': settings({ engineLines: !showEngineLines }); break;
        case 'toggleEvalBar': settings({ evalBar: !showEvalBar }); break;
        case 'toggleCheckHighlight': settings({ checkHighlight: state.settings.checkHighlight === false }); break;
        case 'toggleDrawMode': setDrawMode((d) => !d); break;
        case 'switchExplorer': setSidePane((p) => (p === 'engine' ? 'explorer' : 'engine')); break;
        case 'highlightGreen': pickAlternative(0); break;
        case 'highlightBlue': pickAlternative(1); break;
        case 'highlightYellow': pickAlternative(2); break;
        case 'backToMainLine': setHead(lastMainLineAncestor(tree, head)); break;
        // Once per press: a held V's key-repeat would flick it on and off.
        case 'captureCalc':
          if (e.repeat) break;
          if (mode === 'engine') toggleCalc();
          // On the Board Editor: its position over to the analysis board,
          // with the calculator on there (the editor's own button).
          else if (mode === 'editor') { const snap = editorSnapRef.current?.(); if (snap) sendFromEditor(snap, { calc: true }); }
          break;
        default: break;
      } };
      const tok = keyToken(e);
      const action = keyMap[tok];
      if (!action) return;
      // One press, one action. A key held a moment too long repeats itself,
      // and every action here is a switch: the best-move arrow went off and
      // straight back on, as if it had never been pressed. (The arrow keys
      // above do repeat — holding one runs through the moves.)
      if (e.repeat) return;
      // A shortcut on one of Game Review's pen letters (B, the eval bar; O,
      // Engine / Explorer) waits for the key's release, and fires only when
      // nothing was drawn while it was held (lib/penHold) — Chess Arcade's rule.
      if (isReviewPenKey(profileOf(state.settings), tok)) {
        if (!e.repeat) onRelease(tok, () => run(action));
        return;
      }
      run(action);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moves.length, ply, lineNodes, showEngineArrows, showEngineLines, showEvalBar, keyMap, head, tree,
    variationHighlights, clickerMode, mode, hideSuggestions, arrowOn[0], arrowOn[1], arrowOn[2], state.settings.arrowProfile,
    calc, calcData, calcAt, fen, annotations, pendingPromotion, shortcutsOpen, annotateHelpOpen, splitId]);

  // ---------- Repertoire awareness ----------

  // A student's game (ownerId set when it was sent here — see PlayerRoster's
  // onAnalyze) checks against what the board's ⚙ says: by default their own
  // lines and your whole library together (they're taught yours, and a few
  // lines sent so far aren't the whole of it), or one of the two, or none.
  const repertoireOwnerId = initialLine?.ownerId ?? null;
  const repertoireOwner = repertoireOwnerId
    ? state.players.find((p) => p.id === repertoireOwnerId)
    : null;
  const repSource = state.settings.analysisRepertoire ?? 'both';
  const theirBook = repertoireOwner && repSource !== 'mine' && repSource !== 'none';
  const bookTitle = bookName(repSource, repertoireOwner?.name);
  // The one index every board and card shares (lib/repertoire): the same
  // object until the lines behind it change, so nothing here is built again
  // when a board opens — it used to be the whole library, played out, every
  // time.
  // …and never built in the click that opens a board: when it isn't there
  // yet (the app only just opened on a big library, or a line just changed),
  // the board draws without it and the repertoire's part fills in a moment
  // later (lib/usePositions useBookIndex; `bookReady`).
  const bookIndex = useBookIndex(state.openings, repertoireOwnerId, repSource);
  const bookReady = bookIndex !== null;
  const positionIndex = bookIndex ?? NO_BOOK_YET;
  // For the one thing that can't be put right afterwards (which way round
  // the board first opens): the index, whatever it takes.
  const indexNow = () => bookIndex ?? positionIndexFor(state.openings, { studentId: repertoireOwnerId, source: repSource });
  // The repertoire can be walked from here: the normal start, or a position a
  // line was set up from — not just any position one of its lines passes
  // through, which a board set up by hand would otherwise count as.
  const fromStart = isStandardStart(baseFen)
    || (positionIndex.get(positionKey(baseFen)) ?? []).some((h) => h.ply === 0 && h.variation.startFen);

  // Whatever's sent here is seen from your side of the board: the side you had
  // in a game (a student's, in theirs), the side a repertoire line is played
  // from, or — a game with no side on record — the side of the repertoire it
  // follows. White only when there's nothing to go on. Set before the first
  // paint, so a Black game never flashes up the wrong way round; after that
  // the board is yours to flip.
  // A game or line with no side of its own: the side your name is on in its
  // PGN tags, else the side of your repertoire it follows.
  const guessSide = (entry, startFen) => sideFromNames(entry.players, state.players)
    ?? repertoireSide(entry.moves ?? [], indexNow(), startFen);
  useLayoutEffect(() => {
    if (initialLine) {
      setOrientation(
        sideOf(initialLine.orientation)
        ?? sideOf(initialLine.meta?.color)
        ?? sideOf(liveGame?.meta?.color)
        ?? guessSide(initialLine, startFenOf(initialLine))
        ?? 'white',
      );
    } else if (initialLab) {
      // A Lab session reopens the way it was saved; one saved before the
      // side was kept, from the game it came from or the repertoire it follows.
      const owner = state.players.find((p) => p.id === initialLab.source?.playerId);
      const game = owner?.games.find((g) => g.id === initialLab.source?.gameId);
      setOrientation(
        sideOf(initialLab.orientation)
        ?? sideOf(game?.meta?.color)
        ?? repertoireSide(initialLab.moves ?? [], indexNow(), initialLab.baseFen)
        ?? 'white',
      );
    }
  }, [initialLine, initialLab]); // eslint-disable-line react-hooks/exhaustive-deps

  // The line it follows, opened in Learn or Practice.
  const openMatchedLine = (how) => {
    if (!gameMatch.matched) return;
    const to = lineFor(state.openings, repertoireOwnerId, gameMatch.opening, gameMatch.chapter, gameMatch.variation);
    window.dispatchEvent(new CustomEvent('repertoire-open-line', { detail: { ...to, [how]: true } }));
  };

  // Which of your uploaded lines does this game follow, and where did it leave book?
  const gameMatch = useMemo(
    () => (fromStart && moves.length ? matchGameToRepertoire(moves, positionIndex, baseFen) : { matched: false }),
    [fromStart, moves, positionIndex, baseFen],
  );

  // Your repertoire's move(s) in the position currently on the board. Turning
  // book moves off leaves the engine to judge a game on its own merits.
  const useBook = state.settings.bookMoves !== false;
  const bookHere = useMemo(
    () => (fromStart && useBook ? bookMovesAt(positionIndex, fen) : []),
    [fromStart, useBook, positionIndex, fen],
  );

  // ---------- Engine ----------

  useEffect(() => {
    if (!engineOn) {
      engineRef.current?.stop();
      setEngineStatus('off');
      return undefined;
    }
    if (!engineRef.current) {
      engineRef.current = new Engine();
      engineRef.current.onInfo((info) => {
        // A search that was already running when you moved on still reports for
        // a few hundred milliseconds — those lines belong to the old position.
        if (info.fen !== fenRef.current) return;
        setEngineLines((lines) => ({ ...lines, [info.multipv]: info }));
        setEngineStatus('running');
      });
    }
    setEngineLines({});
    setEngineStatus('starting');
    engineRef.current.analyze(fen);
    return undefined;
  }, [fen, engineOn]);

  useEffect(() => () => { engineRef.current?.quit(); engineRef.current = null; }, []);

  // ---------- Lichess explorer ----------

  useEffect(() => {
    setExplorer(null);
    setExplorerError(null);
    const t = setTimeout(async () => {
      try {
        const data = await fetchExplorer(fen, db, state.settings.lichessToken);
        setExplorer(data);
      } catch (err) {
        setExplorerError(String(err.message || err));
      }
    }, 450);
    return () => clearTimeout(t);
  }, [fen, db]);

  // ---------- Annotations ----------

  // On a saved game, the arrows and squares drawn at a move are its Game
  // Review's: what the board has of its own there and the review's drawn ones
  // are one set, and a change goes into the review (the board's own copy
  // goes, so there's one). A tactic's or a CLAMP letter's marks are theirs,
  // changed in Game Review.
  //
  // The Capture Calculator comes first (lib/captureCalc drawingsHere): while
  // it's on, what's drawn is its own scratch copy, like its moves — started
  // from what the board has drawn on that position, so your drawings show
  // and keeping the line adds to them — and never the game's Game Review,
  // so nothing drawn then reaches the review or a student (reviewRefHere is
  // null then too).
  const drawn = drawingsHere({
    calc, fen, annotations, reviewRef: reviewRefHere, reviewDrawn: review?.drawn?.[head], join: marksWith,
  });
  const { marks } = drawn;
  const editableMarks = drawn.editable;
  // …and Game Review's on this move, drawn with them (drawing changes the
  // board's own). In the calculator: on its start, and on the game's own
  // moves as long as it's following them.
  const calcNode = useMemo(() => (calc ? calcNodeAt(tree, calc, calcAt) : null), [tree, calc, calcAt]);
  const shownMarks = useMemo(
    () => marksWith(marksWith(marks, review?.marks?.[calc ? calcNode : head]), duet?.marks?.[calc ? calcNode : head]),
    [marks, review, duet, head, calc, calcNode],
  );
  const updateMarks = (fn) => applyDrawing(drawn, {
    fen,
    annotations,
    fn,
    setCalc,
    setAnnotations,
    writeReviewMarks: (ref, next) => {
      if (writeReview((an) => setMarksAt(an, ref, next)) && annotations[fen]) {
        setAnnotations((all) => { const n = { ...all }; delete n[fen]; return n; });
      }
    },
  });

  // The arrow colour profile (lib/arrowProfiles.js): with Sequential or
  // Strategic on, an arrow or square drawn without a pen key takes the
  // profile's colour, and that's the colour saved. `held`: a pen key's
  // colour, or null. Drawing the same arrow twice removes it, like Lichess.
  const arrowProfile = profileOf(state.settings);
  const addArrow = (from, to, held = null) => updateMarks((m) => drawProfileArrow(m, from, to, {
    held, pen: drawColor, profile: arrowProfile, fen,
  }));
  // A switch of profile recolours what's drawn on this board (only what was
  // drawn without a pen key), and that's saved like any other change.
  const profileSeen = useRef(arrowProfile);
  useEffect(() => {
    if (profileSeen.current === arrowProfile) return;
    profileSeen.current = arrowProfile;
    setAnnotations((all) => recolorAll(all, arrowProfile));
  }, [arrowProfile]);

  // Which pen keys (see lib/shortcuts.js, and Game Review's letters in
  // lib/arrowProfiles) are held down, checked at the end of a drag rather than
  // a single keydown — so holding one colours just that one arrow without
  // touching any persistent selection. Watched once for the whole app
  // (lib/penHold), which also knows a letter drew, for the shortcuts below.
  useEffect(watchHeldKeys, []);

  // The colour of the pen key held as a drag ends, or null for none — then
  // the arrow is the profile's colour, or the pen picked as the default
  // (Settings → default pen colour, and the pen swatches below). A pen's binding is either a
  // plain letter (checked against what's been held via keydown/up above) or
  // a pure modifier chord like ⌥ or ⌃⌥ — those are read straight off the
  // release event's own altKey/ctrlKey/etc, which the browser already
  // tracks accurately, rather than through our own key-tracking.
  // In the Game Review profile a colour's first letter comes first (R, O, Y,
  // G, B, P, W), then the pens of Settings → Keyboard, as in Chess Arcade.
  const heldPenColor = (e) => {
    markDrawn();
    const review = reviewPenColor(arrowProfile, heldKeys());
    if (review) return review;
    for (const pen of PENS) {
      const key = shortcutKey(state.settings, pen.shortcutId);
      if (!key) continue;
      if (isComboKey(key)) {
        if (e && comboMatchesEvent(key, e)) return pen.value;
      } else if (heldKeys().has(key)) {
        return pen.value;
      }
    }
    return null;
  };

  // Right-click drag on a mouse: press on the origin square, release on the
  // target. Arrows are owned entirely here, because react-chessboard clears
  // its own whenever the controlled `customArrows` prop changes.
  const rightFrom = useRef(null);
  // A square of this board's own — not one of the Before & After boards that
  // can stand in its place, which draw on themselves (components/Board.jsx).
  const ownSquare = (el) => (el && !el.closest('.board-draw-host') ? el.getAttribute('data-square') : null);
  const squareAt = (e) => ownSquare(e.target?.closest?.('[data-square]'));

  const onMouseDown = (e) => {
    if (e.button !== 2) return;
    rightFrom.current = squareAt(e);
  };

  // Only a right-button release draws. A left click takes marks off only on
  // a square (the board frame's onClickCapture) — it used to anywhere in the
  // board's area, so picking another pen colour or pressing a button under
  // the board wiped the drawing you were adding to.
  const onMouseUp = (e) => {
    if (e.button !== 2) return;
    const from = rightFrom.current;
    const to = squareAt(e);
    rightFrom.current = null;
    if (!from || !to) return;
    const held = heldPenColor(e);
    if (from === to) toggleSquare(from, held);
    else addArrow(from, to, held);
  };

  // Draw mode (mouse, trackpad or touch — needed on iPad, which has no
  // right-click): press a square and drag to another for an arrow, release
  // without moving for a highlight. This has to be pointer-driven rather than
  // built on `click`/`onSquareClick`, because a native click only fires when
  // press and release land on the same element — a real drag (what everyone
  // reaches for first, on a mouse or a finger) would otherwise fire nothing
  // and silently do nothing, which is the "sometimes the arrow just doesn't
  // come out" behaviour. Touch also implicitly locks a pointer's `target` to
  // wherever the gesture started, so the square under the finger at release
  // has to be found with elementFromPoint, not e.target.
  const squareFromPoint = (x, y) => ownSquare(document.elementFromPoint(x, y)?.closest?.('[data-square]'));

  // Right-click still runs its own always-on handler above (with the same
  // held-pen-key trick), so a mouse's right button is excluded here to avoid
  // both systems firing on one drag.
  const isDrawButton = (e) => e.pointerType !== 'mouse' || e.button === 0;

  const onDrawPointerDown = (e) => {
    if (!drawMode || !e.isPrimary || !isDrawButton(e)) return;
    const square = squareFromPoint(e.clientX, e.clientY);
    if (!square) return;
    e.preventDefault();
    setDrawFrom(square);
  };

  const onDrawPointerUp = (e) => {
    if (!drawMode || !e.isPrimary || !drawFrom || !isDrawButton(e)) return;
    const square = squareFromPoint(e.clientX, e.clientY);
    if (square) {
      const held = heldPenColor(e);
      if (square === drawFrom) toggleSquare(square, held);
      else addArrow(drawFrom, square, held);
    }
    setDrawFrom(null);
  };

  // Without Draw on, a finger held on a square draws all the same — what a
  // right-drag is with a mouse (components/useHoldToDraw.js): hold, then
  // drag for an arrow, or lift for a highlight. Saved like any other. A tap
  // clears, through the board frame's click handler.
  const hold = useHoldToDraw({
    enabled: !drawMode,
    squareAt: squareFromPoint,
    // Settings → Analysis, "Hold a piece to draw an arrow from it": on (as it
    // has always been), a finger rested on any square draws. Off, a finger on
    // a piece that can move picks it up however long it rests (lib/grab) —
    // holding still draws from an empty square or a piece that can't move,
    // a pencil from anywhere, and Draw from everywhere.
    skip: (sq, e) => state.settings.holdDrawFromPieces === false && e.pointerType === 'touch' && movable(fen, sq),
    onHold: (from) => { setDrawFrom(from); setHoldTo(null); },
    onMove: (from, to) => setHoldTo(to === from ? null : to),
    onDone: (from, to) => {
      setDrawFrom(null);
      setHoldTo(null);
      if (to === from) toggleSquare(from, heldPenColor(null));
      else addArrow(from, to, heldPenColor(null));
    },
    onCancel: () => { setDrawFrom(null); setHoldTo(null); },
  });

  const toggleSquare = (square, held = null) => updateMarks((m) => drawProfileSquare(m, square, {
    held, pen: drawColor, profile: arrowProfile, fen,
  }));

  const clearMarks = () => {
    // The calculator's copy (scratch) or the game's Game Review: as any change.
    if (drawn.to !== 'board') { updateMarks(() => EMPTY_MARKS); return; }
    setAnnotations((all) => {
      const next = { ...all };
      delete next[fen];
      return next;
    });
  };

  const hasMarks = editableMarks.arrows.length > 0 || Object.keys(editableMarks.squares).length > 0;
  // The pen a drag draws with when no pen key is held, and the others' keys —
  // for the reminder under the board.
  const penNow = PENS.find((p) => p.value === drawColor) ?? defaultPen(state.settings);
  const otherPens = PENS.filter((p) => p.id !== penNow.id);
  const markedCount = Object.keys(annotations).filter((k) => {
    const m = annotations[k];
    return m.arrows.length > 0 || Object.keys(m.squares).length > 0;
  }).length;

  // Something has to be worth keeping: a note, a title, some moves or a drawing.
  const canSaveLab = !!(labTitle.trim() || labNote.trim() || moves.length > 0 || markedCount > 0);

  // A note still sitting in the draft box, not yet committed with its own
  // Save button, shouldn't be lost just because a different Save was pressed
  // instead — this folds it in wherever moveNotes is read for saving.
  const notesWithDraft = () => {
    const d = noteDraftRef.current;
    const notes = moveNotesRef.current;
    const text = d.text.trim().slice(0, MAX_NOTE);
    if (text === (notes[d.id] ?? '')) return notes;
    const next = { ...notes };
    if (text) next[d.id] = text;
    else delete next[d.id];
    return next;
  };

  // The line on the board is lineNodes/moves in lockstep — node i made move i
  // — so whatever's been badged or annotated by node id converts straight to
  // the ply-indexed shape a saved variation or a saved game uses. Shared by
  // "Save as a variation" and "Save game": both are committing the same kind
  // of snapshot, just into a different destination.
  const lineAnnotationsAsPly = (uptoPly) => {
    const notes = notesWithDraft();
    const comments = {};
    const badges = {};
    lineNodes.slice(0, uptoPly).forEach((n, i) => {
      if (notes[n.id]) comments[i] = notes[n.id];
      if (moveBadges[n.id]) badges[i] = moveBadges[n.id];
    });
    return { comments, badges };
  };

  // The closest annotated move at or before the current position, tree-aware
  // (lineNodes/moves are already the exact line the board is showing).
  // Only the move actually on the board right now — not the most recent
  // commented one behind it. A note used to linger (dimmed) all the way
  // until the next commented move overrode it, which read as the card being
  // stuck on whatever you'd already stepped past; stepping off a commented
  // move now clears it immediately, same as anything else on the board that
  // reflects the current position.
  const currentNote = useMemo(() => {
    const node = lineNodes[ply - 1];
    // A comment that's only [%cal]-style codes has nothing to read; MoveNote
    // would render nothing, leaving an empty strip.
    if (node && moveNotes[node.id] && parseMarks(moveNotes[node.id]).text) {
      return {
        text: moveNotes[node.id], san: node.san, index: ply - 1, badgeId: moveBadges[node.id], float: true,
      };
    }
    return null;
  }, [lineNodes, ply, moveNotes, moveBadges]);

  // ---------- A saved game's analysis ----------
  // Live copies for the saves below, which run from timers and as the board
  // closes — never from a render's stale closure.
  const treeRef = useRef(tree);
  treeRef.current = tree;
  const moveNotesRef = useRef(moveNotes);
  moveNotesRef.current = moveNotes;
  const moveBadgesRef = useRef(moveBadges);
  moveBadgesRef.current = moveBadges;
  const annotationsRef = useRef(annotations);
  annotationsRef.current = annotations;
  const highlightsRef = useRef(variationHighlights);
  highlightsRef.current = variationHighlights;
  const momentsRef = useRef(moments);
  momentsRef.current = moments;
  const noteDraftRef = useRef(noteDraft);
  noteDraftRef.current = noteDraft;
  const liveGameRef = useRef(liveGame);
  liveGameRef.current = liveGame;
  const playersRef = useRef(state.players);
  playersRef.current = state.players;
  const aliveRef = useRef(true);
  useEffect(() => () => { aliveRef.current = false; }, []);

  // Attached: this board is a saved game's, and what's written on it is kept
  // on that game — or, for a linked student's own game, in the coach's review
  // of it (seedFor). Loading anything else onto the board lets go (detach).
  const attached = Boolean(seed) && !detached;
  const reviewMode = attached && seed.reviewMode;
  // Studio on a saved game: kept as it's written, saved and sent on leaving.
  // Plain analysis of a game keeps nothing unasked — exploring a line there
  // mustn't file variations into the game.
  const editing = attached && Boolean(coachMode);

  // A move's place in the game itself — the first stretch of the tree's main
  // line, which can run on past the game's last move. START for the summary
  // at the root; null for a move off the game line.
  const gamePlyOf = (id) => {
    if (id === 'root') return START;
    const i = gameLineOf(treeRef.current, seed.moves.length).findIndex((n) => n.id === id);
    return i < 0 ? null : i;
  };

  // A note or badge on a move of the game is saved onto it at once, in the
  // game's own fields — the ones every other screen reads. A review, and
  // anything off the game line, goes with the rest (saveAnalysis).
  const syncGameMove = (kind, value, id = head) => {
    if (!editing || reviewMode || detachedRef.current) return;
    const ply = gamePlyOf(id);
    if (ply === null || (kind === 'badge' && ply === START)) return;
    const { playerId, gameId } = seed;
    dispatch(kind === 'badge'
      ? { type: 'setGameMoveBadge', playerId, gameId, ply, badge: value }
      : { type: 'setGameMoveComment', playerId, gameId, ply, text: value });
  };

  // What was typed on move `id`, kept there.
  const commitNote = (id, raw) => {
    const text = String(raw ?? '').trim().slice(0, MAX_NOTE);
    if ((moveNotesRef.current[id] ?? '') === text) return;
    if (id !== 'root' && !findNode(treeRef.current, id)) return;
    const next = { ...moveNotesRef.current };
    if (text) next[id] = text;
    else delete next[id];
    moveNotesRef.current = next; // so a save straight after sees it
    if (aliveRef.current) setMoveNotes(next);
    syncGameMove('comment', text, id);
  };

  // Everything on the board as one document (lib/analysisDoc), with the game
  // line put back as the main line if a variation was promoted over it — a
  // saved game is always its own moves first.
  const buildDoc = () => {
    const current = treeRef.current;
    const anchored = anchorToGame(current, seed.moves);
    const ids = (t) => mainLineFrom(t).map((n) => n.id).join(' ');
    if (ids(anchored) !== ids(current)) {
      treeRef.current = anchored;
      if (aliveRef.current) setTree(anchored);
    }
    const kept = cleanMoments(momentsRef.current, anchored);
    return {
      v: 1,
      moves: seed.moves,
      tree: withNotesOnNodes(anchored, notesWithDraft(), moveBadgesRef.current),
      annotations: pruneAnnotations(annotationsRef.current),
      variationHighlights: highlightsRef.current ?? {},
      ...(kept.length ? { moments: kept } : {}),
    };
  };

  // Save it. Onto the game: only what changed since it was last saved here,
  // so a note the student changed meanwhile on another move stands. As a
  // review: the whole document, which is the coach's own. `publish` sends it
  // to a linked student — Save, and leaving the board; the autosave doesn't.
  const fieldsRef = useRef(seed?.fields ?? null);
  const bodyRef = useRef(seed?.body ?? null);
  const [saveState, setSaveState] = useState(null); // null | 'saved' | a message
  const saveAnalysis = ({ publish = true } = {}) => {
    if (!attached || detachedRef.current) return true;
    const d = noteDraftRef.current;
    commitNote(d.id, d.text);
    const doc = buildDoc();
    const { playerId, gameId } = seed;
    if (seed.reviewMode) {
      // What Game Review wrote in the same review stays in it.
      const gameReview = parseDoc(liveGameRef.current?.review?.body ?? null)?.gameReview;
      if (gameReview) doc.gameReview = gameReview;
      const body = serializeDoc(doc);
      if (docBytes(body) > MAX_REVIEW_BYTES) {
        if (aliveRef.current) setSaveState('This review is too big to send — take out some drawings or long notes.');
        return false;
      }
      // The student's card is one document with all their games on it: a
      // review can only grow into the room left there. Shrinking one always
      // saves — that's also the way out of a full card.
      const grow = docBytes(body) - docBytes(liveGameRef.current?.review?.body ?? '');
      const card = playersRef.current.find((p) => p.id === playerId);
      if (grow > 0 && card && !cardHasRoom(card, grow)) {
        if (aliveRef.current) setSaveState(`${seed.studentName}’s card is full — shorten this review or another one before adding more.`);
        return false;
      }
      const hadReview = Boolean(liveGameRef.current?.review);
      if (!hadReview && docIsEmpty(doc)) return true; // nothing written yet
      if (body === bodyRef.current && !publish) return true;
      dispatch({ type: 'setGameReview', playerId, gameId, body, publish });
      bodyRef.current = body;
      // Something's written: it's a review in progress (a no-op once it is).
      if (!docIsEmpty(doc)) dispatch({ type: 'reviewStarted', playerId, gameId });
    } else {
      const fields = gameFieldsFromDoc(doc);
      const diff = diffGameFields(fieldsRef.current, fields);
      if (diff.changes) {
        dispatch({
          type: 'mergeGameAnalysis', playerId, gameId, set: diff.set, del: diff.del, tree: diff.tree,
        });
        if (!docIsEmpty(doc)) dispatch({ type: 'reviewStarted', playerId, gameId });
      }
      fieldsRef.current = fields;
      if (publish) sendOnce(gameId);
    }
    // Onto the device now, not after the store's usual pause: this runs as
    // the app goes to the background too, when a timer may never fire.
    saveNow();
    if (aliveRef.current && saveState && saveState !== 'saved') setSaveState(null);
    return true;
  };
  const saveRef = useRef(saveAnalysis);
  saveRef.current = saveAnalysis;

  // Kept as it's written: a pause after any change saves it (not sent yet).
  useEffect(() => {
    if (!editing) return undefined;
    const t = setTimeout(() => saveRef.current({ publish: false }), 900);
    return () => clearTimeout(t);
  }, [editing, tree, moveNotes, moveBadges, annotations, variationHighlights, moments]);

  // Where the board was left, for "Continue" in Reviews in progress — only
  // kept for a game already on that list.
  const headRef = useRef(head);
  headRef.current = head;
  const leftAt = () => {
    if (!seed) return;
    dispatch({
      type: 'reviewLeft', playerId: seed.playerId, gameId: seed.gameId, path: pathTo(treeRef.current, headRef.current),
    });
  };

  // While the board is open the student's copy waits, and gets it all at once
  // on Save or on leaving — not a delivery, and a notification, per pause.
  useEffect(() => {
    if (!editing) return undefined;
    const { gameId, linked } = seed;
    if (linked) holdSends(gameId);
    return () => {
      if (!detachedRef.current) {
        saveRef.current({ publish: true });
        leftAt();
      }
      releaseSends(gameId);
    };
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Done with this review: saved first, so the pause-save just behind it has
  // nothing left to write and can't put it straight back on the list.
  const inProgress = Boolean(seed && state.settings.reviewsInProgress?.[reviewKey(seed.playerId, seed.gameId)]);
  const markReviewDone = () => {
    if (!seed || !saveAnalysis({ publish: false })) return;
    dispatch({ type: 'reviewDone', playerId: seed.playerId, gameId: seed.gameId });
    setReviewNote('Marked done — it’s off Reviews in progress. Everything you wrote stays on the game.');
  };
  const [reviewNote, setReviewNote] = useState(null);

  // The app going to the background — a call, another app, the screen
  // locking — is the moment iOS may close it: save Studio's work now rather
  // than after the usual pause, and note where the board was for Reviews in
  // progress.
  useEffect(() => {
    if (!editing) return undefined;
    const onVisibility = () => {
      if (!document.hidden || detachedRef.current) return;
      saveRef.current({ publish: false });
      leftAt();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onVisibility);
    };
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Something else loaded onto the board: save the game's work first, then
  // stop treating the board as that game's.
  const detach = () => {
    if (!seed || detachedRef.current) return;
    if (editing) {
      saveRef.current({ publish: true });
      leftAt();
    }
    detachedRef.current = true;
    setDetached(true);
  };

  useEffect(() => {
    if (saveState !== 'saved') return undefined;
    const t = setTimeout(() => setSaveState(null), 1600);
    return () => clearTimeout(t);
  }, [saveState]);

  // Chess.com-style Game Review: a dedicated, throwaway engine so it never
  // fights the live analysis engine over the search queue. Always reviews
  // the tree's main line from the start — wherever the cursor happens to be
  // sitting, or whatever side branch is being poked at, the actual game
  // stays anchored on the trunk (see lib/moveTree's promote/promoteOne).
  const runReview = async () => {
    if (reviewBusy) return;
    const trunkMoves = mainLineFrom(tree).map((n) => n.san);
    if (trunkMoves.length === 0) return;
    setReviewBusy(true);
    setReviewProgress({ done: 0, total: trunkMoves.length });
    setReviewResult(null);
    const reviewEngine = new Engine();
    try {
      const result = await runGameReview(reviewEngine, { baseFen, moves: trunkMoves }, {
        depth: 15,
        onProgress: (done, total) => setReviewProgress({ done, total }),
      });
      // Onto the game's own badges, as before — even if the board was closed
      // while it ran — but never onto a linked student's own game: those are
      // theirs, and a review keeps its badges in the review.
      if (seed && !seed.reviewMode && !detachedRef.current) {
        dispatch({
          type: 'setGameBadges', playerId: seed.playerId, gameId: seed.gameId, badges: result.badges,
        });
      }
      if (!aliveRef.current) return; // closed while it ran: nothing on screen to update
      setMoveBadges((m) => ({ ...m, ...plyMapToNodeIds(tree, result.badges) }));
      setReviewResult(result);
    } finally {
      reviewEngine.quit();
      setReviewBusy(false);
    }
  };

  const saveToLab = () => {
    // Drop positions whose marks were cleared, so an entry doesn't carry a map
    // of empty ones around forever.
    const marksToKeep = Object.fromEntries(Object.entries(annotations).filter(([, m]) => (
      m.arrows.length > 0 || Object.keys(m.squares).length > 0)));
    const fallbackTitle = moves.length > 0
      ? `${moves.slice(0, 6).join(' ')}${moves.length > 6 ? '…' : ''}`
      : 'Untitled position';
    const id = labId ?? uid();
    dispatch({
      type: 'saveLabEntry',
      entry: {
        id,
        title: labTitle.trim() || fallbackTitle,
        note: labNote,
        baseFen,
        moves,
        tree,
        annotations: marksToKeep,
        moveBadges,
        moveNotes: notesWithDraft(),
        variationHighlights,
        moments: cleanMoments(moments, tree),
        // The side it was being looked at from, so it reopens that way.
        orientation,
        coach: !!coachMode,
        // Where this started, when it started somewhere: a repertoire line or a
        // saved game. Kept so the entry can say what it was about.
        source: initialLine
          ? {
            name: initialLine.name ?? null,
            gameId: initialLine.gameId ?? null,
            playerId: initialLine.playerId ?? null,
          }
          : (initialLab?.source ?? null),
      },
    });
    saveNow();
    // Held on to, so pressing Save again updates this entry rather than
    // scattering near-identical copies through the Lab.
    setLabId(id);
  };

  const position = useMemo(() => {
    try { return new Chess(fen); } catch { return null; }
  }, [fen]);

  // Captured material, chess.com style — from the position itself, so it's
  // right for any FEN, not just a game played out from the start.
  const material = useMemo(
    () => (position ? materialDiff(position) : { capturedByWhite: [], capturedByBlack: [], diff: 0 }),
    [position],
  );

  const showLegal = state.settings.showLegalMoves !== false;
  // The move that produced this position, marked on the board.
  const lastMove = useMemo(
    () => (calc && calcAt > 0
      ? lastMoveOf(Chess, calc.sans, calcAt, calc.anchorFen)
      : lastMoveOf(Chess, moves, ply, baseFen)),
    [moves, ply, baseFen, calc, calcAt],
  );
  // The move's CLAMP letters on the board (Board's top layer): on the squares
  // they're about, or the square the piece moved to — as Chess Arcade does.
  const boardClamp = useMemo(() => {
    const out = {};
    for (const c of [...(review?.clamp?.[head] ?? []), ...(duet?.clamp?.[head] ?? [])]) {
      for (const sq of c.squares.length ? c.squares : [lastMove?.to].filter(Boolean)) {
        if ((out[sq] ?? []).some((x) => x.letter === c.letter)) continue;
        (out[sq] ??= []).push({ letter: c.letter, color: c.color, theirs: c.theirs });
      }
    }
    return out;
  }, [review, duet, head, lastMove?.to]);

  // The piece sounds you get in practice, here too: play a move or step through
  // the game and it clicks.
  const prevPlyRef = useRef(0);
  useEffect(() => {
    const prev = prevPlyRef.current;
    prevPlyRef.current = ply;
    if (!soundOn || ply === prev || ply === 0) return;
    const san = moves[ply - 1];
    if (san) playMoveSound(san);
  }, [ply, soundOn]); // eslint-disable-line react-hooks/exhaustive-deps
  // …and through the Capture Calculator's moves.
  const prevCalcAtRef = useRef(0);
  useEffect(() => {
    const prev = prevCalcAtRef.current;
    prevCalcAtRef.current = calcAt;
    if (!calc || !soundOn || calcAt === prev || calcAt === 0) return;
    const san = calc.sans[calcAt - 1];
    if (san) playMoveSound(san);
  }, [calcAt, calc?.sans, soundOn]); // eslint-disable-line react-hooks/exhaustive-deps
  // Game Review's tactic cue, here too (lib/tacticCue): one step forward onto
  // a move marked with a tactic plays it, after the move's own sound. Any
  // further step before then cancels it — so a held arrow key runs through
  // marked moves silently and the cue comes where it stops.
  const prevHeadRef = useRef(null);
  const tacticCueTimer = useRef(0);
  useEffect(() => {
    const prev = prevHeadRef.current;
    prevHeadRef.current = head;
    clearTimeout(tacticCueTimer.current);
    // The move before this one (lineNodes is the whole line the board shows,
    // through this move and on to its end; this move is its ply-th).
    const parent = ply >= 2 ? lineNodes[ply - 2]?.id ?? null : 'root';
    if (!tacticCueDue({
      prev, head, parent, tactics: review?.tactics?.[head], soundOn, setting: state.settings.tacticSound,
    })) return undefined;
    tacticCueTimer.current = setTimeout(() => playEventSound('tactic'), CUE_AFTER_MS);
    return undefined;
  }, [head]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(tacticCueTimer.current), []);

  // Keep the move you're on in view: a long game scrolls itself as you step
  // through instead of leaving you looking at move 9 of 41.
  const moveListRef = useRef(null);
  useEffect(() => {
    const box = moveListRef.current;
    if (!box) return;
    const el = box.querySelector('.mt-move.current');
    // scrollTo rather than assigning scrollTop: the engine re-renders this list
    // several times a second, which cancels an in-flight scroll.
    if (!el) { if (ply === 0) box.scrollTo({ top: 0, behavior: 'instant' }); return; }
    const top = el.offsetTop;
    const bottom = top + el.offsetHeight;
    const view = box.clientHeight;
    if (top < box.scrollTop || bottom > box.scrollTop + view) {
      // Centre it, so you can see what came before and what's coming.
      box.scrollTo({ top: Math.max(0, top - (view - el.offsetHeight) / 2), behavior: 'instant' });
    }
    // (fullOn, movesHidden: into or out of full screen, or shown again there,
    // the list is a new one and starts at its top.)
  }, [ply, moves.length, fullOn, movesHidden]);

  // Stockfish's top moves as arrows. One colour each, matching the dot beside
  // the line in the panel, so three candidates don't read as one suggestion.
  const engineArrows = useMemo(() => {
    if (!engineOn || !showEngineArrows || hideSuggestions || !position) return [];
    const out = [];
    [1, 2, 3].forEach((n, i) => {
      if (!arrowOn[i]) return;
      const san = engineLines[n]?.sans?.[0];
      if (!san) return;
      try {
        const clone = new Chess(position.fen());
        const mv = clone.move(san);
        if (mv) out.push([mv.from, mv.to, ARROW_COLORS[i]]);
      } catch { /* the line may lag a move behind the board */ }
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineOn, showEngineArrows, hideSuggestions, engineLines, position, arrowOn[0], arrowOn[1], arrowOn[2]]);

  // Court Cards marks a pick with its piece's suit (lib/suitMarks.js): the
  // picked square, the pips on its moves, the corners on its captures. Worked
  // out in that theme only; every other theme draws what it always has. The
  // set the board draws goes with it (the Card Crown set prints its own suits).
  const suitedSkin = skinId(state.settings) === 'cards';
  const suitSet = suitedSkin ? pieceStyleOf(state.settings) : null;
  const cardsPick = useMemo(
    () => (suitedSkin ? suitPick(position, picked, { captures: showLegal, set: suitSet }) : null),
    [suitedSkin, suitSet, position, picked, showLegal],
  );
  // …and the same marks for a piece as it's pressed (Board, lib/pressed).
  const pickAtPress = useMemo(() => ({ captures: showLegal }), [showLegal]);

  // Highlighted squares are drawn as translucent overlays; a picked piece also
  // shows every square it can legally reach.
  const squareStyles = useMemo(() => {
    const styles = {};
    if (picked) styles[picked] = { ...PICKED_STYLE };
    for (const [sq, color] of Object.entries(shownMarks.squares)) styles[sq] = squareMarkStyle(color, arrowProfile);
    if (drawFrom) styles[drawFrom] = { background: `${drawColor}88` };
    // A note's move reference was clicked — glow that square on top of
    // whatever else is drawn, since it's the most recent, deliberate thing
    // asked of the board.
    if (noteHighlight) {
      styles[noteHighlight.square] = { ...styles[noteHighlight.square], ...NOTE_HIGHLIGHT_STYLE };
    }
    return styles;
  }, [shownMarks.squares, drawFrom, drawColor, picked, position, showLegal, noteHighlight, arrowProfile]);

  // ---------- Moves ----------

  // Every move goes into the tree. Playing something new from an earlier point
  // starts a variation there; replaying a move that's already recorded simply
  // follows it.
  const record = (san) => {
    // The Capture Calculator's moves are its own, not the tree's.
    if (calc) { setCalc((c) => calcPlay(c, san)); return; }
    const { tree: next, nodeId } = addMove(tree, head, san);
    setTree(next);
    setHead(nodeId);
  };

  // ---------- Capture Calculator (lib/captureCalc) ----------
  // On at the move the board is on; the board's own moves stay where they
  // are. Off (Done, its key, Esc, or the board going anywhere else) puts the
  // board back there and keeps nothing.
  const calcOff = () => {
    setCalc(null);
    setPicked(null);
    setPendingPromotion(null);
  };
  const toggleCalc = () => {
    if (calc) { calcOff(); return; }
    if (mode !== 'engine' || splitMoment) return;
    setCalc(calcStart({
      anchorId: head,
      anchorFen: fen,
      baseFen,
      startLabel: ply > 0 ? calcMoveLabel(ply - 1, baseFen, moves[ply - 1]) : null,
      // What's drawn on a position shows in it (lib/captureCalc calcMarksAt):
      // a copy is taken the first time it's drawn on, changed only if kept.
      marks: {},
    }));
    setPicked(null);
    setPendingPromotion(null);
  };
  // The Board Editor's position onto the analysis board: its set-up, the
  // moves played on it and what's drawn on it (Send to analysis, and leaving
  // the editor for the Engine tab). With `calc`, the Capture Calculator comes
  // on there too (the editor's Capture Calculator button, or its key): from
  // the set-up position, through the moves played on it — so the count
  // stands where the editor's board stood, and every move of it is already on
  // the board's tree (nothing to Keep).
  const sendFromEditor = ({
    baseFen: f, moves: m, marks, marksFen,
  }, { calc: withCalc = false } = {}) => {
    setMode('engine');
    // The editor's buttons are under its tall board, so the page was scrolled
    // down to them: back to the top, where the analysis board is.
    requestAnimationFrame(() => window.scrollTo({ top: 0 }));
    setBaseFen(f);
    loadMoves(m ?? []);
    // Whatever was drawn on the position comes with it. loadMoves
    // starts the annotations clean; this lands after it in the same
    // batch. Keyed by the FEN as chess.js writes it, which is how
    // this view looks marks up — the editor's own spelling of the
    // same position can differ in the castling and en passant fields.
    if (marks && (marks.arrows?.length || Object.keys(marks.squares ?? {}).length)) {
      setAnnotations({ [newGameAt(marksFen ?? f).fen()]: { arrows: marks.arrows ?? [], squares: marks.squares ?? {} } });
    }
    if (withCalc) {
      // At the root, where loadMoves puts the board; its baseFen the same
      // string as the board's, or the calculator would turn itself off.
      let c = calcStart({ anchorId: 'root', anchorFen: newGameAt(f).fen(), baseFen: f, startLabel: null, marks: {} });
      for (const san of m ?? []) c = calcPlay(c, san);
      setCalc(c);
      setPicked(null);
      setPendingPromotion(null);
    }
  };
  // The step keys and buttons: through the calculator's moves while it's on.
  // One step on from the end of them, while they're still the board's own
  // line, plays that line's next move into them — so → from the start counts
  // the trades the game itself made.
  const stepTo = (n) => {
    if (calc) {
      if (n === calcAt + 1 && calcAt === calc.sans.length) {
        const next = calcFollow(tree, calc.anchorId, calc.sans).end?.children?.[0];
        if (next) { setCalc((c) => calcPlay(c, next.san)); return; }
      }
      setCalc((c) => calcStep(c, n));
      return;
    }
    setPly(n);
  };
  // Keep as a side line: its moves into the tree from where it started (a
  // move already there is followed), what was drawn on them with them, and
  // the board stays on the position it's showing.
  const keepCalc = () => {
    if (!calc || !calcData?.moves.length || !findNode(tree, calc.anchorId)) return;
    const { tree: next, ids } = calcKeep(tree, calc.anchorId, calcData.moves.map((m) => m.san));
    const kept = calc;
    const target = calcAt > 0 ? ids[calcAt - 1] : calc.anchorId;
    setTree(next);
    // Its drawings on the positions kept, added to the board's own: yours
    // are never replaced or taken away (lib/captureCalc calcKeepMarks).
    setAnnotations((all) => calcKeepMarks(all, kept, calcData.fens));
    calcOff();
    setHead(target);
  };
  // Anywhere else — another move clicked in the list, something loaded, the
  // board swapped for Compare, the Board Editor or a Before & After — and
  // the calculator is off.
  useEffect(() => {
    if (!calc) return;
    if (mode !== 'engine' || head !== calc.anchorId || baseFen !== calc.baseFen || splitId
      || !findNode(tree, calc.anchorId)) calcOff();
  }, [mode, head, baseFen, splitId, tree]); // eslint-disable-line react-hooks/exhaustive-deps
  // "(you)" after your colour: your own game (not a student's).
  const calcYou = liveGame && (reviewOwner?.kind ?? 'self') === 'self' ? sideOf(liveGame.meta?.color) : null;

  // Taking moves out of the tree takes any Before & After that stood on them:
  // asked first, then the moments put right — gone where their Before or
  // After went, without their Better where only that did. True to go ahead.
  const confirmMomentLoss = (nextTree) => {
    const kept = cleanMoments(moments, nextTree);
    const lost = moments.length - kept.length;
    const lostBetter = kept.filter((m) => !m.better && moments.find((x) => x.id === m.id)?.better).length;
    if (lost === 0 && lostBetter === 0) return true;
    const what = [
      lost ? `${lost} Before & After moment${lost === 1 ? '' : 's'}` : null,
      lostBetter ? `the Better line of ${lostBetter} moment${lostBetter === 1 ? '' : 's'}` : null,
    ].filter(Boolean).join(' and ');
    if (!window.confirm(`This also removes ${what}. Go ahead?`)) return false;
    setMoments(kept);
    return true;
  };

  const playSan = (san) => {
    const clone = new Chess(fen);
    let mv = null;
    try { mv = clone.move(san); } catch { mv = null; }
    if (!mv) return;
    record(mv.san);
  };

  // A queen isn't always the right answer — this is the loaded position, not
  // one from the current view's closure, so it stays correct even if the
  // picker's onPick fires after a re-render.
  const commitMove = (from, to, promotion) => {
    const clone = new Chess(fen);
    let mv = null;
    try { mv = clone.move({ from, to, promotion: promotion ?? 'q' }); } catch { mv = null; }
    if (!mv) return false;
    record(mv.san);
    setPicked(null);
    setPendingPromotion(null);
    return true;
  };

  const onPieceDrop = (from, to) => {
    if (drawMode) return false; // in draw mode the board is a canvas, not a game
    let needsChoice = false;
    try {
      const probe = new Chess(fen);
      needsChoice = probe.moves({ square: from, verbose: true }).some((m) => m.to === to && m.promotion);
    } catch { needsChoice = false; }
    if (needsChoice) {
      setPendingPromotion({ from, to, color: new Chess(fen).turn() });
      return false; // the board waits; the picker decides which piece lands
    }
    return commitMove(from, to);
  };

  const onSquareClick = (square) => {
    if (drawMode) return; // press-and-drag owns drawing now, see onDrawPointer* below
    // Click-to-move, so a trackpad or a finger can play without dragging.
    if (picked) {
      // Tapping the piece you just picked puts it back down. Without this it
      // falls through to the move attempt below, which fails (from === to)
      // and then re-picks the same square — leaving the only way out a click
      // on some empty square elsewhere.
      if (picked === square) { setPicked(null); return; }
      const played = onPieceDrop(picked, square);
      setPicked(played ? null : (position?.get(square) ? square : null));
      return;
    }
    const piece = position?.get(square);
    if (piece && piece.color === position.turn()) setPicked(square);
  };

  // Loading anything new replaces the tree and opens at move 1.
  // A freshly built trunk (no branches yet) has its nodes in the same order as
  // the moves that made it, so a ply-indexed map — the shape a saved
  // variation's `comments`/`badges` and a PGN's move annotations both carry —
  // lines up directly against it, node by node.
  const plyMapToNodeIds = (tree, plyMap) => {
    if (!plyMap) return {};
    const trunk = mainLineFrom(tree);
    const out = {};
    for (const [ply, value] of Object.entries(plyMap)) {
      const node = trunk[Number(ply)];
      if (node && value) out[node.id] = value;
    }
    return out;
  };

  const loadMoves = (sans, opts) => {
    detach();
    const t = makeTree(sans);
    setTree(t);
    setHead('root');
    // Loading a different line makes this a different subject, so it detaches
    // from whichever Lab entry was open. Without this, opening a saved note and
    // then loading a repertoire line would leave Save pointed at the old entry
    // and quietly overwrite it with the new line's moves.
    setLabId(null);
    setLabTitle(opts?.title ?? '');
    setLabNote('');
    setAnnotations({});
    setMoments([]);
    setMoveNotes(plyMapToNodeIds(t, opts?.comments));
    setMoveBadges(plyMapToNodeIds(t, opts?.badges));
    return t;
  };

  const loadFen = () => {
    try {
      const c = new Chess(fenInput.trim());
      setBaseFen(c.fen());
      loadMoves([]);
    } catch {
      setExplorerError('Invalid FEN');
    }
  };

  // Used by Compare's "Analyze" buttons — hand a line straight to the engine.
  const loadLine = (variation, color) => {
    setBaseFen(newGameAt(startFenOf(variation)).fen());
    loadMoves(variation.moves);
    if (color) setOrientation(color);
  };

  // One game loads straight onto the board; several (a study export, a PGN
  // with more than one game pasted in) go to the picker below instead. Badges
  // and comments ride along either way — a coach's NAG-annotated PGN or study
  // export shouldn't have to lose its "??"s just for coming in this way.
  // Once a game is on the board the paste fields fold away, giving the room
  // back; Paste PGN brings them out again.
  const loadEntries = (entries) => {
    if (entries.length === 1) {
      setPgnOpen(false);
      setBaseFen(newGameAt(startFenOf(entries[0])).fen());
      loadMoves(entries[0].moves, {
        title: entries[0].name, comments: entries[0].comments, badges: entries[0].badges,
      });
      setOrientation(guessSide(entries[0], startFenOf(entries[0])) ?? 'white');
    } else {
      setStudyGames(entries);
    }
  };

  // Pull a Lichess study in as PGN and let the coach pick which chapter to
  // put on the board — a study is one game per chapter, so this is the same
  // shape the course importer already understands.
  const fetchStudy = async () => {
    const parsed = parseStudyUrl(studyUrl);
    if (!parsed) return;
    setStudyBusy(true);
    setStudyError(null);
    setStudyGames(null);
    try {
      const pgn = await fetchStudyPgn(parsed);
      const entries = pgnTextToEntries(pgn);
      if (entries.length === 0) throw new Error('That study came back with no readable moves.');
      loadEntries(entries);
      setStudyUrl('');
    } catch (err) {
      setStudyError(err.message);
    } finally {
      setStudyBusy(false);
    }
  };

  // Copy PGN: everything on the board as plain PGN text, to paste anywhere —
  // the game's own names, date and result where the board knows them, the
  // moves with their side lines in brackets, each move's note (the board's
  // and Game Review's, arrows and all) and its badge as a glyph. The text and
  // nothing else: no share sheet, no file.
  const [pgnCopied, setPgnCopied] = useState(null); // 'yes' | 'no' for a moment after a press
  const pgnCopiedTimer = useRef(0);
  useEffect(() => () => clearTimeout(pgnCopiedTimer.current), []);
  const copyPgn = async () => {
    const meta = liveGame?.meta ?? initialLine?.meta ?? {};
    const said = review?.notes ?? {};
    const notes = { ...moveNotes };
    for (const [id, text] of Object.entries(said)) {
      if (!text || notes[id] === text) continue;
      notes[id] = notes[id] ? `${text} ${notes[id]}` : text;
    }
    const text = treeToPgn(tree, {
      notes,
      badges: shownBadges,
      startFen: baseFen,
      tags: {
        event: meta.event, site: meta.site, round: meta.round, white: meta.white, black: meta.black, result: meta.result,
        date: meta.date ?? liveGame?.date ?? initialLine?.date,
      },
    });
    const ok = await copyText(text);
    setPgnCopied(ok ? 'yes' : 'no');
    clearTimeout(pgnCopiedTimer.current);
    pgnCopiedTimer.current = setTimeout(() => setPgnCopied(null), 1600);
  };

  // A PGN (or plain movetext) pasted straight in — no fetch, no chapter to
  // build first, just moves onto the board right now. mainLineOnly: this is
  // one game, not a course — any variations in its export are sidelines on
  // the game actually played, not alternate games to choose between.
  const loadPgnText = () => {
    const entries = pgnTextToEntries(pgnText, { mainLineOnly: true });
    setStudyError(null);
    if (entries.length === 0) { setStudyError('No legal moves found in that text.'); return; }
    loadEntries(entries);
    setPgnText('');
  };

  // A game from an uploaded file onto the board — false when it can't be
  // played here (a chess variant, an unreadable first move), and why.
  const openArchiveGame = (item) => {
    const entry = openGame(item);
    if (!entry.moves.length) {
      setStudyError(`${item.name} ${entry.unusable ?? 'has no moves'} — it can’t go on the board.`);
      return false;
    }
    setStudyError(null);
    loadEntries([entry]);
    setArchiveAt(item.id);
    setArchiveOpen(false);
    return true;
  };
  // A .pgn, .txt or .zip: one game straight onto the board, several into the
  // list to pick from. Read on this device — nothing is sent anywhere.
  const uploadFile = async (file) => {
    if (!file || uploadBusy) return;
    setUploadBusy(true);
    setStudyError(null);
    setStudyGames(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const read = readPgnFiles(file.name, bytes);
      if (read.error) throw new Error(read.error);
      const games = indexGames(read.files);
      if (!games.length) {
        throw new Error(read.files.length ? `No games found in ${file.name}.` : `There are no PGN files in ${file.name}.`);
      }
      const next = {
        name: file.name, games, skipped: read.skipped, truncated: read.truncated, files: read.files.length,
      };
      setArchive(next);
      if (games.length === 1) openArchiveGame(games[0]);
      else setArchiveOpen(true);
    } catch (err) {
      setStudyError(err.message || 'That file couldn’t be read.');
    } finally {
      setUploadBusy(false);
    }
  };
  const archiveIndex = archive ? archive.games.findIndex((g) => g.id === archiveAt) : -1;
  // The previous or next game in the file that can go on the board.
  const stepArchive = (d) => {
    for (let i = archiveIndex + d; archive && i >= 0 && i < archive.games.length; i += d) {
      if (openArchiveGame(archive.games[i])) return;
    }
  };

  const loadVariation = (value) => {
    if (!value) return;
    const [oid, cid, vid] = value.split('|');
    const opening = state.openings.find((o) => o.id === oid);
    const chapter = opening?.chapters.find((c) => c.id === cid);
    const variation = chapter?.variations.find((v) => v.id === vid);
    if (variation) {
      setBaseFen(newGameAt(startFenOf(variation)).fen());
      loadMoves(variation.moves, {
        title: variation.name,
        comments: variation.comments,
        badges: variation.badges,
      });
      setOrientation(opening.color);
    }
  };

  // What the board calls, as the same functions for the board's whole life
  // (they read the latest of the view's own each time): the page redraws
  // several times a second while the engine thinks, and for every panel
  // around the board — the board itself (memo) only for what it's given.
  const boardNow = useRef({});
  boardNow.current = { onPieceDrop, onSquareClick };
  const boardDo = useMemo(() => ({
    onPieceDrop: (...args) => boardNow.current.onPieceDrop(...args),
    onSquareClick: (...args) => boardNow.current.onSquareClick(...args),
    onPieceDragBegin: (piece, square) => setPicked(square),
    onPieceDragEnd: () => setPicked(null),
    onPromotionCheck: () => false,
  }), []);

  // The move list's (components/MoveTree, memo), the same way.
  const deleteMove = (id) => {
      // A move of the saved game itself isn't this board's to
      // take out — it's the game (edit its moves from its card).
      if (editing && gamePlyOf(id) !== null) {
        window.alert('That’s a move of the game itself — edit the game’s moves from its card. Moves you’ve added here can be deleted.');
        return;
      }
      const next = removeNode(tree, id);
      if (!confirmMomentLoss(next)) return;
      // A side line the game's Game Review has: out of it too.
      const lineRef = reviewEditable ? reviewRefAt(id) : null;
      if (Array.isArray(lineRef) && hasLineFrom(latestReview()?.an, lineRef)) {
        if (!window.confirm('Delete this line here and in Game Review? Its comments, arrows and badges go with it.')) return;
        if (!writeReview((an) => removeLineFrom(an, lineRef))) return;
      }
      // Standing on the move you're deleting: step back first.
      if (nodePath(tree, id).some((n) => n.id === head)) {
        const trail = nodePath(tree, id);
        setHead(trail.length > 1 ? trail[trail.length - 2].id : 'root');
      }
      setTree(next);
  };
  const treeNow = useRef({});
  treeNow.current = {
    onHighlight: assignHighlight,
    onPromote: (id) => setTree(promote(tree, id)),
    onPromoteOne: (id) => setTree(promoteOne(tree, id)),
    onDelete: deleteMove,
  };
  const treeDo = useMemo(() => ({
    onHighlight: (...args) => treeNow.current.onHighlight(...args),
    onPromote: (...args) => treeNow.current.onPromote(...args),
    onPromoteOne: (...args) => treeNow.current.onPromoteOne(...args),
    onDelete: (...args) => treeNow.current.onDelete(...args),
  }), []);

  // The line picker's (components/LinePicker): the same function for the
  // board's whole life, so the picker isn't redrawn with the page.
  const loadVariationRef = useRef(loadVariation);
  loadVariationRef.current = loadVariation;
  const pickLine = useCallback((value) => loadVariationRef.current(value), []);

  // A Similar openings line, on the board at the position it resembles.
  // What's on the board now gives way to it, as with the line picker — asked
  // first, when there's anything to lose.
  const openSimilarLine = (sg) => {
    const what = `${sg.opening.name} — ${sg.variation.name}`;
    if (tree.children.length && !window.confirm(`Open ${what} on the board, ${sg.after}? It takes the place of the moves on the board now; nothing saved is changed.`)) return;
    setBaseFen(newGameAt(startFenOf(sg.variation)).fen());
    const t = loadMoves(sg.variation.moves, {
      title: sg.variation.name,
      comments: sg.variation.comments,
      badges: sg.variation.badges,
    });
    let node = t;
    for (let i = 0; i < sg.ply && node.children[0]; i += 1) node = node.children[0];
    setHead(node.id);
    setOrientation(sg.opening.color);
  };

  // Keep the engine and explorer beside the board whenever they fit: the board
  // takes what's left after the side panel, instead of being sized from the
  // window and pushing the panel onto its own row.
  const BOARD_MAX = 760; // a wide screen gets a big board, but not a scroll
  // Three side-by-side columns need real width; below that the engine and moves
  // share one column, and below that everything stacks under the board.
  // An iPad in landscape has room for all three columns if the middle and right
  // ones are kept narrow — better than a tall right-hand column you have to
  // scroll to reach the repertoire card.
  // 1040 catches every iPad in landscape (1080, 1112, 1133, 1180, 1194).
  // ---------- Studio's workspace (lib/workspace, components/Workspace) ----------
  // Studio's panels as this device has them arranged. Outside Studio — and in
  // Studio until something is moved — the screen is laid out as it always
  // has been (classicLayout); a rearranged one is docked (DockLayout).
  const ws = useWorkspace({ enabled: Boolean(coachMode), settings: state.settings, dispatch });
  const [customizing, setCustomizing] = useState(false);
  const isDefaultLayout = useMemo(() => sameLayout(ws.layout, DEFAULT_LAYOUT), [ws.layout]);
  const dockOn = Boolean(coachMode) && (customizing || !isDefaultLayout);
  // Each group's tab on show; the Engine / Explorer / Similar / Annotate tabs
  // follow sidePane as they always have, wherever that group has been moved.
  const [tabState, setTabState] = useState({});
  useEffect(() => {
    const g = groupOf(ws.layout, sidePane);
    if (g) setTabState((t) => (t[g.id] === sidePane ? t : { ...t, [g.id]: sidePane }));
  }, [sidePane]); // eslint-disable-line react-hooks/exhaustive-deps
  const activeTab = (group) => tabState[group.id] ?? (group.tabs.includes(sidePane) ? sidePane : group.tabs[0]);

  // ---------- Similar openings (lib/similarOpenings) ----------
  // Lines in the repertoire whose positions resemble the board's, worked out
  // only while the tab is on show; the index behind them is built the first
  // time it's needed and kept until the repertoire changes.
  const similarGroup = dockOn ? groupOf(ws.layout, 'similar') : null;
  const similarVisible = mode === 'engine' && (dockOn
    ? Boolean(similarGroup && !similarGroup.collapsed && activeTab(similarGroup) === 'similar')
    : sidePane === 'similar');
  const similarIndexRef = useRef({ of: null, index: null });
  // The side being played here, when something says so: a game's, else the
  // side of the repertoire the moves follow. Lines from it come first.
  const playingSide = useMemo(
    () => sideOf(initialLine?.meta?.color) ?? sideOf(liveGame?.meta?.color)
      ?? repertoireSide(moves, positionIndex, baseFen),
    [initialLine, liveGame, moves, positionIndex, baseFen],
  );
  // At the start every line is "the same position": nothing to say yet.
  // The board's position is this many moves in (the Capture Calculator's on top).
  const fenPly = ply + calcAt;
  const similarTooSoon = fromStart && fenPly === 0;
  const similar = useMemo(() => {
    if (!similarVisible || positionIndex.size === 0 || similarTooSoon) return [];
    if (similarIndexRef.current.of !== positionIndex) {
      similarIndexRef.current = { of: positionIndex, index: buildSimilarIndex(positionIndex) };
    }
    return similarOpenings(similarIndexRef.current.index, fen, {
      gamePly: fromStart ? fenPly : null, side: playingSide,
    });
  }, [similarVisible, positionIndex, fen, fromStart, fenPly, playingSide, similarTooSoon]);
  // The Stockfish check: each suggestion's move, played here, graded the way
  // Game Review grades a move — on an engine of its own, so the Engine tab's
  // lines carry on. A check still going when the board moves on is dropped
  // with its engine; one that's finished leaves the engine for the next.
  const checkSans = useMemo(() => [...new Set(similar
    .map((sg) => sg.via?.san ?? sg.next.find((m) => m.legal)?.san)
    .filter(Boolean))].slice(0, 3), [similar]);
  const checkKey = checkSans.length ? `${fen}|${checkSans.join(' ')}` : null;
  const [similarChecks, setSimilarChecks] = useState({ key: null, moves: {}, failed: false });
  const checkEngineRef = useRef(null);
  const checkBusyRef = useRef(false);
  useEffect(() => {
    if (!checkKey || similarChecks.key === checkKey) return undefined;
    let dropped = false;
    const t = setTimeout(async () => {
      if (checkBusyRef.current) { checkEngineRef.current?.quit(); checkEngineRef.current = null; }
      if (!checkEngineRef.current) checkEngineRef.current = new Engine({ multiPV: 1 });
      const engine = checkEngineRef.current;
      checkBusyRef.current = true;
      let timer;
      const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), 30000); });
      const result = await Promise.race([
        checkMoves(engine, fen, checkSans, { depth: 14, stop: () => dropped }), late,
      ]);
      clearTimeout(timer);
      if (checkEngineRef.current !== engine) return;
      checkBusyRef.current = false;
      if (!result) { engine.quit(); checkEngineRef.current = null; } // stuck: a fresh one next time
      if (!dropped) setSimilarChecks({ key: checkKey, moves: result ?? {}, failed: !result });
    }, 500);
    return () => { dropped = true; clearTimeout(t); };
  }, [checkKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Put away with the tab, and with the board.
  useEffect(() => {
    if (similarVisible) return undefined;
    checkEngineRef.current?.quit();
    checkEngineRef.current = null;
    checkBusyRef.current = false;
    return undefined;
  }, [similarVisible]);
  useEffect(() => () => { checkEngineRef.current?.quit(); checkEngineRef.current = null; }, []);
  const [similarCompare, setSimilarCompare] = useState(null); // the key of the one shown side by side

  const wide = viewportWidth >= 1040;
  const tight = wide && viewportWidth < 1380; // three columns, iPad-sized
  // Tighter padding in the side columns wherever height is short — an iPad on
  // its side, and a laptop screen too — so the game, repertoire and engine
  // cards all land on one screen beside the board.
  const compact = tight || (viewportWidth >= 900 && viewportHeight < 960);
  const layoutClass = sideFitsFor(viewportWidth, wide);
  // The board's column is exactly as wide as the board (--board-col below), and
  // the column beside it takes the rest. So whatever width a short window
  // leaves the board unable to use — it's capped by height — goes to the game,
  // repertoire and engine cards, which then fit without scrolling. What's
  // measured is the whole layout, less the side columns at their widest: the
  // board's own column can't be measured any more, being sized from the board.
  // Measuring still survives the scrollbar appearing or vanishing, which never
  // fires a resize event and used to leave the board mis-sized.
  const [layoutEl, setLayoutEl] = useState(null);
  const [layoutW, setLayoutW] = useState(0);
  useEffect(() => {
    if (!layoutEl || typeof ResizeObserver === 'undefined') return undefined;
    const read = (w) => { if (w > 200) setLayoutW(w); };
    // Debounced past react-chessboard's ~300ms move animation: the scrollbar
    // flickering in or out as the engine panel repaints right after a move
    // used to resize the board mid-slide, stranding the piece between
    // squares — its animation was computed for the old square size, and the
    // new one landed under it before that slide finished.
    let pending = null;
    const ro = new ResizeObserver(([entry]) => {
      const w = entry.contentRect.width;
      clearTimeout(pending);
      pending = setTimeout(() => read(w), 350);
    });
    ro.observe(layoutEl);
    read(layoutEl.getBoundingClientRect().width); // the initial measurement can land immediately
    return () => { clearTimeout(pending); ro.disconnect(); };
  }, [layoutEl]);
  // The evaluation bar and its gap, beside the board in the same column.
  const EVAL_W = showEvalBar ? 26 : 0;
  // On a Mac or an iPad the Engine board is a tenth bigger than the rules
  // below alone allow (see boardWidth). A phone keeps its board as it was —
  // it's the width of the screen already.
  const BOARD_GROW = viewportWidth > 600 ? 1.1 : 1;
  // The side columns at their widest, with the gaps (see .analysis-layout).
  // On an iPad the middle column gives up a little of that for the bigger
  // board — still well above its CSS minimum (268px, and 320px two-column).
  const growing = BOARD_GROW > 1;
  const SIDES_W = layoutClass === 'three-col'
    ? (tight ? (growing ? 296 : 310) + 210 + 2 * 14 : 340 + 260 + 2 * 22)
    : layoutClass === 'two-col' ? (growing ? 348 : 400) + 22 : 0;
  // Only while Engine's layout is on screen: the Board Editor sizes from this
  // too, and a width measured under another layout (before the iPad turned)
  // would leave its board stuck small.
  // Docked, the columns are the workspace's: folded to fit this screen, and
  // the board gets whatever room the others leave it.
  const dockGap = tight ? 14 : 22;
  const dockStacked = layoutClass === 'stacked';
  const dockRoom = layoutW || Math.max(0, viewportWidth - 48);
  const dockCols = dockOn ? foldLayout(ws.layout, {
    room: dockRoom, gap: dockGap, evalW: EVAL_W, stacked: dockStacked, tight, growing,
  }) : null;
  const dock = dockOn ? solveDock(dockCols, {
    room: dockRoom, gap: dockGap, evalW: EVAL_W, tight, growing,
  }) : null;
  const boardRoom = !(layoutEl && layoutW) ? 0
    : dock ? (dockStacked ? layoutW - EVAL_W : dock.boardRoom)
      : layoutW - SIDES_W - EVAL_W;
  // A turned iPad or a resized window changes the layout at once — measure
  // then too, before the paint, rather than wait out the debounce above with
  // the side columns already at their new widths and the board squeezed.
  useLayoutEffect(() => {
    if (!layoutEl) return;
    const w = layoutEl.getBoundingClientRect().width;
    if (w > 200) setLayoutW(w);
  }, [layoutEl, viewportWidth, layoutClass]);

  // How tall the engine column's cards come to, so the moves column beside it
  // can run as far down (see .analysis-moves-col). Nothing feeds back: the
  // grid aligns its items to the top, so each column is its own height.
  const [engineColEl, setEngineColEl] = useState(null);
  const [sideH, setSideH] = useState(0);
  useEffect(() => {
    if (!engineColEl || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setSideH(Math.ceil(engineColEl.getBoundingClientRect().height)));
    ro.observe(engineColEl);
    return () => ro.disconnect();
  }, [engineColEl]);

  // eslint-disable-next-line no-inner-declarations
  function sideFitsFor(w, isWide) {
    if (w < 900) return 'stacked';
    return isWide ? 'three-col' : 'two-col';
  }
  // The editor's own page, measured. Its width is what the board actually has
  // to fit in, and unlike the window it accounts for the page padding and for
  // a scrollbar appearing — which narrows the page without firing a resize,
  // so a board sized from the window is 15px too wide the moment it paints.
  // Nothing here can feed back: .page is a plain block with a max-width, so a
  // board too wide for it overflows rather than widening it.
  const [editorPageEl, setEditorPageEl] = useState(null);
  const [editorAvail, setEditorAvail] = useState(0);
  useEffect(() => {
    if (!editorPageEl || typeof ResizeObserver === 'undefined') return undefined;
    const read = () => {
      const pad = getComputedStyle(editorPageEl);
      const sides = parseFloat(pad.paddingLeft) + parseFloat(pad.paddingRight);
      setEditorAvail(Math.max(0, editorPageEl.clientWidth - sides));
    };
    const ro = new ResizeObserver(read);
    ro.observe(editorPageEl);
    read();
    return () => ro.disconnect();
  }, [editorPageEl]);

  // Keep the whole board on screen: the header, annotation bar and controls need
  // room too, so cap by height as well as width.
  // Header, the annotation bar, the hint line and the step controls all live
  // under the board — leave them room so the whole thing fits without scrolling.
  // Tracked like the width, not read from window.innerHeight mid-render —
  // see useViewportHeight for why that reading can't be trusted.
  const winH = viewportHeight;
  // Part of that height belongs to the system, not to the app — the iPad's
  // menu bar at the top, the home indicator at the bottom. Sizing a board
  // from the raw window height puts its first rank behind the menu bar.
  const systemChrome = topInset() + bottomInset();
  // A little more room reserved on a tablet, where the whole thing — board,
  // controls and the FEN box — is meant to land on one screen.
  const heightCap = Math.max(320, winH - systemChrome - (tight ? 330 : 290));
  // The page itself is the last word. A fixed-width board inside its column can
  // otherwise widen that column and keep itself wide — on a phone that reads as
  // a board hanging off the side of the screen.
  // Whole squares only — a fractional square size leaves the last file and rank
  // looking a hair wider than the others.
  // The window-width term only binds on a phone: 48 leaves room for the eval
  // bar beside the board and a margin either side, where 26 had the pair
  // running edge to edge.
  // The size these rules gave the board before it was grown — still what the
  // Board Editor scales its own board from, so that one stays as it was.
  const baseBoardWidth = Math.floor(
    Math.max(280, Math.min(BOARD_MAX, boardRoom || 520, heightCap, viewportWidth - 48)) / 8,
  ) * 8;
  // The tenth bigger: the height the board may take, and its ceiling, both
  // grow by 10%, and the page itself is a little wider (.analysis-page) so on
  // a big screen the extra comes out of empty margin rather than the cards
  // beside it. The step controls under the board sit that much lower.
  const pageBoardWidth = BOARD_GROW === 1 ? baseBoardWidth : Math.floor(
    Math.max(280, Math.min(
      BOARD_MAX * BOARD_GROW, boardRoom || 520, heightCap * BOARD_GROW, viewportWidth - 48,
    )) / 8,
  ) * 8;
  // Full screen: the window's room, less the moves beside the board (a wide
  // window) or under it (an upright one), and the bars under the board.
  const fullWide = viewportWidth >= 700 && viewportWidth > viewportHeight * 0.9;
  const FULL_SIDE = fullWide ? Math.round(Math.min(380, Math.max(250, viewportWidth * 0.24))) : 0;
  const fullBoardWidth = Math.floor(Math.max(240, Math.min(
    viewportWidth - leftInset() - rightInset() - FULL_SIDE - EVAL_W - (fullWide ? 72 : 20),
    winH - systemChrome - (fullWide ? 104 : 340),
  )) / 8) * 8;
  const boardWidth = fullOn ? fullBoardWidth : pageBoardWidth;
  // The editor gets a much bigger board than Engine mode — it can afford it:
  // setting a position up by hand is the one job here that's all board, and
  // the palette sits BESIDE it (.board-editor is a flex row, and it wraps the
  // palette underneath on its own when the board no longer leaves it room).
  const EDITOR_BOARD_SCALE = 1.625;
  // Only the topbar is genuinely always in the way: it's `position: sticky`,
  // so it stays, while the "Analysis" heading above the board scrolls away
  // and never comes back until you scroll up. Reserving room for the heading
  // and for Engine's controls — none of which sit under this board — was
  // quietly clamping the editor down to roughly Engine's size on an iPad, so
  // the extra never showed up where it was most wanted.
  // 80 = the sticky topbar's 63px, plus a little air under the last rank.
  const editorHeightCap = Math.max(360, winH - systemChrome - 80);
  // Measured where possible; the window is the fallback for the first paint
  // (.page.wide is capped at 1360 and carries 24px of padding either side).
  // Less the mode switch that stands to the left of the board (its 52px
  // and the gap); on a phone that switch sits above the board instead.
  const EDITOR_MODES_WIDTH = 62;
  const editorWidthCap = (editorAvail || Math.min(1360, viewportWidth) - 48)
    - (viewportWidth > 600 ? EDITOR_MODES_WIDTH : 0);
  // Then eased back an eighth. Taking every pixel of height meant a board that
  // ran past the bottom of the window by the height of the heading above it,
  // so the last rank was always a scroll away; at 88% it lands inside the
  // window on the same screens, heading and all, and still dwarfs Engine's.
  // The width is deliberately NOT eased: on a phone, where the palette wraps
  // underneath and the width is all there is, the board should still run the
  // full width of the page — nobody there has height to spare either way.
  const EDITOR_BOARD_EASE = 0.88;
  const editorBoardWidth = Math.floor(
    Math.max(280, Math.min(
      baseBoardWidth * EDITOR_BOARD_SCALE * EDITOR_BOARD_EASE,
      editorHeightCap * EDITOR_BOARD_EASE,
      editorWidthCap,
    )) / 8,
  ) * 8;
  const totals = explorer ? explorer.white + explorer.draws + explorer.black : 0;

  // The screen's tabs: the analysis board's three, and Studio — a board of
  // its own (App keeps the two apart), so going from one to the other takes
  // nothing with it and coming back finds it as it was.
  const TABS = [
    ['engine', 'Engine'],
    ['compare', 'Compare lines', 'Put two similar lines side by side and see exactly where they part'],
    ['editor', 'Board Editor'],
    // Studio is hidden (2026-11-18: Game Review does what it did); its board is
    // still here behind coachMode, but nothing opens it (App sends it to Game Review).
    // Chess Arcade's game review, on a screen of its own (views/GameReviewView).
    ['review', 'Game Review', 'Chess Arcade’s game review — badges, CLAMP, tactics and notes, saved onto the game'],
  ];
  const screenTab = coachMode ? 'studio' : mode;
  const pickTab = (tab) => {
    if (tab === screenTab) return;
    if (coachMode || tab === 'studio' || tab === 'review') { onBoard?.(tab); return; } // over to the other board
    // From the Board Editor to the analysis board: what's set up there comes
    // along, as Send to analysis takes it — unless the editor is still on an
    // untouched starting position, which would only wipe the board's line.
    if (mode === 'editor' && tab === 'engine') {
      const snap = editorSnapRef.current?.();
      if (snap && !snap.pristine) { sendFromEditor(snap); return; }
    }
    setMode(tab);
  };
  if (toEngineRef) toEngineRef.current = () => pickTab('engine');
  const modeTabs = (
    <div className="mode-tabs">
      {TABS.map(([tab, label, title]) => (
        <button key={tab} type="button" className={tab === screenTab ? 'active' : undefined} title={title} onClick={() => pickTab(tab)}>
          {label}
        </button>
      ))}
    </div>
  );

  if (mode === 'compare') {
    return (
      <div className="page wide">
        <div className="page-head">
          <h1>Analysis</h1>
          {modeTabs}
        </div>
        <CompareView onAnalyze={(v, color) => { setMode('engine'); loadLine(v, color); }} />
      </div>
    );
  }

  if (mode === 'editor') {
    return (
      <div className="page wide editor-page" ref={setEditorPageEl}>
        <div className="page-head">
          <h1>Analysis</h1>
          {modeTabs}
        </div>
        <BoardEditor
          // Well over half again Engine mode's board — see editorBoardWidth.
          // That width is derived from Engine's own measured column rather
          // than from BOARD_MAX, which is what keeps the two in proportion on
          // any given screen, Mac or iPad, instead of letting the editor grow
          // unopposed on a wide one.
          boardWidth={editorBoardWidth}
          positionId={positionId}
          onPositionChange={onPositionChange}
          setupSlug={setupSlug}
          onSetupChange={onSetupChange}
          // Whose saved positions are open — yours, or a student's lessons.
          initialScope={editorScope}
          onScopeChange={onEditorScopeChange}
          onSendToAnalysis={(snap) => sendFromEditor(snap)}
          // The Capture Calculator, on the analysis board, from this position.
          onCalc={(snap) => sendFromEditor(snap, { calc: true })}
          calcKey={keyName('captureCalc')}
          snapRef={editorSnapRef}
        />
      </div>
    );
  }

  // ---------- The screen's panels ----------
  // Each card on the screen, drawn on its own, so the same pieces can be laid
  // out the way they always have been (classicLayout, below) or the way a
  // Studio workspace arranges them (components/Workspace.jsx).

  // The Capture Calculator's card: beside the board in two and three
  // columns (the top of the engine's column) and in a wide full screen (the
  // top of the moves' column), under it otherwise.
  const calcInBoard = fullOn ? !fullWide : layoutClass === 'stacked' || dockOn;
  const calcPanel = () => (calc && calcData && calcNow ? (
    <CaptureCalc
      engine={calcEval}
      // Its evaluation bar the same way up as the board's.
      evalFlipped={orientation === 'black'}
      line={calcData}
      count={calcNow}
      start={calcStartText(calc.startLabel, sideToMove(calc.anchorFen))}
      you={calcYou}
      hidden={calcHidden}
      onHide={(v) => { setCalcHidden(v); writeHideCount(v); }}
      onGo={stepTo}
      onDone={calcOff}
      // Nothing to keep while every move is already on the board's tree.
      onKeep={calcFollow(tree, calc.anchorId, calc.sans).all ? null : keepCalc}
      keyName={keyName('captureCalc')}
      compact={calcInBoard}
    />
  ) : null);

  // The board, its pen and the reminder under it.
  // `withControls`: the step buttons right under the board (the board's
  // column, and full screen in one column) — before the Draw bar, the
  // drawing hint and a game's Notes, which on a phone pushed them off the
  // bottom of the screen: stepping through a game meant scrolling for every
  // move. (Wide full screen keeps them beside the board; a Studio workspace
  // has them as a card of their own.)
  const boardPanel = ({ withControls = false } = {}) => (
    <>
    {splitMoment ? (
      <MomentBoards
        moment={splitMoment}
        n={splitIndex + 1}
        baseFen={baseFen}
        annotations={annotations}
        orientation={orientation}
        width={boardWidth + EVAL_W}
        narrow={viewportWidth < 600}
        onClose={() => setSplitId(null)}
        onPick={(path) => { setSplitId(null); goToPath(path); }}
        onPresent={() => setPresentAt(splitIndex)}
      />
    ) : (
    <div className="board-with-eval">
    {showEvalBar && (
      <EvalBar
        score={engineLines[1]?.score}
        running={engineOn && engineStatus === 'running'}
        flipped={orientation === 'black'}
      />
    )}
    <div className="board-column" style={{ width: boardWidth }}>
    {/* With the Capture Calculator's count hidden, the bars above and under
        the board keep their room but show nothing: their pieces taken and
        "+1" are the very answer the student is working out (Chess Arcade's
        rule too). */}
    <MaterialBar
      pieces={calcCountHidden ? [] : orientation === 'white' ? material.capturedByBlack : material.capturedByWhite}
      capturedColor={orientation === 'white' ? 'white' : 'black'}
      advantage={calcCountHidden ? 0 : orientation === 'white' ? Math.max(0, -material.diff) : Math.max(0, material.diff)}
    />
    <div
      className={`board-frame${calc ? ' calc-on' : ''}`}
      style={{
        position: 'relative', width: boardWidth, height: boardWidth,
        // Otherwise a finger dragging to draw an arrow reads as a page
        // scroll on a touchscreen, which cancels the gesture partway.
        touchAction: drawMode ? 'none' : undefined,
      }}
      // A click on the board takes this position's arrows and squares off and
      // does nothing else — no piece picked up — as in Chess Arcade and on
      // lichess. Only a click on a square: the pens, buttons and panels round
      // the board, and the promotion picker on it, never clear anything.
      onClickCapture={(e) => {
        if (drawMode || !hasMarks || !squareAt(e)) return;
        clearMarks();
        e.stopPropagation();
      }}
      onPointerDown={hold.onPointerDown}
    >
    <Board
      id="analysis"
      position={fen}
      // (The same functions from one redraw to the next — `boardDo` — so the
      // board is only drawn again for something of its own.)
      onPieceDrop={boardDo.onPieceDrop}
      onSquareClick={boardDo.onSquareClick}
      onPieceDragBegin={boardDo.onPieceDragBegin}
      onPieceDragEnd={boardDo.onPieceDragEnd}
      onPromotionCheck={boardDo.onPromotionCheck}
      arePiecesDraggable={!drawMode}
      areArrowsAllowed={false}
      // This view runs its own pen — colours, saved marks, the Draw
      // toggle for touch — so it doesn't want Board's plain one too.
      ownArrows={false}
      customSquareStyles={squareStyles}
      lastMove={lastMove}
      badge={calc && calcAt > 0 ? undefined : shownBadges[head]}
      clampAt={calc && calcAt > 0 ? undefined : boardClamp}
      suitPick={cardsPick}
      pickAtPress={pickAtPress}
      boardOrientation={orientation}
      boardWidth={boardWidth}
    />
    {pendingPromotion && (
      <PromotionPicker
        square={pendingPromotion.to}
        color={pendingPromotion.color}
        boardWidth={boardWidth}
        orientation={orientation}
        onPick={(piece) => commitMove(pendingPromotion.from, pendingPromotion.to, piece)}
        onCancel={() => setPendingPromotion(null)}
      />
    )}
    <BoardArrows arrows={engineArrows} boardWidth={boardWidth} orientation={orientation} />
    {/* Yours above the engine's, outlined while an arrow colour profile is on. */}
    <BoardArrows
      arrows={drawFrom && holdTo
        // The arrow a held finger is dragging out, in the colour it will be.
        ? [...shownMarks.arrows, [drawFrom, holdTo, colorOfNext(editableMarks, drawFrom, holdTo, {
          held: null, pen: drawColor, profile: arrowProfile, fen,
        }) ?? drawColor]]
        : shownMarks.arrows}
      boardWidth={boardWidth}
      orientation={orientation}
      halo={arrowProfile !== 'default'}
    />
    {/* Drawn above the arrows: an engine arrow crossing a dot used to
        make it look like two dots on one square. */}
    {showLegal && (
      <LegalDots
        game={position}
        square={picked}
        boardWidth={boardWidth}
        orientation={orientation}
        suitPick={cardsPick}
        // The moves of a piece as it's pressed, not when it's let go (lib/pressed).
        boardId="analysis"
        suited={suitedSkin}
        pieceSet={suitSet}
        marks={skinMarks(state.settings)}
      />
    )}
    </div>
    <MaterialBar
      pieces={calcCountHidden ? [] : orientation === 'white' ? material.capturedByWhite : material.capturedByBlack}
      capturedColor={orientation === 'white' ? 'black' : 'white'}
      advantage={calcCountHidden ? 0 : orientation === 'white' ? Math.max(0, material.diff) : Math.max(0, -material.diff)}
    />
    </div>
    </div>
    )}
    {withControls && controlsPanel()}
    {/* One column (an iPad held upright, a phone) or Studio's dock: the
        Capture Calculator right under the board, so the balance and the
        board are seen together. */}
    {calcInBoard && calcPanel()}

    {!splitMoment && (
    <div className="annotate-bar" style={{ maxWidth: boardWidth }}>
      <span className="board-menu-wrap">
        <button
          className={`small${boardMenu ? ' primary' : ''}`}
          title="Board options"
          onClick={() => setBoardMenu((o) => !o)}
        >
          <GearIcon size={15} />
        </button>
        {boardMenu && (() => {
          const toggle = (key) => (e) => dispatch({
            type: 'setSettings', settings: { [key]: e.target.checked },
          });
          // Each row's key at its right end, as Chess Arcade's cog shows them.
          const row = ([key, label, on, dot, shortcut]) => (
            <label key={key} className={`board-menu-row${on ? ' on' : ''}`}>
              <input type="checkbox" checked={on} onChange={toggle(key)} />
              {dot && <span className="pv-dot" style={{ background: dot }} />}
              {label}
              {shortcut && keyName(shortcut) && <kbd className="board-menu-key">{keyName(shortcut)}</kbd>}
            </label>
          );
          return (
            <div className="board-menu" onMouseLeave={() => setBoardMenu(false)}>
              {[
                ['evalBar', 'Evaluation bar', state.settings.evalBar !== false, null, 'toggleEvalBar'],
                ['hideSuggestions', 'Hide suggested moves', hideSuggestions, null, 'hideSuggestions'],
                ['engineLines', 'Engine lines', showEngineLines, null, 'toggleLines'],
                ['engineArrows', 'Engine arrows', showEngineArrows, null, 'toggleArrows'],
              ].map(row)}
              {/* Which of the three candidates get drawn. */}
              <div className={`board-menu-group${showEngineArrows ? '' : ' off'}`}>
                {[
                  ['arrowBest', 'Best move', arrowOn[0], ARROW_COLORS[0], 'arrowBest'],
                  ['arrowSecond', '2nd best', arrowOn[1], ARROW_COLORS[1], 'arrowSecond'],
                  ['arrowThird', '3rd best', arrowOn[2], ARROW_COLORS[2], 'arrowThird'],
                ].map(row)}
              </div>
              {[
                ['bookMoves', 'Repertoire book moves', useBook],
                ['engineAuto', 'Engine on when the board opens', state.settings.engineAuto !== false],
                ['soundEnabled', 'Move sounds', soundOn],
              ].map(row)}
              {/* Which repertoire this board checks moves against. */}
              <div className="board-menu-head">Repertoire to check</div>
              <div className="board-menu-group">
                {REPERTOIRE_SOURCES.map((o) => (
                  <label key={o.id} className={`board-menu-row${repSource === o.id ? ' on' : ''}`} title={o.hint}>
                    <input
                      type="radio"
                      name="analysis-repertoire"
                      checked={repSource === o.id}
                      onChange={() => dispatch({ type: 'setSettings', settings: { analysisRepertoire: o.id } })}
                    />
                    {o.label}
                  </label>
                ))}
                {!repertoireOwner && repSource !== 'none' && (
                  <div className="board-menu-note">Your own games: your repertoire.</div>
                )}
              </div>
            </div>
          );
        })()}
      </span>
      <button
        className={`small${drawMode ? ' primary' : ''}`}
        title={drawMode
          ? 'Drawing: press a square and drag to another for an arrow, or release without moving to highlight it'
          : 'Draw arrows and highlights (also: right-click drag on a mouse)'}
        onClick={() => { setDrawMode((d) => !d); setDrawFrom(null); }}
      >
        <PencilIcon size={15} /> {drawMode ? 'Drawing' : 'Draw'}
      </button>
      <span className="pens">
        {PENS.map((p) => (
          <button
            key={p.value}
            className={`pen${drawColor === p.value ? ' active' : ''}`}
            style={{ background: p.value }}
            title={p.id === (state.settings.defaultPen ?? 'green')
              ? `${p.name} (default)`
              : `${p.name} (hold ${formatShortcutKey(shortcutKey(state.settings, p.shortcutId))} while dragging)`}
            onClick={() => setDrawColor(p.value)}
          />
        ))}
      </span>
      <span style={{ flex: 1 }} />
      {markedCount > 1 && (
        <span className="muted-note">{markedCount} positions marked</span>
      )}
      <button className="small ghost" disabled={!hasMarks} onClick={clearMarks}>
        Clear
      </button>
      {/* The Capture Calculator: here in the bar right under the board, so
          it's in sight beside the board at every size (the step buttons sit
          under a saved game's Notes and Game Review cards). Pressed while
          on, like Draw; its key (V) and the card's Done turn it off too. */}
      {mode === 'engine' && (() => {
        const calcKey = keyName('captureCalc');
        const calcTitle = `Capture Calculator${calcKey ? ` (${calcKey})` : ''}`;
        return (
          <button
            type="button"
            className={`small calc-toggle${calc ? ' primary' : ''}`}
            aria-pressed={Boolean(calc)}
            title={calcTitle}
            aria-label={calcTitle}
            onClick={toggleCalc}
          >
            Capture Calculator
          </button>
        );
      })()}
      {mode === 'engine' && (
        <button
          type="button"
          className={`small${fullOn ? ' primary' : ' ghost'} board-full-btn`}
          title={fullOn ? 'Leave full screen (Esc)' : 'Full screen: the board as big as the window allows'}
          aria-pressed={fullOn}
          onClick={fullOn ? exitFull : enterFull}
        >
          <span aria-hidden="true">⛶</span>
          <span className="btn-label">{fullOn ? ' Exit full screen' : ' Full screen'}</span>
        </button>
      )}
    </div>
    )}
    {/* On a tablet the two-line reminder is what pushes the controls off
        the screen, and there's no right-click there anyway. */}
    {!splitMoment && (
    <div className="muted-note draw-hint" style={{ maxWidth: boardWidth }}>
      {COARSE ? (
        // A finger first (an iPad, a phone): the hold, not the right button.
        // (With holding a piece to draw switched off — Settings → Analysis —
        // a piece that can move picks up instead: an empty square it is.)
        <>Hold {state.settings.holdDrawFromPieces === false ? 'an empty square' : 'a square'}, then drag to draw · tap the board or <strong>Clear</strong> to take them off</>
      ) : tight ? (
        <>Press <strong>Draw</strong>, then drag to mark up the board · tap it or <strong>Clear</strong> to take them off</>
      ) : (
        <>
          {/* With a colour profile on, the profile picks the colour; the
              keys still pick one by hand. */}
          Right-click drag to draw
          {arrowProfile === 'default' && (
            <> in <strong>{penNow.name.toLowerCase()}</strong>
              {penNow.id === defaultPen(state.settings).id ? ' (the default, set in Settings)' : ''}
            </>
          )} · hold {(arrowProfile === 'default' ? otherPens : PENS).map((p) => (
            <React.Fragment key={p.id}><kbd>{formatShortcutKey(shortcutKey(state.settings, p.shortcutId))}</kbd> </React.Fragment>
          ))}while dragging for {(arrowProfile === 'default' ? otherPens : PENS).map((p) => p.name.toLowerCase()).join(' / ')} ·
          click the board or <strong>Clear</strong> to take them off
        </>
      )}
      {/* The arrow colour profile, as in Chess Arcade's tips: tap for the next. */}
      {' '}<ArrowProfileLabel />
    </div>
    )}
    </>
  );
  const notesPanel = () => (
    <>
    {liveGame && (
      <div className="panel game-notes-panel" style={{ maxWidth: boardWidth }}>
        <div className="game-notes-head">
          <strong>Notes</strong>
        </div>
        <textarea
          key={liveGame.id}
          className="game-notes-input"
          rows={3}
          defaultValue={liveGame.meta?.notes ?? ''}
          placeholder="Notes for this game — what to remember, what to revisit…"
          onBlur={(e) => {
            if (e.target.value === (liveGame.meta?.notes ?? '')) return;
            dispatch({
              type: 'setGameNotes',
              playerId: initialLine.playerId,
              gameId: initialLine.gameId,
              notes: e.target.value,
            });
          }}
        />
        <GameFlagPicker
          flags={liveGame.meta?.flags}
          onChange={(flags) => dispatch({
            type: 'setGameFlags', playerId: initialLine.playerId, gameId: initialLine.gameId, flags,
          })}
        />
      </div>
    )}
    {/* The game's Game Review as a whole: the engine's accuracy, the Notes
        card, a Larry Review — and the way back to change it. */}
    {liveGame && !coachMode && (
      <div className="panel game-review-panel" style={{ maxWidth: boardWidth }}>
        <div className="game-review-head">
          <strong>Game Review</strong>
          {review?.accuracy && (review.accuracy.white != null || review.accuracy.black != null) && (
            <span className="muted-note game-review-acc">
              Accuracy
              {review.accuracy.white != null && ` · White ${review.accuracy.white.toFixed(1)}`}
              {review.accuracy.black != null && ` · Black ${review.accuracy.black.toFixed(1)}`}
            </span>
          )}
          <span style={{ flex: 1 }} />
          {reviewEditable && (
            <button
              type="button"
              className="small"
              title={reviewToStudent
                ? 'Save what’s changed here into Game Review and send it to your student now'
                : 'Save what’s changed here into Game Review now'}
              onClick={() => { publishReview(); saveNow(); setReviewSave('saved'); }}
            >
              <CheckIcon size={13} /> {reviewToStudent ? 'Save & send' : 'Save'}
            </button>
          )}
          <button
            type="button"
            className="small"
            title="Open this game in Game Review, at the move on the board"
            onClick={editInGameReview}
          >
            <PencilIcon size={13} /> {review ? 'Edit in Game Review' : 'Open in Game Review'}
          </button>
        </div>
        {reviewSave === 'full' && (
          <p className="annotate-error game-review-empty">This game’s review is full — take out a side line, some arrows or a comment first.</p>
        )}
        {reviewSave === 'saved' && (
          <p className="muted-note game-review-empty"><CheckIcon size={12} /> Saved to Game Review{reviewToStudent ? ' — your student gets it in a few seconds' : ''}</p>
        )}
        {!review && reviewSave !== 'saved' && (
          <p className="muted-note game-review-empty">
            {reviewEditable
              ? 'Nothing in Game Review on this game yet — arrows, comments and badges you add here go into it.'
              : 'Nothing from Game Review on this game yet.'}
          </p>
        )}
        {review?.note && (
          <details className="game-review-part" open>
            <summary>Notes card</summary>
            <div className="game-review-text">{review.note}</div>
          </details>
        )}
        {review?.larry && (
          <details className="game-review-part">
            <summary>Larry Review</summary>
            <div className="game-review-text">{review.larry}</div>
          </details>
        )}
      </div>
    )}
    </>
  );
  // Reset board (App's resetBoard): already fresh — the start, nothing on it,
  // nothing loaded — there's nothing to do.
  const boardIsFresh = !initialLine && !initialLab && baseFen === START_FEN && tree.children.length === 0
    && !Object.keys(moveNotes).length && !Object.keys(annotations).length && !labId && !labTitle && !labNote;
  // Its box: what comes off the board, that nothing saved goes with it, and —
  // only on a blank board, the one thing a reset can lose — moves or drawings
  // that aren't saved anywhere.
  const resetDialog = () => {
    const m = liveGame?.meta ?? initialLine?.meta ?? {};
    const home = seed?.studentCard ? `${seed.studentName}’s card in Coaches Corner` : 'Games';
    let off = null;
    let kept = `Nothing saved is deleted — your games${(state.labEntries ?? []).length > 0 ? ', Lab entries' : ''} and repertoire stay as they are.`;
    if (initialLab) {
      off = <><strong>{initialLab.title || 'This Lab entry'}</strong> comes off this board.</>;
      kept = 'Nothing saved is deleted — it stays in the Lab as you last saved it.';
    } else if (initialLine?.gameId) {
      off = <><strong>{m.white && m.black ? `${m.white} – ${m.black}` : (initialLine.name || 'This game')}</strong> comes off this board.</>;
      kept = editing
        ? `Nothing saved is deleted — what you’ve written on it is saved onto the game first${seed.linked ? ` and sent to ${seed.studentName}` : ''}, and the game stays in ${home}.`
        : `Nothing saved is deleted — the game, its notes and drawings stay in ${home}.`;
    } else if (initialLine) {
      off = <><strong>{initialLine.name || 'This line'}</strong> comes off this board.</>;
      kept = 'Nothing saved is deleted — the line stays in your repertoire.';
    } else if (labId) {
      kept = `Nothing saved is deleted — ${labTitle ? `“${labTitle}”` : 'your Lab entry'} stays in the Lab as you last saved it.`;
    }
    const played = mainLineFrom(tree).length;
    const unsaved = !initialLine && !initialLab && !labId && !boardIsFresh;
    return (
      <div className="modal-overlay" onClick={() => setResetOpen(false)}>
        <div className="modal reset-board" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
          <h3>Start a fresh board?</h3>
          <p>
            {off}{off ? ' ' : ''}The board goes back to the starting position, with no moves, notes or drawings.
          </p>
          <p className="hint">{kept}</p>
          {unsaved && (
            <p className="reset-warn">
              <AlertIcon size={15} />
              <span>
                {played > 0
                  ? `The ${played === 1 ? 'move' : `${played} moves`} on this board ${played === 1 ? 'isn’t' : 'aren’t'} saved anywhere`
                  : 'What’s on this board isn’t saved anywhere'}
                {' '}— <strong>Save game</strong> or <strong>{labOffered ? 'Save to Lab' : 'Save line to a chapter'}</strong> first to keep {played === 1 ? 'it' : 'them'}.
              </span>
            </p>
          )}
          <div className="modal-actions">
            <button onClick={() => setResetOpen(false)}>Cancel</button>
            <button className="primary" onClick={() => { setResetOpen(false); onReset?.(); }}>
              <ResetIcon size={15} /> Reset board
            </button>
          </div>
        </div>
      </div>
    );
  };
  const controlsPanel = () => {
    // While the Capture Calculator is on these step through its moves.
    const now = calc ? calcAt : ply;
    const end = calc ? (calcData?.moves.length ?? 0) : moves.length;
    return (
      <div className="viewer-controls analysis-steps">
        <button title="Start" onClick={() => stepTo(0)}><SkipStartIcon size={16} /></button>
        <button onClick={() => stepTo(Math.max(0, now - 1))}>◀</button>
        <button onClick={() => stepTo(calc ? now + 1 : Math.min(end, now + 1))}>▶</button>
        <button title="End" onClick={() => stepTo(end)}><SkipEndIcon size={16} /></button>
        <button onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}>⇅ Flip</button>
        <button disabled={boardIsFresh} onClick={() => setResetOpen(true)}>Reset</button>
      </div>
    );
  };
  const positionPanel = () => (
    <div className="fen-row">
      <input
        type="text"
        placeholder={fen}
        value={fenInput}
        onChange={(e) => setFenInput(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') loadFen(); }}
      />
      <button onClick={loadFen} disabled={!fenInput.trim()}>Set FEN</button>
    </div>
  );
  const labPanel = () => (
    <>
    {/* The Lab notebook. Always here, whatever the board is showing —
        working on a repertoire line is exactly when a thought is worth
        writing down, so this isn't limited to a blank board. */}
    <div className="panel lab-panel" style={{ maxWidth: boardWidth }}>
      <div className="lab-head">
        <FlaskIcon size={16} />
        <strong>Lab notes</strong>
        {labId && <span className="lab-saved-pill">saved</span>}
        <span style={{ flex: 1 }} />
        {labId && (
          <button
            className="small ghost"
            title="Start a fresh note — this keeps the saved one as it is"
            onClick={() => { setLabId(null); setLabTitle(''); setLabNote(''); }}
          >
            New
          </button>
        )}
      </div>
      <input
        type="text"
        className="lab-title"
        placeholder="Title — e.g. “Nf3 sideline, needs a plan for …”"
        value={labTitle}
        onChange={(e) => setLabTitle(e.target.value)}
      />
      <textarea
        className="game-notes-input"
        rows={4}
        placeholder="Your ideas about this position — plans, what to check, what went wrong…"
        value={labNote}
        onChange={(e) => setLabNote(e.target.value)}
      />
      <div className="lab-actions">
        <button className="small primary" onClick={saveToLab} disabled={!canSaveLab}>
          <FlaskIcon size={14} /> {labId ? 'Update in Lab' : 'Save to Lab'}
        </button>
        <button
          className="small"
          title="Add the moves on the board to a chapter as a new variation"
          onClick={() => setSaveLineOpen(true)}
          disabled={moves.length === 0}
        >
          <BookIcon size={14} /> Save line to a chapter…
        </button>
        <span style={{ flex: 1 }} />
        <span className="muted-note">
          {moves.length} move{moves.length === 1 ? '' : 's'}
          {markedCount > 0 && ` · ${markedCount} marked position${markedCount === 1 ? '' : 's'}`}
        </span>
      </div>
      <p className="hint">
        Saving keeps the notes, every move on the board including variations, and the arrows
        and highlights you've drawn on each position. Find them again under Collections → Lab.
      </p>
    </div>
    </>
  );
  // With the card away, the one button on it that was never the Lab's: the
  // board's line into a chapter of the repertoire. Under the board where it
  // was, once there's a line to save. (Tried beside Save game: it cost the
  // page's head a row on an iPad and a laptop, and the board 40px with it.)
  const saveLinePanel = () => (moves.length > 0 ? (
    <div className="save-line-row" style={{ maxWidth: boardWidth }}>
      <button
        className="small"
        title="Add the moves on the board to a chapter of your repertoire, as a new variation"
        onClick={() => setSaveLineOpen(true)}
      >
        <BookIcon size={14} /> Save line to a chapter…
      </button>
    </div>
  ) : null);
  // `toRead`: full screen, where it's shown to a class or over a call — what
  // the move is about, without the tools for changing it.
  const moveNotePanel = ({ toRead = false } = {}) => (
    <>
    {/* Whatever's been badged or written on the move that's on the board
        — a coach's from Coaches Corner, or your own — pinned to the top
        of this column so it's visible whichever of Engine/Explorer/
        Annotate is open below, not just tucked under one tab. Nothing
        renders here at all when there's nothing to say. With the Capture
        Calculator away from its start, the board isn't on that move: no
        note, like the Game Review card below. */}
    {currentNote && !(calc && calcAt > 0) && (
      <div className="side-note">
        <MoveNote key={currentNote.index} {...currentNote} startFen={baseFen} onMoveClick={highlightNoteSquare} />
      </div>
    )}
    {/* What Game Review says on this move: its comment, its badge, CLAMP
        letters and tactics (lib/reviewOnBoard). Changed in Game Review. */}
    {reviewHere && !(calc && calcAt > 0)
      // To be read, a move nothing is said about has no card (it's only
      // there, empty, as somewhere to write).
      && !(toRead && !reviewHere.note && !reviewHere.badge && !reviewHere.clamp.length && !reviewHere.tactics.length) && (
      <div className="side-note review-move-note">
        <div className="review-move-head">
          <span>Game Review</span>
          {reviewHere.badge && BADGE_BY_ID[reviewHere.badge] && (
            <span className="review-move-badge">
              <MoveBadge id={reviewHere.badge} size={15} />
              {BADGE_BY_ID[reviewHere.badge].label}
              {reviewHere.engine && <span className="muted-note"> · engine</span>}
            </span>
          )}
        </div>
        {reviewHere.editable && !toRead ? (
          <ReviewComment key={`${liveGame?.id}:${head}`} text={reviewHere.note} onSave={setReviewComment} />
        ) : reviewHere.note && <p className="review-move-text">{reviewHere.note}</p>}
        {reviewHere.editable && !toRead && head !== 'root' && (
          <div className="review-badges" role="group" aria-label="Your badge on this move">
            {BADGES.filter((b) => reviewBadge(b.id)).map((b) => (
              <button
                key={b.id}
                type="button"
                className={`review-badge-btn${reviewHere.own === b.id ? ' on' : ''}`}
                title={reviewHere.own === b.id ? `${b.label} — tap to take it off` : b.label}
                aria-pressed={reviewHere.own === b.id}
                onClick={() => setReviewBadge(reviewHere.own === b.id ? null : b.id)}
              >
                <MoveBadge id={b.id} size={16} />
              </button>
            ))}
          </div>
        )}
        {reviewHere.clamp.map((c) => (
          <div key={`${c.letter}${c.theirs}`} className="review-move-row">
            <span
              className={`mt-chip${c.theirs ? ' hollow' : ''}`}
              style={c.theirs ? { color: c.color, borderColor: c.color } : { background: c.color }}
              aria-hidden="true"
            >
              {c.letter}
            </span>
            <span>
              <strong>{c.name}</strong>
              {c.theirs && ` — their slip${c.out === 'p' ? ', you punished it' : c.out === 'm' ? ', you missed it' : ''}`}
              {c.note && `: ${c.note}`}
              {c.squares.length > 0 && <span className="muted-note"> ({c.squares.join(', ')})</span>}
            </span>
          </div>
        ))}
        {reviewHere.tactics.map((t) => (
          <div key={t.plies.join('-')} className="review-move-row">
            <span className="mt-chip" style={{ background: TACTIC_COLOR }} aria-hidden="true">T</span>
            <span>
              <strong>{t.names.join(', ')}</strong>
              {' — '}
              {t.words}
              {t.note && ` ${t.note}`}
            </span>
          </div>
        ))}
      </div>
    )}
    {/* Larry-Duet's analysis of this move — the coach's alone (it never
        reaches a student): its comment, badge, CLAMP letters, tactics, the
        lines it suggests from here, and its whole written review. */}
    {duet && !(calc && calcAt > 0) && (() => {
      const r = refOf(tree, head, liveGame?.startFen ?? null);
      const ply = r && 'ply' in r ? r.ply : null;
      const note = duet.notes[head] ?? '';
      const clamp = duet.clamp[head] ?? [];
      const tactics = duet.tactics[head] ?? [];
      const badge = duet.ownBadges[head] ?? null;
      const lines = ply != null ? linesFrom(duetP, ply).map((L) => ({ ...L, san: lineSan(liveGame, L.ply, L.uci) })).filter((L) => L.san) : [];
      return (
        <div className="side-note review-move-note duet-move-note">
          <div className="review-move-head">
            <span>Larry-Duet <span className="muted-note">· only you see this</span></span>
            {badge && BADGE_BY_ID[badge] && (
              <span className="review-move-badge"><MoveBadge id={badge} size={15} />{BADGE_BY_ID[badge].label}</span>
            )}
          </div>
          {note && <p className="review-move-text">{note}</p>}
          {clamp.map((c) => (
            <div key={`${c.letter}${c.theirs}`} className="review-move-row">
              <span className={`mt-chip${c.theirs ? ' hollow' : ''}`} style={c.theirs ? { color: c.color, borderColor: c.color } : { background: c.color }} aria-hidden="true">{c.letter}</span>
              <span>
                <strong>{c.name}</strong>
                {c.theirs && ` — their slip${c.out === 'p' ? ', punished' : c.out === 'm' ? ', missed' : ''}`}
                {c.note && `: ${c.note}`}
                {c.squares.length > 0 && <span className="muted-note"> ({c.squares.join(', ')})</span>}
              </span>
            </div>
          ))}
          {tactics.map((t) => (
            <div key={t.plies.join('-')} className="review-move-row">
              <span className="mt-chip" style={{ background: TACTIC_COLOR }} aria-hidden="true">T</span>
              <span><strong>{t.names.join(', ')}</strong>{' — '}{t.words}{t.note && ` ${t.note}`}</span>
            </div>
          ))}
          {lines.map((L) => (
            <div key={L.uci.join(' ')} className="review-move-row duet-line">
              <span className="mt-chip duet-line-chip" aria-hidden="true">↳</span>
              <span><strong>{L.san}</strong>{L.note && ` — ${L.note}`}</span>
            </div>
          ))}
          {!note && !clamp.length && !tactics.length && !badge && !lines.length && (
            <p className="muted-note">Nothing on this move.</p>
          )}
          <button type="button" className="small ghost duet-full-btn" aria-expanded={duetFull} onClick={() => setDuetFull((v) => !v)}>
            {duetFull ? 'Hide Larry-Duet’s review' : 'Read Larry-Duet’s full review'}
          </button>
          {duetFull && <div className="duet-full">{duetParagraphs(duetP.rv)}</div>}
        </div>
      );
    })()}
    </>
  );
  const gamePanel = () => (
    <>
    {(initialLine?.meta || initialLine?.subtitle) && moves.length > 0 && (
      <AnalysedGame line={initialLine} hideSubtitle={fromStart && gameMatch.matched} />
    )}
    </>
  );
  const repertoirePanel = () => (
    <>
    {fromStart && moves.length > 0 && (
      <div className={`panel book-panel-summary${gameMatch.matched ? '' : ' unmatched'}`}>
        <h3><BookIcon size={16} /> {bookTitle}</h3>
        {!bookReady ? (
          // The index is still on its way (see `bookReady`): not "doesn't
          // match", which it can't know yet.
          <div style={{ color: 'var(--muted)', fontSize: 14 }} role="status">Looking this game up in the repertoire…</div>
        ) : gameMatch.matched ? (
          <>
            <div className="book-match">
              <strong>{gameMatch.opening.name}</strong> —{' '}
              {/* The line, to learn or practice: a student's own copy when
                  they have it (lib/curate lineFor), yours otherwise. */}
              <button
                type="button"
                className="link book-line-link"
                title={`Learn “${gameMatch.variation.name}”`}
                onClick={() => openMatchedLine('learn')}
              >
                {gameMatch.variation.name}
              </button>
              <span className="depth-tag"> ({gameMatch.chapter.name})</span>
              <span className="book-line-acts">
                <button type="button" className="link" onClick={() => openMatchedLine('learn')}>Learn</button>
                <button type="button" className="link" onClick={() => openMatchedLine('practice')}>Practice</button>
              </span>
            </div>
            <div className="sub" style={{ color: 'var(--muted)', fontSize: 13.5, marginTop: 4 }}>
              {gameMatch.exhausted
                ? `The whole game follows this line (${gameMatch.depth} moves).`
                : `Followed for ${gameMatch.depth} move${gameMatch.depth === 1 ? '' : 's'}.`}
            </div>
            {gameMatch.deviation && (
              <div
                className="deviation-note"
                onClick={() => setPly(gameMatch.deviation.atPly)}
                title="Jump to the position before this move"
              >
                <AlertIcon size={13} className="warn-tick" /> Left book at{' '}
                <strong>{moveLabel(gameMatch.deviation.atPly, baseFen)}{gameMatch.deviation.played}</strong>
                {' '}— repertoire plays{' '}
                <strong>{gameMatch.deviation.expected.join(' or ')}</strong>
              </div>
            )}
          </>
        ) : (
          <div style={{ color: 'var(--muted)', fontSize: 14 }}>
            {repSource === 'none'
              ? 'No repertoire is checked — pure engine analysis below. Choose one under ⚙.'
              : 'This game doesn\'t match any uploaded opening — pure engine analysis below.'}
          </div>
        )}
      </div>
    )}
    </>
  );
  // Engine, Explorer, Similar openings and Annotate: what's under each tab.
  const sideTabStrip = () => (
    <div className="side-tabs">
      <button
        className={sidePane === 'engine' ? 'active' : ''}
        onClick={() => setSidePane('engine')}
      >
        Engine
      </button>
      <button
        className={sidePane === 'explorer' ? 'active' : ''}
        onClick={() => setSidePane('explorer')}
      >
        Explorer
      </button>
      <button
        className={sidePane === 'similar' ? 'active' : ''}
        onClick={() => setSidePane('similar')}
      >
        {coachMode ? 'Similar' : 'Similar openings'}
      </button>
      {coachMode && (
        <button
          className={sidePane === 'annotate' ? 'active' : ''}
          onClick={() => setSidePane('annotate')}
        >
          <FlaskIcon size={13} /> Annotate
          {(moveBadges[head] || moveNotes[head]) && <span className="tab-dot" />}
        </button>
      )}
    </div>
  );
  const enginePanel = () => (
    <div>
      <h3>
        {bookHere.length > 0 ? <><BookIcon size={13} /> Book move</> : 'Stockfish 16'}
        {engineStatus === 'running' && engineLines[1] && (
          <span className="depth-tag">depth {engineLines[1].depth}</span>
        )}
        <span className="spacer" />
        <button className="small" title={`Start or stop the engine (${keyName('toggleEngine')})`} onClick={() => setEngineOn((v) => !v)}>
          {engineOn ? 'Stop' : <><PlayIcon size={14} /> Analyze</>}
        </button>
      </h3>
      {bookHere.map((b) => (
        <div key={b.san} className="engine-line book-line" onClick={() => playSan(b.san)}>
          <span className="eval book-eval">book</span>
          <span className="pv">
            <strong>{b.san}</strong>
            <span style={{ color: 'var(--muted)' }}> — {b.opening.name}: {b.variation.name}</span>
          </span>
        </div>
      ))}
      {bookHere.length > 0 && !compact && (
        <div className="muted-note" style={{ margin: '2px 0 10px' }}>
          From your uploaded openings. Engine lines below.
        </div>
      )}
      {!engineOn && (
        <div style={{ color: 'var(--muted)', fontSize: 14 }}>
          Engine is off — press Analyze for the lines, the arrows on the board and the
          evaluation bar.
        </div>
      )}
      {engineOn && hideSuggestions && (
        <div className="muted-note suggestions-hidden" style={{ margin: '2px 0 10px' }}>
          Suggested moves hidden · press <kbd>{keyName('hideSuggestions')}</kbd> to show{' '}
          <button
            className="linkish"
            onClick={() => dispatch({ type: 'setSettings', settings: { hideSuggestions: false } })}
          >
            Show
          </button>
        </div>
      )}
      {engineOn && !hideSuggestions && !showEngineArrows && (
        <div className="muted-note" style={{ margin: '2px 0 10px' }}>
          Arrows are off.{' '}
          <button
            className="linkish"
            onClick={() => dispatch({ type: 'setSettings', settings: { engineArrows: true } })}
          >
            Show them on the board
          </button>
        </div>
      )}
      {engineOn && engineStatus === 'starting' && (
        <div style={{ color: 'var(--muted)', fontSize: 14 }}>Starting engine…</div>
      )}
      {engineOn && !hideSuggestions && !showEngineLines && (
        <div style={{ color: 'var(--muted)', fontSize: 14 }}>
          Lines are hidden — the bar beside the board still follows the evaluation.
        </div>
      )}
      {engineOn && showEngineLines && !hideSuggestions && [1, 2, 3].map((n) => {
        const line = engineLines[n];
        if (!line) return null;
        const good = line.score.type === 'mate' ? line.score.value > 0 : line.score.value >= 0;
        return (
          <div key={n} className="engine-line" onClick={() => line.sans[0] && playSan(line.sans[0])}>
            {showEngineArrows && (
              <span
                className="pv-dot"
                style={{ background: ARROW_COLORS[n - 1] }}
                title={`Drawn on the board in this colour${n === 1 ? ' — the engine’s first choice' : ''}`}
              />
            )}
            <span className={`eval ${good ? 'white-good' : 'black-good'}`}>{formatScore(line.score)}</span>
            <span className="pv">{line.sans.join(' ')}</span>
          </div>
        );
      })}
    </div>

  );
  const explorerPanel = () => (
    <div>
      <h3>
        Opening explorer
        <span className="spacer" />
        <select value={db} onChange={(e) => setDb(e.target.value)}>
          <option value="lichess">Lichess players</option>
          <option value="masters">Masters</option>
        </select>
      </h3>
      {explorerError && <div style={{ color: 'var(--muted)', fontSize: 14 }}><AlertIcon size={13} /> {explorerError}</div>}
      {!explorer && !explorerError && <div style={{ color: 'var(--muted)', fontSize: 14 }}>Loading…</div>}
      {explorer && explorer.moves.length === 0 && (
        <div style={{ color: 'var(--muted)', fontSize: 14 }}>No games from this position.</div>
      )}
      {explorer && explorer.moves.length > 0 && (
        <table className="explorer-table">
          <thead>
            <tr><th>Move</th><th>Games</th><th>%</th><th>White / Draw / Black</th></tr>
          </thead>
          <tbody>
            {explorer.moves.map((m) => {
              const total = explorerTotals(m);
              return (
                <tr key={m.uci} onClick={() => playSan(m.san)}>
                  <td>{m.san}</td>
                  <td>{total.toLocaleString()}</td>
                  <td>{pct(total, totals)}</td>
                  <td>
                    <div className="wdl-bar">
                      <span className="w" style={{ width: pct(m.white, total) }}>{pct(m.white, total)}</span>
                      <span className="d" style={{ width: pct(m.draws, total) }} />
                      <span className="b" style={{ width: pct(m.black, total) }}>{pct(m.black, total)}</span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
  // Similar openings: up to three lines from the repertoire that this
  // position resembles (lib/similarOpenings), closest first — each with what's
  // different, the line's next move, and Stockfish's word on that move here.
  const SIMILAR_TIER = {
    same: 'Same position', move: 'One move away', pawns: 'Same pawns', pawn: 'One pawn to push',
  };
  const GRADE_SAYS = {
    best: 'the best move', excellent: 'excellent', good: 'good', inaccuracy: 'an inaccuracy', mistake: 'a mistake', blunder: 'a blunder',
  };
  const similarCheck = (san) => {
    if (!san) return null;
    const done = similarChecks.key === checkKey;
    const got = done ? similarChecks.moves[san] : null;
    if (!done) return <div className="similar-check checking">Checking {san} with Stockfish…</div>;
    if (!got) {
      return similarChecks.failed
        ? <div className="similar-check">Stockfish couldn’t check {san} just now.</div>
        : null;
    }
    const badge = BADGE_BY_ID[got.grade];
    return (
      <div className="similar-check" style={{ '--grade': badge?.color }}>
        <MoveBadge id={got.grade} size={14} />
        <span>
          Stockfish here: <strong>{san}</strong> is {GRADE_SAYS[got.grade]}
          {got.loss > 10 && <> ({(got.loss / 100).toFixed(2)} short of its best)</>}
        </span>
      </div>
    );
  };
  const similarPanel = () => {
    const whose = !theirBook ? 'your repertoire'
      : repSource === 'student' ? `${repertoireOwner.name}'s repertoire` : `${repertoireOwner.name}'s repertoire or yours`;
    let empty = null;
    if (repSource === 'none') {
      empty = 'No repertoire is checked on this board — choose one under ⚙ (Repertoire to check).';
    } else if (!bookReady) {
      empty = 'Reading the repertoire…';
    } else if (positionIndex.size === 0) {
      empty = `Nothing to compare with yet — ${theirBook && repSource === 'student' ? `${repertoireOwner.name} has` : 'there are'} no repertoire lines.`;
    } else if (similarTooSoon) {
      empty = `Play some moves: the lines in ${whose} that the position resembles show here.`;
    } else if (!similar.length) {
      empty = fromStart && ply < MIN_PLY
        ? 'A few moves in, every opening looks alike — play on and the closest lines show here.'
        : `Nothing in ${whose} is close to this position.`;
    }
    return (
      <div className="similar-panel">
        <h3>
          <BookIcon size={13} /> Similar openings
          <span className="spacer" />
          {theirBook && <span className="depth-tag">{repSource === 'student' ? repertoireOwner.name : `${repertoireOwner.name} + yours`}</span>}
        </h3>
        {empty && <div style={{ color: 'var(--muted)', fontSize: 14 }}>{empty}</div>}
        {similar.map((sg) => {
          const checked = sg.via?.san ?? sg.next.find((m) => m.legal)?.san;
          const comparing = similarCompare === sg.key;
          const side = sg.opening.color === 'white' || sg.opening.color === 'black' ? sg.opening.color : null;
          return (
            <div key={sg.key} className={`similar-item tier-${sg.tier}`}>
              <div className="similar-head">
                <span className="similar-tier">{SIMILAR_TIER[sg.tier]}</span>
                <span className="similar-after">{sg.after}</span>
              </div>
              <div className="similar-name">
                <strong>{sg.opening.name}</strong> — {sg.variation.name}
                <span className="depth-tag">
                  {' '}({sg.chapter.name}{side ? `, as ${side[0].toUpperCase()}${side.slice(1)}` : ''})
                </span>
                {sg.lines > 1 && (
                  <span className="similar-also"> · in {sg.lines} lines</span>
                )}
              </div>
              {sg.via && (
                <div className="similar-via">
                  <button className="similar-move" onClick={() => playSan(sg.via.san)} title="Play it on the board">
                    {sg.via.label}
                  </button>
                  {' '}reaches it
                  {sg.then.length > 0 && <>, and the line goes on {sg.then.map((m) => m.san).join(' or ')}</>}
                  .
                </div>
              )}
              {sg.diffs.length > 0 && (
                <ul className="similar-diffs">
                  {sg.diffs.map((d) => <li key={describeDiff(d)}>{describeDiff(d)}</li>)}
                </ul>
              )}
              {!sg.via && sg.next.length > 0 && (
                <div className="similar-next">
                  The line goes on{' '}
                  {sg.next.map((m, i) => (
                    <React.Fragment key={m.san}>
                      {i > 0 && ' or '}
                      {m.legal ? (
                        <button className="similar-move" onClick={() => playSan(m.san)} title="Play it on the board">{m.san}</button>
                      ) : (
                        <span className="similar-move off" title="Can’t be played in this position">{m.san}</span>
                      )}
                    </React.Fragment>
                  ))}
                </div>
              )}
              {!sg.via && sg.next.length === 0 && (
                <div className="similar-next">The line ends here.</div>
              )}
              {checked && similarCheck(checked)}
              <div className="similar-actions">
                <button className="linkish" onClick={() => setSimilarCompare(comparing ? null : sg.key)}>
                  {comparing ? 'Hide boards' : 'Compare boards'}
                </button>
                <button className="linkish" onClick={() => openSimilarLine(sg)}>Open this line</button>
              </div>
              {comparing && (
                <div className="similar-compare">
                  {[[fen, 'This board'], [sg.fen, `The line, ${sg.after}`]].map(([f, label]) => (
                    <figure key={label}>
                      <MiniBoard fen={f} size={132} orientation={orientation} marks={differingSquares(fen, sg.fen)} />
                      <figcaption>{label}</figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };
  const annotatePanel = () => {
    // The note box follows the board: the move on it, or — on a saved
    // game — the whole game's summary at the start.
    const draftText = noteDraft.id === head ? noteDraft.text : (moveNotes[head] ?? '');
    const dirty = draftText.trim() !== (moveNotes[head] ?? '');
    const theirNote = reviewMode ? seed.theirNotes[head] : null;
    const who = seed?.studentName ?? 'the student';
    return (
    <div className="annotate-pane">
      {reviewMode && (
        <p className="annotate-mode">
          <CommentIcon size={13} /> Your review of {who}’s game. It stays yours to edit;
          {' '}{who} reads it in their app when you save.
        </p>
      )}
      {head === 'root' && !editing ? (
        <p className="hint">
          Play or load a line, then click any move — here or in the move list below — to
          badge it and write what a student should take from it.
        </p>
      ) : (
        <>
          <h3>
            {head === 'root'
              ? (reviewMode ? `Summary for ${who}` : 'Summary of the game')
              : <>Move {moveLabel(ply - 1, baseFen)}{moves[ply - 1]}</>}
            {moveBadges[head] && <MoveBadge id={moveBadges[head]} size={17} />}
          </h3>
          {head !== 'root' && (
          <div className="badge-row">
            {BADGES.map((b) => {
              const on = moveBadges[head] === b.id;
              return (
                <button
                  key={b.id}
                  className={`badge-pick${on ? ' on' : ''}`}
                  title={b.label}
                  style={on ? { background: b.color, borderColor: b.color } : undefined}
                  onClick={() => {
                    setMoveBadges((m) => {
                      const next = { ...m };
                      if (on) delete next[head];
                      else next[head] = b.id;
                      return next;
                    });
                    syncGameMove('badge', on ? null : b.id);
                  }}
                >
                  <span className="bp-glyph" style={{ color: on ? '#fff' : b.color }}>{b.symbol}</span>
                  <span className="bp-label">{b.label}</span>
                </button>
              );
            })}
          </div>
          )}
          {theirNote && (
            <div className="their-note">
              <span className="their-note-who">{who}’s note</span> {parseMarks(theirNote).text || theirNote}
            </div>
          )}
          <label className="annotate-note-label">
            <CommentIcon size={13} />
            {' '}{head === 'root' ? 'What should they take from this game?' : 'What should a student take from this move?'}
          </label>
          <textarea
            rows={5}
            className="annotate-textarea"
            maxLength={MAX_NOTE}
            placeholder={head === 'root'
              ? 'e.g. Good opening, then the plan went wrong after 14…c5 — the key moments are marked below.'
              : 'e.g. This is the critical try — White has to know ...Bxf3 leads to a forced draw.'}
            value={draftText}
            onChange={(e) => setNoteDraft({ id: head, text: e.target.value })}
            // Leaving the box keeps it at once, not after the pause.
            onBlur={() => commitNote(head, draftText)}
          />
          {/* Kept as it's typed — no separate button to forget: a
              pause, moving to another move, Save or leaving the board
              all keep it on this move. */}
          <div className="annotate-note-status muted-note" aria-live="polite">
            {dirty ? 'Saving…' : (moveNotes[head] && editing
              ? (reviewMode ? '✓ In your review' : '✓ Saved on this game')
              : '')}
          </div>
        </>
      )}
      {!isOpen(ws.layout, 'moments') && (
        <MomentsPanel
          moments={moments}
          setMoments={setMoments}
          tree={tree}
          headPath={headPath}
          baseFen={baseFen}
          annotations={annotations}
          setAnnotations={setAnnotations}
          onGo={goToPath}
          onOpen={setSplitId}
          openNow={splitId}
          onPresent={setPresentAt}
        />
      )}
      <div className="annotate-foot">
        {attached && (
          <button
            className="small primary"
            onClick={() => { if (saveAnalysis({ publish: true })) setSaveState('saved'); }}
          >
            <CheckIcon size={14} />
            {' '}{saveState === 'saved' ? 'Saved ✓' : (seed.linked ? (reviewMode ? 'Save & send review' : 'Save & send') : 'Save')}
          </button>
        )}
        {editing && inProgress && (
          <button
            className="small"
            title="Take this game off Coaches Corner's Reviews in progress — everything you've written stays on it"
            onClick={markReviewDone}
          >
            <CheckIcon size={14} /> Mark review done
          </button>
        )}
        {attached && (
          <button
            className="small"
            title="The game as it will be read — notes in the text, badges and arrows on the board, the engine alongside"
            onClick={() => openReview({
              gameId: seed.gameId,
              preview: true,
              doc: buildDoc(),
              game: liveGameRef.current,
              by: 'You',
              theirNotes: seed.reviewMode ? seed.theirNotes : {},
            })}
          >
            <BookIcon size={14} /> {seed.studentCard ? `Preview as ${who}` : 'Read it'}
          </button>
        )}
        <button className={`small${attached ? '' : ' primary'}`} onClick={saveToLab}>
          <FlaskIcon size={14} /> {labId ? 'Update in Lab' : 'Save session to Lab'}
        </button>
        <button
          className="small"
          disabled={moves.length === 0}
          onClick={() => setSaveLineOpen(true)}
        >
          <BookIcon size={14} /> Save as a variation…
        </button>
        <button
          type="button"
          className="small ghost help-btn"
          title="How saving and these buttons work"
          aria-label="How saving and these buttons work"
          onClick={() => setAnnotateHelpOpen(true)}
        >
          <HelpIcon size={17} />
        </button>
      </div>
      {saveState && saveState !== 'saved' && <p className="annotate-error">{saveState}</p>}
      {reviewNote && !inProgress && <p className="hint review-done-note">{reviewNote}</p>}
      {annotateHelpOpen && (
        <div className="modal-overlay" onClick={() => setAnnotateHelpOpen(false)}>
          <div className="modal annotate-help" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <h3>How saving works here</h3>
            <p>
              {editing
                ? (seed.linked
                  ? `Notes, badges, arrows, highlighted squares and variations are kept as you go, and ${who} gets them when you save — or when you leave this board.`
                  : 'Notes, badges, arrows, highlighted squares and variations are saved on this game as you go. Send the game to Studio again to carry on where you left off.')
                : 'A badge and note here belong to that exact move on this board’s line.'}
            </p>
            <p>
              <strong>Save to the Lab</strong> keeps a separate copy in Collections → Lab, with every
              badge and note across the whole tree. It isn’t connected to the game: what you add to
              the copy later stays in the Lab.
            </p>
            <p>
              <strong>Save as a variation</strong> carries the current line’s notes and badges into a
              chapter, editable there the same way.
            </p>
            <p>
              <strong>Alternatives:</strong> standing on a move in the game, press Shift+1, Shift+2 or
              Shift+3 (rebindable in Settings → Keyboard) to jump into the top, second or third
              alternative tried at that point — marking it green, blue or yellow. → walks the rest
              of that line, 9 jumps back to the game from however deep you are, and the same keys
              again clear the colour and step back out. (1, 2 and 3 alone switch the engine’s
              arrows, as on Chess Arcade.)
            </p>
            <div className="modal-actions">
              <button className="primary" onClick={() => setAnnotateHelpOpen(false)}>Got it</button>
            </div>
          </div>
        </div>
      )}
    </div>
    );
  };
  // Outside Studio, a game's Before & Afters are there to look at and to
  // show — side by side, or presented — not to change.
  const momentsReadPanel = () => (
    <div className="panel moments-read-panel">
      <MomentsPanel
        moments={moments}
        setMoments={setMoments}
        tree={tree}
        headPath={headPath}
        baseFen={baseFen}
        annotations={annotations}
        setAnnotations={setAnnotations}
        onGo={goToPath}
        onOpen={setSplitId}
        openNow={splitId}
        onPresent={setPresentAt}
        editable={false}
      />
    </div>
  );
  // In full screen the card is always there, if only as its head: that's
  // where Hide is, and it has to be reachable before the first move is made.
  const movesPanel = () => {
    const anyList = moves.length > 0 || baseFen !== START_FEN;
    const listShown = anyList && !movesHidden;
    return (
    <>
    {(anyList || fullOn) && (
      <div className={`panel analysis-movelist-panel${listShown ? '' : ' head-only'}`}>
        <div className="movelist-head">
          <span>Moves</span>
          <span className="muted-note">
            {/* Hidden, the move you're on isn't spelled out either: only how
                far along (short, so Show stays on the head's one row in the
                narrowest column beside the board). */}
            {!movesHidden && (() => {
              if (ply === 0) return 'start';
              // Matches MoveTree's own numFor exactly — virtualPly is
              // the real ply just played, shifted the same way.
              const virtualPly = ply + (baseMeta.startColor === 'b' ? 1 : 0);
              const num = Math.floor((virtualPly - 1) / 2) + baseMeta.startNumber;
              return `${num}${virtualPly % 2 === 1 ? '.' : '…'}${moves[ply - 1]}`;
            })()}
            {!movesHidden && ' · '}{ply} of {moves.length}
          </span>
          <span style={{ flex: 1 }} />
          {listShown && hasVariations(tree) && (
            <button
              className="small ghost"
              title="Delete every variation, keeping the main line"
              onClick={() => {
                const next = keepMainLineOnly(tree);
                if (!confirmMomentLoss(next)) return;
                setTree(next);
                setHead('root');
              }}
            >
              Clear variations
            </button>
          )}
          {fullOn && (
            <button
              type="button"
              className={`small movelist-eye${movesHidden ? ' primary' : ' ghost'}`}
              title={movesHidden
                ? 'Show the moves again'
                : 'Hide the moves: the board and the step buttons carry on, the notation stays out of sight'}
              onClick={() => keepMovesHidden(!movesHidden)}
            >
              {movesHidden ? <EyeIcon size={15} /> : <EyeOffIcon size={15} />}
              {movesHidden ? ' Show' : ' Hide'}
            </button>
          )}
        </div>
        {listShown && (
        <div
          className="movelist-scroll"
          ref={moveListRef}
          style={layoutClass === 'stacked' ? undefined : {
            // In two columns the moves share the height with the engine
            // below them; in three they get the board's full height.
            // Three columns: down to the board's foot, or as far as the
            // cards beside it run, whichever is further.
            maxHeight: dockOn ? Math.max(200, boardWidth + 86 - 130) : layoutClass === 'two-col'
              ? Math.max(150, (boardWidth + 86) * 0.44 - 52)
              : Math.max(200, Math.max(boardWidth + 86, sideH) - 130),
          }}
        >
          <MoveTree
            root={tree}
            headId={head}
            badges={shownBadges}
            moments={marksByMove}
            chips={reviewChips}
            highlights={shownHighlights}
            highlightColors={reviewEditable ? REVIEW_LINE_COLORS : undefined}
            onHighlight={treeDo.onHighlight}
            startNumber={baseMeta.startNumber}
            startColor={baseMeta.startColor}
            onGo={setHead}
            // (The same functions from one redraw to the next: `treeDo`.)
            onPromote={treeDo.onPromote}
            onPromoteOne={treeDo.onPromoteOne}
            onDelete={treeDo.onDelete}
          />
        </div>
        )}
      </div>
    )}
    </>
    );
  };

  // The screen as it has always been laid out: the board's column, the
  // engine's, the moves'.
  // Full screen: the board, its bars and the step buttons; the moves beside
  // or under it; everything else away until it's left.
  const fullLayout = fullOn && (
    <div
      className={`analysis-full${fullWide ? ' wide' : ''}`}
      role="region"
      aria-label="Analysis board, full screen"
      style={{ '--full-side': `${FULL_SIDE}px` }}
    >
      <div
        className="analysis-board analysis-full-main"
        onMouseDown={onMouseDown}
        onMouseUp={onMouseUp}
        onPointerDown={onDrawPointerDown}
        onPointerUp={onDrawPointerUp}
        onPointerCancel={() => setDrawFrom(null)}
        onContextMenu={(e) => e.preventDefault()}
      >
        {boardPanel({ withControls: !fullWide })}
      </div>
      <div className="analysis-full-side">
        {!calcInBoard && calcPanel()}
        {fullWide && controlsPanel()}
        {/* What the move on the board is about — its note, its badge, CLAMP
            letters, the tactic by name — where whoever is watching can read
            it: the arrows alone don't say "discovered check". Not with
            the moves hidden: a note would spell what the list isn't to. */}
        {!movesHidden && moveNotePanel({ toRead: true })}
        {movesPanel()}
      </div>
    </div>
  );

  const classicLayout = (
  <div
    ref={setLayoutEl}
    className={`analysis-layout ${layoutClass}${tight ? ' tight' : ''}${compact ? ' compact' : ''}`}
    // The board's column is the board's width; the moves column runs at
    // least as far down as the board, and as far as the cards beside it.
    style={{
      '--board-h': `${boardWidth + 86}px`,
      '--board-col': `${boardWidth + EVAL_W}px`,
      '--side-h': `${sideH}px`,
    }}
  >
    <div
      className="analysis-board"
      onMouseDown={onMouseDown}
      onMouseUp={onMouseUp}
      onPointerDown={onDrawPointerDown}
      onPointerUp={onDrawPointerUp}
      onPointerCancel={() => setDrawFrom(null)}
      onContextMenu={(e) => e.preventDefault()}
    >
        {boardPanel({ withControls: true })}
        {notesPanel()}
        {positionPanel()}
        {labOffered ? labPanel() : saveLinePanel()}
      </div>

      <div className="analysis-engine" ref={setEngineColEl}>
        {!calcInBoard && calcPanel()}
        {moveNotePanel()}
        {moves.length > 0 && ((initialLine?.meta || initialLine?.subtitle) || fromStart) && (
          <div className="analysis-cards">
            {gamePanel()}
            {repertoirePanel()}
          </div>
        )}
        <div className="panel side-tabs-panel">
          {sideTabStrip()}
          {sidePane === 'engine' && enginePanel()}
          {sidePane === 'explorer' && explorerPanel()}
          {sidePane === 'similar' && similarPanel()}
          {sidePane === 'annotate' && coachMode && annotatePanel()}
        </div>
        {!coachMode && moments.length > 0 && momentsReadPanel()}
      </div>

      <div className="analysis-moves-col">
        {movesPanel()}
      </div>
    </div>
  );

  // ---------- Docked (a Studio workspace) ----------
  const boardDrawHandlers = {
    onMouseDown, onMouseUp, onPointerDown: onDrawPointerDown, onPointerUp: onDrawPointerUp,
    onPointerCancel: () => setDrawFrom(null), onContextMenu: (e) => e.preventDefault(),
  };
  // A panel, standing on its own or as a tab in a group (where its card's own
  // frame is the group's).
  const renderPanel = (id, { tabbed }) => {
    const card = (content) => (tabbed ? content : <div className="panel side-tabs-panel dock-card">{content}</div>);
    switch (id) {
      case 'board': return <div className="analysis-board" {...boardDrawHandlers}>{boardPanel()}</div>;
      case 'notes': return notesPanel();
      case 'controls': return controlsPanel();
      case 'position': return positionPanel();
      case 'lab': return labPanel();
      case 'movenote': return moveNotePanel();
      case 'game': return gamePanel();
      case 'repertoire': return repertoirePanel();
      case 'engine': return card(enginePanel());
      case 'explorer': return card(explorerPanel());
      case 'similar': return card(similarPanel());
      case 'annotate': return card(annotatePanel());
      case 'moments': return card(
        <MomentsPanel
          moments={moments}
          setMoments={setMoments}
          tree={tree}
          headPath={headPath}
          baseFen={baseFen}
          annotations={annotations}
          setAnnotations={setAnnotations}
          onGo={goToPath}
          onOpen={setSplitId}
          openNow={splitId}
          onPresent={setPresentAt}
        />,
      );
      case 'moves': return movesPanel();
      default: return null;
    }
  };
  // Whether a panel has anything to show right now — a game's notes need a
  // saved game, the moves need moves. Customizing, the empty ones show as a
  // placeholder so they can still be arranged.
  const panelAvailable = (id) => {
    switch (id) {
      case 'notes': return Boolean(liveGame);
      case 'game': return Boolean((initialLine?.meta || initialLine?.subtitle) && moves.length > 0);
      case 'repertoire': return Boolean(fromStart && moves.length > 0);
      case 'movenote': return Boolean((currentNote || reviewHere || duet) && !(calc && calcAt > 0));
      case 'moves': return moves.length > 0 || baseFen !== START_FEN;
      case 'moments': return tree.children.length > 0 || moments.length > 0;
      case 'annotate': return Boolean(coachMode);
      default: return true;
    }
  };
  const PLACEHOLDER = {
    notes: 'Shows when a saved game is on the board',
    game: 'Shows when a saved game is on the board',
    repertoire: 'Shows when the game starts from the start',
    movenote: 'Shows the note on the move on the board',
    moves: 'Shows once there are moves',
    moments: 'Shows once there are moves',
  };
  const panelPlaceholder = (id) => (
    <div className="panel dock-placeholder">
      <strong>{PANELS[id].title}</strong>
      <span className="muted-note">{PLACEHOLDER[id] ?? ''}</span>
    </div>
  );
  const tabLabel = (id) => {
    if (id === 'annotate') {
      return (
        <>
          <FlaskIcon size={13} /> Annotate
          {(moveBadges[head] || moveNotes[head]) && <span className="tab-dot" />}
        </>
      );
    }
    return id === 'similar' ? 'Similar' : PANELS[id].title;
  };
  const activateTab = (groupId, id) => {
    setTabState((t) => ({ ...t, [groupId]: id }));
    if (['engine', 'explorer', 'similar', 'annotate'].includes(id)) setSidePane(id);
  };
  const dockLayout = dockOn && (
    <DockLayout
      layout={ws.layout}
      columns={dockCols}
      widths={dock.widths}
      fillerId={dock.fillerId}
      boardColWidth={boardWidth + EVAL_W}
      gap={dockGap}
      stacked={dockStacked}
      customizing={customizing}
      className={`analysis-layout${tight ? ' tight' : ''}${compact ? ' compact' : ''}`}
      layoutRef={setLayoutEl}
      style={{ '--board-h': `${boardWidth + 86}px`, '--board-col': `${boardWidth + EVAL_W}px` }}
      renderPanel={renderPanel}
      available={panelAvailable}
      placeholder={panelPlaceholder}
      tabLabel={tabLabel}
      activeTab={activeTab}
      onActivate={activateTab}
      onMove={(item, target) => ws.setLayout((l) => moveItem(l, item, target))}
      onClose={(id) => ws.setLayout((l) => closePanel(l, id))}
      onCollapse={(groupId, folded) => ws.setLayout((l) => setCollapsed(l, groupId, folded))}
      onResize={(left, right, dx, shown) => ws.setLayout((l) => resizeBetween(l, left, right, dx, shown))}
    />
  );

  return (
    <div
      className={`page wide analysis-page${tight ? ' tight-page' : ''}${dropping ? ' file-dropping' : ''}`}
      // A .pgn or .zip dropped anywhere on the page opens it. Only files: a
      // piece being dragged on the board isn't one.
      onDragOver={(e) => {
        if (![...(e.dataTransfer?.types ?? [])].includes('Files')) return;
        e.preventDefault();
        if (!dropping) setDropping(true);
      }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDropping(false); }}
      onDrop={(e) => {
        const file = e.dataTransfer?.files?.[0];
        if (!file) return;
        e.preventDefault();
        setDropping(false);
        uploadFile(file);
      }}
    >
      <div className="page-head analysis-head">
        <h1>{coachMode ? 'Studio' : 'Analysis'}</h1>
        {modeTabs}
        <button
          title={isStandardStart(baseFen)
            ? "Save this game to your Games tab, or a student's profile in Coaches"
            : 'Games start from the normal position — save a line from a set-up position to a chapter instead'}
          disabled={moves.length === 0 || !isStandardStart(baseFen)}
          onClick={() => setSaving(true)}
        >
          <DownloadIcon size={15} /> Save game
        </button>
        <button
          title="Have Stockfish grade every move — Brilliant down to Blunder, badged right on the board"
          disabled={moves.length === 0 || reviewBusy}
          onClick={runReview}
        >
          <TargetIcon size={15} />
          {reviewBusy ? `Reviewing… ${reviewProgress?.done ?? 0}/${reviewProgress?.total ?? 0}` : 'Analyze Game'}
        </button>
        <button
          title={boardIsFresh
            ? 'This board is already fresh'
            : 'A fresh board at the start — what’s on it comes off, and nothing saved is deleted'}
          aria-label="Reset board"
          className="reset-board-btn"
          disabled={boardIsFresh}
          onClick={() => setResetOpen(true)}
        >
          <ResetIcon size={15} /><span className="reset-board-label"> Reset board</span>
        </button>
        {coachMode && (
          <WorkspaceBar
            ws={ws}
            customizing={customizing}
            onCustomize={() => setCustomizing((c) => !c)}
            closedPanels={ws.layout.closed}
            onOpenPanel={(id) => ws.setLayout((l) => openPanel(l, id))}
            narrow={viewportWidth < 600}
          />
        )}
        {/* (A part of its own, its thousands of entries made when it's about
            to be used: components/LinePicker.) */}
        <LinePicker openings={state.openings} players={coachMode ? state.players : null} onPick={pickLine} />
        <button
          className={`small${pgnOpen ? ' primary' : ''}`}
          title="Load a PGN — paste it in, or pull a Lichess study straight onto the board"
          onClick={() => setPgnOpen((o) => !o)}
        >
          <UploadIcon size={14} /> Paste PGN
        </button>
        <button
          className="small copy-pgn"
          title="Copy everything on the board as PGN text — moves, side lines, notes — to paste anywhere"
          disabled={!tree.children.length}
          onClick={copyPgn}
        >
          <ClipboardIcon size={14} /> {pgnCopied === 'yes' ? 'Copied' : pgnCopied === 'no' ? 'Couldn’t copy' : 'Copy PGN'}
        </button>
        {pgnOpen && (
          <div className="study-import">
            <input
              type="text"
              className="study-url-input"
              placeholder="…or a Lichess study link"
              value={studyUrl}
              onChange={(e) => { setStudyUrl(e.target.value); setStudyError(null); setStudyGames(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') fetchStudy(); }}
            />
            <button
              className="small"
              disabled={!parseStudyUrl(studyUrl) || studyBusy}
              onClick={fetchStudy}
            >
              {studyBusy ? 'Fetching…' : 'Fetch'}
            </button>
          </div>
        )}
        {pgnOpen && (
          <div className="pgn-paste-row">
            <textarea
              rows={3}
              className="pgn-paste-textarea"
              placeholder="1.e4 e5 2.Nf3 Nc6 … or a full PGN, headers and all"
              value={pgnText}
              onChange={(e) => { setPgnText(e.target.value); setStudyError(null); }}
            />
            <button className="small primary" disabled={!pgnText.trim()} onClick={loadPgnText}>
              Load
            </button>
          </div>
        )}
        {pgnOpen && (
          <div className="pgn-upload-row">
            <button
              className="small"
              disabled={uploadBusy}
              title="A .pgn file, or a .zip of them — a tournament's games, a week of TWIC"
              onClick={() => uploadRef.current?.click()}
            >
              <UploadIcon size={14} /> {uploadBusy ? 'Reading…' : 'Upload a file…'}
            </button>
            <span className="muted-note">.pgn or .zip — or drop one anywhere on this page</span>
            <input
              ref={uploadRef}
              type="file"
              accept=".pgn,.txt,.zip,application/zip,application/x-zip-compressed,application/x-chess-pgn"
              hidden
              onChange={(e) => { uploadFile(e.target.files?.[0]); e.target.value = ''; }}
            />
          </div>
        )}
        {archive && (
          <div className="archive-bar">
            <FolderIcon size={14} />
            <strong className="archive-bar-name">{archive.name}</strong>
            <span className="muted-note">
              {archiveIndex >= 0
                ? `Game ${archiveIndex + 1} of ${archive.games.length.toLocaleString()}`
                : `${archive.games.length.toLocaleString()} games`}
            </span>
            {archive.games.length > 1 && (
              <>
                <button className="small ghost" disabled={archiveIndex <= 0} aria-label="Previous game in the file" title="Previous game" onClick={() => stepArchive(-1)}>◀</button>
                <button className="small ghost" disabled={archiveIndex >= archive.games.length - 1} aria-label="Next game in the file" title="Next game" onClick={() => stepArchive(1)}>▶</button>
                <button className="small" onClick={() => setArchiveOpen(true)}>All games…</button>
              </>
            )}
            <button
              className="small ghost"
              aria-label="Put the file away"
              title="Put the file away (the game on the board stays)"
              onClick={() => { setArchive(null); setArchiveAt(null); setArchiveOpen(false); }}
            >
              ✕
            </button>
          </div>
        )}
        {studyError && <span className="muted-note study-error">{studyError}</span>}
        {studyGames && (
          <div className="study-games">
            <span className="muted-note">
              {studyGames.length} game{studyGames.length === 1 ? '' : 's'} — pick one to load onto the board:
            </span>
            <div className="study-games-list">
              {studyGames.map((g, i) => (
                <button
                  key={i}
                  className="small ghost"
                  onClick={() => {
                    setBaseFen(newGameAt(startFenOf(g)).fen());
                    loadMoves(g.moves, { title: g.name, comments: g.comments, badges: g.badges });
                    setOrientation(guessSide(g, startFenOf(g)) ?? 'white');
                    setStudyGames(null);
                    setStudyUrl('');
                    setPgnText('');
                    setPgnOpen(false);
                  }}
                >
                  {g.name || `Chapter ${i + 1}`}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {reviewResult && (
        <div className="review-summary">
          <TargetIcon size={14} />
          <strong>Analyze Game</strong>
          {reviewResult.accuracy.white != null && (
            <span className="rs-side"><span className="rs-dot white" /> White {reviewResult.accuracy.white.toFixed(1)}%</span>
          )}
          {reviewResult.accuracy.black != null && (
            <span className="rs-side"><span className="rs-dot black" /> Black {reviewResult.accuracy.black.toFixed(1)}%</span>
          )}
          <span className="muted-note">— every move badged below and in the move list</span>
        </div>
      )}

      {fullOn ? fullLayout : dockOn ? dockLayout : classicLayout}

      {archive && archiveOpen && (
        <ArchiveDialog
          archive={archive}
          openId={archiveAt}
          onOpen={openArchiveGame}
          onClose={() => setArchiveOpen(false)}
        />
      )}

      {presentAt !== null && moments.length > 0 && (
        <MomentPresenter
          moments={moments}
          start={presentAt}
          baseFen={baseFen}
          annotations={annotations}
          orientation={orientation}
          onClose={() => setPresentAt(null)}
        />
      )}

      {saveLineOpen && (
        <SaveLineToChapter
          moves={moves}
          setUp={!isStandardStart(baseFen)}
          suggestedName={(labOffered ? labTitle.trim() : '') || (initialLine?.name ?? '')}
          openings={state.openings}
          onClose={() => setSaveLineOpen(false)}
          onSave={({ openingId, chapterId, name }) => {
            const { comments, badges } = lineAnnotationsAsPly(moves.length);
            // A chapter's line keeps its arrows in its comments ([%cal]/[%csl]),
            // so what's drawn on each position here goes into the comment on
            // the move that reached it — the starting position's into the
            // line's opening comment. A line from a position set up on this
            // board keeps that position as its start.
            const fens = fensAlong(baseFen, moves);
            // The analysed line's introduction only goes with it while the
            // board still starts where that line does.
            const sameStartAsLine = initialLine
              && positionKey(baseFen) === positionKey(newGameAt(startFenOf(initialLine)).fen());
            fens.forEach((f, i) => {
              const key = i === 0 ? START : i - 1;
              // The summary as written on this board, or the line's own intro.
              const words = i === 0
                ? (notesWithDraft().root || (sameStartAsLine && initialLine.comments?.[START]) || '')
                : (comments[key] ?? '');
              const next = withMarks(words, marksOfDrawing(annotations[f]));
              if (next) comments[key] = next;
              else delete comments[key];
            });
            const startFen = canonicalStartFen(baseFen);
            dispatch({
              type: 'addVariations',
              openingId,
              chapterId,
              variations: [{ name, moves, comments, badges, ...(startFen ? { startFen } : {}) }],
            });
            setSaveLineOpen(false);
          }}
        />
      )}

      {shortcutsOpen && (
        <div className="modal-overlay" onClick={() => setShortcutsOpen(false)}>
          <div className="modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <h3>Keyboard shortcuts</h3>
            <div className="shortcut-grid">
              <React.Fragment><kbd>← →</kbd><span>Step back and forward</span></React.Fragment>
              <React.Fragment>
                <kbd>↑ ↓</kbd>
                <span>{clickerMode ? 'Step back and forward (presenter clicker is on)' : 'Jump to the start / the end'}</span>
              </React.Fragment>
              <React.Fragment><kbd>PgUp PgDn</kbd><span>Step back and forward</span></React.Fragment>
              <React.Fragment><kbd>Home End</kbd><span>Jump to the start / the end</span></React.Fragment>
              {SHORTCUTS.filter((s) => shortcutKey(state.settings, s.id)).map((s) => (
                <React.Fragment key={s.id}>
                  <kbd>{formatShortcutKey(shortcutKey(state.settings, s.id))}</kbd>
                  <span>{s.label}</span>
                </React.Fragment>
              ))}
              <React.Fragment><kbd>?</kbd><span>This list</span></React.Fragment>
            </div>
            <p className="hint">
              Right-click a move in the list to promote a variation or delete it. Change any key
              above in Settings → Keyboard.
            </p>
            <p className="hint">
              Teaching with a presenter clicker? Turn on Settings → Keyboard → Presenter clicker so
              its ↑/↓ buttons step one move. Clickers that send PageUp/PageDown step one move either way.
            </p>
            <div className="modal-actions">
              <button className="primary" onClick={() => setShortcutsOpen(false)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {saving && (
        <SaveToGames
          moves={moves.slice(0, ply)}
          {...lineAnnotationsAsPly(ply)}
          meta={initialLine?.meta ?? null}
          state={state}
          dispatch={dispatch}
          onClose={() => setSaving(false)}
        />
      )}

      {resetOpen && resetDialog()}
    </div>
  );
}

// What's on the board: the players, result and where it came from, so the
// analysis isn't just an anonymous position.
function AnalysedGame({ line, hideSubtitle = false }) {
  const m = line.meta ?? {};
  const res = m.result && m.result !== '*' ? resultFor({ meta: m }) : null;
  const site = EVENT_TYPES.find((t) => t.value === m.eventType)?.label;
  const bits = [
    formatGameDate(line.date ?? m.date) || null,
    site,
    tidyEvent(m.event, m.eventType),
    m.round ? `round ${m.round}` : null,
    m.timeControl,
    m.color && m.color !== 'none' ? `you had ${m.color}` : null,
  ].filter(Boolean);

  return (
    <div className="panel analysed-game">
      {m.white || m.black ? (
        <div className="game-header">
          <span className="gh-side">
            <span className="gh-disc white" />
            <span className={`gh-player${m.color === 'white' ? ' mine' : ''}`}>
              <strong>{m.white || '—'}</strong>
              {m.whiteElo ? <span className="gh-elo">{m.whiteElo}</span> : null}
            </span>
          </span>
          <span className={`gh-result ${res?.kind ?? ''}`}>{m.result && m.result !== '*' ? m.result : '·'}</span>
          <span className="gh-side">
            <span className="gh-disc black" />
            <span className={`gh-player${m.color === 'black' ? ' mine' : ''}`}>
              <strong>{m.black || '—'}</strong>
              {m.blackElo ? <span className="gh-elo">{m.blackElo}</span> : null}
            </span>
          </span>
        </div>
      ) : (
        <h3 style={{ margin: 0 }}>{line.name}</h3>
      )}
      {bits.length > 0 && <div className="game-meta-row">{bits.join(' · ')}</div>}
      {/* The line it's filed under — left off when the repertoire card below
          already names it, which is most of the height the two cards need. */}
      {line.subtitle && !hideSubtitle && (
        <div className="cat-chip repertoire" style={{ alignSelf: 'flex-start' }}>{line.subtitle}</div>
      )}
      {m.notes && <div className="comment-box">{m.notes}</div>}
    </div>
  );
}

// Pick which section the game belongs to, then hand it to the game editor
// pre-filled with the moves on the board.
function SaveToGames({
  moves, comments, badges, meta, state, dispatch, onClose,
}) {
  // A best-effort guess from the loaded game's White/Black, always changeable
  // below — falls back to the first section when nothing matches.
  const guess = matchPlayerByName(meta?.white, state.players)
    ?? matchPlayerByName(meta?.black, state.players);
  const [playerId, setPlayerId] = useState(guess?.id ?? state.players[0]?.id ?? '');
  const [editing, setEditing] = useState(false);

  if (state.players.length === 0) {
    return (
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal" onClick={(e) => e.stopPropagation()}>
          <h3>Save game</h3>
          <p className="hint">
            Games live in sections — one for you, one per student. Add a section first.
          </p>
          <div className="modal-actions">
            <button onClick={onClose}>Cancel</button>
            <button
              className="primary"
              onClick={() => {
                const name = window.prompt('Section name (e.g. "My games"):', 'My games');
                if (name?.trim()) dispatch({ type: 'addPlayer', name: name.trim() });
              }}
            >
              + Add section
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (editing) {
    return (
      <GameEditor
        initial={{ moves, comments, badges, meta: {} }}
        state={state}
        onClose={onClose}
        onSave={(game) => {
          dispatch({ type: 'addGame', playerId, game });
          onClose();
        }}
      />
    );
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Save game</h3>
        <p className="hint">{moves.length} moves from the board. Whose game is it?</p>
        <select value={playerId} onChange={(e) => setPlayerId(e.target.value)}>
          {state.players.some((p) => (p.kind ?? 'self') === 'self') && (
            <optgroup label="Games">
              {state.players.filter((p) => (p.kind ?? 'self') === 'self').map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </optgroup>
          )}
          {state.players.some((p) => p.kind === 'student') && (
            <optgroup label="Coaches">
              {state.players.filter((p) => p.kind === 'student').map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </optgroup>
          )}
        </select>
        <div className="modal-actions">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!playerId} onClick={() => setEditing(true)}>
            Add the details
          </button>
        </div>
      </div>
    </div>
  );
}

// Put the moves on the board into a chapter as a new variation. Analysis often
// turns up a line worth keeping, and retyping it into the Library by hand is
// the sort of friction that means it never gets kept.
function SaveLineToChapter({
  moves, suggestedName, openings, onClose, onSave, setUp = false,
}) {
  const [openingId, setOpeningId] = useState(openings[0]?.id ?? '');
  const opening = openings.find((o) => o.id === openingId);
  const [chapterId, setChapterId] = useState(opening?.chapters[0]?.id ?? '');
  const [name, setName] = useState(suggestedName);
  useBackGuard(true, onClose);

  // Changing opening invalidates the chapter chosen under the previous one.
  const pickOpening = (id) => {
    setOpeningId(id);
    const next = openings.find((o) => o.id === id);
    setChapterId(next?.chapters[0]?.id ?? '');
  };

  const ready = !!openingId && !!chapterId && moves.length > 0;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
        <h3>Save this line to a chapter</h3>
        {openings.length === 0 ? (
          <p className="hint">
            No openings yet — add one in the Library first, and this line can go straight into it.
          </p>
        ) : (
          <>
            <p className="hint">
              {setUp && 'From the position set up on the board · '}
              {moves.length} move{moves.length === 1 ? '' : 's'}: {moves.slice(0, 12).join(' ')}
              {moves.length > 12 ? '…' : ''}
            </p>
            <label className="field">
              <span>Opening</span>
              <select value={openingId} onChange={(e) => pickOpening(e.target.value)}>
                {openings.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Chapter</span>
              <select
                value={chapterId}
                onChange={(e) => setChapterId(e.target.value)}
                disabled={!opening || opening.chapters.length === 0}
              >
                {(opening?.chapters ?? []).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            {opening && opening.chapters.length === 0 && (
              <p className="hint">
                “{opening.name}” has no chapters yet — add one in the Library first.
              </p>
            )}
            <label className="field">
              <span>Variation name</span>
              <input
                type="text"
                value={name}
                placeholder={moves.slice(0, 6).join(' ')}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          </>
        )}
        <div className="modal-actions">
          <button onClick={onClose}>Cancel</button>
          <button
            className="primary"
            disabled={!ready}
            onClick={() => onSave({
              openingId,
              chapterId,
              name: name.trim() || moves.slice(0, 6).join(' '),
            })}
          >
            Save variation
          </button>
        </div>
      </div>
    </div>
  );
}

// A move's comment in Game Review, written on the analysis board: the text,
// and a box to change it — kept a moment after you stop typing, and when you
// leave the box.
function ReviewComment({ text, onSave }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const timer = useRef(0);
  const saved = useRef(text);
  useEffect(() => { if (!editing) { setDraft(text); saved.current = text; } }, [text, editing]);
  const commit = (t) => {
    clearTimeout(timer.current);
    if (t.trim() === (saved.current ?? '').trim()) return;
    saved.current = t;
    onSave(t);
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!editing) {
    return text ? (
      <button type="button" className="review-move-text review-comment-text" title="Change this comment" onClick={() => setEditing(true)}>
        {text}
      </button>
    ) : (
      <button type="button" className="small ghost review-comment-add" onClick={() => setEditing(true)}>
        <CommentIcon size={13} /> Add a comment
      </button>
    );
  }
  return (
    <div className="review-comment-edit">
      <textarea
        className="review-comment-input"
        rows={3}
        autoFocus
        value={draft}
        placeholder="A comment on this move, for Game Review"
        onChange={(e) => {
          const t = e.target.value;
          setDraft(t);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => commitRef.current(t), 800);
        }}
        onBlur={() => commit(draft)}
      />
      <button type="button" className="small" onClick={() => { commit(draft); setEditing(false); }}>Done</button>
    </div>
  );
}

// A side line Larry-Duet suggests, as moves: from the game's position after
// `ply` moves, its UCI moves in SAN with their numbers ("4.d4 exd4"); '' when
// they don't play.
function lineSan(game, ply, uci) {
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

// Larry-Duet's written review as paragraphs, its **bold** as bold — all it
// uses; everything else stays text (React writes it as text, never markup).
function duetParagraphs(text) {
  return String(text ?? '').split(/\n{2,}/).map((para, i) => (
    // eslint-disable-next-line react/no-array-index-key
    <p key={i}>
      {para.split(/(\*\*[^*\n]+\*\*)/).map((bit, j) => (/^\*\*[^*\n]+\*\*$/.test(bit)
        // eslint-disable-next-line react/no-array-index-key
        ? <strong key={j}>{bit.slice(2, -2)}</strong>
        : bit))}
    </p>
  ));
}
