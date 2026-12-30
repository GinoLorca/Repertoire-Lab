import React from 'react';
import { useDuet } from './DuetProvider';

// How a player's games stand with Larry-Duet, on their page: "9 of 14
// analysed · 5 waiting", what holds them up when something does, and Analyse
// next, which moves the ones that wait to the front of the Mac's line (and
// asks again for those that couldn't be done). The coach's alone: nothing on a
// student's device, nor for a coach who doesn't use Larry-Duet.
export default function DuetStanding({ player }) {
  const duet = useDuet();
  const s = duet?.standingFor?.(player);
  if (!s) return null;
  const whose = player.kind === 'self' ? 'your' : `${player.name}’s`;
  const going = s.sending ? `Sending ${Math.min(s.sending.n + 1, s.sending.of)} of ${s.sending.of}…`
    : s.left && duet.looking ? 'Sending…' : null;
  return (
    <div className="duet-standing">
      <span className="duet-count" aria-live="polite">
        <span className={`duet-dot${s.done === s.games ? ' all' : ''}`} aria-hidden="true" />
        Larry-Duet: {s.text}
      </span>
      {(going || s.next > 0) && (
        <button
          type="button"
          className="small"
          disabled={Boolean(going)}
          title={`Moves ${whose} ${s.next === 1 ? 'game that isn’t' : 'games that aren’t'} analysed yet to the front of your Mac’s line`}
          onClick={() => duet.analyseNext(player)}
        >
          {going ?? 'Analyse next'}
        </button>
      )}
      {!going && s.left > 0 && <span className="duet-more">{s.left} more {s.left === 1 ? 'goes' : 'go'} to the front as your Mac makes room.</span>}
      {s.note && <span className="duet-more">{s.note}</span>}
    </div>
  );
}
