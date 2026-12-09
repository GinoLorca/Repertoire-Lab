import React, { useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import Board from './Board';
import { lineFens } from '../lib/pgn';
import { lastMoveOf, PICKED_STYLE } from '../lib/legalMoves';
import { suitPick } from '../lib/suitMarks';
import { skinId } from '../lib/skins';
import { pieceStyleOf } from '../lib/pieceStyles';
import { useStore } from '../store';
import { useBackGuard } from '../lib/backGuard';
import {
  mergeVariations, moveNumberAt, isWhiteAt, runToNextBranch, treeMove, treeTargets, startGroups,
} from '../lib/repertoireTree';
import { START_FEN, moveNumberLabel } from '../lib/startPos';
import {
  PrevIcon, SkipStartIcon, StarIcon, CheckIcon, ClockIcon, PlayIcon, MonitorIcon,
} from './Icons';
import { isDue, isPracticed } from '../lib/srs';
import useMoveSound from './useMoveSound';

// Walks the chapter as one tree instead of a list of lines: play a move, see
// which of your variations still run through it, and watch them peel off at
// each branch until a single line is left.
export default function TreeBrowser({
  chapter, orientation, onClose, onOpenVariation, onAnalyze,
}) {
  // A chapter whose lines start from more than one position (the normal start
  // and a course's set-up positions) is one tree per start, picked above it.
  const groups = useMemo(() => startGroups(chapter.variations), [chapter.variations]);
  const [groupKey, setGroupKey] = useState(null);
  const group = groups.find((g) => g.key === groupKey) ?? groups[0] ?? { key: 'start', startFen: null, variations: [] };
  const startFen = group.startFen || START_FEN;
  const setUps = groups.filter((g) => g.startFen);
  const tree = useMemo(() => mergeVariations(group.variations), [group.variations]);
  // Nodes from the root down to where the board is standing.
  const [path, setPath] = useState([]);
  useBackGuard(true, onClose);

  const node = path.length ? path[path.length - 1] : tree;
  const sans = path.map((n) => n.san);
  // A move played on it, or a step forward, sounds (another set-up: quiet).
  useMoveSound(sans.length, (i) => sans[i], groupKey);
  const fen = useMemo(() => lineFens(sans, startFen).slice(-1)[0], [sans.join(' '), startFen]); // eslint-disable-line react-hooks/exhaustive-deps
  const byId = useMemo(
    () => Object.fromEntries(chapter.variations.map((v) => [v.id, v])),
    [chapter.variations],
  );

  // Moves are played on the board too, not only picked from the list: drag
  // a piece, or tap it and then where it goes. A move the chapter has takes
  // you down that branch; one it hasn't snaps back, saying what it plays
  // (lib/repertoireTree.js treeMove).
  const [picked, setPicked] = useState(null);
  const [offBook, setOffBook] = useState(null);
  // Every way of moving through the tree clears what was about the last
  // position — a picked piece, the "isn't in this chapter" note.
  const jump = (next) => { setPicked(null); setOffBook(null); setPath(next); };
  const go = (child) => jump([...path, child]);
  const back = () => jump(path.slice(0, -1));
  const turn = useMemo(() => new Chess(fen).turn(), [fen]);
  const play = (from, to) => {
    const result = treeMove(Chess, node, fen, path.length, from, to);
    if (!result) return false;
    if (result.child) { go(result.child); return true; }
    const { san, theirs } = result.offBook;
    setOffBook(theirs.length
      ? `${san} isn’t in this chapter — here it plays ${theirs.join(' or ')}.`
      : `${san} isn’t in this chapter — every line here ends at this position.`);
    setPicked(null);
    return false;
  };
  const onSquareClick = (square) => {
    const game = new Chess(fen);
    if (picked) {
      if (picked === square) { setPicked(null); return; }
      if (game.moves({ square: picked, verbose: true }).some((m) => m.to === square)) { play(picked, square); return; }
    }
    const piece = game.get(square);
    setPicked(piece && piece.color === turn ? square : null);
  };
  // Where the picked piece can go and stay in the chapter.
  const squareStyles = useMemo(() => {
    if (!picked) return undefined;
    const out = { [picked]: { ...PICKED_STYLE } };
    for (const sq of treeTargets(Chess, node, fen, picked)) {
      out[sq] = { boxShadow: 'inset 0 0 0 4px rgba(46, 204, 113, 0.85)' };
    }
    return out;
  }, [picked, fen, node]);
  // Court Cards marks the pick with its piece's suit (lib/suitMarks.js): the
  // frame and the suit on its square. Its targets here are the chapter's
  // moves, marked in green, so no pips or corners. Other themes: nothing.
  // (The Card Crown set prints its own suits: the set goes with the pick.)
  const { state } = useStore();
  const suitedSkin = skinId(state.settings) === 'cards';
  const suitSet = suitedSkin ? pieceStyleOf(state.settings) : null;
  const cardsPick = useMemo(
    () => (suitedSkin && picked ? suitPick(new Chess(fen), picked, { captures: false, set: suitSet }) : null),
    [suitedSkin, suitSet, picked, fen],
  );

  // Down a forced run in one go: everything up to the next real decision.
  const skipAhead = () => {
    const run = runToNextBranch(node);
    if (run.length) jump([...path, ...run]);
  };

  React.useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return;
      if (e.key === 'ArrowLeft') back();
      else if (e.key === 'ArrowRight') { if (node.children[0]) go(node.children[0]); }
      else if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [node, onClose]);

  // Sized for both directions: on a phone, or a phone on its side, a board as
  // wide as the screen allows could run off the bottom — and it's the board
  // that plays the moves now.
  const narrow = window.innerWidth < 800;
  const boardWidth = Math.max(200, Math.min(
    460,
    narrow ? window.innerWidth - 64 : window.innerWidth - 140,
    window.innerHeight - (narrow ? 150 : 120),
  ));
  const downOnBackdrop = React.useRef(false);
  const total = tree.lines.length;

  return (
    <div
      className="viewer-overlay"
      onPointerDown={(e) => { downOnBackdrop.current = e.target === e.currentTarget; }}
      // A piece dragged off the board and let go over the backdrop isn't a
      // tap on it — only a press that began there closes the tree.
      onClick={(e) => { if (e.target === e.currentTarget && downOnBackdrop.current) onClose(); }}
    >
      <div className={`viewer-panel${narrow ? ' stacked' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="viewer-board">
          <Board
            id="tree-browser"
            position={fen}
            lastMove={lastMoveOf(Chess, sans, sans.length, startFen)}
            boardOrientation={orientation}
            isDraggablePiece={({ piece }) => piece[0] === turn}
            onPieceDragBegin={(piece, square) => { setOffBook(null); setPicked(square); }}
            onPieceDragEnd={() => setPicked(null)}
            onPieceDrop={(from, to) => play(from, to)}
            onPromotionCheck={() => false}
            onSquareClick={onSquareClick}
            customSquareStyles={squareStyles}
            suitPick={cardsPick}
            boardWidth={boardWidth}
          />
          <div className="viewer-controls" style={{ marginTop: 12 }}>
            <button title="Back to the start" disabled={!path.length} onClick={() => jump([])}>
              <SkipStartIcon size={17} />
            </button>
            <button title="Back one move (←)" disabled={!path.length} onClick={back}>
              <PrevIcon size={17} />
            </button>
            <span className="book-count">
              {node.lines.length} of {total} line{total === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        <div className="viewer-side">
          <div className="viewer-title">
            <h3 style={{ flex: 1 }}>Browse tree</h3>
            {onAnalyze && (
              <button
                className="small ghost"
                // A set-up position is worth analysing before any move.
                disabled={sans.length === 0 && !group.startFen}
                title="Open this position on the analysis board"
                onClick={() => onAnalyze(sans, group.startFen)}
              >
                <MonitorIcon size={15} /> Analyze
              </button>
            )}
          </div>

          {groups.length > 1 && (
            <div className="tb-starts" role="tablist" aria-label="Where the lines start">
              {groups.map((g) => (
                <button
                  key={g.key}
                  type="button"
                  role="tab"
                  aria-selected={g.key === group.key}
                  className={`small${g.key === group.key ? ' primary' : ' ghost'}`}
                  onClick={() => { setGroupKey(g.key); jump([]); }}
                >
                  {g.startFen
                    ? `Set-up position${setUps.length > 1 ? ` ${setUps.indexOf(g) + 1}` : ''} · ${moveNumberLabel(0, g.startFen, '…')}`
                    : 'From the start'}
                  <span className="tb-starts-count"> · {g.variations.length}</span>
                </button>
              ))}
            </div>
          )}

          {/* The moves played to get here — click any of them to stand there
              again, the way the breadcrumb of a folder works. */}
          <div className="tree-path">
            <span
              className={`tb-crumb${path.length === 0 ? ' current' : ''}`}
              onClick={() => jump([])}
            >
              {group.startFen ? 'Set-up position' : 'Start'}
            </span>
            {path.map((n, i) => (
              <span
                key={n.key}
                className={`tb-crumb${i === path.length - 1 ? ' current' : ''}`}
                onClick={() => jump(path.slice(0, i + 1))}
              >
                {isWhiteAt(i + 1, startFen)
                  ? <span className="mvnum">{moveNumberAt(i + 1, startFen)}.</span>
                  : i === 0 && <span className="mvnum">{moveNumberAt(i + 1, startFen)}…</span>}
                {n.san}
              </span>
            ))}
          </div>

          {offBook && <div className="tb-offbook" role="status">{offBook}</div>}

          <div className="tree-body">
            {node.children.length > 0 && (
              <>
                <div className="tb-heading">
                  {node.children.length === 1 ? 'Continues with' : `${node.children.length} continuations`}
                </div>
                {node.children.map((child) => {
                  const only = child.lines.length === 1 ? byId[child.lines[0]] : null;
                  return (
                    <button key={child.key} className="tb-move" onClick={() => go(child)}>
                      <span className="tb-san">
                        {isWhiteAt(path.length + 1, startFen)
                          ? <span className="mvnum">{moveNumberAt(path.length + 1, startFen)}.</span>
                          : <span className="mvnum">{moveNumberAt(path.length + 1, startFen)}…</span>}
                        {child.san}
                      </span>
                      <span className="tb-meta">
                        {only ? only.name : `${child.lines.length} lines`}
                      </span>
                    </button>
                  );
                })}
                {node.children.length === 1 && runToNextBranch(node).length > 1 && (
                  <button className="small ghost tb-skip" onClick={skipAhead}>
                    Skip the forced moves — {runToNextBranch(node).length} to the next branch
                  </button>
                )}
              </>
            )}

            {node.ends.length > 0 && (
              <>
                <div className="tb-heading">
                  {node.children.length > 0 ? 'Also ends here' : 'Line complete'}
                </div>
                {node.ends.map((id) => {
                  const v = byId[id];
                  if (!v) return null;
                  return (
                    <div key={id} className="tb-end">
                      <span className="tb-end-name">
                        {v.starred && <StarIcon size={13} filled />}
                        {v.name}
                      </span>
                      {isPracticed(v) && !isDue(v) && <span className="practiced-pill"><CheckIcon size={12} /> practiced</span>}
                      {isDue(v) && <span className="due-pill"><ClockIcon size={12} /> due</span>}
                      {onOpenVariation && (
                        <button className="small" onClick={() => onOpenVariation(v.id)}>
                          <PlayIcon size={13} /> Open
                        </button>
                      )}
                    </div>
                  );
                })}
              </>
            )}

            {node.children.length === 0 && node.ends.length === 0 && (
              <div className="muted-note">Nothing goes on from here.</div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button className="primary" onClick={onClose}>Close</button>
          </div>
        </div>
      </div>
    </div>
  );
}
