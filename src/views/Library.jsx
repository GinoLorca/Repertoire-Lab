import React, { useEffect, useRef, useState } from 'react';
import { useStore, uid } from '../store';
import { downloadText, safeFilename } from '../lib/pgn';
import {
  exportChapter, exportCourse, exportOpening, exportOpenings,
} from '../lib/pgnExport';
import {
  dueCount, learnedCount, practicedCount, chapterPracticed, openingPracticed,
} from '../lib/srs';
import { processArtwork } from '../lib/artwork';
import { useBackGuard } from '../lib/backGuard';
import TagEditor, { TagChips, allTags } from '../components/TagEditor';
import PgnImport from '../components/PgnImport';
import MoreMenu, { MenuSheet } from '../components/MoreMenu';
import Pressable from '../components/Pressable';
import FileAsSubVariation from '../components/FileAsSubVariation';
import { headOf, isHead, subVariationsOf } from '../lib/subVariations';
import {
  topItems, stepKey, dropOrder, folderSubKeys,
} from '../lib/chapterOrder';
import { useCardDrag } from '../components/useCardDrag';
import { createPortal } from 'react-dom';
import { useIsPhone } from '../components/useViewportWidth';
import {
  ImageIcon, TagIcon, StarIcon, PencilIcon, ClockIcon, CheckIcon, DownloadIcon, UploadIcon, PlayIcon,
  UsersIcon,
  FolderIcon,
  SendIcon,
  VideoIcon,
} from '../components/Icons';
import SendToStudent from '../components/SendToStudent';
import CurateLines from '../components/CurateLines';
import NameQuestion from '../components/NameQuestion';
import { GUIDE_NAME, guidePlan } from '../lib/curate';
import { giveSources, giveInto, nameMentions } from '../lib/give';
import { subsetOf } from '../lib/cloud/share';
import { fullBackup } from '../lib/backup';
import { cloudConfigured } from '../lib/cloud/config';
import { watchAuth } from '../lib/cloud/auth';
import { loadProfile } from '../lib/cloud/profile';
import { fmtTime } from '../lib/videoLinks';
import { spotOf, resumeAt } from '../lib/videoSpots';
import { hasVideo, videosOf } from '../lib/chapterVideos';

function openingTotals(opening) {
  return opening.chapters.reduce(
    (acc, c) => ({
      variations: acc.variations + c.variations.length,
      learned: acc.learned + learnedCount(c),
      practiced: acc.practiced + practicedCount(c),
      due: acc.due + dueCount(c),
    }),
    { variations: 0, learned: 0, practiced: 0, due: 0 },
  );
}

// Chapters grouped into Section ▸ Sub-section, in the order they appear.
// [{ section, subs: [{ subsection, chapters, key }] }]
function groupChapters(chapters) {
  const sections = [];
  const sectionIndex = new Map();
  for (const chapter of chapters) {
    const section = chapter.section || '';
    const subsection = chapter.subsection || '';
    if (!sectionIndex.has(section)) {
      sectionIndex.set(section, sections.length);
      sections.push({ section, subs: [], subIndex: new Map() });
    }
    const group = sections[sectionIndex.get(section)];
    if (!group.subIndex.has(subsection)) {
      group.subIndex.set(subsection, group.subs.length);
      group.subs.push({ subsection, chapters: [], key: `${section}|${subsection}` });
    }
    group.subs[group.subIndex.get(subsection)].chapters.push(chapter);
  }
  return sections;
}

// The six dots a card is dragged by.
function GripIcon() {
  return (
    <svg width="14" height="18" viewBox="0 0 14 18" aria-hidden="true">
      {[3, 9, 15].map((y) => [4, 10].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.6" fill="currentColor" />))}
    </svg>
  );
}

// What a draggable card needs: `drag.item` from useCardDrag (its data
// attributes, its drag classes, the mouse drag) and `drag.grip` (a finger's
// handle).
function dragParts(drag) {
  if (!drag) return { attrs: {}, cls: '', onPointerDown: undefined, grip: null };
  const { dragClass, onPointerDown, ...attrs } = drag.item;
  return { attrs, cls: ` ${dragClass}`, onPointerDown, grip: <span {...drag.grip}><GripIcon /></span> };
}

// Compact ▲▼ pair used for every reorderable row.
function Reorder({ onUp, onDown, label }) {
  return (
    <span className="reorder" onClick={(e) => e.stopPropagation()}>
      <button className="small ghost" title={`Move ${label} up`} onClick={onUp}>▲</button>
      <button className="small ghost" title={`Move ${label} down`} onClick={onDown}>▼</button>
    </span>
  );
}

// An opening or course as a phone shows it: artwork, the name, one line of
// facts, a progress bar — and one ⋯ for everything else. Tapping the body
// opens it. The desktop row's dozen inline controls don't survive a 390px
// screen, and shrinking them didn't make them usable; this is the phone's
// own layout, not a squeeze of the wide one. The controls it drops are all
// in the ⋯ sheet, as rows a thumb can hit.
function PhoneRow({
  heading: Heading = 'h2', className, art, artClass = '', onPickArt, open, onToggle,
  title, starred, facts, pct, done, count, primary, menu,
}) {
  return (
    <div className={`opening-row phone-row${className ? ` ${className}` : ''}`}>
      {art ? (
        <img className={`opening-art ${artClass}`} src={art} alt="" onClick={onToggle} />
      ) : (
        <button
          type="button"
          className={`art-add-tile ${artClass}`}
          title="Add artwork"
          aria-label="Add artwork"
          onClick={onPickArt}
        >
          <ImageIcon size={20} />
        </button>
      )}
      <div className="phone-body" onClick={onToggle}>
        <div className="phone-title">
          {starred && <span className="phone-star"><StarIcon size={14} filled /></span>}
          <Heading>{title}</Heading>
          <span className="phone-caret" aria-hidden="true">{open ? '▾' : '▸'}</span>
        </div>
        <div className="phone-facts">{facts}</div>
        <div className="phone-bar">
          <div className="progress-track">
            <div className={`progress-fill${done ? ' done' : ''}`} style={{ width: `${pct}%` }} />
          </div>
          <span className="phone-count">{count}</span>
        </div>
      </div>
      {primary}
      {menu}
    </div>
  );
}

// "… (Bortnyk and Naroditsky)" -> "Bortnyk and Naroditsky"
const AUTHOR_SUFFIX = /\s*\(([^()]{3,60})\)\s*$/;

function detectAuthors(opening) {
  const found = new Map();
  for (const chapter of opening.chapters) {
    if (chapter.courseId) continue;
    const m = chapter.name.match(AUTHOR_SUFFIX);
    if (!m) continue;
    const author = m[1].trim();
    if (!found.has(author)) found.set(author, []);
    found.get(author).push(chapter);
  }
  // A single chapter by one author isn't worth a shelf of its own.
  return [...found.entries()].filter(([, chapters]) => chapters.length >= 1);
}

function tallyChapters(chapters) {
  return chapters.reduce(
    (acc, c) => ({
      chapters: acc.chapters + 1,
      variations: acc.variations + c.variations.length,
      learned: acc.learned + learnedCount(c),
      practiced: acc.practiced + practicedCount(c),
      due: acc.due + dueCount(c),
    }),
    { chapters: 0, variations: 0, learned: 0, practiced: 0, due: 0 },
  );
}

// A chapter with a video says so on its card, the way Chessable marks one: a
// camcorder under the title. A folder says how many of its chapters have one.
// Not shown while chapter videos are turned off in Settings.
const VIDEO_FROM = { youtube: 'a YouTube video', vimeo: 'a Vimeo video', file: 'an uploaded video', 'file-url': 'a video link' };
// Partway through one, it says where you left off (lib/videoSpots.js); a
// folder — or a chapter with several videos (lib/chapterVideos.js) — how many
// there are and how many you're partway through.
function VideoMark({ chapters }) {
  const { state } = useStore();
  if (state.settings.showChapterVideos === false) return null;
  const withVideo = chapters.filter(hasVideo);
  if (!withVideo.length) return null;
  const all = withVideo.flatMap((c) => videosOf(c));
  const spots = all.map((v) => resumeAt(spotOf(v.id, state.settings.videoSpots)));
  const started = spots.filter((at) => at != null).length;
  const partway = started ? ` — ${started} you’re partway through` : '';
  // One chapter with its one video: where you left off in it.
  const single = chapters.length === 1 && all.length === 1;
  const label = single
    ? `Video${spots[0] != null ? ` · ${fmtTime(spots[0])}` : ''}`
    : `${all.length} video${all.length === 1 ? '' : 's'}${started ? ` · ${started} started` : ''}`;
  let title;
  if (single) title = `This chapter has ${VIDEO_FROM[all[0].kind] ?? 'a video'}${spots[0] != null ? ` — you left off at ${fmtTime(spots[0])}` : ''}`;
  else if (chapters.length === 1) title = `This chapter has ${all.length} videos${partway}`;
  else if (all.length === withVideo.length) title = `${withVideo.length} of the ${chapters.length} chapters here have a video${partway}`;
  else title = `${all.length} videos, in ${withVideo.length} of the ${chapters.length} chapters here${partway}`;
  return (
    <span className={`chapter-video-mark${started ? ' started' : ''}`} title={title} aria-label={title}>
      <VideoIcon size={15} /> {label}
    </span>
  );
}

// A section / sub-section shown as a box in the same grid as chapter cards.
// Clicking it opens the group to reveal what's inside.
function FolderCard({
  title, chapters, chips, open, onToggle, actions, practiceLabel, onPractice, onSave,
  // The phone's version of `onSave` and `actions`: a callback and menu rows
  // rather than ready-made buttons, so they can go in the ⋯ sheet.
  onSaveProgress, menu, drag = null,
}) {
  const isPhone = useIsPhone();
  const dragBits = dragParts(drag);
  const t = tallyChapters(chapters);
  const pct = t.variations ? Math.round((t.practiced / t.variations) * 100) : 0;
  // A chapter with no lines doesn't hold a folder back — the opening counts
  // it the same way (openingPracticed).
  const withLines = chapters.filter((c) => c.variations.length > 0);
  const green = withLines.length > 0 && withLines.every(chapterPracticed);
  return (
    <div
      className={`chapter-card folder-card${open ? ' open' : ''}${green ? ' practiced' : ''}${dragBits.cls}`}
      onClick={onToggle}
      onPointerDown={dragBits.onPointerDown}
      {...dragBits.attrs}
    >
      <h3 className="card-title-flex">
        <span className="folder-caret">{open ? '▾' : '▸'}</span>
        <span className="card-title-text">{title}</span>
        {dragBits.grip}
      </h3>
      {chips?.length > 0 && (
        <div className="folder-chips">
          {chips.map((c) => <span key={c} className="sub-chip">{c}</span>)}
        </div>
      )}
      <VideoMark chapters={chapters} />
      <div className="chapter-meta">
        <span className="counts">
          {green && <CheckIcon size={14} className="done-tick" />}
          <strong>{t.practiced}/{t.variations}</strong> practiced
        </span>
        <span style={{ flex: 1 }} />
        {t.due > 0 && <span className="due-pill"><ClockIcon size={14} /> {t.due}</span>}
      </div>
      <div className="progress-track">
        <div className={`progress-fill${green ? ' done' : ''}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="card-actions" onClick={(e) => e.stopPropagation()}>
        <span className="folder-count">
          {t.chapters} chapter{t.chapters === 1 ? '' : 's'}
        </span>
        <span style={{ flex: 1 }} />
        {isPhone ? (
          <>
            <button
              type="button"
              className={`tap-btn${t.due > 0 ? ' primary' : ''}`}
              title={practiceLabel}
              disabled={t.variations === 0}
              onClick={onPractice}
            >
              <PlayIcon size={15} /> Practice{t.due > 0 ? ` (${t.due})` : ''}
            </button>
            <MoreMenu
              title={title}
              items={[
                {
                  label: 'Save progress',
                  icon: <DownloadIcon size={16} />,
                  disabled: t.variations === 0,
                  onClick: onSaveProgress,
                },
                { sep: true },
                ...(menu ?? []),
              ]}
            />
          </>
        ) : (
          <>
            <button
              className="small ghost"
              title={practiceLabel}
              disabled={t.variations === 0}
              onClick={onPractice}
            >
              <PlayIcon size={14} />
            </button>
            {/* Icon-only here: a folder card's action row is far narrower than a
                course's, and the label would push the rest of the row off it. */}
            {onSave}
            {actions}
          </>
        )}
      </div>
    </div>
  );
}

function Modal({ title, hint, defaultValue = '', placeholder, onSubmit, onClose }) {
  const [value, setValue] = useState(defaultValue);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        {hint && <p className="hint">{hint}</p>}
        <input
          type="text"
          autoFocus
          value={value}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && value.trim()) onSubmit(value.trim()); }}
        />
        <div className="modal-actions">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!value.trim()} onClick={() => onSubmit(value.trim())}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

function AddChapterModal({ opening, onSubmit, onClose }) {
  const [name, setName] = useState('');
  const [section, setSection] = useState('');
  const [subsection, setSubsection] = useState('');
  const sections = [...new Set(opening.chapters.map((c) => c.section).filter(Boolean))];
  const subsections = [...new Set(
    opening.chapters.filter((c) => !section || c.section === section)
      .map((c) => c.subsection).filter(Boolean),
  )];
  const submit = (thenImport = false) =>
    onSubmit(name.trim(), section.trim() || null, subsection.trim() || null, thenImport);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>New chapter in {opening.name}</h3>
        <p className="hint">e.g. "1a) Advance: main line". Group related chapters with an optional section, e.g. "Advance Variation".</p>
        <input
          type="text"
          autoFocus
          value={name}
          placeholder="Chapter name"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) submit(); }}
        />
        <input
          type="text"
          list="section-suggestions"
          value={section}
          placeholder="Section (optional) — e.g. Advance Variation"
          onChange={(e) => setSection(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) submit(); }}
        />
        <datalist id="section-suggestions">
          {sections.map((s) => <option key={s} value={s} />)}
        </datalist>
        <input
          type="text"
          list="subsection-suggestions"
          value={subsection}
          placeholder="Sub-section (optional) — e.g. Tartakower Variation"
          disabled={!section.trim()}
          onChange={(e) => setSubsection(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) submit(); }}
        />
        <datalist id="subsection-suggestions">
          {subsections.map((s) => <option key={s} value={s} />)}
        </datalist>
        <div className="modal-actions">
          <button onClick={onClose}>Cancel</button>
          <button disabled={!name.trim()} onClick={() => submit(false)}>Save</button>
          <button className="primary" disabled={!name.trim()} onClick={() => submit(true)}>
            <UploadIcon size={15} /> Save &amp; add PGN
          </button>
        </div>
      </div>
    </div>
  );
}

// Pick which authors become courses, and whether to trim their names off the
// chapter titles.
function GroupByAuthorModal({ opening, authors, onApply, onClose }) {
  const [picked, setPicked] = useState(() => Object.fromEntries(authors.map(([name]) => [name, true])));
  const [shorten, setShorten] = useState(true);
  const chosen = authors.filter(([name]) => picked[name]);
  const example = chosen[0]?.[1]?.[0]?.name ?? '';
  const shortened = example.replace(AUTHOR_SUFFIX, '').trim();

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <h3>Group {opening.name} by author</h3>
        <p className="hint">
          These authors were found in the chapter names. Each becomes its own course inside the
          opening, with the chapters filed underneath.
        </p>
        {authors.length === 0 && (
          <div className="empty-note">
            No authors in brackets found — add courses by hand with “+ Add course / author”.
          </div>
        )}
        {authors.map(([name, chapters]) => (
          <label key={name} className="author-row">
            <input
              type="checkbox"
              checked={!!picked[name]}
              onChange={(e) => setPicked((p) => ({ ...p, [name]: e.target.checked }))}
            />
            <span className="author-name">{name}</span>
            <span className="muted-note">{chapters.length} chapter{chapters.length === 1 ? '' : 's'}</span>
          </label>
        ))}
        {chosen.length > 0 && (
          <label className="author-row">
            <input type="checkbox" checked={shorten} onChange={(e) => setShorten(e.target.checked)} />
            <span className="author-name">Shorten the chapter names</span>
          </label>
        )}
        {chosen.length > 0 && shorten && example && (
          <div className="cmp-paste-preview" style={{ fontSize: 13 }}>
            <span className="muted-note">{example}</span>
            <br />
            <strong>{shortened}</strong>
          </div>
        )}
        <div className="modal-actions">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={chosen.length === 0} onClick={() => onApply(chosen, shorten)}>
            Create {chosen.length} course{chosen.length === 1 ? '' : 's'}
          </button>
        </div>
      </div>
    </div>
  );
}

// The one-time change to a student's openings, shown before it's made:
// what each opening has now, what it will have, and that nothing is lost.
// Nothing changes until "Reorganise" — and a backup is one tap away first.
function GuidePlanModal({ plan, studentName, canSend, onBackup, onApply, onSend, onClose }) {
  const [frozen] = useState(plan); // what was shown is what's applied
  const [picked, setPicked] = useState(() => new Set(plan.map((p) => p.openingId)));
  const [done, setDone] = useState(null); // the opening ids reorganised
  useBackGuard(true, onClose);
  const flip = (id) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  if (done) {
    return (
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
          <h3>Done</h3>
          <p className="hint">
            {plural(done.length, 'opening')} now {done.length === 1 ? 'has' : 'have'} one curated
            chapter, with every line and all of {studentName}’s progress. Add more
            curated chapters any time with <strong>+ Curated chapter</strong>.
          </p>
          <p className="hint">
            {studentName}’s app takes the new layout the next time you send these openings: the
            old chapters go there too, and their progress is kept.
          </p>
          <div className="modal-actions">
            <button type="button" onClick={onClose}>Later</button>
            {canSend && <button type="button" className="primary" onClick={() => onSend(done)}>Send to {studentName} now</button>}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal guide-plan-modal" onClick={(e) => e.stopPropagation()}>
        <h3>Simplify {studentName}’s repertoire</h3>
        <p className="hint">
          Each opening keeps its name and every one of its lines, with all of {studentName}’s
          progress — learned, due dates, stars, themes. Its chapters and courses go: the lines move
          into one curated chapter, “{GUIDE_NAME}”. Here’s exactly what changes.
        </p>
        <div className="guide-plan">
          {frozen.map((p) => {
            const byCourse = new Map();
            for (const c of p.chapters) {
              const k = c.course ?? '';
              if (!byCourse.has(k)) byCourse.set(k, []);
              byCourse.get(k).push(c);
            }
            return (
              <label key={p.openingId} className={`guide-plan-item${picked.has(p.openingId) ? '' : ' off'}`}>
                <input type="checkbox" checked={picked.has(p.openingId)} onChange={() => flip(p.openingId)} />
                <div>
                  <strong>{p.opening}</strong>
                  <div className="guide-plan-now">
                    <span className="guide-plan-tag">Now</span>
                    {p.courses.length > 0 && `${plural(p.courses.length, 'course')} · `}
                    {plural(p.chapters.length, 'chapter')} · {plural(p.lines, 'line')}
                  </div>
                  {p.chapters.length > 0 && (
                    <ul className="guide-plan-chapters">
                      {[...byCourse].map(([course, chapters]) => (
                        <li key={course || '-'}>
                          {p.courses.length > 0 && <em>{course || 'Not in a course'}: </em>}
                          {chapters.map((c) => `${c.name} (${c.lines})`).join(', ')}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="guide-plan-after">
                    <span className="guide-plan-tag">After</span>
                    1 chapter, “{p.guide}” · {plural(p.lines, 'line')}
                  </div>
                  {p.videos.length > 0 && (
                    <div className="muted-note guide-plan-video">
                      {p.videos.length === 1
                        ? `${p.videos[0]}’s video stays with the guide`
                        : `The videos of ${p.videos.slice(0, -1).join(', ')} and ${p.videos[p.videos.length - 1]} all go with the guide — each line still linked to its moment in its own`}.
                    </div>
                  )}
                </div>
              </label>
            );
          })}
        </div>
        <p className="hint">
          Nothing changes until you press <strong>Reorganise</strong>.{' '}
          <button type="button" className="link" onClick={onBackup}>Save a backup first</button>
        </p>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="primary"
            disabled={!picked.size}
            onClick={() => { const ids = frozen.map((p) => p.openingId).filter((id) => picked.has(id)); onApply(ids); setDone(ids); }}
          >
            Reorganise {plural(picked.size, 'opening')}
          </button>
        </div>
      </div>
    </div>
  );
}

// A curated chapter's name: "Quickstarter Guide" unless there's one already.
function CuratedChapterModal({ opening, studentName, onSubmit, onClose }) {
  const taken = (n) => opening.chapters.some((c) => c.name.trim().toLowerCase() === n.toLowerCase());
  const [name, setName] = useState(() => {
    if (!taken(GUIDE_NAME)) return GUIDE_NAME;
    let i = 2;
    while (taken(`${GUIDE_NAME} ${i}`)) i += 1;
    return `${GUIDE_NAME} ${i}`;
  });
  useBackGuard(true, onClose);
  const go = () => { if (name.trim()) onSubmit(name.trim()); };
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
        <h3>New curated chapter{studentName ? ` for ${studentName}` : ''}</h3>
        <p className="hint">
          A chapter you build out of lines from anywhere in your own {opening.name} — other
          chapters, other courses. Next you pick the lines.
        </p>
        <input
          type="text"
          autoFocus
          value={name}
          placeholder="Chapter name"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') go(); }}
        />
        <div className="modal-actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" className="primary" disabled={!name.trim()} onClick={go}>Next: pick lines</button>
        </div>
      </div>
    </div>
  );
}

function ChapterCard({
  opening, chapter, onOpen, onDelete, onMove, onToggleStar, onPractice, groupLabel, drag = null,
}) {
  const dragBits = dragParts(drag);
  const { state, dispatch } = useStore();
  const isPhone = useIsPhone();
  const [importing, setImporting] = useState(false);
  // A student's chapter takes lines from anywhere in your own repertoire.
  const [curating, setCurating] = useState(false);
  const student = opening.ownerId ? state.players.find((p) => p.id === opening.ownerId) : null;
  const curateItem = opening.ownerId && {
    label: 'Add lines from my repertoire',
    hint: 'any chapter, any course',
    icon: '＋',
    onClick: () => setCurating(true),
  };
  const [confirming, setConfirming] = useState(false);
  const [menu, setMenu] = useState(null); // { at } — a long press or right-click on the card
  const [filing, setFiling] = useState(false);
  const total = chapter.variations.length;
  // Filing it as a sub-variation, and back out — see lib/subVariations.js.
  const subItems = [
    {
      label: 'Make it a sub-variation of…',
      hint: 'file it under another chapter — like Tartakower under Classical',
      icon: '⤵',
      onClick: () => setFiling(true),
    },
    chapter.section && !(isHead(opening.chapters, chapter) && subVariationsOf(opening, chapter).length) && {
      label: `Move out of “${chapter.section}”`,
      hint: 'a chapter on its own again',
      icon: '⤴',
      onClick: () => dispatch({ type: 'leaveFolder', openingId: opening.id, chapterId: chapter.id }),
    },
  ];
  const learned = learnedCount(chapter);
  const practiced = practicedCount(chapter);
  const due = dueCount(chapter);
  const green = chapterPracticed(chapter);
  const pctDone = total ? Math.round((practiced / total) * 100) : 0;

  return (
    <>
    <Pressable
      className={`chapter-card${green ? ' practiced' : ''}${dragBits.cls}`}
      data-chapter-id={chapter.id}
      onClick={onOpen}
      onPointerDown={dragBits.onPointerDown}
      {...dragBits.attrs}
      onMenu={(at) => setMenu({ at })}
      title={green ? 'Every line here is learned and practiced' : undefined}
    >
      {groupLabel && <span className="card-group-label">{groupLabel}</span>}
      <div className="card-title-row">
        <button
          className={`star-btn${chapter.starred ? ' on' : ''}`}
          title={chapter.starred ? 'Remove chapter from favorites' : 'Favorite this chapter'}
          onClick={(e) => { e.stopPropagation(); onToggleStar(); }}
        >
          <StarIcon size={16} filled={chapter.starred} />
        </button>
        <h3>{chapter.name}</h3>
        {dragBits.grip}
      </div>
      {chapter.curated && opening.ownerId && <span className="chapter-curated-chip">Curated</span>}
      <TagChips tags={chapter.tags} max={3} />
      <VideoMark chapters={[chapter]} />
      <div className="chapter-meta">
        <span className="counts">
          {green && <CheckIcon size={14} className="done-tick" />}
          <strong>{practiced}/{total}</strong> practiced
          {learned > practiced && <span className="muted-note"> · {learned - practiced} learning</span>}
        </span>
        <span style={{ flex: 1 }} />
        {due > 0 && <span className="due-pill"><ClockIcon size={14} /> {due}</span>}
      </div>
      <div className="progress-track">
        <div
          className={`progress-fill${green ? ' done' : ''}`}
          style={{ width: `${pctDone}%` }}
        />
      </div>
      <div className="card-actions" onClick={(e) => e.stopPropagation()}>
        {isPhone ? (
          <>
            <button
              type="button"
              className={`tap-btn${due > 0 ? ' primary' : ''}`}
              disabled={total === 0}
              onClick={onPractice}
            >
              <PlayIcon size={15} /> Practice{due > 0 ? ` (${due})` : ''}
            </button>
            <button type="button" className="tap-btn ghost" onClick={onOpen}>Open</button>
            <MoreMenu
              title={chapter.name}
              items={[
                curateItem,
                { label: 'Add lines (PGN)', icon: <UploadIcon size={16} />, onClick: () => setImporting(true) },
                {
                  label: 'Export chapter (PGN)',
                  icon: <DownloadIcon size={16} />,
                  disabled: total === 0,
                  onClick: () => exportChapter(opening, chapter),
                },
                { sep: true },
                ...subItems,
                onMove && { sep: true },
                onMove && { label: 'Move up', icon: '▲', onClick: () => onMove(-1) },
                onMove && { label: 'Move down', icon: '▼', onClick: () => onMove(1) },
                { sep: true },
                { label: 'Delete chapter', danger: true, onClick: () => setConfirming(true) },
              ]}
            />
          </>
        ) : (
          <>
        <button
          className={`small${due > 0 ? ' primary' : ' ghost'}`}
          title={due > 0
            ? `Practice this chapter — ${due} line${due === 1 ? '' : 's'} due for review`
            : 'Practice this chapter'}
          disabled={total === 0}
          onClick={onPractice}
        >
          <PlayIcon size={14} /> Practice{due > 0 ? ` (${due})` : ''}
        </button>
        {opening.ownerId && (
          <button
            className="small ghost"
            title="Add lines from anywhere in your own repertoire — any chapter, any course"
            onClick={() => setCurating(true)}
          >
            ＋ Lines
          </button>
        )}
        <button
          className="small ghost"
          title="Add lines to this chapter from a PGN file or pasted moves"
          onClick={() => setImporting(true)}
        >
          <UploadIcon size={14} /> {opening.ownerId ? 'Import' : 'Add'}
        </button>
        <button
          className="small ghost"
          title="Export this chapter as PGN"
          onClick={() => exportChapter(opening, chapter)}
        >
          <DownloadIcon size={14} /> PGN
        </button>
        {onMove && <Reorder label="chapter" onUp={() => onMove(-1)} onDown={() => onMove(1)} />}
        <span style={{ flex: 1 }} />
        <button className="small ghost danger" title="Delete chapter" onClick={() => setConfirming(true)}>
          ✕
        </button>
          </>
        )}

      </div>
    </Pressable>
    {/* Beside the card rather than inside it: in it, a tap in one of these
        dialogs reached the card's own long-press and right-click. */}
    {importing && (
      <PgnImport
        chapterName={chapter.name}
        onClose={() => setImporting(false)}
        onAdd={(variations) => dispatch({
          type: 'addVariations', openingId: opening.id, chapterId: chapter.id, variations,
        })}
      />
    )}
    {confirming && (
      <div className="modal-overlay" onClick={() => setConfirming(false)}>
        <div className="modal" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
          <h3>Delete “{chapter.name}”?</h3>
          <p className="hint">
            Its {chapter.variations.length} variation{chapter.variations.length === 1 ? '' : 's'} go
            with it, along with what you've learned about them. Only a backup can bring them back.
          </p>
          <div className="modal-actions">
            <button onClick={() => setConfirming(false)}>Cancel</button>
            <button className="danger" onClick={() => { setConfirming(false); onDelete(); }}>Delete</button>
          </div>
        </div>
      </div>
    )}
    {menu && (
      <MenuSheet
        title={chapter.name}
        at={menu.at}
        onClose={() => setMenu(null)}
        items={[
          { label: 'Open', icon: '↗', onClick: onOpen },
          { label: 'Practice', icon: <PlayIcon size={16} />, disabled: total === 0, onClick: onPractice },
          { sep: true },
          ...subItems,
          { sep: true },
          curateItem,
          { label: 'Add lines (PGN)', icon: <UploadIcon size={16} />, onClick: () => setImporting(true) },
          {
            label: 'Export chapter (PGN)',
            icon: <DownloadIcon size={16} />,
            disabled: total === 0,
            onClick: () => exportChapter(opening, chapter),
          },
          onMove && { sep: true },
          onMove && { label: 'Move up', icon: '▲', onClick: () => onMove(-1) },
          onMove && { label: 'Move down', icon: '▼', onClick: () => onMove(1) },
          { sep: true },
          { label: 'Delete chapter', danger: true, onClick: () => setConfirming(true) },
        ]}
      />
    )}
    {filing && <FileAsSubVariation opening={opening} chapter={chapter} onClose={() => setFiling(false)} />}
    {curating && (
      <CurateLines
        opening={opening}
        chapter={chapter}
        studentName={student?.name}
        onClose={() => setCurating(false)}
      />
    )}
    </>
  );
}

export default function Library({ onOpenChapter, onPractice, revealChapterId, initialScope }) {
  // Practicing a section/sub-section = every chapter inside it.
  const onPracticeGroup = (openingId, chapters) =>
    onPractice({ openingId, chapterIds: chapters.map((c) => c.id), mode: 'practice' });
  const { state, dispatch } = useStore();
  const isPhone = useIsPhone();

  // Chapter cards dragged into a new order (useCardDrag, lib/chapterOrder).
  // A chapter dropped on the middle of a folder is filed in it.
  const cardDrag = useCardDrag((meta, target) => {
    const opening = state.openings.find((o) => o.id === meta.openingId);
    if (!opening) return;
    if (meta.level === 'top') {
      if (target.where === 'into' && meta.key.startsWith('c:') && target.key.startsWith('s:')) {
        const section = target.key.slice(2);
        dispatch({ type: 'makeSubVariation', openingId: opening.id, chapterId: meta.key.slice(2), section });
        if (!opening.collapsedGroups?.[`open:${section}`]) {
          dispatch({ type: 'toggleGroupCollapse', openingId: opening.id, key: `open:${section}` });
        }
        return;
      }
      if (target.where === 'into') return;
      const keys = topItems(opening, meta.courseId);
      dispatch({ type: 'arrangeChapters', openingId: opening.id, courseId: meta.courseId, order: dropOrder(keys, meta.key, target) });
      return;
    }
    // The folder's sub-variations as they are now — a sync may have landed
    // mid-drag.
    const keys = folderSubKeys(opening, meta.courseId, meta.section);
    const order = dropOrder(keys, meta.key, target).map((k) => k.slice(4));
    dispatch({ type: 'arrangeFolder', openingId: opening.id, courseId: meta.courseId, section: meta.section, order });
  });

  // Who's signed in, for the Send button. Null when sync isn't configured or
  // nobody has signed in, which is what hides the button entirely.
  const [me, setMe] = useState(null);
  const [sending, setSending] = useState(null); // the openings being sent
  useEffect(() => {
    if (!cloudConfigured) return undefined;
    let stop = () => {};
    watchAuth(async (u) => {
      if (!u) { setMe(null); return; }
      const profile = await loadProfile(u.uid).catch(() => null);
      // The signed-in uid goes LAST: a profile document carries its own
      // `uid`, and if it ever disagreed with who's actually signed in, the
      // rules would refuse every write made as this coach.
      setMe({ ...(profile ?? {}), uid: u.uid });
    }).then((fn) => { stop = fn; });
    return () => stop();
  }, []);

  // 'me' or a student's player id — which slice of state.openings is on
  // screen. Whichever is active when you add an opening is who it's for.
  const [scope, setScope] = useState('me');
  useEffect(() => { if (initialScope) setScope(initialScope); }, [initialScope]);
  const students = state.players.filter((p) => p.kind === 'student');
  // Whose lines there are to copy into a student's repertoire (or, with none in
  // particular, into anyone's): yours and the other students', whichever
  // repertoire is on screen, where there's somebody to have them.
  const shareFrom = (toId) => giveSources(state.openings, state.players, toId)
    .filter((x) => !x.own && students.some((s) => (toId ? s.id === toId : s.id !== x.id)));
  const openings = state.openings.filter((o) => (o.ownerId ?? null) === (scope === 'me' ? null : scope));
  const scopedStudent = scope !== 'me' ? students.find((p) => p.id === scope) : null;
  // A student's openings not yet laid out as curated chapters: what
  // "Simplify into Quickstarter Guides" would change.
  const guideFor = scopedStudent ? guidePlan(openings, students) : [];

  // Coming back from a chapter: make sure it's actually on screen — expand its
  // opening and the section it sits in, so Back never lands on a closed shelf.
  useEffect(() => {
    if (!revealChapterId) return;
    for (const opening of state.openings) {
      const chapter = opening.chapters.find((c) => c.id === revealChapterId);
      if (!chapter) continue;
      // The chapter might belong to a student's shelf, not yours.
      setScope((opening.ownerId ?? null) === null ? 'me' : opening.ownerId);
      if (opening.collapsed) {
        dispatch({ type: 'toggleOpeningCollapse', openingId: opening.id });
      }
      const groups = opening.collapsedGroups ?? {};
      const keys = [];
      if (chapter.section) keys.push(`open:${chapter.section}`);
      if (chapter.section && chapter.subsection) {
        keys.push(`open:${chapter.section}|${chapter.subsection}`);
      }
      for (const key of keys) {
        if (!groups[key]) dispatch({ type: 'toggleGroupCollapse', openingId: opening.id, key });
      }
      break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealChapterId]);

  const [modal, setModal] = useState(null);
  useBackGuard(!!modal, () => setModal(null));

  const artInputRef = useRef(null);
  const artTargetRef = useRef(null);


  // Scoped to whichever tab is open — exporting a student's repertoire
  // shouldn't silently bundle in your own.
  const exportAll = () => exportOpenings(openings, scopedStudent ? safeFilename(scopedStudent.name) : 'all');



  // A small one-course export — just what you've learned and how each line's
  // due, for whichever course you were just working through — so carrying
  // progress to another device after a session doesn't mean digging up a
  // full backup. `kind: 'progress'` marks it as partial: the restore screen
  // only offers Merge for one of these, never Replace everything (a file
  // this small "replacing" a whole device's repertoire would be a disaster).
  // Save what's been learned in one slice of the library to a small file, to be
  // Restored on another device. Any grouping that can be practiced can be saved
  // — a whole opening, a section, a sub-section or a course — so it doesn't
  // matter how a repertoire happens to be organised.
  const saveProgress = (openingId, chapters, label) => {
    const opening = state.openings.find((o) => o.id === openingId);
    if (!opening) return;
    const stamp = new Date().toISOString().slice(0, 10);
    const payload = {
      app: 'repertoire-lab',
      version: 2,
      kind: 'progress',
      savedAt: new Date().toISOString(),
      openings: [{ ...opening, chapters }],
      players: [],
      categories: [],
      playlists: [],
      settings: state.settings,
    };
    downloadText(`progress-${safeFilename(label)}-${stamp}.json`, JSON.stringify(payload));
  };

  // The button itself, so every grouping gets an identical one rather than four
  // near-copies that drift apart.
  const SaveProgressButton = ({ openingId, chapters, label, compact }) => (
    <button
      className="small ghost"
      disabled={tallyChapters(chapters).variations === 0}
      title={`Save just what you've learned in ${label} to a small file — Restore it on another device to merge this progress in`}
      onClick={(e) => { e.stopPropagation(); saveProgress(openingId, chapters, label); }}
    >
      <DownloadIcon size={14} />{compact ? '' : ' Save progress'}
    </button>
  );

  const pickArtwork = (openingId) => {
    artTargetRef.current = openingId;
    artInputRef.current?.click();
  };

  const applyArtwork = async (file, openingId) => {
    if (!file || !openingId) return;
    try {
      const artwork = await processArtwork(file);
      dispatch({ type: 'setOpeningArtwork', openingId, artwork });
    } catch (err) {
      window.alert(err.message);
    }
  };

  const onArtworkFile = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    const target = artTargetRef.current;
    if (target && typeof target === 'object' && target.courseId) await applyCourseArtwork(file, target);
    else await applyArtwork(file, target);
  };

  const pickCourseArtwork = (openingId, courseId) => {
    artTargetRef.current = { openingId, courseId };
    artInputRef.current?.click();
  };

  const applyCourseArtwork = async (file, target) => {
    if (!file || !target?.courseId) return;
    try {
      const artwork = await processArtwork(file);
      dispatch({
        type: 'setCourseArtwork', openingId: target.openingId, courseId: target.courseId, artwork,
      });
    } catch (err) {
      window.alert(err.message);
    }
  };

  const dropCourseArtwork = (e, openingId, courseId) => {
    e.preventDefault();
    e.stopPropagation();
    const file = e.dataTransfer?.files?.[0];
    if (file) applyCourseArtwork(file, { openingId, courseId });
  };

  // One press: a course per author, chapters filed into it, and the author's
  // name dropped from each chapter title since the course bar now carries it.
  // Courses from the author in brackets. Driven by a real panel rather than
  // window.confirm — Safari suppresses repeat native dialogs, which made the
  // button look dead.
  const applyGrouping = (openingId, authors, shorten) => {
    for (const [name, chapters] of authors) {
      const courseId = uid();
      dispatch({ type: 'addCourse', openingId, id: courseId, name });
      for (const chapter of chapters) {
        dispatch({ type: 'setChapterCourse', openingId, chapterId: chapter.id, courseId });
        if (shorten) {
          const short = chapter.name.replace(AUTHOR_SUFFIX, '').trim();
          if (short && short !== chapter.name) {
            dispatch({ type: 'renameChapter', openingId, chapterId: chapter.id, name: short });
          }
        }
      }
    }
  };

  const dropArtwork = (e, openingId) => {
    e.preventDefault();
    e.stopPropagation();
    const file = e.dataTransfer?.files?.[0];
    if (file) applyArtwork(file, openingId);
  };

  return (
    <div className="page">
      {cardDrag.drag && createPortal(
        <div className="drag-ghost" ref={cardDrag.ghostRef} aria-hidden="true">
          {cardDrag.drag.target?.where === 'into'
            ? <>File <strong>{cardDrag.drag.meta.label}</strong> in <strong>{cardDrag.drag.target.key.slice(2)}</strong></>
            : cardDrag.drag.meta.label}
        </div>,
        document.body,
      )}
      <input
        ref={artInputRef}
        type="file"
        accept="image/jpeg,image/png,image/gif"
        hidden
        onChange={onArtworkFile}
      />

      <div className="page-head">
        <h1>{scopedStudent ? `${scopedStudent.name}'s Repertoire` : 'My Repertoire'}</h1>
        {/* Backup, Restore and Reset used to live here. They moved to
            Settings → Backup & files: with sync running they're the fallback
            rather than the front door, and a coach handing work to a student
            now does it from Coaches Corner instead of by sending a file. */}
        {/* Students who play their coach's lines shouldn't need them typed in
            again. From your own page this hands openings to any number of
            students at once; from a student's page it pulls yours in, or
            another student's — whose is asked in the window. */}
        {shareFrom(scopedStudent?.id ?? null).length > 0 && (
          <button
            className="ghost"
            title={scopedStudent
              ? `Copy openings into ${scopedStudent.name}'s repertoire, from yours or another student's`
              : 'Copy openings into one or more students’ repertoires, from yours or another student’s'}
            onClick={() => setModal({ kind: 'shareRepertoire', target: scopedStudent?.id ?? null })}
          >
            <UsersIcon size={15} /> {scopedStudent ? 'Copy from…' : 'Give to students'}
          </button>
        )}
        {guideFor.length > 0 && (
          <button
            className="ghost"
            title={`Each of ${scopedStudent.name}'s openings as one curated chapter, “${GUIDE_NAME}”, with every line and all their progress — you see exactly what changes first`}
            onClick={() => setModal({ kind: 'guidePlan' })}
          >
            Simplify into {GUIDE_NAME}s
          </button>
        )}
        <button onClick={() => setModal({ kind: 'addOpening' })}>
          + Add Opening{scopedStudent ? ` for ${scopedStudent.name}` : ''}
        </button>
        <button
          className="primary"
          disabled={openings.every((o) => o.chapters.length === 0)}
          onClick={exportAll}
        >
          <DownloadIcon size={15} /> Export All (PGN)
        </button>
      </div>

      <div className="tabs">
        <button className={scope === 'me' ? 'active' : ''} onClick={() => setScope('me')}>
          My repertoire
        </button>
        {students.length > 0 && (
          <select
            className={scope !== 'me' ? 'active' : ''}
            value={scope === 'me' ? '' : scope}
            title="A student's repertoire — built here, it's what shows when you analyze their games"
            onChange={(e) => setScope(e.target.value)}
          >
            <option value="" disabled>Student…</option>
            {students.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
      </div>
      {students.length === 0 && scope === 'me' && (
        <p className="hint" style={{ marginTop: -12 }}>
          Add a student from the <strong>Coaches</strong> tab to build a repertoire just for them here.
        </p>
      )}

      {openings.length === 0 && scope === 'me' && (
        <div className="empty-note">
          <img
            src="/icons/icon-192.png"
            alt=""
            width="72"
            height="72"
            style={{ borderRadius: 16, marginBottom: 12 }}
          />
          <p style={{ fontSize: 17, color: 'var(--text)', marginBottom: 6 }}>Welcome to Repertoire Lab</p>
          <p style={{ margin: 0 }}>
            Add an opening (Jobava London, Caro-Kann, Slav…), then fill it from the <strong>Import</strong> tab —
            course screenshots, pasted moves, or a PGN file.
          </p>
        </div>
      )}

      {openings.length === 0 && scopedStudent && (
        <div className="empty-note">
          <p style={{ margin: 0 }}>
            Nothing here yet for {scopedStudent.name}. Press <strong>+ Add Opening</strong> above to
            start building what you've taught them — it'll come up automatically when you analyze
            their games.
          </p>
        </div>
      )}

      {openings.map((opening) => {
        const totals = openingTotals(opening);
        const pctLearned = totals.variations
          ? Math.round((totals.practiced / totals.variations) * 100)
          : 0;
        const openingGreen = openingPracticed(opening);
        const toggle = () => dispatch({ type: 'toggleOpeningCollapse', openingId: opening.id });
        return (
          <section key={opening.id} className="opening-section">
            {isPhone ? (() => {
              const authors = detectAuthors(opening);
              const canSend = opening.chapters.some((c) => c.variations.length > 0);
              const flipTo = opening.color === 'white' ? 'black' : 'white';
              return (
                <PhoneRow
                  className={openingGreen ? 'practiced' : ''}
                  art={opening.artwork?.medium}
                  onPickArt={() => pickArtwork(opening.id)}
                  open={!opening.collapsed}
                  onToggle={toggle}
                  title={opening.name}
                  starred={opening.starred}
                  facts={(
                    <>
                      <span className={`color-badge ${opening.color}`}>
                        {opening.color === 'white' ? 'WHITE' : 'BLACK'}
                      </span>
                      <span>{opening.chapters.length} chapter{opening.chapters.length === 1 ? '' : 's'}</span>
                      {totals.due > 0 && <span className="due-pill"><ClockIcon size={13} /> {totals.due} due</span>}
                    </>
                  )}
                  pct={pctLearned}
                  done={openingGreen}
                  count={`${totals.practiced}/${totals.variations}`}
                  menu={(
                    <MoreMenu
                      title={opening.name}
                      items={[
                        {
                          label: opening.starred ? 'Remove from favorites' : 'Add to favorites',
                          icon: <StarIcon size={16} filled={opening.starred} />,
                          onClick: () => dispatch({ type: 'toggleOpeningStar', openingId: opening.id }),
                        },
                        {
                          label: 'Rename',
                          icon: <PencilIcon size={16} />,
                          onClick: () => setModal({ kind: 'renameOpening', openingId: opening.id, name: opening.name }),
                        },
                        {
                          label: 'Themes',
                          hint: opening.tags?.length ? opening.tags.join(', ') : undefined,
                          icon: <TagIcon size={16} />,
                          onClick: () => setModal({ kind: 'tagOpening', openingId: opening.id }),
                        },
                        {
                          label: opening.artwork ? 'Artwork' : 'Add artwork',
                          icon: <ImageIcon size={16} />,
                          onClick: () => (opening.artwork
                            ? setModal({ kind: 'artwork', openingId: opening.id })
                            : pickArtwork(opening.id)),
                        },
                        {
                          label: `Play as ${flipTo === 'white' ? 'White' : 'Black'}`,
                          hint: `you play ${opening.color} now`,
                          icon: <span className={`color-dot ${flipTo}`} />,
                          onClick: () => dispatch({ type: 'setOpeningColor', openingId: opening.id, color: flipTo }),
                        },
                        authors.length > 0 && {
                          label: `Group by author (${authors.length})`,
                          icon: <FolderIcon size={16} />,
                          onClick: () => setModal({ kind: 'groupByAuthor', openingId: opening.id }),
                        },
                        { sep: true },
                        opening.ownerId && {
                          label: 'Add curated chapter',
                          hint: 'lines from anywhere in your own repertoire',
                          icon: '＋',
                          onClick: () => setModal({ kind: 'addCurated', openingId: opening.id }),
                        },
                        {
                          label: 'Add chapter',
                          icon: '+',
                          onClick: () => setModal({ kind: 'addChapter', openingId: opening.id, courseId: null }),
                        },
                        {
                          label: 'Add course / author',
                          icon: <FolderIcon size={16} />,
                          onClick: () => setModal({ kind: 'addCourse', openingId: opening.id }),
                        },
                        {
                          label: 'Import PGN',
                          icon: <UploadIcon size={16} />,
                          onClick: () => setModal({
                            kind: 'importCoursePgn', openingId: opening.id, courseId: null, courseName: opening.name,
                          }),
                        },
                        me && {
                          label: 'Send to student',
                          icon: <SendIcon size={16} />,
                          disabled: !canSend,
                          onClick: () => setSending([opening]),
                        },
                        {
                          label: 'Export opening (PGN)',
                          icon: <DownloadIcon size={16} />,
                          disabled: opening.chapters.length === 0,
                          onClick: () => exportOpening(opening),
                        },
                        {
                          label: 'Save progress',
                          icon: <DownloadIcon size={16} />,
                          disabled: totals.variations === 0,
                          onClick: () => saveProgress(opening.id, opening.chapters, opening.name),
                        },
                        { sep: true },
                        { label: 'Move up', icon: '▲', onClick: () => dispatch({ type: 'moveOpening', openingId: opening.id, dir: -1 }) },
                        { label: 'Move down', icon: '▼', onClick: () => dispatch({ type: 'moveOpening', openingId: opening.id, dir: 1 }) },
                        { sep: true },
                        {
                          label: 'Delete opening',
                          danger: true,
                          onClick: () => {
                            if (window.confirm(`Delete "${opening.name}" and all its chapters?`)) {
                              dispatch({ type: 'deleteOpening', openingId: opening.id });
                            }
                          },
                        },
                      ]}
                    />
                  )}
                />
              );
            })() : (
            <div className={`opening-row${openingGreen ? ' practiced' : ''}`}>
              {/* Dropping an image file straight onto the tile is the quickest
                  way to set artwork; the picture button in the header is the other. */}
              {opening.artwork ? (
                <img
                  className="opening-art"
                  src={opening.artwork.medium}
                  alt=""
                  title={`${opening.collapsed ? 'Open' : 'Close'} ${opening.name} · drop an image here to replace the artwork`}
                  onClick={toggle}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => dropArtwork(e, opening.id)}
                />
              ) : (
                <button
                  className="art-add-tile"
                  title="Add artwork — click to choose, or drop an image here (square JPG/PNG/GIF, at least 650×650, up to 3 MB)"
                  onClick={() => pickArtwork(opening.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => dropArtwork(e, opening.id)}
                >
                  <ImageIcon size={26} />
                  <span>Add artwork</span>
                </button>
              )}
              <div className="opening-info">
                <div className="opening-head">
                  <button className="collapse-btn" title={opening.collapsed ? 'Expand' : 'Collapse'} onClick={toggle}>
                    {opening.collapsed ? '▸' : '▾'}
                  </button>
                  <button
                    className={`star-btn${opening.starred ? ' on' : ''}`}
                    title={opening.starred ? 'Remove opening from favorites' : 'Favorite this whole opening'}
                    onClick={() => dispatch({ type: 'toggleOpeningStar', openingId: opening.id })}
                  >
                    <StarIcon size={17} filled={opening.starred} />
                  </button>
                  <h2 onClick={toggle} style={{ cursor: 'pointer' }}>{opening.name}</h2>
                  <Reorder
                    label="opening"
                    onUp={() => dispatch({ type: 'moveOpening', openingId: opening.id, dir: -1 })}
                    onDown={() => dispatch({ type: 'moveOpening', openingId: opening.id, dir: 1 })}
                  />
                  <button
                    className="small ghost"
                    title="Rename opening"
                    onClick={() => setModal({ kind: 'renameOpening', openingId: opening.id, name: opening.name })}
                  >
                    <PencilIcon />
                  </button>
                  <button
                    className={`small ghost tag-btn${opening.tags?.length ? ' on' : ''}`}
                    title={opening.tags?.length
                      ? `Themes: ${opening.tags.join(', ')} — chapters and variations inside inherit them`
                      : 'Add this opening to a theme'}
                    onClick={() => setModal({ kind: 'tagOpening', openingId: opening.id })}
                  >
                    <TagIcon />
                  </button>
                  <button
                    className="small ghost"
                    title={opening.artwork ? 'Artwork — view, replace or remove' : 'Add artwork for this opening'}
                    onClick={() => (opening.artwork
                      ? setModal({ kind: 'artwork', openingId: opening.id })
                      : pickArtwork(opening.id))}
                  >
                    <ImageIcon />
                  </button>
                  <span
                    className={`color-badge ${opening.color}`}
                    title="Which side you play in this opening (click to flip)"
                    onClick={() => dispatch({
                      type: 'setOpeningColor',
                      openingId: opening.id,
                      color: opening.color === 'white' ? 'black' : 'white',
                    })}
                  >
                    {opening.color === 'white' ? 'WHITE' : 'BLACK'}
                  </span>
                  {(() => {
                    const authors = detectAuthors(opening);
                    if (authors.length === 0) return null;
                    return (
                      <button
                        className="small ghost"
                        title={`Put these chapters into courses by author: ${authors.map(([a]) => a).join(', ')}`}
                        onClick={() => setModal({ kind: 'groupByAuthor', openingId: opening.id })}
                      >
                        <FolderIcon size={15} /> Group by author ({authors.length})
                      </button>
                    );
                  })()}
                  <span className="spacer" />
                  <button
                    className="small ghost"
                    title="Drop in a whole course PGN — each distinct Event becomes its own chapter under this opening, with its lines inside"
                    onClick={() => setModal({
                      kind: 'importCoursePgn', openingId: opening.id, courseId: null, courseName: opening.name,
                    })}
                  >
                    <UploadIcon size={15} /> Import PGN
                  </button>
                  <button
                    className="small ghost"
                    title="Group chapters by course or author — two Jobava London courses can live side by side"
                    onClick={() => setModal({ kind: 'addCourse', openingId: opening.id })}
                  >
                    + Course
                  </button>
                  {opening.ownerId && (
                    <button
                      className="small primary"
                      title={`A chapter you build for ${scopedStudent?.name ?? 'this student'} from lines anywhere in your own ${opening.name}`}
                      onClick={() => setModal({ kind: 'addCurated', openingId: opening.id })}
                    >
                      + Curated chapter
                    </button>
                  )}
                  <button
                    className="small"
                    title="Add a chapter to this opening"
                    onClick={() => setModal({ kind: 'addChapter', openingId: opening.id, courseId: null })}
                  >
                    + Chapter
                  </button>
                  {/* The whole point of accounts: a coach hands an opening
                      to a student without either of them touching a file.
                      Hidden until there's an account to send it from. */}
                  {me && (
                    <button
                      className="small ghost"
                      // Chapters aren't enough — empty ones have nothing in
                      // them to send.
                      disabled={!opening.chapters.some((c) => c.variations.length > 0)}
                      title="Send this opening to a student's app"
                      onClick={() => setSending([opening])}
                    >
                      <SendIcon size={15} /> Send to student
                    </button>
                  )}
                  <button
                    className="small ghost"
                    disabled={opening.chapters.length === 0}
                    onClick={() => exportOpening(opening)}
                  >
                    <DownloadIcon size={15} /> Export opening
                  </button>
                  <SaveProgressButton
                    openingId={opening.id}
                    chapters={opening.chapters}
                    label={opening.name}
                  />
                  <button
                    className="small ghost danger"
                    onClick={() => {
                      if (window.confirm(`Delete "${opening.name}" and all its chapters?`)) {
                        dispatch({ type: 'deleteOpening', openingId: opening.id });
                      }
                    }}
                  >
                    Delete
                  </button>
                </div>
                <div className="opening-stats">
                  <span>
                    <strong>{totals.practiced}/{totals.variations}</strong> practiced
                  </span>
                  <div className="progress-track opening-progress">
                    <div
                      className={`progress-fill${openingGreen ? ' done' : ''}`}
                      style={{ width: `${pctLearned}%` }}
                    />
                  </div>
                  <span>{opening.chapters.length} chapter{opening.chapters.length === 1 ? '' : 's'}</span>
                  {totals.due > 0 && <span className="due-pill"><ClockIcon size={14} /> {totals.due} due</span>}
                  <TagChips tags={opening.tags} max={4} />
                </div>
              </div>
            </div>
            )}

            {!opening.collapsed && (() => {
              const courses = opening.courses ?? [];
              const chaptersIn = (courseId) => opening.chapters
                .filter((c) => (c.courseId ?? null) === (courseId ?? null));

              const renderGrid = (chapterList, courseId) => (() => {
              const groups = groupChapters(chapterList);
              const openGroups = opening.collapsedGroups ?? {};
              const sections = groups.filter((g) => g.section !== '');
              const sectionNames = sections.map((g) => g.section);

              // The grid's cards in the order they're shown, and the drags
              // and ▲▼ that rearrange them — one order for both.
              const course = courseId ?? null;
              const topKeys = topItems(opening, course);
              const topScope = `top|${opening.id}|${course ?? ''}`;
              const moveTop = (key, dir) => dispatch({
                type: 'arrangeChapters', openingId: opening.id, courseId: course, order: stepKey(topKeys, key, dir),
              });
              const topDrag = (key, label) => {
                const meta = {
                  scope: topScope, key, label, level: 'top', openingId: opening.id, courseId: course, canInto: key.startsWith('c:'),
                };
                return { item: cardDrag.item(meta, { into: key.startsWith('s:') }), grip: cardDrag.grip(meta) };
              };
              const folderScope = (section) => `folder|${opening.id}|${course ?? ''}|${section}`;
              const subDrag = (section, subsection) => {
                const meta = {
                  scope: folderScope(section), key: `sub:${subsection}`, label: subsection, level: 'folder',
                  openingId: opening.id, courseId: course, section,
                };
                return { item: cardDrag.item(meta), grip: cardDrag.grip(meta) };
              };
              // ▲▼ on a sub-variation: the same arrangement a drag makes, so
              // nothing outside the folder moves.
              const moveSub = (section, subsection, dir) => dispatch({
                type: 'arrangeFolder',
                openingId: opening.id,
                courseId: course,
                section,
                order: stepKey(folderSubKeys(opening, course, section), `sub:${subsection}`, dir).map((k) => k.slice(4)),
              });

              // `fixed`: the chapter a folder is of, which stays first in it.
              const chapterCard = (chapter, opts = {}) => (
                <ChapterCard
                  key={chapter.id}
                  opening={opening}
                  chapter={chapter}
                  drag={opts.drag ?? null}
                  onOpen={() => onOpenChapter(opening.id, chapter.id)}
                  onDelete={() => dispatch({ type: 'deleteChapter', openingId: opening.id, chapterId: chapter.id })}
                  onMove={opts.fixed ? null : (opts.onMove ?? ((dir) => dispatch({ type: 'moveChapter', openingId: opening.id, chapterId: chapter.id, dir })))}
                  onToggleStar={() => dispatch({ type: 'toggleChapterStar', openingId: opening.id, chapterId: chapter.id })}
                  onPractice={() => onPractice({ openingId: opening.id, chapterId: chapter.id, mode: 'practice' })}
                />
              );

              const sectionByName = new Map(sections.map((g) => [g.section, g]));
              const chapterById = new Map(chapterList.map((c) => [c.id, c]));
              const renderFolder = ({ section, subs }) => {
                    const chapters = subs.flatMap((s) => s.chapters);
                    const isOpen = !!openGroups[`open:${section}`];
                    const others = sectionNames.filter((s) => s !== section);
                    const hasSubs = subs.some((s) => s.subsection);
                    // The chapter the folder is of comes first, the way
                    // Exchange Variation reads before its Panov Attack —
                    // wherever a sync happened to put it in the list.
                    const head = hasSubs ? headOf(chapterList, section, courseId) : null;
                    // Its own loose chapters first, whether or not one of
                    // them is the chapter the folder is of — the order a
                    // drag inside the folder assumes too.
                    const ordered = [...subs.filter((g) => !g.subsection), ...subs.filter((g) => g.subsection)];
                    return (
                      <React.Fragment key={section}>
                        <FolderCard
                          title={section}
                          drag={topDrag(`s:${section}`, section)}
                          chapters={chapters}
                          chips={subs.map((s) => s.subsection).filter(Boolean)}
                          open={isOpen}
                          onToggle={() => dispatch({ type: 'toggleGroupCollapse', openingId: opening.id, key: `open:${section}` })}
                          practiceLabel={`Practice everything in ${section}`}
                          onPractice={() => onPracticeGroup(opening.id, chapters)}
                          onSave={<SaveProgressButton openingId={opening.id} chapters={chapters} label={section} compact />}
                          onSaveProgress={() => saveProgress(opening.id, chapters, section)}
                          menu={[
                            {
                              label: 'Rename section',
                              icon: <PencilIcon size={16} />,
                              onClick: () => {
                                const to = window.prompt('Section name (leave empty to ungroup):', section);
                                if (to !== null) {
                                  dispatch({ type: 'renameSection', openingId: opening.id, from: section, to: to.trim() });
                                }
                              },
                            },
                            others.length > 0 && {
                              label: 'Nest inside another section',
                              icon: '⤵',
                              onClick: () => {
                                const under = window.prompt(
                                  `Nest "${section}" inside which section?\n\nExisting: ${others.join(', ')}`,
                                  others[0],
                                );
                                if (under?.trim()) {
                                  dispatch({ type: 'nestSection', openingId: opening.id, from: section, under: under.trim() });
                                }
                              },
                            },
                            { sep: true },
                            { label: 'Move up', icon: '▲', onClick: () => moveTop(`s:${section}`, -1) },
                            { label: 'Move down', icon: '▼', onClick: () => moveTop(`s:${section}`, 1) },
                          ]}
                          actions={(
                            <>
                              <button
                                className="small ghost"
                                title="Rename section"
                                onClick={() => {
                                  const to = window.prompt('Section name (leave empty to ungroup):', section);
                                  if (to !== null) {
                                    dispatch({ type: 'renameSection', openingId: opening.id, from: section, to: to.trim() });
                                  }
                                }}
                              >
                                <PencilIcon size={15} />
                              </button>
                              {others.length > 0 && (
                                <button
                                  className="small ghost"
                                  title="Nest this section inside another"
                                  onClick={() => {
                                    const under = window.prompt(
                                      `Nest "${section}" inside which section?\n\nExisting: ${others.join(', ')}`,
                                      others[0],
                                    );
                                    if (under?.trim()) {
                                      dispatch({ type: 'nestSection', openingId: opening.id, from: section, under: under.trim() });
                                    }
                                  }}
                                >
                                  ⤵
                                </button>
                              )}
                              <Reorder
                                label="section"
                                onUp={() => moveTop(`s:${section}`, -1)}
                                onDown={() => moveTop(`s:${section}`, 1)}
                              />
                            </>
                          )}
                        />

                        {/* Contents open on the row directly beneath their own card. */}
                        {isOpen && (
                          <div className="folder-open-panel" data-drag-panel-scope={topScope} data-drag-panel-key={`s:${section}`}>
                            <div className="chapter-grid" data-drag-grid={folderScope(section)}>
                              {hasSubs
                                ? ordered.map(({ subsection, chapters: subChapters, key }) => (
                                  // A sub-section holding a single chapter would
                                  // be a folder wrapping one item — show the
                                  // chapter itself and skip the empty level.
                                  subsection && subChapters.length === 1 ? (
                                    <ChapterCard
                                      key={key}
                                      opening={opening}
                                      chapter={subChapters[0]}
                                      groupLabel={subsection}
                                      drag={subDrag(section, subsection)}
                                      onOpen={() => onOpenChapter(opening.id, subChapters[0].id)}
                                      onDelete={() => dispatch({ type: 'deleteChapter', openingId: opening.id, chapterId: subChapters[0].id })}
                                      onMove={(dir) => moveSub(section, subsection, dir)}
                                      onToggleStar={() => dispatch({ type: 'toggleChapterStar', openingId: opening.id, chapterId: subChapters[0].id })}
                                      onPractice={() => onPractice({ openingId: opening.id, chapterId: subChapters[0].id, mode: 'practice' })}
                                    />
                                  ) : subsection ? (
                                    <React.Fragment key={key}>
                                      <FolderCard
                                        title={subsection}
                                        drag={subDrag(section, subsection)}
                                        chapters={subChapters}
                                        open={!!openGroups[`open:${key}`]}
                                        onToggle={() => dispatch({ type: 'toggleGroupCollapse', openingId: opening.id, key: `open:${key}` })}
                                        practiceLabel={`Practice ${subsection}`}
                                        onPractice={() => onPracticeGroup(opening.id, subChapters)}
                                        onSave={<SaveProgressButton openingId={opening.id} chapters={subChapters} label={subsection} compact />}
                                        onSaveProgress={() => saveProgress(opening.id, subChapters, subsection)}
                                        menu={[
                                          {
                                            label: 'Rename sub-section',
                                            icon: <PencilIcon size={16} />,
                                            onClick: () => {
                                              const to = window.prompt('Sub-section name (empty to move up a level):', subsection);
                                              if (to !== null) {
                                                dispatch({ type: 'renameSubsection', openingId: opening.id, section, from: subsection, to: to.trim() });
                                              }
                                            },
                                          },
                                          {
                                            label: 'Make it its own section',
                                            icon: '⤴',
                                            onClick: () => dispatch({ type: 'unnestSubsection', openingId: opening.id, section, subsection }),
                                          },
                                          { sep: true },
                                          { label: 'Move up', icon: '▲', onClick: () => moveSub(section, subsection, -1) },
                                          { label: 'Move down', icon: '▼', onClick: () => moveSub(section, subsection, 1) },
                                        ]}
                                        actions={(
                                          <>
                                            <button
                                              className="small ghost"
                                              title="Rename sub-section"
                                              onClick={() => {
                                                const to = window.prompt('Sub-section name (empty to move up a level):', subsection);
                                                if (to !== null) {
                                                  dispatch({ type: 'renameSubsection', openingId: opening.id, section, from: subsection, to: to.trim() });
                                                }
                                              }}
                                            >
                                              ✎
                                            </button>
                                            <button
                                              className="small ghost"
                                              title="Make this its own section again"
                                              onClick={() => dispatch({ type: 'unnestSubsection', openingId: opening.id, section, subsection })}
                                            >
                                              ⤴
                                            </button>
                                            <Reorder
                                              label="sub-section"
                                              onUp={() => moveSub(section, subsection, -1)}
                                              onDown={() => moveSub(section, subsection, 1)}
                                            />
                                          </>
                                        )}
                                      />
                                      {openGroups[`open:${key}`] && (
                                        <div className="folder-open-panel nested">
                                          <div className="chapter-grid">
                                            {subChapters.map(chapterCard)}
                                          </div>
                                        </div>
                                      )}
                                    </React.Fragment>
                                  ) : (
                                    <React.Fragment key={key}>
                                      {subChapters.map((c) => (head && subChapters.length === 1
                                        ? chapterCard(c, { fixed: true })
                                        : chapterCard(c)))}
                                    </React.Fragment>
                                  )
                                ))
                                : chapters.map(chapterCard)}
                            </div>
                          </div>
                        )}
                      </React.Fragment>
                    );
              };

              return (
                <div className="chapter-grid" data-drag-grid={topScope}>
                  {topKeys.map((k) => (k.startsWith('s:')
                    ? (sectionByName.has(k.slice(2)) ? renderFolder(sectionByName.get(k.slice(2))) : null)
                    : (chapterById.has(k.slice(2))
                      ? chapterCard(chapterById.get(k.slice(2)), {
                        drag: topDrag(k, chapterById.get(k.slice(2)).name),
                        onMove: (dir) => moveTop(k, dir),
                      })
                      : null)))}

                  <div
                    className="add-card"
                    data-drag-end={topScope}
                    data-drag-last={topKeys[topKeys.length - 1]}
                    onClick={() => setModal({ kind: 'addChapter', openingId: opening.id, courseId })}
                  >
                    + Add Chapter
                  </div>
                </div>
              );
              })();

              return (
                <>
                  {/* Courses sit between the opening and its chapters: same look,
                      one step down, so two authors' takes stay apart. */}
                  {courses.map((course) => {
                    const courseChapters = chaptersIn(course.id);
                    const t = tallyChapters(courseChapters);
                    const pct = t.variations ? Math.round((t.practiced / t.variations) * 100) : 0;
                    const filled = courseChapters.filter((c) => c.variations.length > 0);
                    const green = filled.length > 0 && filled.every(chapterPracticed);
                    const toggleCourse = () => dispatch({
                      type: 'toggleCourseCollapse', openingId: opening.id, courseId: course.id,
                    });
                    return (
                      <div key={course.id} className="course-block">
                        {isPhone ? (
                          <PhoneRow
                            heading="h3"
                            className={`course-row${green ? ' practiced' : ''}`}
                            art={course.artwork?.medium}
                            artClass="course-art"
                            onPickArt={() => pickCourseArtwork(opening.id, course.id)}
                            open={!course.collapsed}
                            onToggle={toggleCourse}
                            title={course.name}
                            facts={(
                              <>
                                <span>{courseChapters.length} chapter{courseChapters.length === 1 ? '' : 's'}</span>
                                {t.due > 0 && <span className="due-pill"><ClockIcon size={13} /> {t.due} due</span>}
                              </>
                            )}
                            pct={pct}
                            done={green}
                            count={`${t.practiced}/${t.variations}`}
                            primary={(
                              <button
                                type="button"
                                className={`tap-btn icon${t.due > 0 ? ' primary' : ''}`}
                                disabled={t.variations === 0}
                                title={`Practice ${course.name}`}
                                aria-label={`Practice ${course.name}`}
                                onClick={() => onPracticeGroup(opening.id, courseChapters)}
                              >
                                <PlayIcon size={18} />
                              </button>
                            )}
                            menu={(
                              <MoreMenu
                                title={course.name}
                                items={[
                                  {
                                    label: 'Rename',
                                    icon: <PencilIcon size={16} />,
                                    onClick: () => {
                                      const name = window.prompt('Course / author name:', course.name);
                                      if (name?.trim()) {
                                        dispatch({ type: 'renameCourse', openingId: opening.id, courseId: course.id, name: name.trim() });
                                      }
                                    },
                                  },
                                  {
                                    label: course.artwork ? 'Artwork' : 'Add artwork',
                                    icon: <ImageIcon size={16} />,
                                    onClick: () => (course.artwork
                                      ? setModal({ kind: 'courseArtwork', openingId: opening.id, courseId: course.id })
                                      : pickCourseArtwork(opening.id, course.id)),
                                  },
                                  { sep: true },
                                  {
                                    label: 'Import PGN',
                                    icon: <UploadIcon size={16} />,
                                    onClick: () => setModal({
                                      kind: 'importCoursePgn', openingId: opening.id, courseId: course.id, courseName: course.name,
                                    }),
                                  },
                                  {
                                    label: 'Export course (PGN)',
                                    icon: <DownloadIcon size={16} />,
                                    disabled: t.variations === 0,
                                    onClick: () => exportCourse(opening, course),
                                  },
                                  {
                                    label: 'Save progress',
                                    icon: <DownloadIcon size={16} />,
                                    disabled: t.variations === 0,
                                    onClick: () => saveProgress(opening.id, courseChapters, course.name),
                                  },
                                  { sep: true },
                                  { label: 'Move up', icon: '▲', onClick: () => dispatch({ type: 'moveCourse', openingId: opening.id, courseId: course.id, dir: -1 }) },
                                  { label: 'Move down', icon: '▼', onClick: () => dispatch({ type: 'moveCourse', openingId: opening.id, courseId: course.id, dir: 1 }) },
                                  { sep: true },
                                  {
                                    label: 'Delete course',
                                    hint: 'its chapters stay in the opening',
                                    danger: true,
                                    onClick: () => {
                                      if (window.confirm(`Delete the course "${course.name}"? Its ${courseChapters.length} chapters stay in ${opening.name}.`)) {
                                        dispatch({ type: 'deleteCourse', openingId: opening.id, courseId: course.id });
                                      }
                                    },
                                  },
                                ]}
                              />
                            )}
                          />
                        ) : (
                        <div className={`opening-row course-row${green ? ' practiced' : ''}`}>
                          {course.artwork ? (
                            <img
                              className="opening-art course-art"
                              src={course.artwork.medium}
                              alt=""
                              title={`${course.collapsed ? 'Open' : 'Close'} ${course.name} · drop an image here to replace the artwork`}
                              onClick={toggleCourse}
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={(e) => dropCourseArtwork(e, opening.id, course.id)}
                            />
                          ) : (
                            <button
                              className="art-add-tile course-art"
                              title="Add artwork for this course — click to choose, or drop an image here"
                              onClick={() => pickCourseArtwork(opening.id, course.id)}
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={(e) => dropCourseArtwork(e, opening.id, course.id)}
                            >
                              <ImageIcon size={20} />
                              <span>Artwork</span>
                            </button>
                          )}
                          <div className="opening-info">
                            <div className="opening-head">
                              <button
                                className="collapse-btn"
                                title={course.collapsed ? 'Expand' : 'Collapse'}
                                onClick={toggleCourse}
                              >
                                {course.collapsed ? '▸' : '▾'}
                              </button>
                              <h3 onClick={toggleCourse} style={{ cursor: 'pointer', margin: 0 }}>
                                {course.name}
                              </h3>
                              <Reorder
                                label="course"
                                onUp={() => dispatch({ type: 'moveCourse', openingId: opening.id, courseId: course.id, dir: -1 })}
                                onDown={() => dispatch({ type: 'moveCourse', openingId: opening.id, courseId: course.id, dir: 1 })}
                              />
                              <button
                                className="small ghost"
                                title="Rename course"
                                onClick={() => {
                                  const name = window.prompt('Course / author name:', course.name);
                                  if (name?.trim()) {
                                    dispatch({ type: 'renameCourse', openingId: opening.id, courseId: course.id, name: name.trim() });
                                  }
                                }}
                              >
                                <PencilIcon size={15} />
                              </button>
                              <button
                                className="small ghost"
                                title={course.artwork ? 'Replace or remove the artwork' : 'Add artwork'}
                                onClick={() => (course.artwork
                                  ? setModal({ kind: 'courseArtwork', openingId: opening.id, courseId: course.id })
                                  : pickCourseArtwork(opening.id, course.id))}
                              >
                                <ImageIcon size={15} />
                              </button>
                              <span className="spacer" />
                              <button
                                className="small ghost"
                                title="Drop in a course PGN — each distinct Event becomes its own chapter here automatically"
                                onClick={() => setModal({ kind: 'importCoursePgn', openingId: opening.id, courseId: course.id, courseName: course.name })}
                              >
                                <UploadIcon size={14} /> Import PGN
                              </button>
                              <button
                                className={`small${t.due > 0 ? ' primary' : ' ghost'}`}
                                disabled={t.variations === 0}
                                title={t.due > 0
                                  ? `Practice ${course.name} — ${t.due} line${t.due === 1 ? '' : 's'} due across its chapters`
                                  : `Practice everything in ${course.name}`}
                                onClick={() => onPracticeGroup(opening.id, courseChapters)}
                              >
                                <PlayIcon size={14} /> Practice course{t.due > 0 ? ` (${t.due})` : ''}
                              </button>
                              <button
                                className="small ghost"
                                disabled={t.variations === 0}
                                title={`Every chapter of ${course.name} in one PGN file, with its comments, arrows, highlights and marks`}
                                onClick={() => exportCourse(opening, course)}
                              >
                                <DownloadIcon size={14} /> Export course
                              </button>
                              <SaveProgressButton
                                openingId={opening.id}
                                chapters={courseChapters}
                                label={course.name}
                              />
                              <button
                                className="small ghost danger"
                                title="Delete the course — its chapters move back up to the opening"
                                onClick={() => {
                                  if (window.confirm(`Delete the course "${course.name}"? Its ${courseChapters.length} chapters stay in ${opening.name}.`)) {
                                    dispatch({ type: 'deleteCourse', openingId: opening.id, courseId: course.id });
                                  }
                                }}
                              >
                                Delete
                              </button>
                            </div>
                            <div className="opening-stats">
                              <span><strong>{t.practiced}/{t.variations}</strong> practiced</span>
                              <div className="progress-track opening-progress">
                                <div className={`progress-fill${green ? ' done' : ''}`} style={{ width: `${pct}%` }} />
                              </div>
                              <span>{courseChapters.length} chapter{courseChapters.length === 1 ? '' : 's'}</span>
                              {t.due > 0 && <span className="due-pill"><ClockIcon size={14} /> {t.due} due</span>}
                            </div>
                          </div>
                        </div>
                        )}
                        {!course.collapsed && (
                          <div className="course-body">{renderGrid(courseChapters, course.id)}</div>
                        )}
                      </div>
                    );
                  })}

                  {/* Chapters that belong to no course. Each course carries its
                      own "+ Add Chapter" inside the part that collapses, so when
                      every chapter lives in a course this grid holds nothing but
                      a stray add tile — one that reads as belonging to the course
                      above it and stays put when that course is collapsed. It
                      still shows when there are no courses at all, otherwise a
                      fresh opening would have no way to take its first chapter. */}
                  {(chaptersIn(null).length > 0 || courses.length === 0)
                    && renderGrid(chaptersIn(null), null)}

                  {/* Same reasoning as the add-chapter tile above: this belongs
                      to the opening, but it renders last, so it lands flush
                      under whatever the final course happens to be and reads as
                      part of it. What matters is only that final course — with
                      two courses, folding the bottom one shut still left this
                      trailing it, because a different course further up was
                      open. So the test is the last course specifically, not any
                      course. Adding one stays possible either way: "+ Course"
                      sits in the opening's own header row. */}
                  {(courses.length === 0
                    || !courses[courses.length - 1].collapsed
                    || chaptersIn(null).length > 0) && (
                  <button
                    className="add-course"
                    title="Group chapters by course or author — two Jobava London courses can live side by side"
                    onClick={() => setModal({ kind: 'addCourse', openingId: opening.id })}
                  >
                    + Add course / author
                  </button>
                  )}
                </>
              );
            })()}
          </section>
        );
      })}

      {modal?.kind === 'shareRepertoire' && (
        <ShareRepertoire
          sources={shareFrom(modal.target)}
          students={students}
          allOpenings={state.openings}
          lockedTo={modal.target}
          onClose={() => setModal(null)}
          onCopy={(gives) => {
            for (const give of gives) dispatch({ type: 'giveLines', ...give });
            setModal(null);
          }}
        />
      )}

      {modal?.kind === 'addOpening' && (
        <Modal
          title="New opening"
          hint='e.g. "Jobava London", "Caro-Kann", "Slav Defense". You can set your color afterwards by clicking the badge.'
          placeholder="Opening name"
          onClose={() => setModal(null)}
          onSubmit={(name) => {
            dispatch({ type: 'addOpening', name, ownerId: scope === 'me' ? null : scope });
            setModal(null);
          }}
        />
      )}
      {modal?.kind === 'renameOpening' && (
        <Modal
          title="Rename opening"
          defaultValue={modal.name}
          placeholder="Opening name"
          onClose={() => setModal(null)}
          onSubmit={(name) => {
            dispatch({ type: 'renameOpening', openingId: modal.openingId, name });
            setModal(null);
          }}
        />
      )}
      {modal?.kind === 'tagOpening' && (() => {
        const opening = state.openings.find((o) => o.id === modal.openingId);
        if (!opening) return null;
        return (
          <TagEditor
            title={opening.name}
            tags={opening.tags}
            suggestions={allTags(state, { ownerId: opening.ownerId ?? null })}
            whose={opening.ownerId ? state.players.find((p) => p.id === opening.ownerId)?.name ?? 'this student' : null}
            onClose={() => setModal(null)}
            onChange={(tags) => dispatch({ type: 'setOpeningTags', openingId: opening.id, tags })}
          />
        );
      })()}
      {modal?.kind === 'groupByAuthor' && (() => {
        const opening = state.openings.find((o) => o.id === modal.openingId);
        if (!opening) return null;
        return (
          <GroupByAuthorModal
            opening={opening}
            authors={detectAuthors(opening)}
            onClose={() => setModal(null)}
            onApply={(chosen, shorten) => {
              applyGrouping(opening.id, chosen, shorten);
              setModal(null);
            }}
          />
        );
      })()}
      {modal?.kind === 'addCourse' && (
        <Modal
          title="New course"
          hint='Whose repertoire is this? e.g. "Bortnyk & Naroditsky", "Midas Ratsma", "My own notes". Chapters you add inside it stay grouped under that name.'
          placeholder="Course or author"
          onClose={() => setModal(null)}
          onSubmit={(name) => {
            dispatch({ type: 'addCourse', openingId: modal.openingId, name });
            setModal(null);
          }}
        />
      )}
      {modal?.kind === 'courseArtwork' && (() => {
        const opening = state.openings.find((o) => o.id === modal.openingId);
        const course = (opening?.courses ?? []).find((c) => c.id === modal.courseId);
        if (!course?.artwork) return null;
        return (
          <div className="modal-overlay" onClick={() => setModal(null)}>
            <div
              className="modal"
              style={{ maxWidth: 700 }}
              onClick={(e) => e.stopPropagation()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { dropCourseArtwork(e, modal.openingId, modal.courseId); setModal(null); }}
            >
              <h3>{course.name}</h3>
              <img className="artwork-medium" src={course.artwork.medium} alt={`${course.name} artwork`} />
              <p className="hint">
                Drop an image here, or use Replace — square JPG/PNG/GIF, at least 650×650, up to 3 MB.
              </p>
              <div className="modal-actions">
                <button
                  className="danger"
                  onClick={() => {
                    dispatch({
                      type: 'setCourseArtwork', openingId: modal.openingId, courseId: modal.courseId, artwork: null,
                    });
                    setModal(null);
                  }}
                >
                  Remove
                </button>
                <button onClick={() => { setModal(null); pickCourseArtwork(modal.openingId, modal.courseId); }}>
                  Replace…
                </button>
                <button className="primary" onClick={() => setModal(null)}>Close</button>
              </div>
            </div>
          </div>
        );
      })()}
      {modal?.kind === 'addChapter' && (
        <AddChapterModal
          opening={state.openings.find((o) => o.id === modal.openingId)}
          onClose={() => setModal(null)}
          onSubmit={(name, section, subsection, thenImport) => {
            const chapterId = uid();
            dispatch({
              type: 'addChapter',
              id: chapterId,
              openingId: modal.openingId,
              courseId: modal.courseId ?? null,
              name,
              section,
              subsection,
            });
            // Naming an empty chapter is rarely the end of the errand — offer
            // the PGN straight away.
            setModal(thenImport
              ? { kind: 'importPgn', openingId: modal.openingId, chapterId, name }
              : null);
          }}
        />
      )}
      {modal?.kind === 'addCurated' && (() => {
        const o = state.openings.find((x) => x.id === modal.openingId);
        if (!o) return null;
        return (
          <CuratedChapterModal
            opening={o}
            studentName={scopedStudent?.name}
            onClose={() => setModal(null)}
            onSubmit={(name) => {
              const chapterId = uid();
              dispatch({ type: 'addChapter', id: chapterId, openingId: o.id, courseId: null, name, curated: true });
              setModal({ kind: 'curate', openingId: o.id, chapterId });
            }}
          />
        );
      })()}
      {modal?.kind === 'guidePlan' && (
        <GuidePlanModal
          plan={guideFor}
          studentName={scopedStudent?.name ?? 'Student'}
          canSend={!!me}
          onBackup={() => { const b = fullBackup(state); downloadText(b.name, b.text); }}
          onClose={() => setModal(null)}
          onApply={(openingIds) => dispatch({ type: 'reorganiseGuides', openingIds })}
          onSend={(openingIds) => { setModal(null); setSending(state.openings.filter((o) => openingIds.includes(o.id))); }}
        />
      )}
      {modal?.kind === 'curate' && (() => {
        const o = state.openings.find((x) => x.id === modal.openingId);
        const c = o?.chapters.find((x) => x.id === modal.chapterId);
        if (!c) return null;
        return <CurateLines opening={o} chapter={c} studentName={scopedStudent?.name} onClose={() => setModal(null)} />;
      })()}
      {modal?.kind === 'importPgn' && (
        <PgnImport
          chapterName={modal.name}
          onClose={() => setModal(null)}
          onAdd={(variations) => dispatch({
            type: 'addVariations',
            openingId: modal.openingId,
            chapterId: modal.chapterId,
            variations,
          })}
        />
      )}
      {modal?.kind === 'importCoursePgn' && (
        <PgnImport
          courseName={modal.courseName}
          onClose={() => setModal(null)}
          onAdd={(groups) => {
            for (const g of groups) {
              const chapterId = uid();
              dispatch({
                type: 'addChapter', id: chapterId, openingId: modal.openingId, courseId: modal.courseId, name: g.name,
              });
              dispatch({
                type: 'addVariations', openingId: modal.openingId, chapterId, variations: g.variations,
              });
            }
          }}
        />
      )}
      {modal?.kind === 'artwork' && (() => {
        const opening = state.openings.find((o) => o.id === modal.openingId);
        if (!opening?.artwork) return null;
        return (
          <div className="modal-overlay" onClick={() => setModal(null)}>
            <div
              className="modal"
              style={{ maxWidth: 700 }}
              onClick={(e) => e.stopPropagation()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { dropArtwork(e, opening.id); setModal(null); }}
            >
              <h3>{opening.name}</h3>
              <img className="artwork-medium" src={opening.artwork.medium} alt={`${opening.name} artwork`} />
              <p className="hint">
                Drop an image here, or use Replace — square JPG/PNG/GIF, at least 650×650, up to 3 MB.
              </p>
              <div className="modal-actions">
                <button
                  className="danger"
                  onClick={() => {
                    dispatch({ type: 'setOpeningArtwork', openingId: opening.id, artwork: null });
                    setModal(null);
                  }}
                >
                  Remove
                </button>
                <button onClick={() => { setModal(null); pickArtwork(opening.id); }}>Replace…</button>
                <button className="primary" onClick={() => setModal(null)}>Close</button>
              </div>
            </div>
          </div>
        );
      })()}

      {sending && me && (
        <SendToStudent
          openings={sending}
          from={me}
          preselectAll
          onClose={() => setSending(null)}
        />
      )}
    </div>
  );
}

// Handing lines to students: yours, to students who play your repertoire, or
// another student's, to start a new one off with what worked for them.
//
// It copies rather than links, because the two have to be able to diverge: a
// student's notes, their progress and any edits made for them are theirs, and
// nothing done on either side reaches the other afterwards.
//
// The unit is the individual line. An opening or a chapter is just a convenient
// way to tick a lot of them at once, which is why the checkboxes above them are
// derived from what's selected underneath rather than being selections of their
// own.
//
// What a copy takes and leaves is lib/give.js. Lines a student has already,
// in whatever version, are left as they are.
function ShareRepertoire({ sources, students, allOpenings, lockedTo, onClose, onCopy }) {
  const [fromId, setFromId] = useState(() => sources[0]?.id ?? null);
  const source = sources.find((x) => x.id === fromId) ?? sources[0] ?? { id: null, name: null, openings: [] };
  const everyLine = React.useMemo(() => source.openings.flatMap(
    (o) => o.chapters.flatMap((c) => c.variations.map((v) => v.id)),
  ), [source.openings]);
  // Everything, to begin with; each repertoire keeps its own ticks.
  const [ticks, setTicks] = useState({});
  const selected = React.useMemo(() => ticks[source.id ?? ''] ?? new Set(everyLine), [ticks, source.id, everyLine]);
  const setSelected = (next) => setTicks((t) => ({ ...t, [source.id ?? '']: typeof next === 'function' ? next(selected) : next }));
  const [ticked, setPlayerIds] = useState(() => (lockedTo ? [lockedTo] : []));
  // Never whoever they come from.
  const others = students.filter((s) => s.id !== source.id);
  const playerIds = ticked.filter((id) => id !== source.id);
  const [open, setOpen] = useState({}); // which openings/chapters are expanded
  const [asking, setAsking] = useState(null); // where the other student's name comes up
  useBackGuard(true, asking ? () => setAsking(null) : onClose);

  const setMany = (ids, on) => setSelected((prev) => {
    const next = new Set(prev);
    for (const id of ids) { if (on) next.add(id); else next.delete(id); }
    return next;
  });

  // none / some / all — drives the tri-state boxes on openings and chapters.
  const stateOf = (ids) => {
    const hits = ids.filter((id) => selected.has(id)).length;
    if (hits === 0) return 'none';
    return hits === ids.length ? 'all' : 'some';
  };

  const Tri = ({ ids }) => {
    const st = stateOf(ids);
    return (
      <input
        type="checkbox"
        checked={st === 'all'}
        ref={(el) => { if (el) el.indeterminate = st === 'some'; }}
        onChange={() => setMany(ids, st !== 'all')}
        onClick={(e) => e.stopPropagation()}
      />
    );
  };

  const toggleOpen = (key) => setOpen((o) => ({ ...o, [key]: !o[key] }));

  // What each student would receive: the copy itself, worked out before it's
  // made, so the button isn't a leap of faith.
  const variationIds = React.useMemo(() => everyLine.filter((id) => selected.has(id)), [everyLine, selected]);
  const gives = React.useMemo(() => playerIds.map((to) => {
    const student = students.find((s) => s.id === to);
    return { to, variationIds, names: source.name ? { was: source.name, now: student?.name ?? '' } : null };
  }), [playerIds.join(), variationIds, source.name, students]);
  const summary = React.useMemo(() => gives.map((give) => {
    const { openings, lines } = giveInto(allOpenings, give, uid);
    const count = (was) => lines.filter((l) => l.was === was).length;
    return {
      id: give.to, name: give.names?.now ?? students.find((s) => s.id === give.to)?.name ?? 'Student',
      openings, lines, fresh: count('new'), same: count('same'), differs: count('differs'),
    };
  }), [gives, allOpenings, students]);

  const ready = variationIds.length > 0 && playerIds.length > 0;

  const copy = () => {
    // Another student's name in what they'd be given: shown before it's theirs.
    const found = summary.map((x) => (source.name ? nameMentions(
      subsetOf(x.openings.filter((o) => o.ownerId === x.id), new Set(x.lines.map((l) => l.to))), source.name, x.name,
    ) : [])).sort((a, b) => b.length - a.length)[0];
    if (found?.length) setAsking(found); else onCopy(gives);
  };

  if (asking) {
    return (
      <div className="modal-overlay" onClick={() => setAsking(null)}>
        <NameQuestion
          mentions={asking}
          was={source.name}
          now={summary.map((x) => x.name)}
          onBack={() => setAsking(null)}
          onKeep={() => onCopy(gives)}
          onSwap={() => onCopy(gives.map((give) => ({ ...give, swap: true })))}
        />
      </div>
    );
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal send-modal share-modal" onClick={(e) => e.stopPropagation()}>
        <div className="send-body">
          <h3>{lockedTo ? `Copy into ${students.find((s) => s.id === lockedTo)?.name ?? 'their'}’s repertoire` : 'Give lines to students'}</h3>
          <p className="hint">
            Tick a whole opening, a chapter, or single lines. The moves, comments and badges are
            copied across; progress isn't — recall belongs to whoever does the practicing. After this
            the two repertoires are completely separate: editing one never touches the other.
          </p>
          {sources.length > 1 && (
            <label className="curate-from send-from share-from">
              From
              <select value={source.id ?? ''} onChange={(e) => setFromId(e.target.value || null)}>
                {sources.map((x) => (
                  <option key={x.id ?? ''} value={x.id ?? ''}>{x.id === null ? 'My repertoire' : `${x.name}’s`}</option>
                ))}
              </select>
            </label>
          )}

          <div className="share-cols">
            <div className="share-col">
              <div className="share-col-head">
                <strong>Lines</strong>
                <span className="muted-note">{variationIds.length} of {everyLine.length}</span>
                <button
                  className="small ghost"
                  onClick={() => setSelected(variationIds.length === everyLine.length ? new Set() : new Set(everyLine))}
                >
                  {variationIds.length === everyLine.length ? 'None' : 'All'}
                </button>
              </div>
              <div className="share-list share-tree">
                {source.openings.map((o) => {
                  const openingLines = o.chapters.flatMap((c) => c.variations.map((v) => v.id));
                  if (openingLines.length === 0) return null;
                  const oKey = `o:${o.id}`;
                  return (
                    <div key={o.id} className="tree-opening">
                      <div className="tree-row">
                        <button className="tree-caret" onClick={() => toggleOpen(oKey)}>
                          {open[oKey] ? '▾' : '▸'}
                        </button>
                        <Tri ids={openingLines} />
                        <span className="tree-name"><strong>{o.name}</strong></span>
                        <span className="muted-note">{openingLines.length}</span>
                      </div>
                      {open[oKey] && o.chapters.map((c) => {
                        const chapterLines = c.variations.map((v) => v.id);
                        if (chapterLines.length === 0) return null;
                        const cKey = `c:${c.id}`;
                        return (
                          <div key={c.id} className="tree-chapter">
                            <div className="tree-row">
                              <button className="tree-caret" onClick={() => toggleOpen(cKey)}>
                                {open[cKey] ? '▾' : '▸'}
                              </button>
                              <Tri ids={chapterLines} />
                              <span className="tree-name">{c.name}</span>
                              <span className="muted-note">{chapterLines.length}</span>
                            </div>
                            {open[cKey] && c.variations.map((v) => (
                              <label key={v.id} className="tree-row tree-line">
                                <input
                                  type="checkbox"
                                  checked={selected.has(v.id)}
                                  onChange={() => setMany([v.id], !selected.has(v.id))}
                                />
                                <span className="tree-name">{v.name}</span>
                                <span className="muted-note">{v.moves.length}</span>
                              </label>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="share-col">
              <div className="share-col-head">
                <strong>Students</strong>
                {!lockedTo && (
                  <button
                    className="small ghost"
                    onClick={() => setPlayerIds(
                      playerIds.length === others.length ? [] : others.map((s) => s.id),
                    )}
                  >
                    {playerIds.length === others.length ? 'None' : 'All'}
                  </button>
                )}
              </div>
              <div className="share-list">
                {others.map((s) => (
                  <label key={s.id} className={`share-item${lockedTo && lockedTo !== s.id ? ' dimmed' : ''}`}>
                    <input
                      type="checkbox"
                      checked={playerIds.includes(s.id)}
                      disabled={!!lockedTo && lockedTo !== s.id}
                      onChange={() => setPlayerIds(
                        playerIds.includes(s.id)
                          ? playerIds.filter((x) => x !== s.id)
                          : [...playerIds, s.id],
                      )}
                    />
                    <span><strong>{s.name}</strong></span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          {summary.length > 0 && (
            <div className="share-summary">
              {summary.map((s) => (
                <div key={s.id}>
                  <strong>{s.name}</strong>{' '}
                  <span className="muted-note">
                    {s.fresh === 0
                      ? 'already has every line you\u2019ve picked'
                      : `gets ${s.fresh} new line${s.fresh === 1 ? '' : 's'}`}
                    {s.fresh > 0 && s.same + s.differs > 0 && ` \u00b7 ${s.same + s.differs} already there`}
                    {s.differs > 0 && ` \u00b7 ${s.differs} with other notes or moves, left as ${s.differs === 1 ? 'it is' : 'they are'}`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="send-foot">
          <div className="modal-actions">
            <button onClick={onClose}>Cancel</button>
            <button
              className="primary"
              disabled={!ready}
              onClick={copy}
            >
              Copy across
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
