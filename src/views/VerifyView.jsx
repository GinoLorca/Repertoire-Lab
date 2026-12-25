import React, { useEffect, useMemo, useRef, useState } from 'react';
import Board from '../components/Board';
import { useStore, uid } from '../store';
import { validateSequence, fenAfter, summarize, toScoresheetRows } from '../lib/gameEdit';
import { buildPositionIndex, bookMovesAt } from '../lib/repertoire';
import { useViewportWidth } from '../components/useViewportWidth';
import { BookIcon, AlertIcon } from '../components/Icons';
import SheetVerify from '../components/SheetVerify';
import ScanProgress from '../components/ScanProgress';
import { ocrImage } from '../lib/ocr';
import {
  transcribeImages, prepareImage, friendlyError, readerFor, rawTokensFrom, READER_NAMES,
} from '../lib/vision';

// One editable cell of the scoresheet-style table.
function MoveCell({ row, index, selected, onSelect, onChange }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  if (!row) return <td className="mv-cell empty" />;

  const commit = (value) => {
    setEditing(false);
    if (value !== undefined && value !== row.raw) onChange(index, value);
  };

  const cls = [
    'mv-cell',
    row.status === 'ok' ? 'ok' : '',
    row.status === 'illegal' ? 'bad' : '',
    row.status === 'unknown' ? 'unknown' : '',
    row.status === 'blocked' ? 'blocked' : '',
    selected ? 'selected' : '',
  ].filter(Boolean).join(' ');

  if (editing) {
    return (
      <td className={cls}>
        <input
          ref={inputRef}
          className="mv-input"
          defaultValue={row.status === 'unknown' ? '' : row.raw}
          placeholder="move"
          onBlur={(e) => commit(e.target.value.trim())}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit(e.target.value.trim());
            if (e.key === 'Escape') setEditing(false);
          }}
          onChange={(e) => setDraft(e.target.value)}
        />
        {row.legal.length > 0 && (
          <div className="mv-suggest">
            {row.legal
              .filter((s) => !draft || s.toLowerCase().startsWith(draft.toLowerCase()))
              .slice(0, 6)
              .map((s) => (
                <button key={s} onMouseDown={(e) => { e.preventDefault(); commit(s); }}>{s}</button>
              ))}
          </div>
        )}
      </td>
    );
  }

  return (
    <td
      className={cls}
      onClick={() => onSelect(index)}
      onDoubleClick={() => setEditing(true)}
      title={row.status === 'ok' ? 'Click to view, double-click to edit' : undefined}
    >
      <span className="mv-text">
        {row.status === 'ok' ? row.san : (row.raw || '—')}
      </span>
      <button
        className="mv-edit"
        title="Edit this move"
        onClick={(e) => { e.stopPropagation(); setDraft(''); setEditing(true); }}
      >
        ✎
      </button>
    </td>
  );
}

// The photos of the sheet being checked, and reading them again: turned, with
// another beside them, or taken anew. What was read before can be put back.
function useSheetPages({ draft, settings, moves, onMoves }) {
  const [pages, setPages] = useState(() => (draft.photos ?? []).map((url, i) => ({
    url, file: draft.files?.[i] ?? null, rotate: draft.rotate ?? 0,
  })));
  const [readBy, setReadBy] = useState(draft.readBy ?? null);
  // Changed since they were read: a photo added, taken out or taken anew.
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(null); // 'photo' | { startedAt, phase, chars, engine }
  const [note, setNote] = useState(null); // { bad, text, before? }
  const abort = useRef(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; abort.current?.abort(); }; }, []);
  const [, tick] = useState(0);
  const reading = Boolean(busy) && busy !== 'photo';
  useEffect(() => {
    if (!reading) return undefined;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [reading]);

  const reader = readerFor(settings, 'scoresheet');
  const enhanceContrast = reader.needsKey && (settings.enhanceContrast ?? true);
  // One photo as it's shown, and read.
  const ready = async (file, rotate) => ({ file, rotate, url: (await prepareImage(file, { enhanceContrast, rotate })).previewUrl });
  // …and as the game keeps it (the size lib/scoresheet stores one at).
  const kept = async (file, rotate) => (await prepareImage(file, { rotate, maxEdge: 1600, quality: 0.85 })).previewUrl;
  const change = async (work) => {
    setBusy('photo');
    setNote(null);
    try {
      const next = await work();
      if (alive.current) setPages(next);
    } catch (err) {
      if (alive.current) setNote({ bad: true, text: String(err?.message ?? err) });
    } finally {
      if (alive.current) setBusy(null);
    }
  };
  const onAdd = (files) => change(async () => {
    const more = [];
    for (const f of files) more.push(await ready(f, 0));
    setChanged(true);
    return [...pages, ...more];
  });
  const onRetake = (i, file) => change(async () => {
    const page = { ...await ready(file, 0), keep: await kept(file, 0) };
    setChanged(true);
    return pages.map((p, k) => (k === i ? page : p));
  });
  const onRotate = (i) => change(async () => {
    const p = pages[i];
    const rotate = (p.rotate + 90) % 360;
    const page = { ...await ready(p.file, rotate), ...(p.keep ? { keep: await kept(p.file, rotate) } : {}) };
    return pages.map((q, k) => (k === i ? page : q));
  });
  const onRemove = (i) => { setChanged(true); setNote(null); setPages(pages.filter((_, k) => k !== i)); };

  const readAgain = async () => {
    const { engine, apiKey, needsKey } = reader;
    if (needsKey && !apiKey.trim()) {
      setNote({ bad: true, text: `Add your ${engine === 'gemini' ? 'Google AI Studio' : 'Anthropic'} API key in Import, under Scoresheet photos, to read this with ${READER_NAMES[engine]}.` });
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setNote(null);
    setBusy({ startedAt: Date.now(), engine, chars: 0 });
    try {
      let text;
      if (needsKey) {
        const images = [];
        for (const p of pages) images.push(await prepareImage(p.file, { enhanceContrast, rotate: p.rotate }));
        const games = await transcribeImages({
          provider: engine, apiKey, images, kind: 'scoresheet', signal: controller.signal,
          onProgress: (p) => { if (alive.current) setBusy((b) => (b && b !== 'photo' ? { ...b, ...p } : b)); },
        });
        text = games.map((g) => `${g.name} :: ${g.movetext}`).join('\n');
      } else {
        const parts = [];
        for (const p of pages) parts.push(await ocrImage(p.file));
        text = parts.join('\n');
      }
      if (!alive.current || controller.signal.aborted) return;
      const read = rawTokensFrom(text);
      if (!read.length) throw new Error('No moves could be read. Try a sharper photo, or turn it the right way up first.');
      setNote({ text: `Read again: ${read.length} moves.`, before: { moves, readBy, changed } });
      setReadBy(engine);
      setChanged(false);
      onMoves(read);
    } catch (err) {
      if (!alive.current || controller.signal.aborted) return;
      const part = err.partialText ? rawTokensFrom(err.partialText) : [];
      if (part.length) {
        setNote({ bad: true, text: err.message, before: { moves, readBy, changed } });
        setReadBy(engine);
        onMoves(part);
      } else setNote({ bad: true, text: friendlyError(err, engine) });
    } finally {
      if (alive.current && abort.current === controller) setBusy(null);
    }
  };
  const cancel = () => { abort.current?.abort(); setBusy(null); setNote({ text: 'Stopped. The moves are as they were.' }); };
  const putBack = () => {
    onMoves(note.before.moves);
    setReadBy(note.before.readBy);
    setChanged(note.before.changed);
    setNote(null);
  };
  const canRead = pages.length > 0 && pages.every((p) => p.file);
  return {
    photos: pages.map((p) => p.url),
    keep: pages[0]?.keep ?? null, // the first photo taken anew: the game's own, once saved
    controls: canRead ? { onAdd, onRetake, onRotate, onRemove, busy: Boolean(busy) } : null,
    panel: canRead ? (
      <div className="sv-reader" aria-live="polite">
        {reading ? (
          <>
            <ScanProgress startedAt={busy.startedAt} expectedMs={90000} phase={busy.phase} chars={busy.chars ?? 0} label="Reading the scoresheet" />
            <span>Reading {pages.length > 1 ? `${pages.length === 2 ? 'both' : `all ${pages.length}`} photos` : 'the photo'} with {READER_NAMES[busy.engine]}. A full sheet can take up to four minutes.</span>
            <button className="small" onClick={cancel}>Cancel</button>
          </>
        ) : (
          <>
            {readBy && (
              <span className={readBy === 'tesseract' ? 'warn' : ''}>
                Read by {READER_NAMES[readBy]}{readBy === 'tesseract' ? ', which can’t read handwriting' : ''}.
              </span>
            )}
            <button className={`small${changed || readBy === 'tesseract' ? ' primary' : ''}`} disabled={Boolean(busy)} onClick={readAgain}>
              Read {pages.length > 2 ? `all ${pages.length} photos` : pages.length > 1 ? 'both photos' : 'it'} again with {READER_NAMES[reader.engine]}
            </button>
          </>
        )}
        {note && (
          <span className={note.bad ? 'warn' : ''}>
            {note.text}
            {note.before && <> <button className="small ghost" onClick={putBack}>Put the earlier moves back</button></>}
          </span>
        )}
        {draft.resumeGame && pages[0]?.keep && <span className="muted-note">Saving puts the new photo on the game in place of the old one.</span>}
        {draft.resumeGame && pages.length > 1 && <span className="muted-note">The game keeps photo 1; the others are only for reading.</span>}
      </div>
    ) : null,
  };
}

export default function VerifyView({ draft, onCancel, onAnalyze, onSaved }) {
  const { state, dispatch } = useStore();
  const [moves, setMoves] = useState(draft.moves);
  const [name, setName] = useState(draft.name || 'Scoresheet game');
  const [selected, setSelected] = useState(draft.moves.length);
  const [textMode, setTextMode] = useState(false);
  const [textDraft, setTextDraft] = useState('');
  // A photo scanned from an already-archived "photo only" game updates that
  // same game in place rather than picking (or creating) a destination.
  const resumeGame = draft.resumeGame ?? null;
  const resumePlayer = resumeGame ? state.players.find((p) => p.id === resumeGame.playerId) : null;
  const [playerSel, setPlayerSel] = useState(resumeGame?.playerId ?? state.players[0]?.id ?? '');
  const [newPlayerName, setNewPlayerName] = useState('');
  const viewportWidth = useViewportWidth();

  const positionIndex = useMemo(() => buildPositionIndex(state.openings), [state.openings]);
  const rows = useMemo(() => validateSequence(moves), [moves]);
  // Moves read again: from their first problem, as when the sheet opened.
  const sheet = useSheetPages({
    draft,
    settings: state.settings,
    moves,
    onMoves: (next) => {
      setMoves(next);
      const bad = validateSequence(next).findIndex((r) => r.status === 'illegal' || r.status === 'unknown');
      setSelected(bad >= 0 ? bad : Math.max(0, next.length - 1));
    },
  });
  const stats = useMemo(() => summarize(rows), [rows]);
  const sheetRows = useMemo(() => toScoresheetRows(rows), [rows]);

  // When a move can't be read, the move your own repertoire plays here is by
  // far the most likely intention — surface it ahead of look-alike guesses.
  const bookSuggestions = useMemo(() => {
    const row = rows[selected];
    if (!row || row.status === 'ok' || row.status === 'blocked' || !row.fenBefore) return [];
    return bookMovesAt(positionIndex, row.fenBefore).map((b) => b.san);
  }, [rows, selected, positionIndex]);

  // First problem drives the "jump to issue" affordance.
  const firstProblem = rows.findIndex((r) => r.status === 'illegal' || r.status === 'unknown');

  useEffect(() => {
    if (firstProblem >= 0) setSelected(firstProblem);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const boardFen = useMemo(() => {
    const row = rows[selected];
    if (row && row.status !== 'ok' && row.fenBefore) return row.fenBefore;
    return fenAfter(rows, Math.min(selected + 1, rows.length));
  }, [rows, selected]);

  const changeMove = (index, value) => {
    setMoves((ms) => {
      const next = [...ms];
      if (value === '') next.splice(index, 1);
      else next[index] = value;
      return next;
    });
  };

  const truncateHere = (index) => setMoves((ms) => ms.slice(0, index));
  const addMove = () => {
    setMoves((ms) => [...ms, '??']);
    setSelected(moves.length);
  };

  const applyText = () => {
    const tokens = textDraft
      .replace(/(\d+)\s*\.+\s*/g, ' ')
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|½-½|\*)$/.test(t));
    setMoves(tokens);
    setTextMode(false);
  };

  // Only the verified prefix is worth committing.
  const verifiedMoves = rows.filter((r) => r.status === 'ok').map((r) => r.san);

  const saveToGames = () => {
    if (resumeGame) {
      dispatch({
        type: 'updateGame',
        playerId: resumeGame.playerId,
        gameId: resumeGame.gameId,
        game: { name, moves: verifiedMoves, ...(sheet.keep ? { meta: { photo: sheet.keep } } : {}) },
      });
      onSaved();
      return;
    }
    let playerId = playerSel;
    if (playerSel === '__new') {
      playerId = uid();
      dispatch({ type: 'addPlayer', id: playerId, name: newPlayerName.trim() });
    }
    dispatch({ type: 'addGame', playerId, game: { name, moves: verifiedMoves } });
    onSaved();
  };

  const canSave = verifiedMoves.length > 0
    && (resumeGame || (playerSel === '__new' ? newPlayerName.trim() : playerSel));

  // The analysis board's own "edit in place" hookup — only meaningful when
  // this scan updated a real saved game rather than creating one fresh.
  const analyzeExtra = resumeGame
    ? {
      gameId: resumeGame.gameId,
      playerId: resumeGame.playerId,
      ownerId: resumePlayer?.kind === 'student' ? resumePlayer.id : null,
    }
    : {};

  const boardWidth = viewportWidth >= 1100 ? 380 : Math.min(340, viewportWidth - 60);
  // A photographed scoresheet gets the line-by-line review; a screenshot import
  // keeps the table it already had.
  const sheetMode = !!draft.handwritten && (draft.photos?.length ?? 0) > 0;

  // ← / → walk the moves, ↑ / ↓ jump a whole row, so a sheet can be checked
  // without leaving the keyboard.
  useEffect(() => {
    if (!sheetMode) return undefined;
    const onKey = (e) => {
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const last = Math.max(0, rows.length - 1);
      if (e.key === 'ArrowLeft') { e.preventDefault(); setSelected((i) => Math.max(0, i - 1)); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); setSelected((i) => Math.min(last, i + 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setSelected((i) => Math.max(0, i - 2)); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); setSelected((i) => Math.min(last, i + 2)); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheetMode, rows.length]);

  return (
    <div className="page wide">
      <div className="breadcrumb">
        <a onClick={onCancel}>Import</a>
        <span>▸</span>
        <span>Verify moves</span>
      </div>

      <div className="page-head">
        <h1>Verify the moves</h1>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          style={{ minWidth: 240 }}
          placeholder="Game name"
        />
      </div>

      <div className={`verify-banner ${stats.clean ? 'clean' : 'attention'}`}>
        {stats.clean ? (
          <>✓ All {stats.total} moves read as legal. Check them against the photo, then commit.</>
        ) : (
          <>
            <AlertIcon size={14} className="warn-tick" /> <strong>{stats.problems + stats.blocked}</strong> of {stats.total} moves need attention
            {stats.blocked > 0 && ' (everything after the first problem can’t be checked until it’s fixed)'}.
            {firstProblem >= 0 && (
              <button className="small" style={{ marginLeft: 10 }} onClick={() => setSelected(firstProblem)}>
                Jump to first issue
              </button>
            )}
          </>
        )}
      </div>

      {sheetMode ? (
        <SheetVerify
          photos={sheet.photos}
          pages={sheet.controls}
          reader={sheet.panel}
          moves={moves}
          onChangeMove={changeMove}
          selected={selected}
          onSelect={setSelected}
          boardWidth={boardWidth}
          suggestions={rows[selected] && rows[selected].status !== 'ok' && rows[selected].status !== 'blocked'
            ? [...bookSuggestions, ...rows[selected].suggestions.filter((x) => !bookSuggestions.includes(x))]
            : []}
          onUseSuggestion={(san) => changeMove(selected, san)}
        />
      ) : (
      <div className="verify-layout">
        <div className="verify-photo">
          {draft.photos?.length > 0 ? (
            draft.photos.map((src, i) => <img key={i} src={src} alt="scoresheet" />)
          ) : (
            <div className="muted-note">No photo attached.</div>
          )}
        </div>

        <div className="verify-board">
          <Board
            id="verify"
            position={boardFen}
            arePiecesDraggable={false}
            boardWidth={boardWidth}
          />
          <div className="muted-note" style={{ textAlign: 'center', marginTop: 8 }}>
            {rows[selected]?.status === 'ok'
              ? `Position after ${Math.floor(selected / 2) + 1}${selected % 2 === 0 ? '.' : '…'}${rows[selected].san}`
              : 'Position before the selected move'}
          </div>
        </div>

        <div className="verify-moves">
          <div className="verify-toolbar">
            <button className="small" onClick={() => { setTextDraft(moves.join(' ')); setTextMode((t) => !t); }}>
              {textMode ? 'Back to table' : 'Edit as text'}
            </button>
            <button className="small" onClick={addMove}>+ Add move</button>
            <span style={{ flex: 1 }} />
            <span className="muted-note">Click a move to view · ✎ to edit</span>
          </div>

          {textMode ? (
            <>
              <textarea
                rows={8}
                value={textDraft}
                onChange={(e) => setTextDraft(e.target.value)}
                placeholder="1.e4 c6 2.d4 d5 …"
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                <button className="primary" onClick={applyText}>Apply</button>
              </div>
            </>
          ) : (
            <table className="sheet-table">
              <thead>
                <tr><th>#</th><th>White</th><th>Black</th><th /></tr>
              </thead>
              <tbody>
                {sheetRows.map(({ n, whiteIndex, blackIndex }) => (
                  <tr key={n}>
                    <td className="sheet-num">{n}</td>
                    <MoveCell
                      row={rows[whiteIndex]}
                      index={whiteIndex}
                      selected={selected === whiteIndex}
                      onSelect={setSelected}
                      onChange={changeMove}
                    />
                    <MoveCell
                      row={blackIndex !== null ? rows[blackIndex] : null}
                      index={blackIndex}
                      selected={selected === blackIndex}
                      onSelect={setSelected}
                      onChange={changeMove}
                    />
                    <td className="sheet-actions">
                      <button
                        className="small ghost"
                        title="The game ends here — delete this move and everything after"
                        onClick={() => truncateHere(whiteIndex)}
                      >
                        ✂
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {rows[selected] && rows[selected].status !== 'ok' && rows[selected].status !== 'blocked' && (
            <div className="verify-suggest">
              {bookSuggestions.length > 0 && (
                <>
                  <strong className="book-hint"><BookIcon size={14} /> Your repertoire plays:</strong>
                  {bookSuggestions.map((s) => (
                    <button key={s} className="small primary" onClick={() => changeMove(selected, s)}>{s}</button>
                  ))}
                  <span className="sep" />
                </>
              )}
              <strong>Looks like:</strong>
              {rows[selected].suggestions
                .filter((s) => !bookSuggestions.includes(s))
                .map((s) => (
                  <button key={s} className="small" onClick={() => changeMove(selected, s)}>{s}</button>
                ))}
              <span className="muted-note">
                — or ✎ the cell and type to search all {rows[selected].legal.length} legal moves
              </span>
            </div>
          )}
        </div>
      </div>
      )}

      <div className="assign-bar verify-commit">
        <div className="verify-count">
          <strong>{verifiedMoves.length}</strong> verified move{verifiedMoves.length === 1 ? '' : 's'} ready
        </div>
        {resumeGame ? (
          <span className="muted-note">Updating {resumePlayer?.name ?? 'this'}’s archived game</span>
        ) : (
          <label>
            Save to
            <select value={playerSel} onChange={(e) => setPlayerSel(e.target.value)}>
              <option value="">Don't save</option>
              {state.players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              <option value="__new">+ New group…</option>
            </select>
          </label>
        )}
        {!resumeGame && playerSel === '__new' && (
          <label className="grow">
            New group name
            <input
              type="text"
              placeholder="e.g. My games, Student: Alex"
              value={newPlayerName}
              onChange={(e) => setNewPlayerName(e.target.value)}
            />
          </label>
        )}
        <span style={{ flex: 1 }} />
        <button onClick={onCancel}>Discard</button>
        {sheetMode && (
          <button
            title="Send the moves through as they were read and fix anything on the analysis board"
            onClick={() => onAnalyze({
              name, moves: rows.filter((r) => r.status === 'ok').map((r) => r.san), ...analyzeExtra,
            })}
          >
            Skip checking
          </button>
        )}
        <button disabled={!canSave} onClick={saveToGames}>
          {resumeGame ? 'Save moves' : 'Save to Games'}
        </button>
        <button
          className="primary"
          disabled={verifiedMoves.length === 0}
          onClick={() => {
            if (canSave) saveToGames();
            onAnalyze({ name, moves: verifiedMoves, ...analyzeExtra });
          }}
        >
          ✓ Commit &amp; Analyze
        </button>
      </div>
    </div>
  );
}
