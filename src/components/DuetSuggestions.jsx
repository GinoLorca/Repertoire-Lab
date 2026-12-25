import React, { useState } from 'react';
import MoveBadge from './MoveBadge';
import { BADGE_BY_ID } from '../lib/badges';
import { acceptedWords } from '../lib/duet/suggest';

// Larry-Duet's card on the analysis board: what it suggests on the move on
// the board, each with Accept and ✕ (dismiss), then Accept all for the whole
// game and its written review. The coach's alone; an accepted one is in the
// game's review, and leaves the card; a dismissed one just leaves it.
//   s: useSuggestions (components/DuetProvider); here: this move's, in words
//   (lib/duet/suggest describe); student: who sees the review, '' for no one.
export default function DuetSuggestions({ s, here, student }) {
  const [reading, setReading] = useState(false);
  const n = s.items.length;
  const gets = student ? `${student} will see it` : 'It goes into this game’s review';
  const last = s.last;
  return (
    <div className="side-note review-move-note duet-move-note">
      <div className="review-move-head">
        <span>Larry-Duet <span className="muted-note">{n ? '· only you see this until you accept it' : s.review ? '· all looked over but its written review' : '· all looked over'}</span></span>
      </div>
      {here.map((x) => (
        <div key={x.id} className="review-move-row duet-suggestion">
          <Sign x={x} />
          <span className="duet-says">
            {x.title && <strong>{x.title}</strong>}
            {x.title && x.text ? (x.kind === 'letter' ? ': ' : ' — ') : ''}
            {x.text}
          </span>
          <button type="button" className="small duet-accept" onClick={() => s.accept([x.id])} title={`Accept it into your review. ${gets}.`}>
            Accept
          </button>
          <button type="button" className="small ghost duet-no" onClick={() => s.dismiss([x.id])} aria-label="Dismiss this suggestion" title="Dismiss this suggestion (you can bring it back)">
            ✕
          </button>
        </div>
      ))}
      {!here.length && n > 0 && <p className="muted-note">Nothing on this move. ✎ in the move list marks where it has something to say.</p>}
      {last && (
        <p className="muted-note duet-done" role="status">
          {acceptedWords(last, student)}
          {s.undo && <button type="button" className="small duet-undo" onClick={s.undo}>Undo</button>}
        </p>
      )}
      <div className="duet-actions">
        {n > 0 && (
          <button type="button" className="small duet-accept-all" onClick={() => s.accept('all')} title={`Accept every suggestion in this game into your review. ${gets}.`}>
            Accept all {n}
          </button>
        )}
        <button type="button" className="small ghost duet-full-btn" aria-expanded={reading} onClick={() => setReading((v) => !v)}>
          {reading ? 'Hide its written review' : 'Read its written review'}
        </button>
        {s.dismissed > 0 && (
          <button type="button" className="small ghost duet-back" onClick={s.bringBack} title="Show what you dismissed on this game again">
            {s.dismissed} dismissed · Bring back
          </button>
        )}
      </div>
      {reading && (
        <>
          <div className="duet-full">{paragraphs(s.P.rv)}</div>
          {s.review
            ? (
              <button type="button" className="small duet-accept" onClick={() => s.accept('review')} title={`Accept the written review into your review. ${gets}.`}>
                Accept the written review
              </button>
            )
            : <p className="muted-note">It’s in your review{student ? `, which ${student} sees` : ''}.</p>}
        </>
      )}
    </div>
  );
}

function Sign({ x }) {
  if (x.badge) return <><MoveBadge id={x.badge} size={17} /><span className="duet-says"><strong>{BADGE_BY_ID[x.badge]?.label}</strong></span></>;
  const text = x.letter || (x.tactic ? 'T' : x.kind === 'line' ? '↳' : x.kind === 'marks' ? '↗' : '✎');
  const style = !x.color ? undefined : x.theirs ? { color: x.color, borderColor: x.color } : { background: x.color };
  return <span className={`mt-chip${x.theirs ? ' hollow' : ''}${x.color ? '' : ' duet-line-chip'}`} style={style} aria-hidden="true">{text}</span>;
}

// Its written review as paragraphs, its **bold** as bold — all it uses;
// everything else stays text (React writes it as text, never markup).
function paragraphs(text) {
  return String(text ?? '').split(/\n{2,}/).map((para, i) => (
    // eslint-disable-next-line react/no-array-index-key
    <p key={i}>
      {para.split(/(\*\*[^*\n]+\*\*)/).map((bit, j) => (/^\*\*[^*\n]+\*\*$/.test(bit)
        // eslint-disable-next-line react/no-array-index-key
        ? <strong key={j}>{bit.slice(2, -2)}</strong>
        : bit))}
    </p>
  ));
}
