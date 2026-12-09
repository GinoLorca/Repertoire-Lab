// The piece's sound when a board goes one move forward — a move played on it,
// or a step forward through a line — as the analysis board and Practice play
// it (lib/sound playMoveSound: a move, a capture, check, castling, mate).
//
//   ply    how many moves the board is showing (null: nothing to say — a
//          board not in use)
//   sanAt  i -> the move that led from position i to i + 1
//   key    what's being shown: another line, another mode, another drill.
//          A board that changes what it shows starts quiet, so cycling
//          through lines, opening one, or starting over never clicks.
//
// Back, a jump of more than one move, or the start: no sound, as on the
// analysis board. Moves sound only with Settings → Sounds on.
import { useEffect, useRef } from 'react';
import { useSettings } from '../store';
import { playMoveSound } from '../lib/sound';

export default function useMoveSound(ply, sanAt, key = '') {
  const settings = useSettings();
  const on = settings?.soundEnabled !== false;
  const prev = useRef({ ply, key });
  useEffect(() => {
    const was = prev.current;
    prev.current = { ply, key };
    if (!on || ply == null || was.ply == null || key !== was.key) return;
    if (ply !== was.ply + 1 || ply < 1) return;
    const san = sanAt(ply - 1);
    if (san) playMoveSound(san);
  }, [ply, key]); // eslint-disable-line react-hooks/exhaustive-deps
}
