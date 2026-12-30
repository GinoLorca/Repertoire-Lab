import React, { useEffect, useMemo, useState } from 'react';
import { useDuet, useDuetLayer } from './DuetProvider';
import {
  BL_K, CLAMP_K, cardClamp, letterTitle, moveLabel,
} from '../lib/clampCard';

// A game's CLAMP letters on its card, as Chess Arcade has them under a game:
// C, L, A, M and P, each filled in its colour once a move of the game is
// marked with it, and the ?? badge after them when the player blundered.
// A letter (or the ??) opens its box under the line: the moves, in game
// order, each with its note and Go to move. Read only — marks are made on the
// analysis board and in Game Review.
//
// Larry-Duet's marks count here on the coach's own devices (useDuetLayer;
// never on a student's), until they're accepted into the game's review. A move
// opens in Game Review, where its suggestion is with its Accept. Without a
// letter, the coach is told why: not analysed yet, or analysed and none found.
export default function GameClamp({
  game, player, onReviewAt, onAnalyzeAt,
}) {
  const duet = useDuet();
  const layer = useDuetLayer(game);
  const c = useMemo(() => cardClamp(game, player, layer), [game, player, layer]);
  const [open, setOpen] = useState(null); // a letter, or 'x' for the ??
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!(game.moves?.length > 0)) return null;

  const whose = player?.kind === 'self' || !player?.name ? 'Your' : `${player.name}’s`;
  const none = CLAMP_K.every((L) => !c.letters[L.ch].length);
  const why = none ? duet?.lettersWhy?.(game, whose === 'Your' ? 'your' : whose) : '';
  const nBl = c.blunders.length;
  const blTitle = `${whose} blunders: ${nBl} move${nBl === 1 ? '' : 's'}`;
  const toggle = (ch) => setOpen((o) => (o === ch ? null : ch));
  const K = open === BL_K.ch ? BL_K : CLAMP_K.find((k) => k.ch === open);
  const list = !K ? [] : K === BL_K ? c.blunders : c.letters[K.ch];

  const go = (x) => {
    if (!onReviewAt) onAnalyzeAt?.(x.ply);
    else onReviewAt(x.ply, x.by === 'duet' ? null : K.ch); // (a suggested letter has no card there yet)
  };
  const whoMarked = (x) => (x.by === 'duet' ? 'Larry-Duet'
    : K === BL_K ? (x.by === 'review' ? 'engine review' : 'badge') : null);

  return (
    <div className="game-clamp">
      <div className="game-clamp-line" role="group" aria-label="CLAMP">
        {CLAMP_K.map((L) => {
          const n = c.letters[L.ch].length;
          const title = letterTitle(L, c.letters[L.ch]);
          return (
            <button
              key={L.ch}
              type="button"
              className={`gc-letter${n ? ' is-on' : ''}${open === L.ch ? ' is-open' : ''}`}
              style={n ? { background: L.color, borderColor: L.color } : { '--gc': L.color }}
              title={title}
              aria-label={title}
              aria-expanded={open === L.ch}
              onClick={() => toggle(L.ch)}
            >
              {L.ch}
            </button>
          );
        })}
        {nBl > 0 && (
          <button
            type="button"
            className={`gc-bl${open === BL_K.ch ? ' is-open' : ''}`}
            title={blTitle}
            aria-label={blTitle}
            aria-expanded={open === BL_K.ch}
            onClick={() => toggle(BL_K.ch)}
          >
            <span className="gc-bl-disc" aria-hidden="true">??</span>
            {nBl > 1 && <span className="gc-bl-n">{nBl}</span>}
          </button>
        )}
        {why && <span className="gc-why">{why}</span>}
      </div>

      {K && (
        <div className="gc-box" role="region" aria-label={K === BL_K ? `${whose} blunders` : K.name}>
          <div className="gc-head">
            {K === BL_K
              ? <span className="gc-bl-disc" aria-hidden="true">??</span>
              : <span className="gc-letter is-on" aria-hidden="true" style={{ background: K.color, borderColor: K.color }}>{K.ch}</span>}
            <span className="gc-title">{K === BL_K ? `${whose} blunders` : K.name}</span>
            <span className="gc-count">{list.length ? `${list.length} move${list.length === 1 ? '' : 's'}` : ''}</span>
            <button type="button" className="small ghost gc-x" aria-label="Close" title="Close" onClick={() => setOpen(null)}>✕</button>
          </div>
          {list.length === 0 && (
            <p className="gc-empty">
              No move of this game is marked with {K.name} yet. Mark one on the analysis board or in Game Review.
            </p>
          )}
          {list.length > 0 && (
            <ul className="gc-list">
              {list.map((x) => (
                <li key={`${x.ply}-${x.by}`} className="gc-row">
                  <div className="gc-move">
                    <strong>{moveLabel(x.ply, x.san)}</strong>
                    {x.squares?.length > 0 && <span className="gc-sq"> · {x.squares.join(', ')}</span>}
                    {whoMarked(x) && <span className={`gc-by${x.by === 'duet' ? ' duet' : ''}`}>{whoMarked(x)}</span>}
                    {x.note && <div className="gc-note">{x.note}</div>}
                  </div>
                  <button
                    type="button"
                    className="small ghost gc-go"
                    title={!onReviewAt ? 'Open this game on the analysis board at this move'
                      : x.by === 'duet' ? 'Open this game in Game Review at this move, with Larry-Duet’s suggestion'
                        : 'Open this game in Game Review at this move'}
                    onClick={() => go(x)}
                  >
                    Go to move
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
