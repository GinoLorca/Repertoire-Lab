import React, { useState } from 'react';
import { useDuet } from './DuetProvider';
import { contentsOf, itemsOf } from '../lib/duet/suggest';

// When the Mac gave up on it: the time today, the day too before that.
function whenOf(ms) {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const time = { hour: 'numeric', minute: '2-digit' };
  return d.toDateString() === new Date().toDateString()
    ? `today, ${d.toLocaleTimeString(undefined, time)}`
    : d.toLocaleString(undefined, { month: 'short', day: 'numeric', ...time });
}

// A message longer than the line (a phone's) wraps beside its dot, not under it: the dot and the gap are 14px.
const BESIDE_DOT = { maxWidth: 'calc(100% - 14px)' };

// A game's Larry-Duet line on its card: where it stands with the Mac, and a
// button when there's something to press — Send now (before the automatic
// send gets to it), Ask again (after the Mac couldn't, or lost it), Hide. Under it, when
// the button was pressed and nothing got to Lichess: that, and what to do.
// The coach's alone: nothing on a student's device, nor on one not signed in
// to Lichess, nor for a game that can't go (too short, from a set-up position).
export default function DuetChip({ game }) {
  const duet = useDuet();
  const [busy, setBusy] = useState(false);
  const st = duet?.statusFor(game);
  const miss = busy ? null : duet?.missFor?.(game);
  // On a line of its own under the rest; there alone when the sign-in ran out (no status without one).
  const missed = miss && <span role="alert" style={{ color: 'var(--amber)', ...(st ? { flexBasis: '100%' } : BESIDE_DOT) }}>{miss}</span>;
  if (!st) {
    return missed ? <span className="duet-chip duet-refused"><span className="duet-dot" aria-hidden="true" />{missed}</span> : null;
  }
  const button = st.key === 'soon' ? 'Send now'
    : ['failed', 'undone', 'refused', 'lost'].includes(st.key) ? 'Ask again' : st.key === 'added' ? 'Hide' : null;
  // An analysis that's here: what it holds, and how much the coach has still to look over.
  const s = st.key === 'added' ? duet.suggestionsFor(game) : null;
  const all = s ? itemsOf(s.P).length : 0;
  const holds = !s ? st.text : `Larry-Duet: ${contentsOf(s.P, s.mark) || 'a written review'}${!all ? ''
    : !s.items.length ? ' — all looked over'
      : s.items.length === all ? ' — only you see them until you accept them'
        : ` — ${s.items.length} left to accept`}`;
  const press = async () => {
    if (st.key === 'added' && !window.confirm('Hide Larry-Duet’s analysis of this game on all your devices? Ask again brings a new one.')) return;
    setBusy(true);
    try { await (st.key === 'added' ? duet.undo(game) : duet.ask(game)); } finally { setBusy(false); }
  };
  return (
    <span className={`duet-chip duet-${st.key}`}>
      <span className="duet-dot" aria-hidden="true" />
      <span className="duet-text" style={BESIDE_DOT}>{holds}{st.at ? ` · ${whenOf(st.at)}` : ''}</span>
      {button && (
        <button type="button" className="small ghost duet-btn" onClick={press} disabled={busy}
          title={st.key === 'soon' ? 'Send this game to your Mac for Larry-Duet’s full analysis now'
            : st.key === 'added' ? 'Hide Larry-Duet’s suggestions on this game (on all your devices). What you accepted stays in your review.' : 'Ask your Mac for Larry-Duet’s full analysis of this game again'}
        >
          {busy ? (st.key === 'added' ? 'Hiding…' : 'Sending…') : button}
        </button>
      )}
      {missed}
    </span>
  );
}
