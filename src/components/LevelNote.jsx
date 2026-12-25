import React, { useState } from 'react';
import { useStore } from '../store';
import { LEVEL_MAX, levelOf } from '../lib/duet/level';
import { useDuet } from './DuetProvider';
import { PencilIcon } from './Icons';

// What a student already knows, on their page (lib/duet/level): the coach's
// alone, so it's behind its button — a student looking on sees the button and
// not the note — and written reviews are put in words for that reader.
export const LEVEL_EXAMPLE = 'First grader, has beaten 1000s, knows forks and pins';

export default function LevelNote({ player }) {
  const { state, dispatch } = useStore();
  const note = levelOf(state.settings, player.id);
  const told = useDuet()?.look?.hb?.lv >= 1; // the Mac reads it (lib/duet/protocol levelLine)
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const show = () => { setText(note); setOpen(true); };
  const save = () => { dispatch({ type: 'setLevelNote', playerId: player.id, text }); setOpen(false); };
  if (!open) {
    return (
      <button type="button" className="small ghost level-btn" onClick={show} title="What this student already knows. Only you see it; written reviews are put in words to suit it.">
        <PencilIcon size={13} /> Level note{note ? '' : ': none yet'}
      </button>
    );
  }
  return (
    <div className="level-note">
      <label htmlFor="level-note-text">What {player.name} already knows <span className="muted-note">· only you see this</span></label>
      <div className="level-row">
        <input
          id="level-note-text"
          type="text"
          autoFocus
          value={text}
          maxLength={LEVEL_MAX}
          placeholder={LEVEL_EXAMPLE}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); save(); }
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); }
          }}
        />
        <button type="button" className="primary" onClick={save}>Save</button>
        <button type="button" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      <p className="muted-note">
        “Rewrite for this student” puts a written review in words to suit it.
        {told && ' Larry-Duet gets it with their new games too, without their name.'}
      </p>
    </div>
  );
}
