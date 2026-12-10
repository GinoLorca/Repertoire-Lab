// A drill asked to be played from somewhere else — the Practice page's
// Drills, a folder's "Play all" there: which position, and which folder to go
// on through (Next drill). It waits here for the Board Editor to open that
// position (once), the way positionsTab's askFind waits for Positions.
const asked = new Map();

// `shuffle`: the folder's studies in a random order, names hidden (a test).
export function askPlay(positionId, scope = null, shuffle = false) {
  if (!positionId) return;
  asked.set(positionId, { scope: typeof scope === 'string' ? scope : null, shuffle: shuffle === true });
}

// Read without taking it (a Shuffle asks for its pick list first).
export function peekPlay(positionId) {
  return asked.get(positionId) ?? null;
}

export function takePlay(positionId) {
  const a = asked.get(positionId) ?? null;
  asked.delete(positionId);
  return a;
}
