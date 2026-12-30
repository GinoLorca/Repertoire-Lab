// Saving a chapter, a course, an opening or everything as a PGN file — and
// saying, once it's saved, what went into it (components/ExportedToast): so
// it's clear the comments, arrows and marks are in the file before it goes
// into another app.
import {
  chapterToPgn, courseToPgn, openingToPgn, pgnCounts, downloadText, safeFilename,
} from './pgn';

export const PGN_EXPORTED = 'repertoire-pgn-exported';

export function savePgn(name, pgn) {
  const file = `${name}.pgn`;
  downloadText(file, pgn);
  // Counted once the file is on its way: a big library takes a moment to read.
  setTimeout(() => window.dispatchEvent(
    new CustomEvent(PGN_EXPORTED, { detail: { file, counts: pgnCounts(pgn) } }),
  ), 0);
}

export const exportChapter = (opening, chapter) => savePgn(safeFilename(chapter.name), chapterToPgn(opening, chapter));

export const exportCourse = (opening, course) => savePgn(
  `${safeFilename(opening.name)}-${safeFilename(course.name)}`, courseToPgn(opening, course.id),
);

export const exportOpening = (opening) => savePgn(safeFilename(opening.name), openingToPgn(opening));

export const exportOpenings = (openings, stamp) => savePgn(`repertoire-${stamp}`, openings.map(openingToPgn).join('\n'));

// "24 lines, 61 comments, 18 arrows, no highlights and 35 marks".
export function countsInWords(counts) {
  const parts = ['line', 'comment', 'arrow', 'highlight', 'mark']
    .map((what) => {
      const n = counts[`${what}s`];
      return `${n === 0 ? 'no' : n.toLocaleString('en-US')} ${what}${n === 1 ? '' : 's'}`;
    });
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}
