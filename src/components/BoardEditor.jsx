import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Chess } from 'chess.js';
import { ChessboardDnDProvider, SparePiece } from 'react-chessboard';
import { TouchBackend } from 'react-dnd-touch-backend';
import { useStore, uid } from '../store';
import Board from './Board';
import BoardArrows from './BoardArrows';
import PromotionPicker from './PromotionPicker';
import LegalDots from './LegalDots';
import { useDrillPlay, DrillRecordPanel, DrillPlayPanel, moveLabel } from './DrillTrainer';
import PositionLibrary from './PositionLibrary';
import {
  folderTree, findNode, nodeItems, drillsInScope, joinFolder, topOf, subOf, cleanFolderName,
  arrangeInOrder, suggestHome,
} from '../lib/folderTree';
import { takePlay, peekPlay } from '../lib/drillPlay';
import {
  picksOf, pickedStudies, withPicks, samePicks,
} from '../lib/shufflePicks';
import ShufflePickSheet from './ShufflePickSheet';
import {
  lineOf, recordMove, withNote, marksAt, notesUpTo, cleanDrill, isDrill, sameDrill, needsPromotion,
  allDone, sideOf, turnOf, clearDone, shuffled,
} from '../lib/drills';
import {
  START_MAP, fenToBoardMap, fenMeta, boardMapToFen, PRESETS, PRESET_SLUGS, SLUG_OF_PRESET,
} from '../lib/boardEditor';

// The editor as it opens: the game's starting position, White to move.
const START_FEN = boardMapToFen(START_MAP, 'w', { K: true, Q: true, k: true, q: true }, 0, 1);
import { piecesFor } from '../lib/pieces';
import { boardPieces } from '../lib/theme';
import { shortcutMap, PENS, defaultPen } from '../lib/shortcuts';
import { pathFor } from '../lib/routes';
import { copyText } from '../lib/clipboard';
import {
  folderOf, canMove, ownerOf, positionsFor, folderOrderFor, withFolderOrder,
} from '../lib/savedPositions';
import { useBackGuard } from '../lib/backGuard';
import { useMe } from '../lib/cloud/useMe';
import { sendLessonToStudent, canSendLesson, sendProblem } from '../lib/cloud/share';
import MoreMenu from './MoreMenu';
import ReorderSheet from './ReorderSheet';
import RecycleSheet from './RecycleSheet';
import {
  MonitorIcon, ShuffleIcon, TrashIcon, TargetIcon, PencilIcon, LinkIcon, FolderIcon, RecycleIcon, SendIcon, CapIcon, EyeIcon, PlayIcon,
} from './Icons';
import { loadSession, saveSessionPart, takeBootResume } from '../lib/session';
import useMoveSound from './useMoveSound';

const PALETTE = ['K', 'Q', 'R', 'B', 'N', 'P'];

// Arrows and highlighted squares drawn on the board being set up — the same
// shape Analysis keeps per position, so they go across to it as they are.
const EMPTY_MARKS = { arrows: [], squares: {} };
const marksOf = (p) => ({ arrows: p?.arrows ?? [], squares: p?.squares ?? {} });
const hasAnyMarks = (m) => m.arrows.length > 0 || Object.keys(m.squares).length > 0;
const sameMarks = (a, b) => JSON.stringify(a.arrows) === JSON.stringify(b.arrows)
  && JSON.stringify(a.squares) === JSON.stringify(b.squares);

const squareFromPoint = (x, y) => document.elementFromPoint(x, y)
  ?.closest?.('[data-square]')?.getAttribute('data-square') ?? null;

// Unlike Board.jsx's shared dndProviderProps (HTML5Backend on a mouse,
// TouchBackend only where touch is actually detected), the editor always
// takes TouchBackend — mouse included, via enableMouseEvents. Removing a
// piece here means dragging it to nowhere on purpose, and native HTML5 drag
// treats a drop with no valid target as REJECTED (dropEffect stays 'none'):
// the browser won't fire dragend until it's finished the native "drag image
// snaps back" animation, which macOS runs at full length even though the
// image itself (getEmptyImage()) is invisible — the piece visibly sits there
// for the best part of a second before it's actually gone. TouchBackend never
// opens a native drag session at all, so there's nothing to snap back.
//
// react-dnd caches ONE manager per context object (createSingletonDndContext
// in its bundled core), defaulting to `window` when no context is given —
// so leaving `context` unset here doesn't get the editor its own manager, it
// gets whichever ONE ALREADY EXISTS on window. Engine mode's board never
// wraps itself in a provider, so opening Analysis (which lands on Engine
// mode first) silently creates that global singleton with HTML5Backend
// before the editor is ever opened — and once it exists, EVERY provider on
// the page reuses it, backend prop and all, ignoring whatever's passed here.
// This `context` object is what gives the editor's manager its own slot
// instead, so it actually gets built with TouchBackend as configured.
const EDITOR_DND_CONTEXT = {};
const EDITOR_DND_PROPS = {
  backend: TouchBackend,
  options: { enableMouseEvents: true, delayTouchStart: 0 },
  context: EDITOR_DND_CONTEXT,
};

// Two ways to place a piece. Drag any piece already on the board to any
// other square, or pick one from the tray below and tap a square to drop a
// new one (tap again to erase); dragging off the board removes it.
//
// A drag that's a legal chess move from the current position is RECORDED as
// one — that's what lets a line built by playing it out, e.g. e4 e5 Nf3
// Nc6, arrive at Analysis as a real, steppable move list instead of just a
// final position. Anything else — a knight teleported across the board, a
// hand-placed queen, a pawn parked on the 1st rank — still works with no
// legality check at all, exactly the freedom a real board has when you're
// setting one up by hand; it just can't be written down as a move, so it
// becomes the new starting point and whatever was recorded before it stops
// counting as "played" (a teleport has no notation to hand off along with
// it).
// `positionId` is a saved position asked for by the address
// (/analysis/editor/<id>): it's set up here, marks and all, as soon as it's
// in the store — which may be a moment after a cold start, while sync is
// still bringing the list in. `onPositionChange` reports which saved position
// the board is standing on, so the address keeps up and can be copied.
// `setupSlug` / `onSetupChange` do the same for a quick setup
// (/analysis/editor/setup/pawn-race), so a lesson plan can link straight to
// one. The address keeps naming the setup while you move pieces on it, the
// way it keeps naming a saved position — it's where you started from.
// `initialScope` is whose saved positions are open — a student's card id, to
// teach from their lessons ("Lessons" on their page in Coaches Corner), or
// null for your own — and `onScopeChange` reports it, so switching to Engine
// and back comes back to the same student.
// `onCalc` takes the same position as Send to analysis, for the Capture
// Calculator there (`calcKey`: its key, for the button's title); `snapRef` is
// set to a function giving that position, so leaving the editor for the
// analysis board can take it along.
export default function BoardEditor({
  onSendToAnalysis, boardWidth, positionId = null, onPositionChange, setupSlug = null, onSetupChange,
  initialScope = null, onScopeChange, onCalc = null, calcKey = '', snapRef = null,
}) {
  const { state, dispatch } = useStore();
  // The set-up on the board when iOS closed the app (or it updated) — pieces,
  // drawings, the moves played on it — back as it was, when the app reopens
  // on the editor (lib/session.js). Kept below as it changes.
  const [kept] = useState(() => (takeBootResume('editor') ? loadSession().editor ?? null : null));
  const [map, setMap] = useState(kept?.map ?? START_MAP);
  const [sideToMove, setSideToMove] = useState(kept?.sideToMove ?? 'w');
  const [castling, setCastling] = useState(kept?.castling ?? { K: true, Q: true, k: true, q: true });
  // Which move a preset or a pasted FEN actually starts on — carried through
  // to Analysis so its move list numbers from here, not from move 1 as if
  // this were a brand new game.
  const [halfmove, setHalfmove] = useState(kept?.halfmove ?? 0);
  const [fullmove, setFullmove] = useState(kept?.fullmove ?? 1);
  // Where the current run of recorded legal moves began, and the SAN list
  // played since — reset to "right here, nothing played yet" by any setup
  // action (a preset, Clear/Starting position, a hand-placed piece) and
  // extended by every legal drag. What actually goes to Analysis.
  const [baseSnapshot, setBaseSnapshot] = useState(
    () => kept?.baseSnapshot ?? boardMapToFen(START_MAP, 'w', { K: true, Q: true, k: true, q: true }, 0, 1),
  );
  const [recordedMoves, setRecordedMoves] = useState(kept?.recordedMoves ?? []);
  // A piece code like 'wK', or 'erase', or null — nothing pre-held by
  // default, so a stray tap on the board (easy to land while trying to drag)
  // can't silently overwrite whatever's there with a leftover tray selection.
  const [held, setHeld] = useState(null);
  const [orientation, setOrientation] = useState(kept?.orientation ?? 'white');
  const [fenInput, setFenInput] = useState('');
  const [fenError, setFenError] = useState(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [posName, setPosName] = useState('');
  const [selectedPosId, setSelectedPosId] = useState(kept?.selectedPosId ?? positionId ?? '');
  // The quick setup the board was last set to, by its address slug.
  const [activeSetup, setActiveSetup] = useState(kept?.activeSetup ?? null);
  const [oppositeSide, setOppositeSide] = useState('wK'); // which colour goes kingside, for the opposite-castling preset
  const [linkCopied, setLinkCopied] = useState(false);
  // Which folder Save files into ('' for none), and the "+ New folder" box.
  const [saveFolder, setSaveFolder] = useState('');
  const [newFolder, setNewFolder] = useState(null); // null, or the name being typed
  const [newSub, setNewSub] = useState(null); // null, or a new sub-folder's name being typed
  const [saveHint, setSaveHint] = useState(null); // what Save was set to from, said under it
  const lastFolder = useRef(''); // the folder last saved into, offered first next time
  const [folderPickOpen, setFolderPickOpen] = useState(false);
  useBackGuard(folderPickOpen, () => setFolderPickOpen(false));
  // Recycle: the positions being copied into a lesson (one, or a whole
  // lesson's), and afterwards the note saying where they went.
  const [recycling, setRecycling] = useState(null); // { sources, what }
  const [recycled, setRecycled] = useState(null); // { text, firstId, send?, retry? }
  const recycledRef = useRef(null); // the note on screen, read by a send still on its way
  const recycledTimer = useRef(null);
  useEffect(() => () => clearTimeout(recycledTimer.current), []);
  // Who's signed in — needed only to send a lesson on to a student's app.
  const me = useMe();

  // What the board is for right now. In Squares mode a right-click or a
  // long-press names the square (the help you want while setting up from a
  // diagram); in Draw mode the same gestures draw instead — the two couldn't
  // share the board, so the switch beside it picks one. Pieces don't drag in
  // Draw mode: there the board is a canvas, as in Analysis.
  const [boardMode, setBoardMode] = useState(kept?.boardMode ?? 'squares'); // 'squares' | 'draw' | 'trainer'
  const [marks, setMarks] = useState(kept?.marks ?? EMPTY_MARKS);
  // Trainer mode — the move trainer (lib/drills.js, components/DrillTrainer).
  // The line it records is the editor's own (baseSnapshot, recordedMoves);
  // what it adds: a note for each position of it (a comment, a hint, its
  // drawing), the side the student plays, the move the board is showing
  // (null: the line's end), and the eye — the line played back as the
  // student will play it.
  const [notes, setNotes] = useState(kept?.notes ?? {});
  const [drillSide, setDrillSide] = useState(kept?.drillSide ?? null);
  const [cursor, setCursor] = useState(kept?.cursor ?? null);
  const [trainerPen, setTrainerPen] = useState(false);
  const [playing, setPlaying] = useState(false);
  // The folder a drill is played through (Next drill): a folder's Play all,
  // or null — the drill's own folder (or sub-folder).
  const [playScope, setPlayScope] = useState(null);
  // Shuffle: a folder's studies played in a random order, their names kept
  // out of sight (a child who reads the title knows the line): { folder,
  // ids (the order), scores ({ id: mistakes }, as each is finished) }.
  const [shuffleRun, setShuffleRun] = useState(null);
  // The pick list before a Shuffle: { folder, ownerId }.
  const [shufflePick, setShufflePick] = useState(null);
  // The ticks read again after a reset.
  const [tickRev, setTickRev] = useState(0);
  const [pickedSquare, setPickedSquare] = useState(null);
  const [pendingPromotion, setPendingPromotion] = useState(null);
  const undoStack = useRef([]);
  useEffect(() => {
    saveSessionPart('editor', {
      map, sideToMove, castling, halfmove, fullmove, baseSnapshot, recordedMoves, orientation, selectedPosId,
      activeSetup, boardMode, marks, notes, drillSide, cursor,
    });
  }, [map, sideToMove, castling, halfmove, fullmove, baseSnapshot, recordedMoves, orientation, selectedPosId,
    activeSetup, boardMode, marks, notes, drillSide, cursor]);
  const [drawColor, setDrawColor] = useState(() => defaultPen(state.settings).value);
  const [drawFrom, setDrawFrom] = useState(null); // the square a draw-drag started on
  const drawing = boardMode === 'draw';
  const trainer = boardMode === 'trainer';
  // The line, its end, and the position Trainer shows.
  const line = useMemo(() => lineOf(baseSnapshot, recordedMoves), [baseSnapshot, recordedMoves]);
  const lineEnd = Math.max(0, line.fens.length - 1);
  const shownPly = Math.min(cursor ?? lineEnd, lineEnd);
  const side = sideOf(drillSide ?? orientation);
  // A press on the board draws: Draw mode, or Trainer's pen while recording.
  const penOn = drawing || (trainer && trainerPen && !playing);
  // What's drawn on the board shown: in Trainer, that position's own.
  const shownMarks = trainer ? marksAt(notes, shownPly) : marks;
  const hasMarks = hasAnyMarks(marks);

  // The editor has its own board and its own orientation — separate from the
  // engine board's — so the global flip shortcut in AnalysisView's keydown
  // handler was flipping a board nobody could see while this one was open.
  // Same rebindable key (Settings → Keyboard), just wired to this board too.
  const keyMap = useMemo(() => shortcutMap(state.settings), [state.settings.shortcuts]);
  // What Trainer's keys need, as it is now (set below): only while recording a line.
  const keysRef = useRef(null);
  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // (Once per press: a held key repeats, and would flip it back.)
      if (!e.repeat && keyMap[e.key.toLowerCase()] === 'flipBoard') {
        setOrientation((o) => (o === 'white' ? 'black' : 'white'));
        return;
      }
      // Trainer, recording: the arrow keys go along the line.
      const k = keysRef.current;
      if (!k) return;
      const to = { ArrowLeft: k.ply - 1, ArrowRight: k.ply + 1, Home: 0, End: k.end }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      k.go(to);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [keyMap]);


  // Right-click (or long-press) a square and it says its own name, big, in the
  // middle of the screen — the thing you want while setting a position up from
  // a diagram or a coach's instruction, without counting files across the
  // board. Two seconds, fading in and out; the timeout has to match the CSS
  // animation or the element would sit there invisible, or vanish mid-fade.
  // `at` is only there to restart the animation when the same square is asked
  // for twice in a row: same text, new element, so it replays.
  const [squareName, setSquareName] = useState(null); // { square, at }
  const flashTimer = useRef(null);
  const flashSquare = (square) => {
    if (!square) return;
    clearTimeout(flashTimer.current);
    setSquareName({ square, at: Date.now() });
    flashTimer.current = setTimeout(() => setSquareName(null), 2000);
  };
  useEffect(() => () => clearTimeout(flashTimer.current), []);

  // The long-press half, for touch. Held in a ref rather than state so a press
  // that turns into a drag doesn't re-render the board mid-gesture.
  const press = useRef(null); // { timer, x, y }
  const endPress = () => {
    if (!press.current) return;
    clearTimeout(press.current.timer);
    press.current = null;
  };
  const onPressStart = (e) => {
    if (e.pointerType === 'mouse') return; // a mouse has a right button
    const square = document.elementFromPoint(e.clientX, e.clientY)
      ?.closest?.('[data-square]')?.getAttribute('data-square');
    if (!square) return;
    endPress();
    press.current = {
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => flashSquare(square), 500),
    };
  };
  const onPressMove = (e) => {
    if (!press.current) return;
    if (Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 8) endPress();
  };

  // The tray's pieces: the board's own set and colors (lib/theme boardPieces),
  // the same map for the same look.
  const pieces = piecesFor(boardPieces(state.settings));

  const fen = useMemo(
    () => boardMapToFen(map, sideToMove, castling, halfmove, fullmove),
    [map, sideToMove, castling, halfmove, fullmove],
  );

  // What Send to analysis takes: the set-up, the moves played on it and the
  // marks (which belong to the board as it stands — after any recorded moves
  // — so they travel with that position's FEN, not the base). `pristine`: an
  // untouched starting position, nothing played or drawn — not worth wiping
  // the analysis board's line for when the editor is left.
  const snapshot = () => ({
    baseFen: baseSnapshot, moves: recordedMoves, marks, marksFen: fen,
    pristine: fen === START_FEN && recordedMoves.length === 0 && !hasMarks,
  });
  if (snapRef) snapRef.current = snapshot;

  // A whole new position: the pieces, and whatever was drawn on it (nothing,
  // for a preset or a pasted FEN — the marks belonged to the old set-up).
  const loadFen = (f, nextMarks = EMPTY_MARKS) => {
    setMap(fenToBoardMap(f));
    const meta = fenMeta(f);
    setSideToMove(meta.sideToMove);
    setCastling(meta.castling);
    setHalfmove(meta.halfmove);
    setFullmove(meta.fullmove);
    setBaseSnapshot(f);
    setRecordedMoves([]);
    setMarks(nextMarks);
    setDrawFrom(null);
    forgetLine();
  };
  // A new start: nothing recorded on it, so nothing said about it either.
  const forgetLine = () => {
    setNotes({});
    setCursor(null);
    setPlaying(false);
    setPickedSquare(null);
    setPendingPromotion(null);
    undoStack.current = [];
  };
  // A preset, a pasted FEN, Clear or Starting position: the board is no
  // longer the saved position it may have been showing, so the address and
  // the Update button stop pointing at it.
  const loadFresh = (f) => { setSelectedPosId(''); setActiveSetup(null); loadFen(f); };
  // A quick setup, by its preset key — and its address with it.
  const loadPreset = (key) => {
    const preset = PRESETS[key];
    if (!preset) return;
    loadFresh(preset.fen);
    setActiveSetup(SLUG_OF_PRESET[key] ?? null);
    if (key === 'oppositeWKbQ') setOppositeSide('wK');
    if (key === 'oppositeWQbK') setOppositeSide('wQ');
  };

  // A raw, non-move edit: apply it, then treat the result as a fresh
  // starting point — whatever was recorded before it no longer leads
  // anywhere real.
  const rawEdit = (next) => {
    setMap(next);
    setBaseSnapshot(boardMapToFen(next, sideToMove, castling, halfmove, fullmove));
    setRecordedMoves([]);
    forgetLine();
  };

  const onSquareClick = (square) => {
    if (!held) return;
    const next = { ...map };
    if (held === 'erase') delete next[square];
    else next[square] = held;
    rawEdit(next);
  };

  // Dragging straight from the tray onto a square — alongside the tap-a-
  // piece-then-tap-a-square flow above, not instead of it. Same outcome as
  // placing a held piece, so it goes through the same rawEdit reset.
  const onSparePieceDrop = (piece, targetSquare) => {
    rawEdit({ ...map, [targetSquare]: piece });
    return true;
  };

  const onPieceDrop = (from, to) => {
    if (from === to) return false;
    let legalFen = null;
    let san = null;
    try {
      const clone = new Chess(fen);
      const mv = clone.move({ from, to, promotion: 'q' });
      if (mv) { legalFen = clone.fen(); san = mv.san; }
    } catch { /* current position isn't a valid one to check legality against
                 (no king yet, say) — falls through to the raw edit below */ }

    if (legalFen) {
      setMap(fenToBoardMap(legalFen));
      const meta = fenMeta(legalFen);
      setSideToMove(meta.sideToMove);
      setCastling(meta.castling);
      setHalfmove(meta.halfmove);
      setFullmove(meta.fullmove);
      setRecordedMoves((rm) => [...rm, san]);
      setCursor(null);
    } else {
      if (!map[from]) return false;
      const next = { ...map };
      next[to] = next[from];
      delete next[from];
      rawEdit(next);
    }
    return true;
  };

  const onPieceDropOffBoard = (square) => {
    if (!map[square]) return;
    const next = { ...map };
    delete next[square];
    rawEdit(next);
  };

  const clearBoard = () => {
    const empty = {};
    const noCastle = { K: false, Q: false, k: false, q: false };
    setMap(empty);
    setCastling(noCastle);
    setHalfmove(0);
    setFullmove(1);
    setBaseSnapshot(boardMapToFen(empty, sideToMove, noCastle, 0, 1));
    setRecordedMoves([]);
    setMarks(EMPTY_MARKS);
    setSelectedPosId('');
    setActiveSetup(null);
    forgetLine();
  };
  const resetBoard = () => {
    const allCastle = { K: true, Q: true, k: true, q: true };
    setMap(START_MAP);
    setSideToMove('w');
    setCastling(allCastle);
    setHalfmove(0);
    setFullmove(1);
    setBaseSnapshot(boardMapToFen(START_MAP, 'w', allCastle, 0, 1));
    setRecordedMoves([]);
    setMarks(EMPTY_MARKS);
    setSelectedPosId('');
    setActiveSetup(null);
    forgetLine();
  };

  const applyFenInput = () => {
    try {
      loadFresh(fenInput.trim());
      setFenError(null);
    } catch {
      setFenError('Could not read that FEN.');
    }
  };

  // ---------- Drawing ----------
  // Press a square and drag to another for an arrow; release on the same
  // square to highlight it. The same again takes it away; another colour on
  // the same squares recolours it. Pointer-driven rather than click-driven,
  // because a drag never fires a click — and on touch the pointer's target
  // stays where the finger went down, so the square under it at release has
  // to be found by position.
  const isDrawButton = (e) => e.pointerType !== 'mouse' || e.button === 0 || e.button === 2;
  const onDrawPointerDown = (e) => {
    if (!e.isPrimary || !isDrawButton(e)) return;
    const square = squareFromPoint(e.clientX, e.clientY);
    if (!square) return;
    e.preventDefault();
    setDrawFrom(square);
  };
  const onDrawPointerUp = (e) => {
    if (!drawFrom || !e.isPrimary || !isDrawButton(e)) return;
    const square = squareFromPoint(e.clientX, e.clientY);
    if (square) {
      if (square === drawFrom) toggleSquare(square);
      else addArrow(drawFrom, square);
    }
    setDrawFrom(null);
  };
  // The marks of the board shown: the editor's own, or in Trainer the
  // drawing on the position of the line it's showing.
  const changeMarks = (fn) => {
    if (!trainer) { setMarks(fn); return; }
    setNotes((n) => {
      const m = fn(marksAt(n, shownPly));
      return withNote(n, shownPly, { a: m.arrows, s: m.squares });
    });
  };
  const addArrow = (from, to) => changeMarks((m) => ({
    ...m,
    arrows: m.arrows.some((a) => a[0] === from && a[1] === to && a[2] === drawColor)
      ? m.arrows.filter((a) => !(a[0] === from && a[1] === to))
      : [...m.arrows.filter((a) => !(a[0] === from && a[1] === to)), [from, to, drawColor]],
  }));
  const toggleSquare = (square) => changeMarks((m) => {
    const squares = { ...m.squares };
    if (squares[square] === drawColor) delete squares[square];
    else squares[square] = drawColor;
    return { ...m, squares };
  });
  const clearMarks = () => { changeMarks(() => EMPTY_MARKS); setDrawFrom(null); };

  const squareStyles = useMemo(() => {
    const styles = {};
    for (const [sq, color] of Object.entries(shownMarks.squares)) {
      styles[sq] = { background: `${color}66`, boxShadow: `inset 0 0 0 3px ${color}` };
    }
    if (drawFrom) styles[drawFrom] = { background: `${drawColor}88` };
    return styles;
  }, [shownMarks.squares, drawFrom, drawColor]);

  // ---------- Trainer: recording ----------
  // The board's end is the line's: after a change to the moves, the pieces
  // (and the side to move, castling, the counters) are where the line ends,
  // as a legal drag in Squares mode leaves them.
  const applyEnd = (f) => {
    if (!f) return;
    setMap(fenToBoardMap(f));
    const meta = fenMeta(f);
    setSideToMove(meta.sideToMove);
    setCastling(meta.castling);
    setHalfmove(meta.halfmove);
    setFullmove(meta.fullmove);
  };
  const setLine = (moves, nextNotes, nextCursor) => {
    setRecordedMoves(moves);
    setNotes(nextNotes);
    setCursor(nextCursor);
    const { fens } = lineOf(baseSnapshot, moves);
    applyEnd(fens[fens.length - 1]);
  };
  // Undo: the moves (and their notes) before each change to them.
  const pushUndo = () => {
    undoStack.current = [...undoStack.current.slice(-49), { moves: recordedMoves, notes, cursor }];
  };
  const undoLine = () => {
    const u = undoStack.current.pop();
    if (!u) return;
    undoStack.current = [...undoStack.current];
    setLine(u.moves, u.notes, u.cursor);
  };
  // A move played on the position shown: the line's next move goes on, a new
  // one at the end is added, another replaces the rest (lib/drills recordMove).
  const recordAt = (from, to, promotion) => {
    const at = shownPly;
    let mv = null;
    try { mv = new Chess(line.fens[at]).move({ from, to, promotion: promotion ?? 'q' }); } catch { mv = null; }
    if (!mv) return false;
    const r = recordMove({ moves: recordedMoves.slice(0, lineEnd), notes }, at, mv.san);
    if (r.how === 'same') { setCursor(at + 1); return true; }
    pushUndo();
    setLine(r.moves, r.notes, r.how === 'append' ? null : at + 1);
    return true;
  };
  const cutLine = () => {
    pushUndo();
    setLine(recordedMoves.slice(0, shownPly), notesUpTo(notes, shownPly), null);
  };
  const goPly = (p) => {
    setCursor(Math.max(0, Math.min(p, lineEnd)));
    setPickedSquare(null);
    setPendingPromotion(null);
    setDrawFrom(null);
  };
  const onNote = (ply, patch) => setNotes((n) => withNote(n, ply, patch));
  const pickSide = (c) => { setDrillSide(c); setOrientation(c); };

  // Into Trainer and out: the drawing on the line's last position is the
  // editor's own drawing outside it, so it goes across each way.
  const changeMode = (next) => {
    if (next === boardMode) return;
    if (next === 'trainer') {
      setNotes((n) => withNote(n, lineEnd, { a: marks.arrows, s: marks.squares }));
      setCursor(null);
      if (drillSide == null || recordedMoves.length === 0) setDrillSide(orientation);
    } else if (trainer) {
      setMarks(marksAt(notes, lineEnd));
      setPlaying(false);
      setShuffleRun(null);
    }
    setBoardMode(next);
    setDrawFrom(null);
    setTrainerPen(false);
    setPickedSquare(null);
    setPendingPromotion(null);
  };

  // ---------- Saved positions ----------
  // Whose are open: 'me' (your own) or a Coaches Corner student's card id —
  // the Library's "My repertoire / Student…" switch, for positions. The
  // dropdown, the folders (a student's are their lessons), Save and every
  // folder action work on that one owner's positions and nobody else's.
  const students = useMemo(() => (state.players ?? []).filter((p) => p.kind === 'student'), [state.players]);
  const [scope, setScope] = useState(initialScope || 'me');
  useEffect(() => { if (initialScope) setScope(initialScope); }, [initialScope]);
  // A student deleted meanwhile (or on another device) is nobody to show:
  // back to your own.
  const scopeStudent = scope === 'me' ? null : students.find((s) => s.id === scope) ?? null;
  const owner = scopeStudent?.id ?? null;
  const folderOrder = folderOrderFor(state.settings, owner);
  useEffect(() => { onScopeChange?.(owner); }, [owner]); // eslint-disable-line react-hooks/exhaustive-deps

  const allPositions = state.savedPositions ?? [];
  // A deleted student's lessons stay in the list, as their openings do, but
  // they're nobody's here: not yours, and with no student left to pick, not
  // anyone's. So they can't turn up in your own dropdown.
  const savedPositions = useMemo(() => positionsFor(allPositions, owner), [allPositions, owner]);
  const selectedPos = savedPositions.find((sp) => sp.id === selectedPosId) ?? null;
  // What Save and Update write is a drill — the line from its start, with its
  // notes — when there's a line and it's being recorded (Trainer), or the
  // position open is one already. Otherwise the board as it stands.
  const asDrill = recordedMoves.length > 0 && line.fens.length > 1 && (trainer || isDrill(selectedPos));
  const drillNow = () => {
    // (Outside Trainer the drawing on the line's end is the editor's own.)
    const n = trainer ? notes : withNote(notes, lineEnd, { a: marks.arrows, s: marks.squares });
    const start = marksAt(n, 0);
    return {
      fen: baseSnapshot,
      arrows: start.arrows,
      squares: start.squares,
      drill: { side, moves: recordedMoves.slice(0, lineEnd), notes: n },
    };
  };
  // The board has moved on from the saved copy — pieces or marks, or a
  // drill's line — so there's something for Update to write back.
  const savedDirty = (() => {
    if (!selectedPos) return false;
    if (asDrill) {
      const d = drillNow();
      return selectedPos.fen !== d.fen || !sameMarks(marksOf(selectedPos), d) || !sameDrill(selectedPos.drill, d.drill);
    }
    if (isDrill(selectedPos)) return true; // its line was taken off the board
    return selectedPos.fen !== fen || !sameMarks(marksOf(selectedPos), marks);
  })();

  // ---------- Trainer: the eye ----------
  // The line played back as the student will play it. A saved drill that's on
  // the board as it was saved keeps its result on this device (a tick in the
  // list); a line not saved, or changed since, is only tried out.
  const soundOn = state.settings.soundEnabled ?? true;
  const savedDrillShown = !!selectedPos && isDrill(selectedPos) && !savedDirty;
  const play = useDrillPlay({
    active: trainer && playing,
    startFen: baseSnapshot,
    moves: recordedMoves,
    notes,
    side,
    drillId: savedDrillShown ? selectedPos.id : null,
    soundOn,
  });
  // The drills played through: the folder Play all was pressed on, or the
  // drill's own; where this one is among them.
  const playList = useMemo(() => (savedDrillShown
    ? drillsInScope(allPositions, owner, playScope ?? folderOf(selectedPos), folderOrder)
    : []), [savedDrillShown, allPositions, owner, playScope, selectedPos, folderOrder]);
  const playAt = savedDrillShown ? playList.findIndex((p) => p.id === selectedPos.id) : -1;
  // Shuffled: the run's own order instead, names hidden while it's played.
  const shuffling = Boolean(shuffleRun) && trainer && playing;
  const runAt = shuffleRun && selectedPos ? shuffleRun.ids.indexOf(selectedPos.id) : -1;
  const runNext = runAt >= 0 && runAt + 1 < shuffleRun.ids.length
    ? allPositions.find((p) => p.id === shuffleRun.ids[runAt + 1]) ?? null : null;
  const nextUp = shuffleRun ? runNext : (playAt >= 0 && playAt + 1 < playList.length ? playList[playAt + 1] : null);
  // The piece's sound for every move: dragged in Squares, recorded or stepped
  // through in the Move Trainer, played back (yours and the replies).
  useMoveSound(
    trainer ? (playing ? play.ply : shownPly) : recordedMoves.length,
    (i) => (trainer ? line.played[i]?.san : recordedMoves[i]),
    `${trainer ? (playing ? 'play' : 'rec') : 'set'}|${baseSnapshot}`,
  );
  const playPlace = shuffleRun
    ? `${shuffleRun.folder || 'Studies'} · shuffled`
    : playAt >= 0 && playList.length > 1
      ? `${playScope ?? folderOf(selectedPos)} · ${playAt + 1} of ${playList.length}`
      : (savedDrillShown && folderOf(selectedPos)) || '';
  const playNext = () => {
    if (!nextUp) return;
    const scope = playScope;
    const run = shuffleRun;
    openPosition(nextUp);
    setPlaying(true);
    setPlayScope(scope);
    setShuffleRun(run);
  };
  // Shuffle: the studies picked from a folder (its sub-folders' too), in a
  // random order, played straight away — a test, where neither the order
  // nor a name gives the line away. Asked for, it opens the pick list first.
  const shuffleFolder = (folder, ownerId = owner) => setShufflePick({ folder, ownerId });
  const startShuffle = (folder, list) => {
    if (!list.length) return;
    const order = shuffled(list);
    if (!openPosition(order[0])) return;
    setPlaying(true);
    setPlayScope(folder);
    setShuffleRun({ folder, ids: order.map((p) => p.id), scores: {} });
  };
  // How many of a folder's studies a Shuffle takes, as last picked.
  const shuffleCount = (node) => {
    const studies = nodeItems(node).filter(isDrill);
    return { n: pickedStudies(studies, picksOf(state.settings)).length, of: studies.length };
  };
  const pickNode = shufflePick
    ? findNode(folderTree(positionsFor(allPositions, shufflePick.ownerId), folderOrderFor(state.settings, shufflePick.ownerId)), shufflePick.folder)
    : null;
  const pickStart = (studies, shown, ticked) => {
    const picks = picksOf(state.settings);
    const next = withPicks(picks, shown, ticked, allPositions.map((p) => p.id));
    if (!samePicks(picks, next)) dispatch({ type: 'setSettings', settings: { shuffleIn: next } });
    const folder = shufflePick.folder;
    setShufflePick(null);
    startShuffle(folder, studies);
  };
  // Each study's mistakes, as it's finished, for the run's end.
  useEffect(() => {
    if (!play.done || !shuffleRun || !selectedPos) return;
    const id = selectedPos.id;
    const n = play.mistakes;
    setShuffleRun((r) => (r && r.ids.includes(id) && !(id in r.scores) ? { ...r, scores: { ...r.scores, [id]: n } } : r));
  }, [play.done]); // eslint-disable-line react-hooks/exhaustive-deps
  const runDone = shuffleRun && play.done && runAt === shuffleRun.ids.length - 1;
  const runMistakes = shuffleRun ? Object.values(shuffleRun.scores).reduce((a, b) => a + b, 0) : 0;
  // The ticks off: a folder's studies, or every one of this owner's — each class starts fresh.
  const resetTicks = (ids, what) => {
    if (!window.confirm(`Take the ticks off ${what}? (Only on this device: a new class starts with none.)`)) return;
    clearDone(ids);
    setTickRev((n) => n + 1);
  };
  // A drill from the library: open it and play it at once.
  const playDrill = (p, scope = null) => {
    if (!openPosition(p)) return;
    setPlaying(true);
    setPlayScope(scope);
  };
  // Play all: a folder's drills (its sub-folders' too), from the first.
  const playFolder = (folder) => {
    const first = drillsInScope(allPositions, owner, folder, folderOrder)[0];
    if (first) playDrill(first, folder);
  };
  const togglePlay = () => {
    setPlaying((on) => !on);
    setShuffleRun(null);
    setTrainerPen(false);
    setDrawFrom(null);
    setPickedSquare(null);
    setPendingPromotion(null);
  };
  // The ticks in the list: each drill's last finish here (read again as one ends).
  const done = useMemo(() => allDone(), [play.done, selectedPosId, tickRev]); // eslint-disable-line react-hooks/exhaustive-deps

  // The board Trainer shows, and who may move on it: anyone while
  // recording (both sides are recorded), the student on their turn while
  // it's played back.
  const trainerFen = trainer ? (playing ? play.fen : line.fens[shownPly]) ?? null : null;
  const trainerGame = useMemo(() => {
    if (!trainerFen) return null;
    try { return new Chess(trainerFen); } catch { return null; }
  }, [trainerFen]);
  const trainerCanMove = trainer && !!trainerGame && !penOn && (playing ? play.yourTurn : true);
  const commitTrainer = (from, to, promotion) => {
    setPendingPromotion(null);
    return playing ? play.tryMove(from, to, promotion) : recordAt(from, to, promotion);
  };
  const onTrainerDrop = (from, to) => {
    setPickedSquare(null);
    if (!trainerCanMove || from === to) return false;
    if (needsPromotion(trainerFen, from, to)) {
      setPendingPromotion({ from, to, color: turnOf(trainerFen) === 'white' ? 'w' : 'b' });
      return false; // the picker says which piece
    }
    return commitTrainer(from, to);
  };
  const onTrainerClick = (square) => {
    if (!trainerCanMove) return;
    const g = trainerGame;
    if (pickedSquare) {
      if (pickedSquare === square) { setPickedSquare(null); return; }
      const from = pickedSquare;
      const moved = onTrainerDrop(from, square);
      const there = g.get(square);
      setPickedSquare(moved ? null : (there && there.color === g.turn() ? square : null));
      return;
    }
    const piece = g.get(square);
    if (piece && piece.color === g.turn()) setPickedSquare(square);
  };
  const liftsTurn = useMemo(() => ({ piece }) => !!trainerGame && piece?.[0] === trainerGame.turn(), [trainerGame]);
  keysRef.current = trainer && !playing && line.fens.length > 1 ? { ply: shownPly, end: lineEnd, go: goPly } : null;
  const trainerStyles = useMemo(() => {
    if (!trainer) return {};
    const out = playing ? { ...play.squares } : { ...squareStyles };
    if (pickedSquare) out[pickedSquare] = { ...out[pickedSquare], background: 'rgba(255, 255, 0, 0.4)' };
    return out;
  }, [trainer, playing, play.squares, squareStyles, pickedSquare]);

  // Folders and their sub-folders (lib/folderTree.js): the library's tree.
  const tree = useMemo(() => folderTree(savedPositions, folderOrder), [savedPositions, folderOrder]);
  const tops = tree.filter((t) => t.folder);
  // A sheet that arranges (folders, a folder's sub-folders or its drills):
  // { title, noun, items, onDone }; and one that picks where something goes:
  // { title, rows: [{ key, label, depth, current, onPick }] }.
  const [arranging, setArranging] = useState(null);
  const [picking, setPicking] = useState(null);
  useBackGuard(Boolean(picking), () => setPicking(null));
  // A student's folders are their lessons, and say so.
  const folderWord = owner ? 'lesson' : 'folder';

  // Someone else's positions: the board stays as it is, but it's no longer
  // the saved position it was showing, and Save starts with no folder picked.
  const changeScope = (next) => {
    if (next === scope) return;
    setScope(next);
    setSelectedPosId('');
    setSaveFolder('');
    setNewFolder(null);
    lastFolder.current = '';
  };
  // Straight to one position, whoever's it is — a link, or Open on the note
  // after recycling. The list switches to its owner as it opens.
  const openPosition = (p) => {
    const whose = ownerOf(p);
    if (whose && !students.some((s) => s.id === whose)) return false; // a deleted student's
    if ((whose ?? 'me') !== scope) {
      setScope(whose ?? 'me');
      setSaveFolder('');
      setNewFolder(null);
      lastFolder.current = '';
    }
    setSelectedPosId(p.id);
    setActiveSetup(null);
    // The address follows (onPositionChange) and names it: that's this one,
    // already open — not a link to open again (which would stop a drill
    // being played, below, and set it up afresh).
    appliedPosId.current = p.id;
    setPlayScope(null);
    setShuffleRun(null);
    if (isDrill(p)) openDrill(p);
    else loadFen(p.fen, marksOf(p));
    return true;
  };
  // A drill: its start, its line and notes, in Trainer — played straight
  // away when it came from a coach (a lesson), ready to record otherwise.
  const openDrill = (p) => {
    const d = cleanDrill(p.drill);
    loadFen(p.fen, EMPTY_MARKS);
    const ln = lineOf(p.fen, d?.moves ?? []);
    const moves = (d?.moves ?? []).slice(0, Math.max(0, ln.fens.length - 1));
    const n = withNote(notesUpTo(d?.notes ?? {}, moves.length), 0, { a: p.arrows ?? [], s: p.squares ?? {} });
    setRecordedMoves(moves);
    setNotes(n);
    setDrillSide(d?.side ?? 'white');
    setOrientation(d?.side ?? 'white');
    setCursor(0);
    if (moves.length) applyEnd(ln.fens[moves.length]);
    setMarks(marksAt(n, moves.length));
    setBoardMode('trainer');
    setTrainerPen(false);
    setPlaying(Boolean(p.received) && moves.length > 0);
  };

  // Opening the Save box offers the folder you're working in: the open
  // position's, or else the one last saved into.
  // A drill is offered the folder of the drill it shares the most opening
  // moves with, and a name from where it leaves it (lib/folderTree.js).
  const openSave = () => {
    if (!saveOpen) {
      setSaveFolder(selectedPos ? folderOf(selectedPos) : lastFolder.current);
      setNewFolder(null);
      setNewSub(null);
      setSaveHint(null);
      if (asDrill) {
        const moves = recordedMoves.slice(0, lineEnd);
        const s = suggestHome(savedPositions, owner, baseSnapshot, moves, (ply, san) => moveLabel(baseSnapshot, ply, san));
        if (s) {
          setSaveFolder(s.folder);
          if (!posName.trim() && s.name) setPosName(s.name);
          setSaveHint(`Beside “${s.like.name}”: the same moves up to ${moveLabel(baseSnapshot, s.shared - 1, moves[s.shared - 1])}.`);
        }
      }
    }
    setSaveOpen((o) => !o);
  };
  // Where Save files it: a new folder typed, a new sub-folder of the folder
  // picked, or the folder (or sub-folder) picked.
  const saveTarget = () => {
    if (newFolder !== null && cleanFolderName(newFolder)) return cleanFolderName(newFolder);
    if (newSub !== null && cleanFolderName(newSub) && topOf(saveFolder)) return joinFolder(topOf(saveFolder), cleanFolderName(newSub));
    return saveFolder;
  };

  const savePosition = () => {
    if (!posName.trim()) return;
    const id = uid();
    const folder = saveTarget();
    dispatch({
      type: 'savePosition',
      id,
      name: posName.trim(),
      ...(asDrill ? drillNow() : { fen, arrows: marks.arrows, squares: marks.squares }),
      folder,
      ownerId: owner, // into whoever's positions are open
    });
    lastFolder.current = folder;
    setPosName('');
    setNewFolder(null);
    setNewSub(null);
    setSaveHint(null);
    setSaveOpen(false);
    setSelectedPosId(id); // land straight on the one just saved in the dropdown
  };

  // ---------- The ⋯ menu on the open position ----------
  const renameSaved = () => {
    if (!selectedPos) return;
    const name = window.prompt(isDrill(selectedPos) ? 'Rename this study' : 'Rename this position', selectedPos.name);
    if (name && name.trim()) dispatch({ type: 'renamePosition', id: selectedPos.id, name });
  };
  const fileInto = (folder) => {
    setFolderPickOpen(false);
    if (!selectedPos) return;
    dispatch({ type: 'setPositionFolder', id: selectedPos.id, folder });
    if (folder) lastFolder.current = folder;
  };
  const fileIntoNew = (top = '') => {
    const name = cleanFolderName(window.prompt(top ? `New sub-folder in “${top}”` : `New ${folderWord} name`));
    if (name) fileInto(top ? joinFolder(top, name) : name);
  };
  // ---------- Recycle ----------
  // The note can always be closed. The copies are made the moment you choose
  // a lesson, and a send still on its way carries on without the note.
  const closeRecycled = () => {
    clearTimeout(recycledTimer.current);
    recycledRef.current = null;
    setRecycled(null);
  };
  const showRecycled = (note, { linger = true } = {}) => {
    clearTimeout(recycledTimer.current);
    recycledRef.current = note;
    setRecycled(note);
    if (linger) recycledTimer.current = setTimeout(closeRecycled, 8000);
  };
  // Sends positions on to a student's own app, as one lesson, saying how it
  // goes in the note. Copies already there are updated rather than added
  // again: they keep their ids — which is also why trying again is safe.
  // `say` is the note at each stage. Offline, or slow enough to look it,
  // Firestore holds the send until the device is online and sends it then;
  // the note says so and goes, rather than saying "Sending…" for ever.
  const sendToApp = async (student, folder, positions, firstId, say) => {
    const send = {}; // this send, so a later one's note isn't answered by it
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    showRecycled({ text: offline ? say.queued : say.sending, firstId, send }, { linger: offline });
    if (!offline) {
      recycledTimer.current = setTimeout(() => {
        if (recycledRef.current?.send === send) showRecycled({ text: say.queued, firstId, send });
      }, 10000);
    }
    try {
      await sendLessonToStudent({
        student, from: me, lesson: folder, positions,
      });
      // Closed meanwhile, or another note since: nothing more to say.
      if (recycledRef.current?.send === send) showRecycled({ text: say.sent, firstId });
    } catch (err) {
      // It didn't go, and that's worth saying whatever is on screen now.
      showRecycled({
        text: say.failed(sendProblem(err)),
        firstId,
        retry: () => sendToApp(student, folder, positions, firstId, say),
      }, { linger: false });
    }
  };
  const afterRecycle = ({
    whose, folder, copies, student, send,
  }) => {
    setRecycling(null);
    const what = copies.length === 1 ? 'Recycled' : `Recycled ${copies.length} positions`;
    const done = `${what} to ${whose} · ${folder}.`;
    const firstId = copies[0]?.id ?? null;
    if (!send || !student) { showRecycled({ text: done, firstId }); return; }
    sendToApp(student, folder, copies, firstId, {
      sending: `${done} Sending to ${student.name}'s Repertoire Lab…`,
      queued: `${done} It goes to ${student.name}'s Repertoire Lab as soon as this device is online.`,
      sent: `${done} Sent to ${student.name}'s Repertoire Lab too.`,
      failed: (why) => `${done} It didn't reach ${student.name}'s app: ${why}`,
    });
  };
  // A student's whole lesson, as it is now, to their own app — after editing
  // a position in it, say. Ones they already have are updated, not doubled.
  const canSendLessons = Boolean(scopeStudent && me?.uid && canSendLesson(scopeStudent));
  const openRecycled = () => {
    const p = allPositions.find((sp) => sp.id === recycled?.firstId);
    if (p) openPosition(p);
    closeRecycled();
  };

  const updateSaved = () => {
    if (!selectedPos) return;
    if (asDrill) {
      dispatch({ type: 'updatePosition', id: selectedPos.id, ...drillNow() });
      return;
    }
    dispatch({
      type: 'updatePosition',
      id: selectedPos.id,
      fen,
      arrows: marks.arrows,
      squares: marks.squares,
      // A drill whose line was taken off the board is a position again.
      ...(isDrill(selectedPos) ? { drill: null } : {}),
    });
  };

  const deleteSaved = () => {
    if (!selectedPos) return;
    const what = isDrill(selectedPos) ? 'study' : 'position';
    if (!window.confirm(`Delete the ${what} “${selectedPos.name}”? This can't be undone, and links to it will stop working.`)) return;
    dispatch({ type: 'deletePosition', id: selectedPos.id });
    setSelectedPosId('');
  };

  // The address asked for a saved position: set it up once it's here. A
  // different id arriving later (Back, or a second link) sets that one up.
  // A student's position opens with their lessons; one filed for a student
  // who has since been deleted opens nothing, like a deleted position.
  // A set-up brought back as it was already is the position the address names.
  const appliedPosId = useRef(kept ? positionId : null);
  useEffect(() => {
    if (!positionId || appliedPosId.current === positionId) return;
    const p = allPositions.find((sp) => sp.id === positionId);
    if (!p) return; // not in the store yet — sync may still be bringing it
    // A Shuffle asked for (the Practice page): its pick list, nothing opened
    // behind it (a name on show would give a line away).
    if (peekPlay(positionId)?.shuffle) {
      const ask = takePlay(positionId);
      appliedPosId.current = positionId;
      setSelectedPosId(''); // named by the link, not opened: none open behind the list
      shuffleFolder(ask.scope ?? folderOf(p), p.ownerId ?? null);
      return;
    }
    if (!openPosition(p)) return;
    appliedPosId.current = positionId;
    // Asked to be played (the Practice page's Drills): played, through its folder.
    const ask = takePlay(positionId);
    if (ask && isDrill(p)) { setPlaying(true); setPlayScope(ask.scope); }
  }, [positionId, allPositions, students]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onPositionChange?.(selectedPosId || null); }, [selectedPosId]); // eslint-disable-line react-hooks/exhaustive-deps

  // The address asked for a quick setup: set it up. A saved position named
  // in the same address wins (it can't happen from a link this app makes).
  const appliedSetup = useRef(kept ? setupSlug : null);
  useEffect(() => {
    if (!setupSlug || positionId || appliedSetup.current === setupSlug) return;
    appliedSetup.current = setupSlug;
    if (PRESET_SLUGS[setupSlug]) loadPreset(PRESET_SLUGS[setupSlug]);
  }, [setupSlug, positionId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onSetupChange?.(activeSetup); }, [activeSetup]); // eslint-disable-line react-hooks/exhaustive-deps

  const copyLink = async () => {
    if (!selectedPos) return;
    const url = `${window.location.origin}${pathFor({ view: 'analysis', sub: 'editor', position: selectedPos.id })}`;
    const ok = await copyText(url);
    if (!ok) { window.prompt('Copy this link:', url); return; }
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 1800);
  };

  // ---------- Folders: what's done to a folder itself (the library's ⋯) ----------
  const levelName = (folder) => subOf(folder) || topOf(folder);
  const renameFolderNamed = (folder) => {
    const name = cleanFolderName(window.prompt(`Rename the ${subOf(folder) ? 'sub-folder' : folderWord} “${levelName(folder)}”`, levelName(folder)));
    if (!name || name === levelName(folder)) return;
    const to = subOf(folder) ? joinFolder(topOf(folder), name) : name;
    dispatch({
      type: 'renamePositionFolder', from: folder, to, ownerId: owner,
    });
    if (lastFolder.current === folder) lastFolder.current = to;
  };
  // Where a folder can go: a sub-folder into another folder, or out on its
  // own; a folder with no sub-folders into another (two levels, no more).
  const moveFolderTo = (node) => {
    const isSub = Boolean(subOf(node.folder));
    const rows = [];
    if (isSub) {
      rows.push({
        key: '(own)', label: `A ${folderWord} of its own`, depth: 0, onPick: () => dispatch({ type: 'renamePositionFolder', from: node.folder, to: node.name, ownerId: owner }),
      });
    }
    for (const t of tops) {
      if (t.folder === node.folder || (isSub && t.folder === topOf(node.folder))) continue;
      rows.push({
        key: t.folder,
        label: `Into “${t.name}”`,
        depth: 0,
        onPick: () => dispatch({ type: 'renamePositionFolder', from: node.folder, to: joinFolder(t.folder, node.name), ownerId: owner }),
      });
    }
    setPicking({ title: `Move “${node.name}”…`, rows });
  };
  const arrangeIn = (node) => {
    const own = node.items;
    const subs = node.subs ?? [];
    const sheets = [];
    if (subs.length >= 2) {
      sheets.push({
        label: 'Arrange sub-folders…',
        open: () => setArranging({
          title: `“${node.name}” — sub-folders`,
          noun: 'sub-folder',
          items: subs.map((x) => ({ id: x.folder, name: x.name, sub: `${x.items.length} in it` })),
          onDone: (ids) => dispatch({ type: 'setSettings', settings: withFolderOrder(state.settings, owner, arrangeInOrder(folderOrder, ids)) }),
        }),
      });
    }
    if (own.length >= 2) {
      sheets.push({
        label: own.every(isDrill) ? 'Arrange studies…' : 'Arrange positions…',
        open: () => setArranging({
          title: `“${node.name}”`,
          noun: own.every(isDrill) ? 'study' : 'position',
          items: own.map((x) => ({ id: x.id, name: x.name, sub: isDrill(x) ? 'study' : 'position' })),
          onDone: (ids) => dispatch({ type: 'arrangePositions', ids }),
        }),
      });
    }
    return sheets;
  };
  const sendFolder = (node) => {
    const positions = nodeItems(node);
    if (!positions.length || !scopeStudent) return;
    const n = positions.length;
    if (!window.confirm(`Send all ${n} in “${node.folder}” to ${scopeStudent.name}'s Repertoire Lab? Ones they already have are updated, not added twice.`)) return;
    const who = scopeStudent.name;
    sendToApp(scopeStudent, node.folder, positions, null, {
      sending: `Sending “${node.folder}” to ${who}'s Repertoire Lab…`,
      queued: `“${node.folder}” goes to ${who}'s Repertoire Lab as soon as this device is online.`,
      sent: `Sent “${node.folder}” to ${who}'s Repertoire Lab.`,
      failed: (why) => `“${node.folder}” didn't reach ${who}'s app: ${why}`,
    });
  };
  const folderMenu = (node) => {
    const drills = nodeItems(node).filter(isDrill).length;
    const isSub = Boolean(subOf(node.folder));
    const hasSubs = (node.subs ?? []).length > 0;
    return [
      drills > 0 && { label: `Play all ${drills} ${drills === 1 ? 'study' : 'studies'}`, icon: <PlayIcon size={16} />, onClick: () => playFolder(node.folder) },
      drills > 1 && (() => {
        const { n } = shuffleCount(node);
        return {
          label: n === drills ? `Shuffle all ${drills}…` : `Shuffle ${n} of ${drills}…`,
          icon: <ShuffleIcon size={16} />,
          hint: 'A test: pick the lines taught, then a random order, names hidden',
          onClick: () => shuffleFolder(node.folder),
        };
      })(),
      nodeItems(node).some((p) => done[p.id]) && {
        label: 'Reset the ticks',
        icon: <span aria-hidden="true">✓</span>,
        hint: 'For a new class: the ✓ and mistakes taken off',
        onClick: () => resetTicks(nodeItems(node).map((p) => p.id), `the studies in “${node.name}”`),
      },
      { label: 'Rename…', icon: <PencilIcon size={16} />, onClick: () => renameFolderNamed(node.folder) },
      (isSub || !hasSubs) && tops.length > (isSub ? 0 : 1) && { label: 'Move…', icon: <FolderIcon size={16} />, onClick: () => moveFolderTo(node) },
      ...arrangeIn(node).map((x) => ({ label: x.label, icon: <span aria-hidden="true">≡</span>, onClick: x.open })),
      !isSub && tops.length >= 2 && {
        label: `Arrange ${folderWord}s…`,
        icon: <span aria-hidden="true">≡</span>,
        onClick: () => setArranging({
          title: owner ? `${scopeStudent.name}'s lessons` : 'Folders',
          noun: folderWord,
          items: tops.map((t) => ({ id: t.folder, name: t.name, sub: `${nodeItems(t).length} in it` })),
          // Only this owner's order: a student's lessons are arranged apart
          // from your own folders, and from every other student's.
          onDone: (ids) => dispatch({ type: 'setSettings', settings: withFolderOrder(state.settings, owner, arrangeInOrder(folderOrder, ids)) }),
        }),
      },
      { sep: true },
      {
        label: `Recycle “${node.name}”…`,
        icon: <RecycleIcon size={16} />,
        hint: 'A copy in another lesson — yours or a student’s',
        onClick: () => setRecycling({ sources: nodeItems(node), what: `“${node.folder}”`, root: node.folder }),
      },
      canSendLessons && {
        label: `Send “${node.name}” to ${scopeStudent.name}'s app`,
        icon: <SendIcon size={16} />,
        hint: 'Ones already there are updated',
        onClick: () => sendFolder(node),
      },
    ];
  };

  const savedMenu = selectedPos ? [
    { label: 'Rename', icon: <PencilIcon size={16} />, onClick: renameSaved },
    {
      label: `Move to ${folderWord}`,
      icon: <FolderIcon size={16} />,
      hint: folderOf(selectedPos) || `No ${folderWord}`,
      onClick: () => setFolderPickOpen(true),
    },
    {
      label: 'Recycle…',
      icon: <RecycleIcon size={16} />,
      hint: 'A copy in another lesson — yours or a student’s',
      onClick: () => setRecycling({ sources: [selectedPos], what: `“${selectedPos.name}”` }),
    },
    {
      label: 'Move up',
      icon: <span aria-hidden="true">↑</span>,
      disabled: !canMove(savedPositions, selectedPos.id, -1),
      onClick: () => dispatch({ type: 'movePosition', id: selectedPos.id, dir: -1 }),
    },
    {
      label: 'Move down',
      icon: <span aria-hidden="true">↓</span>,
      disabled: !canMove(savedPositions, selectedPos.id, 1),
      onClick: () => dispatch({ type: 'movePosition', id: selectedPos.id, dir: 1 }),
    },
    { sep: true },
    { label: 'Copy link', icon: <LinkIcon size={16} />, onClick: copyLink },
    { sep: true },
    {
      label: isDrill(selectedPos) ? 'Delete study' : 'Delete position', icon: <TrashIcon size={16} />, danger: true, onClick: deleteSaved,
    },
  ] : [];

  return (
    // One shared drag-and-drop context for the board AND the spare-piece
    // tray below it — react-chessboard sets up its own internal DnD provider
    // per board by default, which would leave a SparePiece dragged from the
    // tray with nowhere connected to land. Wrapping both in the same
    // provider is what lets a drag start in the tray and end on a square.
    <ChessboardDnDProvider {...EDITOR_DND_PROPS}>
    <div className="board-editor">
      <div className="board-editor-stage">
        {/* The switch between what a press on the board means. Beside the
            board rather than in the panel, so it's in reach of the hand
            that's about to draw. */}
        <div className="editor-modes" role="group" aria-label="Board mode">
          <button
            type="button"
            className={`editor-mode${boardMode === 'squares' ? ' active' : ''}`}
            aria-pressed={boardMode === 'squares'}
            title="Squares: right-click or hold a square to see its name"
            onClick={() => changeMode('squares')}
          >
            <TargetIcon size={18} />
            <span>Squares</span>
          </button>
          <button
            type="button"
            className={`editor-mode${drawing ? ' active' : ''}`}
            aria-pressed={drawing}
            title="Draw: drag from one square to another for an arrow, or tap a square to highlight it"
            onClick={() => changeMode('draw')}
          >
            <PencilIcon size={18} />
            <span>Draw</span>
          </button>
          <button
            type="button"
            className={`editor-mode${trainer ? ' active' : ''}`}
            aria-pressed={trainer}
            title="Move Trainer: record a line, with comments and hints — a study for students to play back from memory"
            onClick={() => changeMode('trainer')}
          >
            <CapIcon size={18} />
            <span>Move Trainer</span>
          </button>
          {trainer && (
            <button
              type="button"
              className={`editor-mode editor-eye${playing ? ' active' : ''}`}
              aria-pressed={playing}
              disabled={line.fens.length < 2}
              title={line.fens.length < 2 ? 'Record a move first' : playing ? 'Back to recording' : 'Preview: play the line as the student will'}
              onClick={togglePlay}
            >
              <EyeIcon size={18} />
              <span>Preview</span>
            </button>
          )}
          {drawing && (
            <div className="editor-pens" role="group" aria-label="Pen colour">
              {PENS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  className={`pen${drawColor === p.value ? ' active' : ''}`}
                  style={{ background: p.value }}
                  title={p.name}
                  aria-label={`${p.name} pen`}
                  onClick={() => setDrawColor(p.value)}
                />
              ))}
            </div>
          )}
          {hasMarks && !trainer && (
            <button
              type="button"
              className="editor-mode editor-clear"
              title="Clear every arrow and highlight"
              onClick={clearMarks}
            >
              <span aria-hidden="true">✕</span>
              <span>Clear</span>
            </button>
          )}
        </div>
      <div
        className={`board-editor-board${penOn ? ' drawing' : ''}${trainer ? ' trainer' : ''}`}
        // In Draw mode the finger is a pen: the page mustn't scroll under it.
        style={{ width: boardWidth, touchAction: penOn ? 'none' : undefined }}
        // Squares mode — touch has no right button, so a press that stays
        // still for half a second names the square instead. Any movement
        // cancels it — that's a piece being dragged, not a question about the
        // square. Draw mode — the press is the start of an arrow.
        // Trainer — the board is for moves (its pen is Draw's).
        onPointerDown={penOn ? onDrawPointerDown : trainer ? undefined : onPressStart}
        onPointerMove={penOn || trainer ? undefined : onPressMove}
        onPointerUp={penOn ? onDrawPointerUp : trainer ? undefined : endPress}
        onPointerCancel={penOn ? () => setDrawFrom(null) : trainer ? undefined : endPress}
        onPointerLeave={penOn ? () => setDrawFrom(null) : trainer ? undefined : endPress}
        // The right-click half. react-chessboard has an onSquareRightClick of
        // its own, but it only fires when its mousedown has re-rendered before
        // the mouseup arrives — press and release inside one frame and the
        // callback is silently skipped. contextmenu fires either way, and the
        // square under the pointer is a hit-test away, so this owes the
        // library nothing. It already preventDefaults on the square itself;
        // the event still bubbles here. In Draw mode the right button draws
        // (see onDrawPointerDown), so the menu is simply kept away.
        onContextMenu={(e) => {
          const square = squareFromPoint(e.clientX, e.clientY);
          if (!square) return;
          e.preventDefault();
          if (!penOn && !trainer) flashSquare(square);
        }}
      >
        {trainer ? (
          <>
            <Board
              id="drill"
              position={trainerFen ?? fen}
              boardOrientation={orientation}
              onPieceDrop={onTrainerDrop}
              onSquareClick={onTrainerClick}
              onPieceDragBegin={(piece, square) => setPickedSquare(square)}
              onPieceDragEnd={() => setPickedSquare(null)}
              onPromotionCheck={() => false}
              arePiecesDraggable={trainerCanMove}
              isDraggablePiece={liftsTurn}
              // A finger on a piece lifts it — never a hold to draw (Trainer's pen draws).
              liftFirst
              customSquareStyles={trainerStyles}
              lastMove={playing ? play.lastMove : line.played[shownPly - 1] ?? null}
              animationDuration={180}
              ownArrows={false}
              boardWidth={boardWidth}
            />
            <BoardArrows arrows={playing ? play.arrows : shownMarks.arrows} boardWidth={boardWidth} orientation={orientation} />
            {state.settings.showLegalMoves !== false && trainerGame && trainerCanMove && (
              <LegalDots game={trainerGame} square={pickedSquare} boardWidth={boardWidth} orientation={orientation} boardId="drill" />
            )}
            {pendingPromotion && (
              <PromotionPicker
                square={pendingPromotion.to}
                color={pendingPromotion.color}
                boardWidth={boardWidth}
                orientation={orientation}
                onPick={(piece) => commitTrainer(pendingPromotion.from, pendingPromotion.to, piece)}
                onCancel={() => setPendingPromotion(null)}
              />
            )}
          </>
        ) : (
        <>
        <Board
          id="board-editor"
          position={map}
          boardOrientation={orientation}
          onSquareClick={drawing ? undefined : onSquareClick}
          onPieceDrop={onPieceDrop}
          onPieceDropOffBoard={onPieceDropOffBoard}
          onSparePieceDrop={onSparePieceDrop}
          dropOffBoardAction="trash"
          arePiecesDraggable={!drawing}
          customSquareStyles={squareStyles}
          // No such thing as a promotion here — a pawn dragged to the back
          // rank just sits there as a pawn until you swap it by hand.
          onPromotionCheck={() => false}
          // Placing a piece isn't a move — react-chessboard's own diffing
          // between position objects can misread two unrelated placements
          // (say, a king dropped on e1 right after one on e8) as one piece
          // sliding between them, animating a piece across the board that
          // was never actually there. Instant placement sidesteps that.
          animationDuration={0}
          // This board runs its own pen (the Draw mode beside it) — Board's
          // right-drag arrows would fight the square-name gesture, and its
          // overlay's pointer handling would get in the way of dragging
          // pieces off the board.
          ownArrows={false}
          // Pieces here come in from the tray and go out to the bin — the
          // board library's own drag-and-drop, which this board keeps (the
          // others carry their pieces themselves: components/useCarry).
          nativeDrag
          boardWidth={boardWidth}
        />
        <BoardArrows arrows={marks.arrows} boardWidth={boardWidth} orientation={orientation} />
        </>
        )}
      </div>
      </div>

      <div className="board-editor-panel">
        {trainer && (playing ? (
          <DrillPlayPanel
            play={play}
            name={shuffling ? `Study ${runAt + 1} of ${shuffleRun.ids.length}` : savedDrillShown ? selectedPos.name : ''}
            hideNames={shuffling}
            finale={runDone ? {
              text: `All ${shuffleRun.ids.length} done — ${runMistakes === 0 ? 'not one mistake!' : `${runMistakes} mistake${runMistakes === 1 ? '' : 's'} in all`}`,
              actions: [
                {
                  label: 'Shuffle again',
                  primary: true,
                  onClick: () => startShuffle(shuffleRun.folder, shuffleRun.ids.map((id) => allPositions.find((p) => p.id === id)).filter(Boolean)),
                },
                { label: 'Pick again…', onClick: () => shuffleFolder(shuffleRun.folder) },
              ],
            } : null}
            place={playPlace}
            side={side}
            startFen={baseSnapshot}
            nextName={nextUp?.name ?? ''}
            onNext={nextUp ? playNext : null}
            onExit={togglePlay}
            exitLabel={selectedPos?.received ? 'See the moves' : 'Back to recording'}
            onFlip={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
          />
        ) : (
          <DrillRecordPanel
            studyName={savedDrillShown || (selectedPos && isDrill(selectedPos)) ? selectedPos.name : ''}
            onRename={selectedPos ? renameSaved : null}
            onDelete={selectedPos ? deleteSaved : null}
            onFlip={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
            startFen={baseSnapshot}
            line={line}
            ply={shownPly}
            onPly={goPly}
            notes={notes}
            onNote={onNote}
            side={side}
            onSide={pickSide}
            canUndo={undoStack.current.length > 0}
            onUndo={undoLine}
            onCut={cutLine}
            pen={trainerPen}
            onPen={(on) => { setTrainerPen(on); setDrawFrom(null); setPickedSquare(null); }}
            penColor={drawColor}
            onPenColor={setDrawColor}
            onClearMarks={clearMarks}
            onPlay={togglePlay}
            playable={line.fens.length > 1}
          />
        ))}
        {!trainer && (<>
        <div className="editor-palette">
          {['w', 'b'].map((color) => (
            <div key={color} className="editor-palette-row">
              {PALETTE.map((type) => {
                const code = `${color}${type}`;
                return (
                  <button
                    key={code}
                    className={`editor-piece${held === code ? ' active' : ''}`}
                    title={`${code} — click to hold and tap a square, or drag it straight onto the board`}
                    onClick={() => setHeld(held === code ? null : code)}
                  >
                    {/* SparePiece supplies the drag; the button around it still
                        supplies the click — a drag that never leaves the piece
                        doesn't fire the click, so tapping still just holds it. */}
                    <SparePiece piece={code} width={30} dndId="board-editor" customPieceJSX={pieces[code]} />
                  </button>
                );
              })}
            </div>
          ))}
          <button
            className={`editor-piece editor-erase${held === 'erase' ? ' active' : ''}`}
            title="Erase — tap a square to clear it"
            onClick={() => setHeld(held === 'erase' ? null : 'erase')}
          >
            ✕
          </button>
        </div>

        <div className="editor-row">
          <button className="small" onClick={clearBoard}>Clear board</button>
          <button className="small" onClick={resetBoard}>Starting position</button>
          <button className="small ghost" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}>
            <ShuffleIcon size={14} /> Flip
          </button>
        </div>

        <div className="editor-row">
          <span className="editor-label">To move</span>
          <button className={`small${sideToMove === 'w' ? ' primary' : ''}`} onClick={() => setSideToMove('w')}>White</button>
          <button className={`small${sideToMove === 'b' ? ' primary' : ''}`} onClick={() => setSideToMove('b')}>Black</button>
        </div>

        <div className="editor-row">
          <span className="editor-label">Castling</span>
          {[['K', 'O-O (White)'], ['Q', 'O-O-O (White)'], ['k', 'O-O (Black)'], ['q', 'O-O-O (Black)']].map(([key, label]) => (
            <label key={key} className="editor-check">
              <input
                type="checkbox"
                checked={castling[key]}
                onChange={(e) => setCastling((c) => ({ ...c, [key]: e.target.checked }))}
              />
              {label}
            </label>
          ))}
        </div>

        <div className="editor-presets">
          <span className="editor-label">Quick setups</span>
          <div className="editor-row">
            <button className={`small ghost${activeSetup === SLUG_OF_PRESET.pawnRace ? ' active' : ''}`} onClick={() => loadPreset('pawnRace')}>Pawn race</button>
            <button className={`small ghost${activeSetup === SLUG_OF_PRESET.tomAndJerry ? ' active' : ''}`} onClick={() => loadPreset('tomAndJerry')}>Tom &amp; Jerry</button>
            <button className={`small ghost${activeSetup === SLUG_OF_PRESET.halfwayChess ? ' active' : ''}`} onClick={() => loadPreset('halfwayChess')}>Halfway Chess</button>
            <button className={`small ghost${activeSetup === SLUG_OF_PRESET.almostChess ? ' active' : ''}`} onClick={() => loadPreset('almostChess')}>Almost Chess</button>
            <button className={`small ghost${activeSetup === SLUG_OF_PRESET.kingsideBoth ? ' active' : ''}`} onClick={() => loadPreset('kingsideBoth')}>Kingside castled</button>
            <button className={`small ghost${activeSetup === SLUG_OF_PRESET.queensideBoth ? ' active' : ''}`} onClick={() => loadPreset('queensideBoth')}>Queenside castled</button>
          </div>
          <div className="editor-row">
            <span className="muted-note">Opposite castling —</span>
            <select value={oppositeSide} onChange={(e) => setOppositeSide(e.target.value)}>
              <option value="wK">White kingside / Black queenside</option>
              <option value="wQ">White queenside / Black kingside</option>
            </select>
            <button
              className="small ghost"
              onClick={() => loadPreset(oppositeSide === 'wK' ? 'oppositeWKbQ' : 'oppositeWQbK')}
            >
              Load
            </button>
          </div>
        </div>

        <div className="editor-fen-row">
          <input
            type="text"
            placeholder={fen}
            value={fenInput}
            onChange={(e) => { setFenInput(e.target.value); setFenError(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter') applyFenInput(); }}
          />
          <button className="small" onClick={applyFenInput}>Set FEN</button>
        </div>
        {fenError && <span className="muted-note editor-fen-error">{fenError}</span>}
        </>)}

        {/* (Not while a drill is played: that's the student's screen.) */}
        {!(trainer && playing) && (
        <div className="editor-row">
          <button className="small" onClick={openSave}>{asDrill ? 'Save study…' : 'Save position…'}</button>
          {recordedMoves.length > 0 && !trainer && (
            <span className="muted-note" title="Dragged as legal moves since the last setup action — these go to Analysis as a real, steppable line">
              {recordedMoves.length} move{recordedMoves.length === 1 ? '' : 's'} recorded
            </span>
          )}
          <span style={{ flex: 1 }} />
          {onCalc && (
            <button
              type="button"
              className="small calc-toggle"
              // To the analysis board with the calculator on: the count from
              // this set-up, through any moves recorded on it.
              title={`Capture Calculator${calcKey ? ` (${calcKey})` : ''}: count the material through a run of captures from this position, on the analysis board`}
              onClick={() => onCalc(snapshot())}
            >
              Capture Calculator
            </button>
          )}
          <button
            className="small primary"
            onClick={() => onSendToAnalysis(snapshot())}
          >
            <MonitorIcon size={14} /> Send to analysis
          </button>
        </div>
        )}
        {saveOpen && !(trainer && playing) && (
          <div className="editor-save">
            <div className="editor-row">
              <input
                type="text"
                placeholder={asDrill ? 'e.g. Italian — Fried Liver' : 'e.g. Rook endgame — 4 vs 3 same side'}
                value={posName}
                onChange={(e) => setPosName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') savePosition(); }}
              />
              <button className="small primary" disabled={!posName.trim()} onClick={savePosition}>Save</button>
            </div>
            {saveHint && <p className="muted-note editor-save-hint">{saveHint}</p>}
            <div className="editor-folder-chips" role="radiogroup" aria-label={owner ? 'Lesson' : 'Folder'}>
              <span className="editor-label">{owner ? `${scopeStudent.name}'s lesson` : 'Folder'}</span>
              {tops.map((t) => (
                <button
                  key={t.folder}
                  type="button"
                  role="radio"
                  aria-checked={newFolder === null && topOf(saveFolder) === t.folder}
                  className={`folder-chip${newFolder === null && topOf(saveFolder) === t.folder ? ' on' : ''}`}
                  onClick={() => { setSaveFolder(t.folder); setNewFolder(null); setNewSub(null); }}
                >
                  {t.name}
                </button>
              ))}
              <button
                type="button"
                role="radio"
                aria-checked={newFolder === null && !saveFolder}
                className={`folder-chip${newFolder === null && !saveFolder ? ' on' : ''}`}
                onClick={() => { setSaveFolder(''); setNewFolder(null); setNewSub(null); }}
              >
                No {folderWord}
              </button>
              {newFolder === null ? (
                <button type="button" className="folder-chip new" onClick={() => { setNewFolder(''); setNewSub(null); }}>
                  + New {folderWord}
                </button>
              ) : (
                <input
                  type="text"
                  className="folder-chip-input"
                  placeholder={`New ${folderWord} name`}
                  autoFocus
                  value={newFolder}
                  onChange={(e) => setNewFolder(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') savePosition();
                    if (e.key === 'Escape') setNewFolder(null);
                  }}
                />
              )}
            </div>
            {/* The folder picked: in it, or in one of its sub-folders. */}
            {newFolder === null && topOf(saveFolder) && (
              <div className="editor-folder-chips editor-sub-chips" role="radiogroup" aria-label={`In “${topOf(saveFolder)}”`}>
                <span className="editor-label">In {topOf(saveFolder)}</span>
                <button
                  type="button"
                  role="radio"
                  aria-checked={newSub === null && !subOf(saveFolder)}
                  className={`folder-chip${newSub === null && !subOf(saveFolder) ? ' on' : ''}`}
                  onClick={() => { setSaveFolder(topOf(saveFolder)); setNewSub(null); }}
                >
                  {topOf(saveFolder)} itself
                </button>
                {(findNode(tree, topOf(saveFolder))?.subs ?? []).map((x) => (
                  <button
                    key={x.folder}
                    type="button"
                    role="radio"
                    aria-checked={newSub === null && saveFolder === x.folder}
                    className={`folder-chip${newSub === null && saveFolder === x.folder ? ' on' : ''}`}
                    onClick={() => { setSaveFolder(x.folder); setNewSub(null); }}
                  >
                    {x.name}
                  </button>
                ))}
                {newSub === null ? (
                  <button type="button" className="folder-chip new" onClick={() => setNewSub('')}>+ New sub-folder</button>
                ) : (
                  <input
                    type="text"
                    className="folder-chip-input"
                    placeholder="Sub-folder name, e.g. Fried Liver"
                    autoFocus
                    value={newSub}
                    onChange={(e) => setNewSub(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') savePosition();
                      if (e.key === 'Escape') setNewSub(null);
                    }}
                  />
                )}
              </div>
            )}
          </div>
        )}

        {/* Whose saved positions are open: yours, or one student's lessons —
            the Library's switch, here. Only once there's a student to switch
            to; without one the editor is exactly as it always was. */}
        {students.length > 0 && (
          <div className="tabs editor-scope" role="group" aria-label="Whose saved positions">
            <button type="button" className={owner ? '' : 'active'} aria-pressed={!owner} onClick={() => changeScope('me')}>
              My positions
            </button>
            <select
              className={owner ? 'active' : ''}
              value={owner ?? ''}
              title="A student's lessons — positions filed for them, to teach from or send to their app"
              aria-label="A student's lessons"
              onChange={(e) => changeScope(e.target.value)}
            >
              <option value="" disabled>Student's lessons…</option>
              {students.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
            </select>
          </div>
        )}
        {owner && savedPositions.length === 0 && (
          <p className="muted-note editor-scope-empty">
            Nothing in {scopeStudent.name}'s lessons yet. Save a position while their lessons are open and
            it's filed for them — or open one of yours and choose Recycle… from its ⋯ menu.
          </p>
        )}
        {savedPositions.length > 0 && (
          <div className="editor-row editor-saved-row">
            <span className="editor-label">{owner ? `${scopeStudent.name}'s lessons` : savedPositions.some(isDrill) ? 'Studies & positions' : 'Saved positions'}</span>
            {selectedPos && !shuffling && <span className="lib-current" title={selectedPos.name}>{selectedPos.name}</span>}
            {savedDirty && (
              <button
                className="small primary"
                title="Save the board as it is now — pieces, arrows and highlights — to this saved position"
                onClick={updateSaved}
              >
                Update
              </button>
            )}
            {/* Everything else about the open position lives behind this —
                rename, folders, Recycle, order, its link, delete — so the
                editor's own row stays the dropdown and nothing more. */}
            {selectedPos && <MoreMenu items={savedMenu} title={selectedPos.name} label="Saved position actions" />}
            {linkCopied && <span className="muted-note editor-copied" aria-live="polite">Link copied</span>}
          </div>
        )}
        {shuffling && (
          <div className="lib-hidden" role="status">
            <ShuffleIcon size={16} />
            <span>
              Shuffling <strong>{shuffleRun.folder || 'studies'}</strong> — the list is hidden, so a name can't give the line away.
            </span>
            <button type="button" className="small" onClick={togglePlay}>Stop</button>
          </div>
        )}
        {savedPositions.length > 0 && !shuffling && (
          <PositionLibrary
            tree={tree}
            ownerKey={owner ?? 'me'}
            selectedId={selectedPosId}
            done={done}
            folderWord={folderWord}
            onOpen={(p) => openPosition(p)}
            onPlay={(p) => playDrill(p)}
            onPlayFolder={playFolder}
            onShuffleFolder={shuffleFolder}
            shuffleCount={shuffleCount}
            onResetTicks={() => resetTicks(savedPositions.map((p) => p.id), 'every study here')}
            onRename={renameSaved}
            onDelete={deleteSaved}
            folderMenu={folderMenu}
          />
        )}
      </div>
    </div>
    {/* Fixed to the viewport, not the board, so it lands in the middle of the
        screen wherever the board happens to sit — and keyed on the timestamp
        so asking for the same square twice replays the pop. */}
    {squareName && (
      <div className="square-flash" key={squareName.at} aria-live="polite">
        <span>{squareName.square}</span>
      </div>
    )}
    {/* Folders, a folder's sub-folders, or its drills, dragged into place —
        the same sheet a chapter's lines are rearranged in. */}
    {arranging && (
      <ReorderSheet
        title={arranging.title}
        noun={arranging.noun}
        sortByMoves={false}
        items={arranging.items}
        onClose={() => setArranging(null)}
        onDone={(ids) => { arranging.onDone(ids); setArranging(null); }}
      />
    )}
    {/* Where a folder goes (its ⋯ → Move…). */}
    {picking && createPortal(
      <div className="sheet-scrim" onClick={() => setPicking(null)}>
        <div className="sheet" role="menu" onClick={(e) => e.stopPropagation()}>
          <div className="sheet-grip" aria-hidden="true" />
          <div className="sheet-title">{picking.title}</div>
          <div className="sheet-rows">
            {picking.rows.length === 0 && <p className="muted-note">There's no other {folderWord} to put it in yet.</p>}
            {picking.rows.map((r) => (
              <button key={r.key} type="button" role="menuitem" className="sheet-row" onClick={() => { setPicking(null); r.onPick(); }}>
                <span className="sheet-icon"><FolderIcon size={16} /></span>
                <span className="sheet-label">{r.label}</span>
              </button>
            ))}
          </div>
          <button type="button" className="sheet-cancel" onClick={() => setPicking(null)}>Cancel</button>
        </div>
      </div>,
      document.body,
    )}
    {/* Before a Shuffle: which studies it takes. */}
    {pickNode && (
      <ShufflePickSheet
        key={`${shufflePick.ownerId ?? ''}|${shufflePick.folder}`}
        node={pickNode}
        picks={picksOf(state.settings)}
        onStart={pickStart}
        onClose={() => setShufflePick(null)}
      />
    )}
    {/* Move to folder: the same bottom sheet as the ⋯ menu it comes from. */}
    {folderPickOpen && selectedPos && createPortal(
      <div className="sheet-scrim" onClick={() => setFolderPickOpen(false)}>
        <div className="sheet" role="menu" onClick={(e) => e.stopPropagation()}>
          <div className="sheet-grip" aria-hidden="true" />
          <div className="sheet-title">Move “{selectedPos.name}” to…</div>
          <div className="sheet-rows">
            {tops.map((t) => (
              <React.Fragment key={t.folder}>
                <div className="sheet-row-pair">
                  <button type="button" role="menuitem" className="sheet-row" onClick={() => fileInto(t.folder)}>
                    <span className="sheet-icon"><FolderIcon size={16} /></span>
                    <span className="sheet-label">{t.name}</span>
                    {folderOf(selectedPos) === t.folder && <span className="sheet-check" aria-label="current">✓</span>}
                  </button>
                  <button type="button" className="sheet-add" title={`New sub-folder in “${t.name}”`} aria-label={`New sub-folder in “${t.name}”`} onClick={() => fileIntoNew(t.folder)}>+</button>
                </div>
                {t.subs.map((x) => (
                  <button key={x.folder} type="button" role="menuitem" className="sheet-row sheet-row-sub" onClick={() => fileInto(x.folder)}>
                    <span className="sheet-icon"><FolderIcon size={14} /></span>
                    <span className="sheet-label">{x.name}</span>
                    {folderOf(selectedPos) === x.folder && <span className="sheet-check" aria-label="current">✓</span>}
                  </button>
                ))}
              </React.Fragment>
            ))}
            <button type="button" role="menuitem" className="sheet-row" onClick={() => fileInto('')}>
              <span className="sheet-icon" />
              <span className="sheet-label">No {folderWord}</span>
              {!folderOf(selectedPos) && <span className="sheet-check" aria-label="current">✓</span>}
            </button>
            <div className="sheet-sep" role="separator" />
            <button type="button" role="menuitem" className="sheet-row" onClick={() => fileIntoNew()}>
              <span className="sheet-icon">+</span>
              <span className="sheet-label">New {folderWord}…</span>
            </button>
          </div>
          <button type="button" className="sheet-cancel" onClick={() => setFolderPickOpen(false)}>Cancel</button>
        </div>
      </div>,
      document.body,
    )}
    {/* Recycle: a copy of the open position — or its whole lesson — into
        one of your own folders or a student's lesson. */}
    {recycling && (
      <RecycleSheet
        sources={recycling.sources}
        what={recycling.what}
        root={recycling.root ?? null}
        students={students}
        me={me}
        onClose={() => setRecycling(null)}
        onDone={afterRecycle}
      />
    )}
    {/* Where it went — with a way straight there — and, when it was sent on
        to a student's app, how that went, with Try again if it didn't. */}
    {recycled && createPortal(
      <div className="coach-toast recycle-toast" role="status">
        <span>{recycled.text}</span>
        {recycled.retry && (
          <button type="button" className="small primary" onClick={recycled.retry}>Try again</button>
        )}
        {recycled.firstId && (
          <button type="button" className={`small${recycled.retry ? '' : ' primary'}`} onClick={openRecycled}>Open</button>
        )}
        <button type="button" className="small ghost" onClick={closeRecycled}>OK</button>
      </div>,
      document.body,
    )}
    </ChessboardDnDProvider>
  );
}
