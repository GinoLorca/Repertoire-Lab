// The scoresheet photo in its panel (components/SheetVerify): where it sits
// and how large, for dragging, zooming and following the row being checked.
//
// A view is { s, x, y }: screen pixels per photo pixel, and where the photo's
// top-left corner is in the panel. photo and panel are { w, h }.
//
// The photo can be dragged past every edge of the panel, so a corner of the
// sheet can be brought to the middle; a strip of it always stays in sight, so
// it can't be lost.

// How much of the photo stays in the panel, however far it's dragged.
const KEEP_PX = 72;
// The furthest in: this many times the size at which it fills the panel's width.
export const MAX_ZOOM = 8;

const sized = (b) => Boolean(b && b.w > 0 && b.h > 0);

// The whole photo in sight, in the middle.
export function fitPage(photo, panel) {
  if (!sized(photo) || !sized(panel)) return { s: 1, x: 0, y: 0 };
  const s = Math.min(panel.w / photo.w, panel.h / photo.h);
  return { s, x: (panel.w - photo.w * s) / 2, y: (panel.h - photo.h * s) / 2 };
}

// As wide as the panel, from its top (in the middle when it's shorter).
export function fitWidth(photo, panel) {
  if (!sized(photo) || !sized(panel)) return { s: 1, x: 0, y: 0 };
  const s = panel.w / photo.w;
  return { s, x: 0, y: Math.max(0, (panel.h - photo.h * s) / 2) };
}

// Within bounds: neither too small, too large, nor out of the panel.
export function clampView(v, photo, panel) {
  if (!sized(photo) || !sized(panel)) return v;
  const wide = panel.w / photo.w;
  const s = Math.min(wide * MAX_ZOOM, Math.max(fitPage(photo, panel).s * 0.5, v.s));
  const side = (at, len, room) => {
    const keep = Math.min(KEEP_PX, len / 2, room / 2);
    return Math.min(room - keep, Math.max(keep - len, at));
  };
  return { s, x: side(v.x, photo.w * s, panel.w), y: side(v.y, photo.h * s, panel.h) };
}

export const panBy = (v, dx, dy, photo, panel) => clampView({ ...v, x: v.x + dx, y: v.y + dy }, photo, panel);

// `by` times larger, the spot at (px, py) staying where it is.
export function zoomAt(v, by, px, py, photo, panel) {
  const s = clampView({ ...v, s: v.s * by }, photo, panel).s;
  const k = s / v.s;
  return clampView({ s, x: px - (px - v.x) * k, y: py - (py - v.y) * k }, photo, panel);
}

// Two fingers: from where they were (a, b) to where they are (c, d), each
// { x, y } — larger or smaller by how far apart, and along with their middle.
export function pinchTo(v, [a, b], [c, d], photo, panel) {
  const gap = (p, q) => Math.max(1, Math.hypot(p.x - q.x, p.y - q.y));
  const mid = (p, q) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  const from = mid(a, b);
  const to = mid(c, d);
  const z = zoomAt(v, gap(c, d) / gap(a, b), from.x, from.y, photo, panel);
  return panBy(z, to.x - from.x, to.y - from.y, photo, panel);
}

// How large it is, as a percentage of filling the panel's width.
export const zoomPercent = (v, photo, panel) => (
  sized(photo) && sized(panel) ? Math.round((v.s / (panel.w / photo.w)) * 100) : 100);

// The row being checked, kept in sight: band is { top, height, left, width }
// as fractions of the photo. Up or down only as far as it takes to have the
// row clear of the panel's edges; `across` (another column) sideways too, so
// a photo dragged aside stays where it was put while going down a column.
export function follow(v, band, photo, panel, { across = false, centre = false } = {}) {
  if (!sized(photo) || !sized(panel)) return v;
  const h = photo.h * v.s;
  const w = photo.w * v.s;
  let { x, y } = v;
  // A photo that fits is all in sight already.
  if (h > panel.h) {
    const top = band.top * h;
    const bottom = top + band.height * h;
    const room = panel.h * 0.25;
    if (centre) y = panel.h / 2 - (top + bottom) / 2;
    else if (y + top < room) y = room - top;
    else if (y + bottom > panel.h - room) y = panel.h - room - bottom;
    // following never leaves an empty strip that wasn't there
    if (y !== v.y) y = Math.min(Math.max(0, v.y), Math.max(Math.min(panel.h - h, v.y), y));
  }
  if (across && w > panel.w) {
    const left = band.left * w;
    const right = left + Math.min(band.width * w, panel.w);
    if (x + left < 0) x = -left;
    else if (x + right > panel.w) x = panel.w - right;
  }
  return clampView({ ...v, x, y }, photo, panel);
}
