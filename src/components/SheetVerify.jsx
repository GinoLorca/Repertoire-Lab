import React, {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import Board from '../components/Board';
import { validateSequence, fenAfter, toScoresheetRows } from '../lib/gameEdit';
import {
  fitPage, fitWidth, clampView, panBy, zoomAt, pinchTo, zoomPercent, follow,
} from '../lib/photoView';
import { PrevIcon, NextIcon, AlertIcon, CheckIcon, CameraIcon } from './Icons';

// Reading a handwritten scoresheet is a line-by-line job: the row you're on in
// the transcription and the same row on the photo have to be in front of you at
// once. This lays the two out side by side and keeps them in step — arrow keys
// walk down the sheet, and the photo moves itself to the line you're on.

const statusClass = (row) => {
  if (!row) return 'empty';
  if (row.status === 'ok') return 'ok';
  if (row.status === 'illegal') return 'bad';
  if (row.status === 'blocked') return 'blocked';
  return 'unknown';
};

// A single move as a coloured chip, editable in place.
function MoveChip({ row, index, selected, onSelect, onChange }) {
  const [editing, setEditing] = useState(false);
  const inputRef = useRef(null);
  useEffect(() => { if (editing) inputRef.current?.select(); }, [editing]);

  if (index === null || index === undefined) return <span className="sv-chip empty" />;

  if (editing) {
    return (
      <span className="sv-chip editing">
        <input
          ref={inputRef}
          defaultValue={row?.status === 'unknown' ? '' : (row?.raw ?? '')}
          placeholder="move"
          onBlur={(e) => { setEditing(false); onChange(index, e.target.value.trim()); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { setEditing(false); onChange(index, e.target.value.trim()); }
            if (e.key === 'Escape') setEditing(false);
            e.stopPropagation();
          }}
        />
      </span>
    );
  }

  return (
    <button
      className={`sv-chip ${statusClass(row)}${selected ? ' selected' : ''}`}
      onClick={() => onSelect(index)}
      onDoubleClick={() => setEditing(true)}
      title={row?.status === 'ok' ? row.san : 'Double-click to correct'}
    >
      {row ? (row.status === 'ok' ? row.san : (row.raw || '—')) : '—'}
    </button>
  );
}

const touchy = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

// The photo in its panel: dragged any way, past its edges too, zoomed with two
// fingers, the wheel or the buttons, and over the whole screen. Its place and
// size live here, so a drag redraws the photo alone and not the board.
const SheetPhoto = React.memo(function SheetPhoto({
  src, band, column, full, onFull, tools, line, onStep, children,
}) {
  const panelRef = useRef(null);
  const [photo, setPhoto] = useState({ w: 0, h: 0 });
  const [panel, setPanel] = useState({ w: 0, h: 0 });
  // How it's fitted ('width' or 'page') until it's moved by hand (null).
  const [fit, setFit] = useState('width');
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const [held, setHeld] = useState(false);
  const now = useRef({});
  now.current = { photo, panel, view };

  // The panel's own size: another window size, or the whole screen.
  useLayoutEffect(() => {
    const el = panelRef.current;
    const measure = () => setPanel((was) => {
      const next = { w: el.clientWidth, h: el.clientHeight };
      return was.w === next.w && was.h === next.h ? was : next;
    });
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  // Fitted: again whenever the photo or the panel changes size, with the row
  // in its middle. Moved by hand: it stays, within bounds.
  useLayoutEffect(() => {
    if (!photo.w || !panel.w) return;
    setView((v) => {
      if (fit === 'page') return fitPage(photo, panel);
      if (fit === 'width') return band ? follow(fitWidth(photo, panel), band, photo, panel, { centre: true }) : fitWidth(photo, panel);
      return clampView(v, photo, panel);
    });
    // (the row itself is followed below)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo, panel, fit]);

  // The row being checked stays in sight.
  const lastColumn = useRef(column);
  useEffect(() => {
    const across = lastColumn.current !== column;
    lastColumn.current = column;
    if (!band) return;
    setView((v) => follow(v, band, now.current.photo, now.current.panel, { across }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [band?.top, band?.height, column]);

  // A photo turned, or another one: fitted afresh.
  const shown = useRef(src);
  useLayoutEffect(() => {
    if (shown.current === src) return;
    shown.current = src;
    setFit((f) => f ?? 'width');
  }, [src]);

  const move = useCallback((fn) => {
    setFit(null);
    setView((v) => fn(v, now.current.photo, now.current.panel));
  }, []);
  const zoomBy = (by) => move((v, ph, pa) => zoomAt(v, by, pa.w / 2, pa.h / 2, ph, pa));

  // Fingers and the mouse. The view is worked out from where each drag began,
  // so nothing drifts.
  const points = useRef(new Map());
  const start = useRef(null);
  const at = (e) => {
    const r = panelRef.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const begin = () => { start.current = { view: now.current.view, points: [...points.current.values()] }; };
  const onDown = (e) => {
    if (e.button > 0 || points.current.size >= 2) return;
    panelRef.current.setPointerCapture?.(e.pointerId);
    points.current.set(e.pointerId, at(e));
    setHeld(true);
    begin();
  };
  const onMove = (e) => {
    if (!points.current.has(e.pointerId) || !start.current) return;
    points.current.set(e.pointerId, at(e));
    const here = [...points.current.values()];
    const { view: v0, points: from } = start.current;
    if (here.length !== from.length) return;
    move((_, ph, pa) => (here.length === 2
      ? pinchTo(v0, from, here, ph, pa)
      : panBy(v0, here[0].x - from[0].x, here[0].y - from[0].y, ph, pa)));
  };
  const onUp = (e) => {
    if (!points.current.delete(e.pointerId)) return;
    if (points.current.size) begin();
    else { start.current = null; setHeld(false); }
  };

  // The wheel moves it, and a pinch on a trackpad (or Ctrl and the wheel)
  // zooms. At the photo's end the wheel goes on to the page. Listened to here
  // because React's own wheel listeners can't hold the page still.
  useEffect(() => {
    const el = panelRef.current;
    const onWheel = (e) => {
      const { photo: ph, panel: pa, view: v } = now.current;
      if (!ph.w) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? pa.h : 1;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const p = at(e);
        move((w) => zoomAt(w, Math.exp(-e.deltaY * unit * 0.01), p.x, p.y, ph, pa));
        return;
      }
      const w = ph.w * v.s;
      const h = ph.h * v.s;
      // only as far as the photo goes (a drag is what goes past its edges)
      const within = (from, by, len, room) => {
        const lo = Math.min(from, room - len, 0);
        const hi = Math.max(from, 0, Math.min(0, room - len));
        return Math.min(hi, Math.max(lo, from - by)) - from;
      };
      const dx = within(v.x, e.deltaX * unit, w, pa.w);
      const dy = within(v.y, e.deltaY * unit, h, pa.h);
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
      e.preventDefault();
      move((was) => panBy(was, dx, dy, ph, pa));
    };
    // Safari on a Mac says a trackpad pinch its own way.
    let pinched = null;
    const onGesture = (e) => {
      if (points.current.size) return;
      e.preventDefault();
      const { photo: ph, panel: pa, view: v } = now.current;
      if (e.type === 'gesturestart') { pinched = { v, p: at(e) }; return; }
      if (pinched && e.type === 'gesturechange') {
        const { v: v0, p } = pinched;
        move(() => zoomAt(v0, e.scale, p.x, p.y, ph, pa));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    const kinds = ['gesturestart', 'gesturechange', 'gestureend'];
    kinds.forEach((k) => el.addEventListener(k, onGesture, { passive: false }));
    return () => {
      el.removeEventListener('wheel', onWheel);
      kinds.forEach((k) => el.removeEventListener(k, onGesture));
    };
  }, [move]);

  // Over the whole screen: Escape closes it, and the page behind stays put.
  useEffect(() => {
    if (!full) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); onFull(false); } };
    window.addEventListener('keydown', onKey);
    const root = document.documentElement;
    const was = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); root.style.overflow = was; };
  }, [full, onFull]);

  return (
    <div
      className={`sv-photo${full ? ' full' : ''}`}
      {...(full ? { role: 'dialog', 'aria-modal': true, 'aria-label': 'The scoresheet photo' } : {})}
    >
      <div className="sv-photo-head">
        {tools}
        <span className="muted-note">{line}</span>
        {full && (
          <span className="sv-step">
            <button className="small" title="Previous move (←)" aria-label="Previous move" onClick={() => onStep(-1)}><PrevIcon size={15} /></button>
            <button className="small" title="Next move (→)" aria-label="Next move" onClick={() => onStep(1)}><NextIcon size={15} /></button>
          </span>
        )}
        <button className="small sv-full" onClick={() => onFull(!full)}>
          {full ? '✕ Close' : 'Full screen'}
        </button>
      </div>
      <div
        className={`sv-photo-wrap${held ? ' held' : ''}`}
        ref={panelRef}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onLostPointerCapture={onUp}
        title="Drag the photo to move it"
      >
        <div
          className="sv-photo-sheet"
          style={{
            width: photo.w ? photo.w * view.s : '100%',
            height: photo.w ? photo.h * view.s : undefined,
            transform: `translate(${view.x}px, ${view.y}px)`,
          }}
        >
          <img
            src={src}
            alt="scoresheet"
            draggable={false}
            onLoad={(e) => setPhoto({ w: e.target.naturalWidth, h: e.target.naturalHeight })}
          />
          {band && (
            <span
              className="sv-band"
              style={{
                top: `${band.top * 100}%`,
                height: `${band.height * 100}%`,
                left: `${band.left * 100}%`,
                width: `${band.width * 100}%`,
              }}
            />
          )}
        </div>
      </div>
      <div className="sv-zoom" role="group" aria-label="The photo’s size and place">
        <button className="small" title="Smaller" aria-label="Smaller" onClick={() => zoomBy(1 / 1.3)}>−</button>
        <span className="sv-zoom-now">{zoomPercent(view, photo, panel)}%</span>
        <button className="small" title="Larger" aria-label="Larger" onClick={() => zoomBy(1.3)}>+</button>
        <button className="small" aria-pressed={fit === 'width'} onClick={() => setFit('width')}>Full width</button>
        <button className="small" aria-pressed={fit === 'page'} onClick={() => setFit('page')}>Whole page</button>
        {children}
      </div>
      <p className="muted-note sv-photo-hint">
        Drag the photo any way, even past its edges. {touchy() ? 'Pinch with two fingers' : 'Pinch on the trackpad, or hold Ctrl and scroll,'} to zoom.
      </p>
    </div>
  );
});

// `pages`: what can be done with the photos — { onRotate(i), onAdd(files),
// onRetake(i, file), onRemove(i), busy } — and `reader`: which reader read
// them and Read again, drawn under the photo.
export default function SheetVerify({
  photos, moves, onChangeMove, selected, onSelect, boardWidth, suggestions, onUseSuggestion, pages, reader,
}) {
  const rows = useMemo(() => validateSequence(moves), [moves]);
  const sheetRows = useMemo(() => toScoresheetRows(rows), [rows]);
  const laneRef = useRef(null);
  const rowRefs = useRef([]);

  // Where row 1 and the last row of a column sit on the photo, as fractions of
  // its height, and how the sheet is laid out. Most tournament sheets run two
  // columns — 1–20 down the left, 21–40 down the right.
  const [calib, setCalib] = useState({
    top: 0.30, bottom: 0.97, rows: 20, columns: 2,
  });
  const [bandOn, setBandOn] = useState(true);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [full, setFull] = useState(false);
  // One just added comes up; one taken away leaves the one before it.
  const count = useRef(photos.length);
  useEffect(() => {
    if (photos.length > count.current) setPhotoIndex(photos.length - 1);
    else setPhotoIndex((i) => Math.min(i, photos.length - 1));
    count.current = photos.length;
  }, [photos.length]);
  const page = Math.min(photoIndex, photos.length - 1);

  const selectedRow = Math.floor(selected / 2);
  // Which column the current row is in, and how far down that column it sits.
  const perColumn = Math.max(1, calib.rows);
  const column = calib.columns === 2 ? Math.min(1, Math.floor(selectedRow / perColumn)) : 0;
  const rowInColumn = calib.columns === 2 ? selectedRow % perColumn : selectedRow;

  // Keep the selected row in view in the transcription lane.
  useEffect(() => {
    const el = rowRefs.current[selectedRow];
    const lane = laneRef.current;
    if (!el || !lane) return;
    const top = el.offsetTop;
    const bottom = top + el.offsetHeight;
    if (top < lane.scrollTop || bottom > lane.scrollTop + lane.clientHeight) {
      lane.scrollTo({ top: Math.max(0, top - (lane.clientHeight - el.offsetHeight) / 2), behavior: 'instant' });
    }
  }, [selectedRow]);

  // The band on the photo for the current row, as fractions of the photo.
  const span = Math.max(0.001, (calib.bottom - calib.top) / Math.max(1, perColumn - 1));
  const bandTop = calib.top + span * rowInColumn;
  const band = useMemo(() => (bandOn ? {
    top: bandTop, height: span, left: column === 1 ? 0.5 : 0, width: calib.columns === 2 ? 0.5 : 1,
  } : null), [bandOn, bandTop, span, column, calib.columns]);

  // Kept the same between draws, so moving the photo is all a drag redraws.
  const last = rows.length - 1;
  const selectedNow = useRef(selected);
  selectedNow.current = selected;
  const step = useCallback((by) => {
    onSelect(Math.max(0, Math.min(last, selectedNow.current + by)));
  }, [onSelect, last]);
  const at = sheetRows[selectedRow];
  const said = (i) => (i == null || !rows[i] ? '' : rows[i].status === 'ok' ? rows[i].san : rows[i].raw || '—');
  const line = full && at
    ? `${at.n}. ${said(at.whiteIndex)} ${said(at.blackIndex)}`.trim()
    : `line ${selectedRow + 1}`;
  const addRef = useRef(null);
  const retakeRef = useRef(null);

  const boardFen = useMemo(() => {
    const row = rows[selected];
    if (row && row.status !== 'ok' && row.fenBefore) return row.fenBefore;
    return fenAfter(rows, Math.min(selected + 1, rows.length));
  }, [rows, selected]);

  const problems = rows.filter((r) => r.status === 'illegal' || r.status === 'unknown').length;

  return (
    <div className="sheet-verify">
      <div className="sv-board">
        <Board
          id="sheet-verify"
          position={boardFen}
          arePiecesDraggable={false}
          boardWidth={boardWidth}
        />
        <div className="sv-board-note">
          {rows[selected]?.status === 'ok'
            ? <>Position after <strong>{Math.floor(selected / 2) + 1}{selected % 2 === 0 ? '.' : '…'}{rows[selected].san}</strong></>
            : <>Position before move <strong>{Math.floor(selected / 2) + 1}{selected % 2 === 0 ? '.' : '…'}</strong></>}
        </div>
        <div className="sv-step">
          <button className="small" title="Previous move (←)" onClick={() => onSelect(Math.max(0, selected - 1))}>
            <PrevIcon size={15} />
          </button>
          <span className="muted-note">move {selected + 1} of {rows.length}</span>
          <button className="small" title="Next move (→)" onClick={() => onSelect(Math.min(rows.length - 1, selected + 1))}>
            <NextIcon size={15} />
          </button>
        </div>
        <div className={`sv-status${problems ? ' bad' : ' ok'}`}>
          {problems
            ? <><AlertIcon size={13} /> {problems} move{problems === 1 ? '' : 's'} to check</>
            : <><CheckIcon size={13} /> every move reads as legal</>}
        </div>
      </div>

      <div className="sv-lane" ref={laneRef}>
        {sheetRows.map(({ n, whiteIndex, blackIndex }, i) => (
          <div
            key={n}
            ref={(el) => { rowRefs.current[i] = el; }}
            className={`sv-row${selectedRow === i ? ' current' : ''}`}
          >
            <span className="sv-num">{n}</span>
            <MoveChip
              row={rows[whiteIndex]}
              index={whiteIndex}
              selected={selected === whiteIndex}
              onSelect={onSelect}
              onChange={onChangeMove}
            />
            <MoveChip
              row={blackIndex !== null ? rows[blackIndex] : null}
              index={blackIndex}
              selected={selected === blackIndex}
              onSelect={onSelect}
              onChange={onChangeMove}
            />
          </div>
        ))}
      </div>

      <div className="sv-photo-col">
        <SheetPhoto
          src={photos[page]}
          band={band}
          column={column}
          full={full}
          onFull={setFull}
          line={line}
          onStep={step}
          tools={photos.length > 1 ? (
            <span className="sv-pages" role="group" aria-label="Photos">
              {photos.map((_, i) => (
                <button
                  key={i}
                  className={`small${page === i ? ' primary' : ''}`}
                  aria-label={`Photo ${i + 1}`}
                  aria-pressed={page === i}
                  onClick={() => setPhotoIndex(i)}
                >
                  {i + 1}
                </button>
              ))}
            </span>
          ) : null}
        >
          {pages && (
            <button className="small" title="Turn the photo a quarter turn" disabled={pages.busy} onClick={() => pages.onRotate(page)}>↻ Rotate</button>
          )}
        </SheetPhoto>
        {reader}
        {pages && (
          <div className="sv-pages-row">
            <button className="small" disabled={pages.busy} title="Another photo of the same game: the other page, or the part this one cuts off" onClick={() => addRef.current?.click()}>
              <CameraIcon size={14} /> Add a photo
            </button>
            <button className="small" disabled={pages.busy} title="Use another photo in place of this one" onClick={() => retakeRef.current?.click()}>
              Retake {photos.length > 1 ? `photo ${page + 1}` : 'this photo'}
            </button>
            {photos.length > 1 && (
              <button className="small ghost" disabled={pages.busy} onClick={() => pages.onRemove(page)}>Take photo {page + 1} out</button>
            )}
            <input
              ref={addRef} type="file" accept="image/*" multiple hidden aria-label="Add a photo"
              onChange={(e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) pages.onAdd(files); }}
            />
            <input
              ref={retakeRef} type="file" accept="image/*" hidden aria-label="Retake the photo"
              onChange={(e) => { const file = e.target.files[0]; e.target.value = ''; if (file) pages.onRetake(page, file); }}
            />
          </div>
        )}
        <div className="sv-calib">
          <label>
            <input type="checkbox" checked={bandOn} onChange={(e) => setBandOn(e.target.checked)} />
            band on the row
          </label>
          {bandOn && (<>
          <span className="muted-note">Line it up with the sheet:</span>
          <label>
            first row
            <input
              type="range" min="0" max="0.5" step="0.005"
              value={calib.top}
              onChange={(e) => setCalib((c) => ({ ...c, top: Number(e.target.value) }))}
            />
          </label>
          <label>
            last row
            <input
              type="range" min="0.5" max="1" step="0.005"
              value={calib.bottom}
              onChange={(e) => setCalib((c) => ({ ...c, bottom: Number(e.target.value) }))}
            />
          </label>
          <label>
            rows per column
            <input
              type="number" min="5" max="80"
              value={calib.rows}
              onChange={(e) => setCalib((c) => ({ ...c, rows: Number(e.target.value) || 20 }))}
            />
          </label>
          <label>
            layout
            <select
              value={calib.columns}
              onChange={(e) => setCalib((c) => ({ ...c, columns: Number(e.target.value) }))}
            >
              <option value={1}>One column</option>
              <option value={2}>Two columns</option>
            </select>
          </label>
          </>)}
        </div>
      </div>

      {suggestions?.length > 0 && (
        <div className="sv-suggest">
          <strong>Looks like:</strong>
          {suggestions.map((s) => (
            <button key={s} className="small" onClick={() => onUseSuggestion(s)}>{s}</button>
          ))}
        </div>
      )}
    </div>
  );
}
