import React, { useMemo } from 'react';
import { reviewBlocks } from '../lib/writtenReview';

// A game's written review, laid out (lib/writtenReview): its title, headings,
// lists and paragraphs, as Game Review shows it. React writes it all as text.
const TAGS = { title: 'h4', heading: 'h5', label: 'div', row: 'div' };

const words = (bits) => bits.map((b, i) => {
  // eslint-disable-next-line react/no-array-index-key
  if (b.b) return <strong key={i}>{b.t}</strong>;
  // eslint-disable-next-line react/no-array-index-key
  return b.i ? <em key={i}>{b.t}</em> : b.t;
});

export default function WrittenReview({ text }) {
  const blocks = useMemo(() => reviewBlocks(text), [text]);
  return (
    <div className="written-review">
      {blocks.map((b, i) => {
        const Tag = TAGS[b.kind] ?? 'p';
        return (
          // eslint-disable-next-line react/no-array-index-key
          <Tag key={i} className={`wr-${b.kind}${b.gap ? ' gap' : ''}${b.rule ? ' wr-second' : ''}`}>
            {b.kind === 'item' && <span className="wr-mark" aria-hidden={b.n ? undefined : 'true'}>{b.n ?? '•'}</span>}
            {b.kind === 'item' && ' '}
            {/* eslint-disable-next-line react/no-array-index-key */}
            {b.cells ? b.cells.map((c, j) => <span key={j}>{words(c)} </span>) : b.kind === 'item' ? <span>{words(b.bits)}</span> : words(b.bits)}
          </Tag>
        );
      })}
    </div>
  );
}
