import React from 'react';
import { squareCell, captureCorners } from '../lib/legalMoves';
import { quietPip, suitOf, pieceCode } from '../lib/suitMarks';
import { usePressed } from '../lib/usePressed';
import { shownPick } from '../lib/pressed';

// Where a picked piece can go, drawn as an overlay *above* the arrows.
//
// These used to be square backgrounds, which put them underneath any arrow on
// the board: the dot showed through the shaft as a second, offset circle. On
// top, a dot is always one crisp dot.
//
// Court Cards hands in its pick (`suitPick`, lib/suitMarks.js) and gets the
// moving piece's suit instead: a pip on each quiet move, here; a capture's
// corner pips are on the square itself, under the piece (Board). Without it,
// every other theme, the dots and rings are exactly as they always were.
//
// `boardId`: the board these are on. With it, a piece's moves are shown the
// instant it's pressed (lib/pressed), not when the view has heard of the
// pick: this part redraws by itself for a press, where the view's whole
// screen would be felt. `suited`: Court Cards is the theme (a press has no
// `suitPick` from the view yet; the suit is read off the piece), and
// `pieceSet` the set the board draws (the Card Crown set prints its own suits).
//
// `marks`: the theme's own way of marking moves (lib/skins skinMarks), or
// nothing for the dots and rings above. { side } names whose piece is picked
// on the overlay (data-pick="w" | "b"), so a theme colors the marks by side;
// { corners } draws a capture as four corner wedges in a fine edge (Chess
// Arcade's .move-cap), --legal-cap and --legal-cap-edge, instead of a ring.
// { foot } draws a quiet move as a little three-toed footprint (Dino Land's,
// Chess Arcade's --dn-foot), --legal-foot on a --legal-foot-halo, instead of
// a dot. Stained Glass, Grand Theft and Dino Land use them. Without `marks`,
// byte for byte as before.
export default function LegalDots({
  game, square: picked, boardWidth, orientation, suitPick: viewPick = null, boardId = null, suited = false, pieceSet = null,
  marks = null,
}) {
  const pressed = usePressed(boardId);
  const square = shownPick(pressed, picked);
  // The view's pick is of the square it has picked: a press on another piece
  // (or before any pick) names its own.
  const suitPick = pressed && pressed !== viewPick?.square
    ? (suited && pieceCode(game, pressed) ? { code: pieceCode(game, pressed), square: pressed, set: pieceSet } : null)
    : viewPick;
  if (!game || !square || !boardWidth) return null;
  let moves = [];
  try { moves = game.moves({ square, verbose: true }); } catch { return null; }
  if (moves.length === 0) return null;
  // A promotion offers four SAN variants (=Q/=R/=B/=N) landing on the same
  // square — one dot per destination, not one per variant.
  moves = [...new Map(moves.map((mv) => [mv.to, mv])).values()];

  const size = boardWidth / 8;
  const suit = suitOf(suitPick?.code, suitPick?.set);
  if (suit) {
    const quiet = moves.filter((mv) => !mv.captured);
    if (quiet.length === 0) return null;
    return (
      <svg
        className="legal-dots suited"
        width={boardWidth}
        height={boardWidth}
        viewBox={`0 0 ${boardWidth} ${boardWidth}`}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 11 }}
      >
        <g className={`ld-pips ${suitPick.code[0]}`}>
          {quiet.map((mv) => {
            const c = squareCell(mv.to, orientation);
            const pip = quietPip(suit, size, (c.x + 0.5) * size, (c.y + 0.5) * size);
            return (
              <g key={mv.to} transform={pip.transform}>
                <path className="ld-halo" d={pip.d} strokeWidth={pip.halo} />
                <path className="ld-ink" d={pip.d} />
              </g>
            );
          })}
        </g>
      </svg>
    );
  }
  if (marks) return <MarkedDots game={game} square={square} moves={moves} size={size} boardWidth={boardWidth} orientation={orientation} marks={marks} />;
  return (
    <svg
      width={boardWidth}
      height={boardWidth}
      viewBox={`0 0 ${boardWidth} ${boardWidth}`}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 11 }}
    >
      {moves.map((mv) => {
        const c = squareCell(mv.to, orientation);
        const cx = (c.x + 0.5) * size;
        const cy = (c.y + 0.5) * size;
        // A ring around something you can take, a dot on an empty square.
        return mv.captured ? (
          <circle
            key={mv.to}
            cx={cx}
            cy={cy}
            r={size * 0.42}
            fill="none"
            strokeWidth={size * 0.11}
            style={{ stroke: 'var(--legal-ring, rgba(20, 23, 29, 0.32))' }}
          />
        ) : (
          <circle
            key={mv.to}
            cx={cx}
            cy={cy}
            r={size * 0.16}
            strokeWidth={size * 0.05}
            style={{ fill: 'var(--legal-dot, rgba(20, 23, 29, 0.34))', stroke: 'var(--legal-dot-edge, none)' }}
          />
        );
      })}
    </svg>
  );
}

// A theme's own marks (`marks`, above): the dots as ever, with the side of the
// picked piece on the overlay; captures as corners when the theme says so.
function MarkedDots({ game, square, moves, size, boardWidth, orientation, marks }) {
  let side = null;
  if (marks.side) {
    try { side = game.get(square)?.color ?? null; } catch { side = null; }
  }
  return (
    <svg
      className="legal-dots marked"
      data-pick={side ?? undefined}
      width={boardWidth}
      height={boardWidth}
      viewBox={`0 0 ${boardWidth} ${boardWidth}`}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 11 }}
    >
      {moves.map((mv) => {
        const c = squareCell(mv.to, orientation);
        const x = c.x * size;
        const y = c.y * size;
        if (mv.captured && marks.corners) {
          return (
            <g key={mv.to} className="ld-cap">
              <path d={captureCorners(x, y, size, 0.38)} style={{ fill: 'var(--legal-cap-edge, rgba(246, 241, 228, 0.8))' }} />
              <path d={captureCorners(x, y, size, 0.3)} style={{ fill: 'var(--legal-cap, var(--legal-dot, rgba(20, 23, 29, 0.34)))' }} />
            </g>
          );
        }
        if (!mv.captured && marks.foot) return <Footprint key={mv.to} x={x} y={y} size={size} />;
        return mv.captured ? (
          <circle
            key={mv.to}
            cx={x + size / 2}
            cy={y + size / 2}
            r={size * 0.42}
            fill="none"
            strokeWidth={size * 0.11}
            style={{ stroke: 'var(--legal-ring, rgba(20, 23, 29, 0.32))' }}
          />
        ) : (
          <circle
            key={mv.to}
            cx={x + size / 2}
            cy={y + size / 2}
            r={size * 0.16}
            strokeWidth={size * 0.05}
            style={{ fill: 'var(--legal-dot, rgba(20, 23, 29, 0.34))', stroke: 'var(--legal-dot-edge, none)' }}
          />
        );
      })}
    </svg>
  );
}

// Dino Land's move mark (Chess Arcade's --dn-foot, drawn in a -2 -2 24 26 box): a heel and three toes, toes up, in ink
// on a cream halo so it reads on both squares; 34% of the square tall, centered, as Chess Arcade's.
const FOOT_TOES = [[10, 4.6, 2.1, 4.2, 0], [4.2, 7.6, 2, 4, -38], [15.8, 7.6, 2, 4, 38]];
const r2 = (v) => Math.round(v * 100) / 100;
function Footprint({ x, y, size }) {
  const k = (size * 0.34) / 26;
  return (
    <g
      className="ld-foot"
      transform={`translate(${r2(x + size / 2 - 10 * k)} ${r2(y + size / 2 - 11 * k)}) scale(${r2(k * 1000) / 1000})`}
      strokeWidth={2.6}
      strokeLinejoin="round"
      paintOrder="stroke"
      style={{ fill: 'var(--legal-foot, rgba(20, 23, 29, 0.6))', stroke: 'var(--legal-foot-halo, none)' }}
    >
      <ellipse cx={10} cy={17} rx={4.8} ry={4.4} />
      {FOOT_TOES.map(([cx, cy, rx, ry, rot]) => (
        <ellipse key={rot} cx={cx} cy={cy} rx={rx} ry={ry} transform={rot ? `rotate(${rot} ${cx} ${cy})` : undefined} />
      ))}
    </g>
  );
}
