// Folders in two levels: a folder, and sub-folders inside it — "Italian ›
// Fried Liver" — for the Board Editor's saved positions and drills.
//
// A folder is still only the name a position carries (`folder`, see
// lib/savedPositions.js); a sub-folder's name is its folder's, " › ", and its
// own. So nothing new is kept, sync and links carry on as they were, and a
// build from before sub-folders shows "Italian › Fried Liver" as a folder of
// that name. Two levels and no more: anything after a second " › " is part of
// the sub-folder's name.
//
// The order folders read in is the owner's arranged order (folderOrderFor),
// one list for both levels: folder names for the folders, full names for the
// sub-folders. What it doesn't name yet reads A–Z (numbers as numbers),
// after what it does. Inside a folder, its own positions come first, then its
// sub-folders — what's taught first, then its variations.
import { folderOf, ownerOf } from './savedPositions';
import { isDrill } from './drills';

export const SUB_SEP = ' › ';

// [folder, sub-folder]: ['Italian', 'Fried Liver'], ['Italian', ''], ['', ''].
export function splitFolder(f) {
  const s = String(f ?? '').trim();
  const i = s.indexOf(SUB_SEP.trim());
  if (i < 0) return [s, ''];
  return [s.slice(0, i).trim(), s.slice(i + 1).trim()];
}
export const joinFolder = (top, sub) => {
  const t = String(top ?? '').trim();
  const s = String(sub ?? '').trim();
  return t && s ? `${t}${SUB_SEP}${s}` : t;
};
export const topOf = (f) => splitFolder(f)[0];
export const subOf = (f) => splitFolder(f)[1];
// The way a name is shown: the separator as the app writes it.
export const normalFolder = (f) => joinFolder(...splitFolder(f));

// A name as typed, for one level: no separator inside it (it would make a
// third level), spaces tidied.
export const cleanFolderName = (name) => String(name ?? '').replace(/›/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80);

// Whether a position filed in `folder` is in `scope`: the folder itself, or —
// for a folder — any of its sub-folders. '' is "not in a folder".
export function inScope(folder, scope) {
  const f = normalFolder(folder);
  const s = normalFolder(scope);
  if (f === s) return true;
  return Boolean(s) && !subOf(s) && topOf(f) === s;
}

const byName = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

// The folders in their order: as arranged, then A–Z.
function ordered(names, arranged) {
  const set = new Set(names);
  const first = [...new Set(arranged.filter((n) => set.has(n)))];
  const placed = new Set(first);
  return [...first, ...names.filter((n) => !placed.has(n)).sort(byName)];
}

// The tree of one owner's positions (already only theirs, in the list's
// order): [{ folder, name, items, subs: [{ folder, name, items }] }], the
// folders in order, then { folder: '', name: '', items, subs: [] } for what's
// in no folder (when there's any).
export function folderTree(list, order = []) {
  const arranged = (order ?? []).map(normalFolder);
  const tops = new Map(); // top -> { items, subs: Map(sub -> items) }
  const loose = [];
  for (const p of list ?? []) {
    const [top, sub] = splitFolder(folderOf(p));
    if (!top) { loose.push(p); continue; }
    if (!tops.has(top)) tops.set(top, { items: [], subs: new Map() });
    const t = tops.get(top);
    if (!sub) t.items.push(p);
    else {
      if (!t.subs.has(sub)) t.subs.set(sub, []);
      t.subs.get(sub).push(p);
    }
  }
  // A folder's place: its own, or else the first of its sub-folders' that's arranged.
  const topRank = arranged.map((f) => topOf(f));
  const out = ordered([...tops.keys()], topRank).map((top) => {
    const t = tops.get(top);
    const subNames = ordered([...t.subs.keys()], arranged.filter((f) => topOf(f) === top && subOf(f)).map(subOf));
    return {
      folder: top,
      name: top,
      items: t.items,
      subs: subNames.map((s) => ({ folder: joinFolder(top, s), name: s, items: t.subs.get(s) })),
    };
  });
  if (loose.length) out.push({ folder: '', name: '', items: loose, subs: [] });
  return out;
}

// Everything in a node, in the order it reads: its own, then each sub-folder's.
export const nodeItems = (node) => [...(node?.items ?? []), ...(node?.subs ?? []).flatMap((s) => s.items)];

// The node for a folder name ('' : what's in no folder), or null.
export function findNode(tree, folder) {
  const f = normalFolder(folder);
  for (const t of tree ?? []) {
    if (t.folder === f) return t;
    for (const s of t.subs) if (s.folder === f) return s;
  }
  return null;
}

// The drills of one owner's `scope` (a folder with its sub-folders, or a
// sub-folder), in the order they read: what "Play all" plays, and "Next
// drill" goes through.
export function drillsInScope(list, ownerId, scope, order = []) {
  const mine = (list ?? []).filter((p) => ownerOf(p) === (ownerId || null));
  const node = findNode(folderTree(mine, order), scope);
  return node ? nodeItems(node).filter(isDrill) : [];
}

// ---------- Renaming and moving folders ----------

// A folder renamed (or moved): every position in it, and in its sub-folders,
// goes with it. `to` may be a sub-folder's name ("Open games › Italian"): a
// folder moved into another. That's refused for a folder that has sub-folders
// of its own (it would make three levels): the list comes back as it was.
export function moveFolder(list, from, to, ownerId = null, now = Date.now()) {
  const src = normalFolder(from);
  const dst = normalFolder(to);
  const owner = ownerId || null;
  if (!src || !dst || src === dst) return list;
  const mine = (p) => ownerOf(p) === owner;
  const isTop = !subOf(src);
  if (isTop && subOf(dst) && (list ?? []).some((p) => mine(p) && topOf(folderOf(p)) === src && subOf(folderOf(p)))) return list;
  if (isTop && topOf(dst) === src) return list; // into itself
  return (list ?? []).map((p) => {
    if (!mine(p)) return p;
    const f = normalFolder(folderOf(p));
    if (f === src) return { ...p, folder: dst, updatedAt: now };
    if (isTop && topOf(f) === src && subOf(f)) return { ...p, folder: joinFolder(dst, subOf(f)), updatedAt: now };
    return p;
  });
}

// …and its place in the arranged order, sub-folders' too.
export function moveFolderInOrder(order, from, to) {
  const src = normalFolder(from);
  const dst = normalFolder(to);
  if (!Array.isArray(order) || !src || !dst || src === dst) return order;
  const isTop = !subOf(src);
  const renamed = order.map(normalFolder).map((f) => {
    if (f === src) return dst;
    if (isTop && topOf(f) === src && subOf(f)) return joinFolder(dst, subOf(f));
    return f;
  });
  return [...new Set(renamed)];
}

// Folders arranged by hand: `names` (folders, or one folder's sub-folders as
// full names) in this order, the rest of the order as it was.
export function arrangeInOrder(order, names) {
  const given = (names ?? []).map(normalFolder);
  const set = new Set(given);
  return [...given, ...(order ?? []).map(normalFolder).filter((f) => !set.has(f))];
}

// The positions with `ids` in this order, each in the place one of them had —
// a folder's own positions arranged, nothing else moved.
export function arrangeItems(list, ids) {
  const all = [...(list ?? [])];
  const want = (ids ?? []).filter((id, i, a) => a.indexOf(id) === i);
  const slots = [];
  all.forEach((p, i) => { if (want.includes(p.id)) slots.push(i); });
  if (slots.length !== want.length) return list;
  const byId = new Map(all.map((p) => [p.id, p]));
  slots.forEach((slot, k) => { all[slot] = byId.get(want[k]); });
  return all;
}

// ---------- Where a new drill goes ----------

// The drill of one owner's that shares the most opening moves with a line
// from the same start — where the line probably belongs — and a name for the
// line from where it leaves it ("3…Nf6 4.Ng5"). At least three moves (plies)
// in common to count. { folder, like (that drill), shared, name } or null.
export function suggestHome(list, ownerId, startFen, moves, label) {
  const start = String(startFen ?? '').split(' ').slice(0, 4).join(' ');
  let best = null;
  for (const p of list ?? []) {
    if (!isDrill(p) || ownerOf(p) !== (ownerId || null)) continue;
    if (String(p.fen ?? '').split(' ').slice(0, 4).join(' ') !== start) continue;
    const theirs = p.drill.moves;
    let n = 0;
    while (n < moves.length && n < theirs.length && theirs[n] === moves[n]) n += 1;
    if (n >= 3 && (!best || n > best.shared)) best = { like: p, shared: n };
  }
  if (!best) return null;
  const at = Math.min(best.shared, Math.max(0, moves.length - 1));
  const name = at < moves.length
    ? [label(at, moves[at]), moves[at + 1] ? label(at + 1, moves[at + 1]) : null].filter(Boolean).join(' ')
    : '';
  return { folder: normalFolder(folderOf(best.like)), like: best.like, shared: best.shared, name };
}
