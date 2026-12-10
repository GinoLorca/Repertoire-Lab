// The Board Editor's saved positions and drills, as a library: folders and
// their sub-folders (lib/folderTree.js), opened and closed, with each drill's
// side, how many moves the student plays, and its tick from the last time it
// was played through on this device. In place of the dropdown it replaces.
//
// A row opens its position (a drill opens in Trainer); a drill's eye plays it
// straight away. A folder's ▶ plays every drill in it, its sub-folders'
// too; its ⋯ holds what's done to the folder itself (the editor's, given as
// `folderMenu`).
import React, { useEffect, useMemo, useState } from 'react';
import { isDrill } from '../lib/drills';
import { folderOf } from '../lib/savedPositions';
import { nodeItems, topOf } from '../lib/folderTree';
import MoreMenu from './MoreMenu';
import {
  EyeIcon, FolderIcon, PlayIcon, PencilIcon, ShuffleIcon, TrashIcon,
} from './Icons';

const OPEN_KEY = 'rl.editor.openFolders';
const FILTER_KEY = 'rl.editor.libraryFilter';
const readJson = (key, fallback) => {
  try { const v = JSON.parse(localStorage.getItem(key) ?? 'null'); return v ?? fallback; } catch { return fallback; }
};
const keep = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* no room: not kept */ } };

// How many of a drill's moves are the student's: every other one, from
// whoever moves first in its position.
export function studentMoveTotal(p) {
  const n = p?.drill?.moves?.length ?? 0;
  const whiteFirst = String(p?.fen ?? '').split(' ')[1] !== 'b';
  const whites = whiteFirst ? Math.ceil(n / 2) : Math.floor(n / 2);
  return p?.drill?.side === 'black' ? n - whites : whites;
}
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

function summary(items, done) {
  const drills = items.filter(isDrill);
  const rest = items.length - drills.length;
  const ticked = drills.filter((p) => done[p.id]).length;
  const parts = [];
  if (drills.length) parts.push(plural(drills.length, 'study', 'studies') + (ticked ? ` · ${ticked} done` : ''));
  if (rest) parts.push(plural(rest, 'position'));
  return parts.join(' · ');
}

export default function PositionLibrary({
  tree, ownerKey, selectedId, done, folderWord, onOpen, onPlay, onPlayFolder, folderMenu, onRename = null, onDelete = null,
  onShuffleFolder = null, shuffleCount = null, onResetTicks = null,
}) {
  const all = useMemo(() => tree.flatMap(nodeItems), [tree]);
  const drillCount = all.filter(isDrill).length;
  const mixed = drillCount > 0 && drillCount < all.length;
  const [filter, setFilter] = useState(() => readJson(FILTER_KEY, 'all'));
  const shownFilter = mixed ? filter : 'all';
  const wanted = (p) => shownFilter === 'all' || (shownFilter === 'drills') === isDrill(p);

  // Which folders are open: as left on this device (by owner), and always the
  // one the open position is in.
  const [openMap, setOpenMap] = useState(() => readJson(OPEN_KEY, {}));
  const opened = openMap[ownerKey] ?? {};
  const selected = all.find((p) => p.id === selectedId) ?? null;
  const selFolder = selected ? folderOf(selected) : null;
  const isOpen = (folder) => (folder in opened ? opened[folder] : folder === selFolder || (selFolder != null && topOf(selFolder) === folder));
  const toggle = (folder) => {
    const next = { ...openMap, [ownerKey]: { ...opened, [folder]: !isOpen(folder) } };
    setOpenMap(next);
    keep(OPEN_KEY, next);
  };
  useEffect(() => { keep(FILTER_KEY, filter); }, [filter]);

  const row = (p, depth) => {
    const drill = isDrill(p);
    const d = done[p.id];
    return (
      <div key={p.id} className={`lib-row lib-item depth-${depth}${p.id === selectedId ? ' on' : ''}`}>
        <button
          type="button"
          className="lib-open"
          aria-current={p.id === selectedId ? 'true' : undefined}
          title={drill ? `Open “${p.name}” in the Move Trainer` : `Set up “${p.name}”`}
          onClick={() => onOpen(p)}
        >
          {drill
            ? <span className={`lib-side ${p.drill.side === 'black' ? 'black' : 'white'}`} title={`The student plays ${p.drill.side === 'black' ? 'Black' : 'White'}`} aria-hidden="true" />
            : <span className="lib-pos" aria-hidden="true">▦</span>}
          <span className="lib-name">{p.name}</span>
          {drill && <span className="lib-meta">{plural(studentMoveTotal(p), 'move')}</span>}
          {drill && d && (
            <span className={`lib-done${d.mistakes ? ' miss' : ''}`} title={d.mistakes ? `Last time: ${plural(d.mistakes, 'mistake')}` : 'Last time: no mistakes'}>
              ✓{d.mistakes ? <small>{d.mistakes}</small> : null}
            </span>
          )}
        </button>
        {/* The open one: rename it here. */}
        {p.id === selectedId && onRename && (
          <button type="button" className="lib-eye lib-rename" title={`Rename “${p.name}”`} aria-label={`Rename “${p.name}”`} onClick={onRename}>
            <PencilIcon size={15} />
          </button>
        )}
        {p.id === selectedId && onDelete && (
          <button type="button" className="lib-eye lib-delete" title={`Delete “${p.name}”`} aria-label={`Delete “${p.name}”`} onClick={onDelete}>
            <TrashIcon size={15} />
          </button>
        )}
        {drill && (
          <button type="button" className="lib-eye" title={`Play “${p.name}”`} aria-label={`Play “${p.name}”`} onClick={() => onPlay(p)}>
            <EyeIcon size={16} />
          </button>
        )}
      </div>
    );
  };

  const folderRow = (node, depth) => {
    const items = nodeItems(node);
    const drills = items.filter(isDrill).length;
    const open = isOpen(node.folder);
    return (
      <div className={`lib-row lib-folder depth-${depth}`}>
        <button type="button" className="lib-open" aria-expanded={open} onClick={() => toggle(node.folder)}>
          <span className={`lib-chev${open ? ' open' : ''}`} aria-hidden="true">›</span>
          <FolderIcon size={15} />
          <span className="lib-name">{node.name}</span>
          <span className="lib-meta">{summary(items, done)}</span>
        </button>
        {drills > 1 && onShuffleFolder && (() => {
          // Some held back (not taught yet): how many a Shuffle takes, on the button.
          const n = shuffleCount ? shuffleCount(node).n : drills;
          return (
            <button
              type="button"
              className={`lib-eye lib-shuffle${n < drills ? ' some' : ''}`}
              title={`Shuffle ${n === drills ? `all ${drills}` : `${n} of ${drills}`} in “${node.name}” — a test: pick the lines taught, then a random order, names hidden`}
              aria-label={`Shuffle “${node.name}”`}
              onClick={() => onShuffleFolder(node.folder)}
            >
              <ShuffleIcon size={15} />
              {n < drills && <span className="lib-shuffle-n">{n}/{drills}</span>}
            </button>
          );
        })()}
        {drills > 0 && (
          <button type="button" className="lib-eye lib-playall" title={`Play all ${plural(drills, 'study', 'studies')} in “${node.name}”`} aria-label={`Play all in “${node.name}”`} onClick={() => onPlayFolder(node.folder)}>
            <PlayIcon size={15} />
          </button>
        )}
        <MoreMenu items={folderMenu(node)} title={node.name} label={`“${node.name}” — ${folderWord} actions`} />
      </div>
    );
  };

  const groups = tree.map((t) => {
    const own = t.items.filter(wanted);
    const subs = t.subs.map((s) => ({ s, items: s.items.filter(wanted) })).filter((x) => x.items.length);
    if (!own.length && !subs.length) return null;
    if (!t.folder) {
      return (
        <div key="(none)" className="lib-group">
          <div className="lib-loose">No {folderWord}</div>
          {own.map((p) => row(p, 0))}
        </div>
      );
    }
    const open = isOpen(t.folder);
    return (
      <div key={t.folder} className="lib-group">
        {folderRow(t, 0)}
        {open && own.map((p) => row(p, 1))}
        {open && subs.map(({ s, items }) => (
          <div key={s.folder} className="lib-sub">
            {folderRow(s, 1)}
            {isOpen(s.folder) && items.map((p) => row(p, 2))}
          </div>
        ))}
      </div>
    );
  });

  const ticked = all.some((p) => done[p.id]);
  return (
    <div className="lib">
      {(mixed || (ticked && onResetTicks)) && (
        <div className="lib-filter" role="group" aria-label="Show">
          {mixed && [['all', 'All'], ['drills', 'Studies'], ['positions', 'Positions']].map(([k, label]) => (
            <button key={k} type="button" className={`folder-chip${shownFilter === k ? ' on' : ''}`} aria-pressed={shownFilter === k} onClick={() => setFilter(k)}>
              {label}
            </button>
          ))}
          {/* Each class starts fresh: the ✓ and mistakes taken off. */}
          {ticked && onResetTicks && (
            <button type="button" className="folder-chip lib-reset" title="Take the ✓ and mistakes off every study (on this device)" onClick={onResetTicks}>
              Reset ticks
            </button>
          )}
        </div>
      )}
      <div className="lib-list">{groups}</div>
    </div>
  );
}
