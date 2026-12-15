import React, { useState } from 'react';
import { useDuet } from './DuetProvider';

// A game's Larry-Duet line on its card: where it stands with the Mac, and a
// button when there's something to press — Send now (before the automatic
// send gets to it), Ask again (after the Mac couldn't), Hide. The coach's
// alone: nothing on a student's device, nor on one not signed in to Lichess,
// nor for a game that can't go (too short, from a set-up position).
export default function DuetChip({ game }) {
  const duet = useDuet();
  const [busy, setBusy] = useState(false);
  const st = duet?.statusFor(game);
  if (!st) return null;
  const button = st.key === 'soon' ? 'Send now'
    : ['failed', 'undone', 'refused'].includes(st.key) ? 'Ask again' : st.key === 'added' ? 'Hide' : null;
  const press = async () => {
    if (st.key === 'added' && !window.confirm('Hide Larry-Duet’s analysis of this game on all your devices? Ask again brings a new one.')) return;
    setBusy(true);
    try { await (st.key === 'added' ? duet.undo(game) : duet.ask(game)); } finally { setBusy(false); }
  };
  return (
    <span className={`duet-chip duet-${st.key}`}>
      <span className="duet-dot" aria-hidden="true" />
      <span className="duet-text">{st.text}</span>
      {button && (
        <button type="button" className="small ghost duet-btn" onClick={press} disabled={busy}
          title={st.key === 'soon' ? 'Send this game to your Mac for Larry-Duet’s full analysis now'
            : st.key === 'added' ? 'Hide Larry-Duet’s analysis of this game (on all your devices)' : 'Ask your Mac for Larry-Duet’s full analysis of this game again'}
        >
          {busy ? (st.key === 'added' ? 'Hiding…' : 'Sending…') : button}
        </button>
      )}
    </span>
  );
}
