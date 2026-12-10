// Which studies a Shuffle takes (the Board Editor's tests of a folder): the
// coach ticks the lines taught, and only those come up. Kept per study in
// settings.shuffleIn ({ id: true | false }), so the choice syncs to the
// coach's other devices and follows a study through a rename or a move.
//
// A study with no choice yet is one recorded since the folder was last
// picked from: left out ("new") until it's ticked, so a line not yet taught
// can't turn up in a test. A folder none of whose studies has a choice yet —
// never shuffled with the pick list — starts with all of them ticked.
//
// No default in settingsDefaults on purpose: absent reads as {}, and a new
// default would rewrite every device's settings on its first sync.

export function picksOf(settings) {
  const m = settings?.shuffleIn;
  return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
}

const decided = (picks, id) => typeof picks?.[id] === 'boolean';

// A folder's studies as the pick list shows them: which are ticked, and which
// are new (no choice yet, in a folder that has had one).
export function pickState(studies, picks) {
  const list = studies ?? [];
  if (!list.some((p) => decided(picks, p.id))) {
    return { ticked: new Set(list.map((p) => p.id)), fresh: new Set() };
  }
  return {
    ticked: new Set(list.filter((p) => picks[p.id] === true).map((p) => p.id)),
    fresh: new Set(list.filter((p) => !decided(picks, p.id)).map((p) => p.id)),
  };
}

// The studies a Shuffle of these takes, in their order.
export function pickedStudies(studies, picks) {
  const { ticked } = pickState(studies, picks);
  return (studies ?? []).filter((p) => ticked.has(p.id));
}

// The choice made in the pick list kept: every study shown (`shown`, ids) in
// or out as `ticked` says; choices for studies no longer saved (`existing`,
// ids — omitted: all kept) dropped, so the map doesn't outgrow the library.
export function withPicks(picks, shown, ticked, existing = null) {
  const keep = existing ? new Set(existing) : null;
  const on = ticked instanceof Set ? ticked : new Set(ticked ?? []);
  const out = {};
  for (const [id, v] of Object.entries(picks ?? {})) {
    if (typeof v === 'boolean' && (!keep || keep.has(id))) out[id] = v;
  }
  for (const id of shown ?? []) out[id] = on.has(id);
  return out;
}

// The same choices (so an unchanged pick list isn't a settings change to sync).
export function samePicks(a, b) {
  const x = a ?? {};
  const y = b ?? {};
  const kx = Object.keys(x);
  return kx.length === Object.keys(y).length && kx.every((k) => y[k] === x[k]);
}
