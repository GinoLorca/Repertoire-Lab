// A game's written review as blocks to lay out, from its text: plain, or the
// Markdown it's written in. The reading is Game Review's own (Chess Arcade's
// hvLrBlocks, public/arcade), so both screens show a review alike:
//   · the first line is its title (so is the first of a second one, below a rule)
//   · "## Game Summary" and "1. The opening" are headings
//   · "- …" and "1. Castle early." are a list; a line in capitals is a label
//   · "|" or tab lines are a table's rows; everything else is a paragraph
// with **bold** and *italic* kept, and a link or `code` as its words. Text
// only, never markup. Pure — tests/writtenReview.test.mjs.

const SAN = /^(?:O-O|0-0|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8])/;
const RULE = /^([-*_])(?:\s*\1){2,}$/;
const INLINE = /\\([\\`*_{}[\]()#+\-.!|>~])|\*\*(.+?)\*\*|__(.+?)__|`([^`]+)`|\[([^\]]+)\]\([^)\s]*\)|(^|[^\w*])\*(?!\s)([^*]+?)\*(?!\w)/g;

// A line's words: [{ t, b?, i? }].
export function inlineBits(line) {
  const out = [];
  const add = (t, how) => {
    if (!t) return;
    const last = out[out.length - 1];
    if (!how && last && !last.b && !last.i) last.t += t;
    else out.push({ t, ...(how ? { [how]: true } : {}) });
  };
  let at = 0;
  for (const m of line.matchAll(INLINE)) {
    add(line.slice(at, m.index));
    if (m[1]) add(m[1]);
    else if (m[2] || m[3]) add((m[2] || m[3]).replace(/\\(.)/g, '$1'), 'b');
    else if (m[4] || m[5]) add(m[4] || m[5]);
    else { add(m[6]); add(m[7], 'i'); }
    at = m.index + m[0].length;
  }
  add(line.slice(at));
  return out;
}

const endsSentence = (s) => /[.!?…]["'”’)\]*_]*$/.test(s);

// [{ kind: 'title' | 'heading' | 'label' | 'item' | 'row' | 'text', gap, rule?, n?, bits | cells }]
// gap: an empty line stood above it; rule: it opens a second review; n: a list's number.
export function reviewBlocks(text) {
  const out = [];
  let gap = false;
  let rule = false;
  for (const raw of String(text ?? '').split(/\r\n?|\n/)) {
    let line = raw.trim().replace(/^>\s?/, '');
    if (RULE.test(line)) { gap = true; rule = out.length > 0; continue; }
    if (!line || /^(?:```|~~~)/.test(line) || /^!\[[^\]]*\]\([^)]*\)$/.test(line)) { gap = true; continue; }
    const head = /^#{1,6}\s+(.*)$/.exec(line);
    if (head) line = head[1].replace(/\s#+$/, '');
    const numbered = /^(\d{1,2}[.)])\s+(\S.*)$/.exec(line);
    const list = numbered && !SAN.test(numbered[2]) ? numbered : null;
    let b;
    if (/^\|/.test(line) || raw.includes('\t')) {
      if (/^\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?$/.test(line)) continue; // the line under a table's head
      const cells = raw.includes('\t') ? raw.trim().split('\t') : line.replace(/^\|/, '').replace(/\|$/, '').split('|');
      b = { kind: 'row', cells: cells.map((c) => inlineBits(c.trim())) };
    } else if (!out.length || (rule && line.length <= 90 && !endsSentence(line) && !/^[-*+]\s/.test(line))) {
      b = { kind: 'title', bits: inlineBits(line) };
    } else if (head || (list && /^[A-Z][a-z]/.test(list[2]) && list[2].length <= 80 && !endsSentence(list[2]))) {
      b = { kind: 'heading', bits: inlineBits(line) };
    } else if (/^[-*+•]\s+/.test(line)) {
      b = { kind: 'item', bits: inlineBits(line.replace(/^[-*+•]\s+/, '')) };
    } else if (list) {
      b = { kind: 'item', n: list[1], bits: inlineBits(list[2]) };
    } else if (line.length > 3 && /[A-Z]/.test(line) && !/[a-z]/.test(line) && !/[*_`]/.test(line)) {
      b = { kind: 'label', bits: [{ t: line }] };
    } else b = { kind: 'text', bits: inlineBits(line) };
    out.push({ ...b, gap: gap && out.length > 0, ...(rule ? { rule: true } : {}) });
    gap = false;
    rule = false;
  }
  return out;
}
