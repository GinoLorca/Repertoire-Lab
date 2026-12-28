// Another student's name in lines on their way to this one: where it comes up,
// and whether it stays. Asked before anything is copied or sent, by the Send
// window (SendToStudent) and the Library's Copy from….
import React from 'react';
import { sayInstead } from '../lib/give';

const WHAT = {
  opening: 'Name of the opening',
  course: 'Name of a course',
  folder: 'Name of a folder',
  chapter: 'Name of a chapter',
  video: 'Name of a video',
  theme: 'Theme',
  line: 'Name of a line',
};
const placeOf = (m) => [...m.where, m.kind !== 'note' ? WHAT[m.kind] : (m.move ? `note on ${m.move}` : 'note at the start')].join(' · ');

const MOST = 60; // enough to judge by; past that it's a count

// `mentions`: lib/give nameMentions. `was`: the student whose lines they are.
// `now`: the names of whoever gets them — nobody's, when it's an account that
// isn't on your Coaches Corner: then the name can only stay or not go.
export default function NameQuestion({ mentions, was, now, sending = false, onBack, onKeep, onSwap }) {
  const said = mentions[0].text.find((x) => x.kind).text;
  const instead = now.length === 1 ? sayInstead({ name: said, chapters: [] }, { was, now: now[0] }).name : null;
  const reader = now.length === 1 ? now[0] : (now.length ? 'each of them' : 'they');
  return (
    <div className="modal send-modal name-q" onClick={(e) => e.stopPropagation()}>
      <div className="send-body">
        <div className="page-head">
          <h2>“{said}” comes up in {mentions.length === 1 ? 'one place' : `${mentions.length} places`}</h2>
        </div>
        <p className="hint">
          These are {was}’s lines, and this is what {reader} would read.
          {now.length > 0 && ` ${was}’s own copy stays the same whatever you choose.`}
        </p>
        <ul className="name-q-list">
          {mentions.slice(0, MOST).map((m, i) => (
            <li key={i}>
              <span className="name-q-where">{placeOf(m)}</span>
              <span className="name-q-text">
                {m.text.map((x, j) => (x.kind ? <mark key={j}>{x.text}</mark> : <React.Fragment key={j}>{x.text}</React.Fragment>))}
              </span>
            </li>
          ))}
          {mentions.length > MOST && <li className="name-q-where">…and {mentions.length - MOST} more</li>}
        </ul>
      </div>
      <div className="send-foot">
        <div className="modal-actions name-q-actions">
          <button onClick={onBack}>Back</button>
          <button className={now.length ? '' : 'primary'} onClick={onKeep}>
            {now.length ? `Keep “${said}”` : (sending ? 'Send it like this' : 'Copy it like this')}
          </button>
          {now.length > 0 && (
            <button className="primary" onClick={onSwap}>
              {instead ? `Say “${instead}” instead` : 'Say each student’s own name'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
