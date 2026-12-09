// A drill asked to be played from somewhere else — the Practice page's
// Drills, a folder's "Play all" there: which position, and which folder to go
// on through (Next drill). It waits here for the Board Editor to open that
// position (once), the way positionsTab's askFind waits for Positions.
const asked = new Map();

export function askPlay(positionId, scope = null) {
  if (!positionId) return;
  asked.set(positionId, { scope: typeof scope === 'string' ? scope : null });
}

export function takePlay(positionId) {
  const a = asked.get(positionId) ?? null;
  asked.delete(positionId);
  return a;
}
