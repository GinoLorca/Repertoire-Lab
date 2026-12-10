import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { isDrill } from '../lib/drills';
import { pickState } from '../lib/shufflePicks';
import { ShuffleIcon } from './Icons';

// Before a Shuffle: which of a folder's studies it takes. Every study in the
// folder and its sub-folders, a tick box each (a sub-folder's heading ticks
// or unticks all of its own), the choice as it was left last time
// (lib/shufflePicks.js) — a study recorded since marked new and left out.
// `node` is the folder (lib/folderTree.js), `picks` settings.shuffleIn.
// onStart(studies to shuffle, ids shown, ids ticked).
export default function ShufflePickSheet({ node, picks, onStart, onClose }) {
  const groups = useMemo(() => {
    const own = { folder: node.folder, name: node.name, items: (node.items ?? []).filter(isDrill), top: true };
    const subs = (node.subs ?? []).map((x) => ({ folder: x.folder, name: x.name, items: x.items.filter(isDrill) }));
    return [own, ...subs].filter((g) => g.items.length);
  }, [node]);
  const all = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const first = useMemo(() => pickState(all, picks), [all, picks]);
  const [ticked, setTicked] = useState(() => first.ticked);
  const fresh = first.fresh;

  const setMany = (ids, on) => setTicked((t) => {
    const next = new Set(t);
    for (const id of ids) { if (on) next.add(id); else next.delete(id); }
    return next;
  });
  const chosen = all.filter((p) => ticked.has(p.id));
  const n = chosen.length;
  const start = () => { if (n) onStart(chosen, all.map((p) => p.id), ticked); };

  return createPortal(
    <div className="sheet-scrim" onClick={onClose}>
      <div className="sheet shuffle-pick" role="dialog" aria-label={`Shuffle “${node.name}”`} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" aria-hidden="true" />
        <div className="sheet-title">Shuffle “{node.name}”</div>
        <p className="shuffle-pick-hint">
          Tick the lines you’ve taught — only those come up. Your choice is kept for next time.
        </p>
        <div className="shuffle-pick-quick">
          <button type="button" className="small" onClick={() => setMany(all.map((p) => p.id), true)}>All</button>
          <button type="button" className="small" onClick={() => setMany(all.map((p) => p.id), false)}>None</button>
          <span className="muted-note">{n} of {all.length} ticked</span>
        </div>
        <div className="sheet-rows">
          {groups.map((g) => {
            const ids = g.items.map((p) => p.id);
            const on = ids.filter((id) => ticked.has(id)).length;
            return (
              <div key={g.folder} className="shuffle-pick-group">
                {(groups.length > 1 || !g.top) && (
                  <label className="shuffle-pick-head">
                    <input
                      type="checkbox"
                      checked={on === ids.length}
                      ref={(el) => { if (el) el.indeterminate = on > 0 && on < ids.length; }}
                      onChange={(e) => setMany(ids, e.target.checked)}
                    />
                    <span className="shuffle-pick-name">{g.name}</span>
                    <span className="muted-note">{on}/{ids.length}</span>
                  </label>
                )}
                {g.items.map((p) => (
                  <label key={p.id} className={`shuffle-pick-row${groups.length > 1 || !g.top ? ' indent' : ''}`}>
                    <input type="checkbox" checked={ticked.has(p.id)} onChange={(e) => setMany([p.id], e.target.checked)} />
                    <span className={`lib-side ${p.drill?.side === 'black' ? 'black' : 'white'}`} aria-hidden="true" />
                    <span className="shuffle-pick-name">{p.name}</span>
                    {fresh.has(p.id) && <span className="shuffle-pick-new" title="Recorded since you last picked: left out until you tick it">new</span>}
                  </label>
                ))}
              </div>
            );
          })}
        </div>
        <div className="shuffle-pick-actions">
          <button type="button" className="sheet-cancel" onClick={onClose}>Cancel</button>
          <button type="button" className="sheet-cancel primary" disabled={!n} onClick={start}>
            <ShuffleIcon size={16} /> {n ? `Shuffle ${n} ${n === 1 ? 'study' : 'studies'}` : 'Tick at least one'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
