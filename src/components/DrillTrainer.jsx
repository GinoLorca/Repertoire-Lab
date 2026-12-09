// The Board Editor's move trainer (its Trainer mode): the parts that aren't
// the editor's own board.
//
//   useDrillPlay      a drill played back — the eye (Lichess's "Preview"):
//                     the student plays their side, the other side's moves
//                     are played for them, a wrong move goes back
//   DrillMoves        the recorded line, a button a move
//   DrillRecordPanel  what's written while recording: who the student plays,
//                     the line, a comment and a hint for the position shown,
//                     drawing on it
//   DrillPlayPanel    what the student reads while playing it back
//
// The rules are lib/drills.js; the board and the saving are BoardEditor's.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  lineOf, studentMoves, judgeMove, markDone, marksAt, noteAt, studentMoveCount, sideOf,
} from '../lib/drills';
import { playEventSound } from '../lib/sound';
import { PENS } from '../lib/shortcuts';
import {
  EyeIcon, PencilIcon, TrashIcon, PrevIcon, NextIcon, SkipStartIcon, SkipEndIcon,
} from './Icons';

const FRESH = { ply: 0, mistakes: 0, hint: 0, said: null, wrong: null };
const REPLY_MS = 520; // the other side's move, after yours
const FIRST_MS = 700; // …and the first, when it starts the line

// "4.", "4…": the number of the move played from `ply` in a line from `startFen`.
function moveNumber(startFen, ply) {
  const parts = String(startFen ?? '').split(/\s+/);
  const full = Number(parts[5]) || 1;
  const blackFirst = parts[1] === 'b';
  const half = ply + (blackFirst ? 1 : 0);
  return { n: full + Math.floor(half / 2), white: half % 2 === 0 };
}
export function moveLabel(startFen, ply, san) {
  const { n, white } = moveNumber(startFen, ply);
  return `${n}${white ? '.' : '…'}${san}`;
}

// ---------- Playing it back ----------

export function useDrillPlay({
  active, startFen, moves, notes, side, drillId, soundOn = true,
}) {
  const line = useMemo(() => lineOf(startFen, moves), [startFen, moves]);
  const { fens, played } = line;
  const end = Math.max(0, fens.length - 1);
  const [st, setSt] = useState(FRESH);
  const finished = useRef(false);

  // A new drill, or the eye opened again: from the start.
  const key = active ? `${drillId ?? ''}|${startFen}|${(moves ?? []).join(' ')}|${side}` : '';
  useEffect(() => {
    if (!key) return;
    finished.current = false;
    setSt(FRESH);
  }, [key]);

  const playable = active && fens.length > 1;
  const done = playable && st.ply >= end;
  const yourTurn = playable && !done && studentMoves(side, fens, st.ply);

  // The other side's moves are played for the student, one at a time.
  useEffect(() => {
    if (!playable || done || yourTurn) return undefined;
    const at = st.ply;
    const t = setTimeout(() => {
      setSt((s) => (s.ply === at ? { ...s, ply: at + 1, hint: 0 } : s));
    }, at === 0 ? FIRST_MS : REPLY_MS);
    return () => clearTimeout(t);
  }, [playable, done, yourTurn, st.ply]);

  // The end: kept as this drill's last finish, on this device.
  useEffect(() => {
    if (!done || finished.current) return;
    finished.current = true;
    if (drillId) markDone(drillId, st.mistakes);
    if (soundOn) playEventSound('complete');
  }, [done]); // eslint-disable-line react-hooks/exhaustive-deps

  // A wrong move's red, for a moment.
  useEffect(() => {
    if (!st.wrong) return undefined;
    const was = st.wrong;
    const t = setTimeout(() => setSt((s) => (s.wrong === was ? { ...s, wrong: null } : s)), 700);
    return () => clearTimeout(t);
  }, [st.wrong]);

  const expected = yourTurn ? played[st.ply] : null;

  // A move the student tried: true when it's played (the right one).
  const tryMove = (from, to, promotion) => {
    if (!yourTurn) return false;
    const r = judgeMove(fens[st.ply], expected.san, from, to, promotion);
    if (!r) return false; // not a move: the piece just goes back
    if (r.ok) {
      setSt((s) => ({
        ...s, ply: s.ply + 1, hint: 0, said: { good: true, san: r.san }, wrong: null,
      }));
      if (soundOn) playEventSound('correct');
      return true;
    }
    setSt((s) => ({
      ...s, mistakes: s.mistakes + 1, said: { good: false, san: r.san }, wrong: { from, to, at: Date.now() },
    }));
    if (soundOn) playEventSound('wrong');
    return false;
  };
  const askHint = () => setSt((s) => ({ ...s, hint: Math.min(2, s.hint + 1) }));
  // The move played for them: it counts as a miss.
  const showMe = () => {
    if (!yourTurn) return;
    setSt((s) => ({
      ...s, ply: s.ply + 1, mistakes: s.mistakes + 1, hint: 0, said: { shown: true, san: expected.san }, wrong: null,
    }));
  };
  const restart = () => { finished.current = false; setSt(FRESH); };

  // The student's moves so far, and in all.
  const total = useMemo(() => studentMoveCount(side, fens), [side, fens]);
  let yours = 0;
  for (let p = 0; p < Math.min(st.ply, end); p += 1) if (studentMoves(side, fens, p)) yours += 1;

  // What's on the board: the coach's drawing on this position, a hint's
  // square or arrow, a wrong move's red.
  const marks = marksAt(notes, st.ply);
  const arrows = [...marks.arrows];
  const squares = {};
  for (const [sq, colour] of Object.entries(marks.squares)) {
    squares[sq] = { background: `${colour}66`, boxShadow: `inset 0 0 0 3px ${colour}` };
  }
  if (expected && st.hint >= 1) squares[expected.from] = { background: 'rgba(232, 179, 57, 0.55)', boxShadow: 'inset 0 0 0 3px #e8b339' };
  if (expected && st.hint >= 2) arrows.push([expected.from, expected.to, '#e8b339']);
  if (st.wrong) {
    squares[st.wrong.from] = { background: 'rgba(229, 83, 75, 0.45)' };
    squares[st.wrong.to] = { background: 'rgba(229, 83, 75, 0.7)', boxShadow: 'inset 0 0 0 3px var(--red)' };
  }

  return {
    playable,
    fen: fens[Math.min(st.ply, end)] ?? startFen,
    ply: st.ply,
    lastMove: st.ply > 0 ? played[st.ply - 1] : null,
    yourTurn,
    done,
    mistakes: st.mistakes,
    hint: st.hint,
    hintText: expected ? noteAt(notes, st.ply)?.h ?? '' : '',
    said: st.said,
    comment: noteAt(notes, st.ply)?.c ?? '',
    arrows,
    squares,
    yours,
    total,
    tryMove,
    askHint,
    showMe,
    restart,
  };
}

// ---------- The recorded line ----------

export function DrillMoves({
  startFen, played, ply, onPly, notes,
}) {
  const box = useRef(null);
  useEffect(() => {
    box.current?.querySelector('.drill-move.on')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [ply]);
  return (
    <div className="drill-moves" ref={box} role="group" aria-label="The recorded moves">
      <button
        type="button"
        className={`drill-move drill-start${ply === 0 ? ' on' : ''}${noteAt(notes, 0)?.c || noteAt(notes, 0)?.h ? ' noted' : ''}`}
        aria-current={ply === 0 ? 'step' : undefined}
        onClick={() => onPly(0)}
      >
        Start
      </button>
      {played.map((m, i) => {
        const { n, white } = moveNumber(startFen, i);
        const at = i + 1;
        const note = noteAt(notes, at);
        return (
          <React.Fragment key={at}>
            {(white || i === 0) && <span className="drill-num">{n}{white ? '.' : '…'}</span>}
            <button
              type="button"
              className={`drill-move${ply === at ? ' on' : ''}${note?.c || note?.a || note?.s ? ' noted' : ''}`}
              aria-current={ply === at ? 'step' : undefined}
              title={note?.c || undefined}
              onClick={() => onPly(at)}
            >
              {m.san}
            </button>
          </React.Fragment>
        );
      })}
    </div>
  );
}

// ---------- Recording ----------

export function DrillRecordPanel({
  studyName = '', onRename = null, onDelete = null, onFlip = null,
  startFen, line, ply, onPly, notes, onNote, side, onSide, canUndo, onUndo, onCut,
  pen, onPen, penColor, onPenColor, onClearMarks, onPlay, playable,
}) {
  const end = Math.max(0, line.fens.length - 1);
  const note = noteAt(notes, ply) ?? {};
  const yourMove = studentMoves(side, line.fens, ply);
  const next = line.played[ply];
  const marks = marksAt(notes, ply);
  const drawn = marks.arrows.length > 0 || Object.keys(marks.squares).length > 0;
  const here = ply === 0 ? 'the start' : moveLabel(startFen, ply - 1, line.played[ply - 1].san);

  if (!line.fens.length) {
    return (
      <div className="drill-panel">
        <p className="muted-note">
          This set-up can’t be played from yet — a drill needs a legal position, with both kings on the board.
          Set it up in Squares, then come back to Trainer.
        </p>
      </div>
    );
  }

  return (
    <div className="drill-panel">
      {/* The study open: its name, and a way to change it. */}
      {studyName && (
        <div className="drill-study-head">
          <span className="drill-study-name" title={studyName}>{studyName}</span>
          {onRename && (
            <button type="button" className="small ghost" title="Rename this study" onClick={onRename}>
              <PencilIcon size={13} /> Rename
            </button>
          )}
          {onDelete && (
            <button type="button" className="small ghost drill-delete" title="Delete this study" onClick={onDelete}>
              <TrashIcon size={13} /> Delete
            </button>
          )}
        </div>
      )}
      <div className="editor-row drill-side" role="group" aria-label="The side the student plays">
        <span className="editor-label">Student plays</span>
        {['white', 'black'].map((c) => (
          <button
            key={c}
            type="button"
            className={`small${sideOf(side) === c ? ' primary' : ''}`}
            aria-pressed={sideOf(side) === c}
            onClick={() => onSide(c)}
          >
            {c === 'white' ? 'White' : 'Black'}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <button
          type="button"
          className="small primary drill-eye"
          disabled={!playable}
          title={playable ? 'Preview: play it as the student will' : 'Record a move first'}
          onClick={onPlay}
        >
          <EyeIcon size={15} /> Preview
        </button>
      </div>

      {end === 0 ? (
        <p className="muted-note drill-howto">
          Play the moves on the board — both sides. Each one is recorded. Tap a move to go back to it; a different
          move from there replaces the rest.
        </p>
      ) : (
        <DrillMoves startFen={startFen} played={line.played} ply={ply} onPly={onPly} notes={notes} />
      )}

      <div className="editor-row drill-nav">
        <button type="button" className="small ghost" title="To the start (Home)" aria-label="To the start" disabled={ply === 0} onClick={() => onPly(0)}><SkipStartIcon size={15} /></button>
        <button type="button" className="small ghost" title="Back a move (←)" aria-label="Back a move" disabled={ply === 0} onClick={() => onPly(ply - 1)}><PrevIcon size={15} /></button>
        <button type="button" className="small ghost" title="Forward a move (→)" aria-label="Forward a move" disabled={ply >= end} onClick={() => onPly(ply + 1)}><NextIcon size={15} /></button>
        <button type="button" className="small ghost" title="To the end (End)" aria-label="To the end" disabled={ply >= end} onClick={() => onPly(end)}><SkipEndIcon size={15} /></button>
        {onFlip && <button type="button" className="small ghost" title="Flip the board" aria-label="Flip the board" onClick={onFlip}>⇅ Flip</button>}
        <span style={{ flex: 1 }} />
        {ply < end && (
          <button type="button" className="small ghost" title="Take off every move after this one" onClick={onCut}>
            Remove the moves after this
          </button>
        )}
        <button type="button" className="small ghost" disabled={!canUndo} title="Undo the last change to the moves" onClick={onUndo}>Undo</button>
      </div>

      <label className="drill-field">
        <span className="editor-label">
          {ply === 0 ? 'Comment at the start — the first thing the student reads' : `Comment after ${here}`}
        </span>
        <textarea
          rows={2}
          value={note.c ?? ''}
          placeholder={ply === 0 ? 'e.g. The Italian: get your pieces out and castle.' : 'What the student reads when the board gets here'}
          onChange={(e) => onNote(ply, { c: e.target.value })}
        />
      </label>
      {yourMove && next && (
        <label className="drill-field">
          <span className="editor-label">Hint for finding {moveLabel(startFen, ply, next.san)} — shown only when asked</span>
          <input
            type="text"
            value={note.h ?? ''}
            placeholder="e.g. Which piece isn’t out yet?"
            onChange={(e) => onNote(ply, { h: e.target.value })}
          />
        </label>
      )}

      <div className="editor-row drill-draw">
        <button
          type="button"
          className={`small${pen ? ' primary' : ' ghost'}`}
          aria-pressed={pen}
          title="Draw arrows and highlights on this position: drag for an arrow, tap a square to highlight it"
          onClick={() => onPen(!pen)}
        >
          <PencilIcon size={14} /> {pen ? 'Drawing — tap to stop' : 'Draw on this position'}
        </button>
        {pen && PENS.map((p) => (
          <button
            key={p.value}
            type="button"
            className={`pen${penColor === p.value ? ' active' : ''}`}
            style={{ background: p.value }}
            title={p.name}
            aria-label={`${p.name} pen`}
            onClick={() => onPenColor(p.value)}
          />
        ))}
        {drawn && <button type="button" className="small ghost" onClick={onClearMarks}>Clear drawing</button>}
      </div>
    </div>
  );
}

// ---------- Playing it back: what the student reads ----------

export function DrillPlayPanel({
  play, name, place = '', side, startFen, nextName, onNext, onExit, exitLabel = 'Back to recording', onFlip = null,
  hideNames = false, finale = null,
}) {
  let status;
  if (!play.playable) status = 'Nothing to play yet.';
  else if (play.done) {
    status = play.mistakes === 0 ? 'Done — not one mistake!' : `Done — ${play.mistakes} mistake${play.mistakes === 1 ? '' : 's'}.`;
  } else if (play.yourTurn) {
    if (play.said && !play.said.good && !play.said.shown) status = `${play.said.san} isn’t the move here — try again.`;
    else status = 'Your move.';
  } else status = '…';
  const good = play.said?.good && !play.done;
  return (
    <div className="drill-panel drill-play" aria-live="polite">
      <div className="drill-play-head">
        <EyeIcon size={16} />
        <span className="drill-play-name">{name || 'This line'}</span>
        <span className="muted-note">You play {sideOf(side) === 'white' ? 'White' : 'Black'}</span>
      </div>
      {/* Where it is: its folder, and how far through it ("Italian · 2 of 6"). */}
      {place && <div className="drill-play-place muted-note">{place}</div>}
      <div className="drill-progress" aria-label={`Move ${Math.min(play.yours + (play.done ? 0 : 1), play.total)} of ${play.total}`}>
        {Array.from({ length: play.total }, (_, i) => (
          <span key={i} className={`drill-pip${i < play.yours ? ' on' : ''}`} />
        ))}
      </div>
      <p className={`drill-status${play.done ? ' done' : ''}${play.said && !play.said.good && !play.said.shown && play.yourTurn ? ' bad' : ''}${good ? ' good' : ''}`}>
        {good && play.yourTurn ? `Right — ${play.said.san}. ` : ''}
        {play.said?.shown && !play.done ? `The move was ${play.said.san}. ` : ''}
        {status}
      </p>
      {play.comment && <p className="drill-comment">{play.comment}</p>}
      {play.yourTurn && play.hint >= 1 && (
        <p className="drill-hint">{play.hintText || 'The highlighted piece moves.'}</p>
      )}
      <div className="editor-row drill-play-actions">
        {play.yourTurn && (
          <>
            <button type="button" className="small" onClick={play.askHint} disabled={play.hint >= 2}>
              {play.hint === 0 ? 'Hint' : 'More hint'}
            </button>
            <button type="button" className="small ghost" onClick={play.showMe}>Show me</button>
          </>
        )}
        {play.done && (
          <>
            <button type="button" className="small primary" onClick={play.restart}>Again</button>
            {onNext && (
              <button type="button" className="small primary" title={nextName && !hideNames ? `Next in this folder: ${nextName}` : undefined} onClick={onNext}>
                Next study{nextName && !hideNames ? `: ${nextName}` : ''}
              </button>
            )}
          </>
        )}
        {!play.done && play.ply > 0 && <button type="button" className="small ghost" onClick={play.restart}>Start over</button>}
        {onFlip && <button type="button" className="small ghost" title="Flip the board" aria-label="Flip the board" onClick={onFlip}>⇅ Flip</button>}
        <span style={{ flex: 1 }} />
        {onExit && <button type="button" className="small ghost" onClick={onExit}>{exitLabel}</button>}
      </div>
      {/* A shuffled folder, all played: how it went, and another go. */}
      {finale && (
        <div className="drill-finale">
          <strong>{finale.text}</strong>
          <div className="editor-row">
            {finale.actions.map((a) => (
              <button key={a.label} type="button" className={`small${a.primary ? ' primary' : ''}`} onClick={a.onClick}>{a.label}</button>
            ))}
          </div>
        </div>
      )}
      {startFen && play.done && play.total === 0 && (
        <p className="muted-note">The student has no move to play in this study — check “Student plays”.</p>
      )}
    </div>
  );
}
