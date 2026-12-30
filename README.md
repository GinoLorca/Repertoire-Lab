# Repertoire Lab

A local, Chessable-style chess opening repertoire manager.

- **Library** — openings (Jobava London, Caro-Kann, Slav, …) → chapters → variations, with learned/due progress on each chapter card. Each opening is collapsible (▾/▸) with a one-line summary when closed. Chapters can be grouped into named **sections** within an opening (e.g. "Advance Variation", "Exchange Variation") — set the section when adding a chapter, or via the 🗂 button in a chapter's header. Each opening renders as a Chessable-style course card: large square **artwork** on the left (JPG/PNG/GIF, 1:1, min 650×650, max 3 MB — stored as 650×650 medium + 90×90 thumbnail; click to view/replace/remove, or use the dashed tile to add), with the title, progress bar, and due count beside it. Click the WHITE/BLACK badge to set which side you play in that opening (controls board orientation in practice).
- **Import** — three ways in:
  - **Screenshots**: drop images of move lists (e.g. from Chessable). Local OCR (Tesseract) reads them; every token is checked for chess legality and auto-corrected (`Qhd+`→`Qh4+`, `0-0`→`O-O`, …). Optionally switch to Claude vision for best accuracy (paste an Anthropic API key — stored only in your browser).
  - **Paste moves**: any movetext, including nested variations in parentheses (each branch becomes its own line) and full PGN.
  - **PGN file / course**: import a purchased course exported as PGN; one chapter per Event tag if you want.
  - Converted lines can also be downloaded directly as a `.pgn` without adding them to the library.
- **Annotations** — every move can carry a comment. PGN `{comments}` are kept on import (course explanations survive), commented moves get a dotted underline with a hover tooltip, comments can be read/edited in the board viewer, they pop up during practice as you pass through the moves, and they're included in PGN exports.
- **Learn** (per variation or per chapter) — Chessable-style guided learning: each of your moves is shown on the board (green highlight + arrow) and you copy it; when the line ends, you replay the whole sequence from the start, from memory. Any mistake during the interaction queues **3 drill runs** of that line immediately after — for every line you get wrong.
- **Practice** — pure recall, no previews: the opponent's moves auto-play, you play your side. Hints after repeated misses. Spaced repetition (1/3/7/14/30/60/120-day intervals; mistakes push a line back). **Transposition-tolerant**: if you play a move that isn't "the" expected move but reaches a position from another line in your repertoire (an alternative correct move or a genuine transposition), it's accepted and practice continues in that line. The Practice tab's mixed sessions quiz due lines and teach brand-new ones. Perfect runs get a confetti celebration. 🎉 During any session, the 📖 book button (top-right of the status card) opens a cheat sheet: the full move order with a mini board you can step through with the arrow keys (Esc closes). Moves play a chess.com-style wooden knock (deeper for captures, double for castling) — the 🔊/🔇 button next to the book icon mutes them, and the choice is remembered.
- **Games** — a history section with a group per person (yourself, each student). Scoresheet imports get saved here, and every game is automatically matched against your uploaded openings: which opening/variation it follows, how deep, and exactly where it left book.
- **Analysis** — repertoire-aware: when a game follows one of your uploaded openings, a 📖 panel names the line, shows how far it was followed, and flags the deviation (click it to jump to that position). At any position that appears in your repertoire, your own book move is shown first — green, with the line it comes from — and Stockfish 16 (3 lines, local) analyzes below it, taking over entirely once you're out of book. Plus the Lichess opening explorer (masters or player database) for most-common-move stats.
- **Export** — per chapter, per course, per opening, or the whole repertoire as standard PGN (works for Lichess study import). Comments, arrows, highlighted squares and move marks all go in: `!!`, `!`, `!?`, `?!`, `?` and `??` as those signs, and the marks PGN has no sign for (Best, Excellent, Good, Book, Miss) as words at the start of the move's comment ("Best move."), which turn back into marks when the file is imported here. A message says how many lines, comments, arrows, highlights and marks the file holds.

There's also a **✍️ Scoresheet photo** import tab for pictures of handwritten over-the-board notation. Pick a reading engine in the Import tab:

| Engine | Cost | Handwriting |
|---|---|---|
| **Claude vision** (`claude-opus-5`) | ~3–4¢ per photo | Best — reasons about legality while reading |
| **Google Gemini** (free tier) | Free | Good |
| **Local OCR** (Tesseract) | Free, offline | Printed text only — not handwriting |

**Every scoresheet goes through a verify screen before it's committed.** The photo sits next to a board and a scoresheet-style table (# / White / Black) that mirrors the sheet you're reading from, so you can check it row by row. Illegal moves are red, unreadable ones amber, and anything after the first problem is greyed out until it's fixed. Click a cell to see the position; ✎ to edit, with type-to-search over the legal moves in that position, look-alike suggestions, and — when the position is in your repertoire — the book move offered first. Then **Commit & Analyze**, and/or save it to a Games group.

Keys are stored only in your browser and sent straight to the provider; there's a **Test key** button to confirm one works. Photos are auto-downscaled to 2400px, can be contrast-enhanced (helps faint pencil a lot), rotated if the photo is sideways, and several photos can be sent as pages of one game. Anything the model can't read comes back as `??`, and the whole transcription is editable before re-parsing.

> **iPhone note:** photographing a scoresheet directly into the page works — iOS converts to JPEG automatically. HEIC files copied to a Mac can't be opened by Chrome/Firefox; export them as JPEG first (or set Settings → Camera → Formats → "Most Compatible").

Everything is stored locally in your browser (IndexedDB), and a service worker caches the app after your first visit, so **Practice, Learn, and your whole library work offline** (analysis engine included, once you've used it online once) — only the Lichess explorer and Claude vision need internet.

- **Account & sync** (optional) — sign in with an email and password in Settings → Account and the same repertoire, progress, games and settings follow you onto every device. It syncs on its own; there's nothing to press. With no account the app is exactly what it was before: local-only, no server.
- **Who can open an account** — a coach opens a student's account by its account name and sees their games and openings, never their settings. An account with students of its own is closed: nobody can open it, and Settings → Account says so, with a button for its owner to change that.
- **Send to a student** — a coach signed in can hand lines straight to a student's app instead of emailing a file. Pick a student in **Coaches Corner**, press **Send**, and tick whatever you mean — a whole opening, one chapter, or the three lines they got wrong on Saturday. **From** picks whose lines they are: yours, what you've built on the student's own card, or another student's, so what worked for one is where the next one starts. The notes go along and the progress doesn't, a copy lands on the student's card here (untick it to leave the card alone), and if the other student's name is in the notes you're asked about it first. It arrives under the bell in their app; accepting it merges the lines in **without resetting anything they've already learned**. (Openings also carry their own **Send to student** button in the Library, and **Copy from…** on a student's page there sets up a student who has no account yet.)
- **Files, if you'd rather** — ⬇ Backup, ⬆ Restore, per-student study packs and "Reset this device" live in **Settings → Backup & files**. With sync running they're the fallback rather than the front door.

## Run it

```bash
npm install
npm run dev
```

Then open http://localhost:5199.

## Deploy it

Netlify builds this repo on every push to `main` — `netlify.toml` at the root
carries the build command, the publish directory and the no-cache headers the
service worker depends on. Nothing to upload by hand.

```bash
npm run build   # vite build, then scripts/precache.mjs pins the offline shell
```

`npm run build` is the only build worth running: plain `vite build` skips
`scripts/precache.mjs`, which is what substitutes the cache version and the
file list into `sw.js`. Without it the shipped service worker throws on its
first line and the old one keeps serving the old app — a broken deploy that
looks fine in `dist/`.

It also runs `npm run lint` first, and a lint error stops the build. The rules
are deliberately narrow — undefined names and misused hooks, nothing about
style — because those are the mistakes a bundler happily ships and the browser
then turns into a blank page: a `useEffect` used without importing it took out
Coaches Corner on every device at once, and the build was perfectly happy.

### Firebase rules are a separate deploy

Netlify ships the app. It does not ship `firebase/firestore.rules`, and
nothing else does either — so a rule added in a commit is not enforcing
anything until it's published. The app can't tell you that: a collection with
no matching rule denies every read and write, and all the client gets back is
`Missing or insufficient permissions`. Coach/student links shipped that way
and looked, from the app, exactly like a bug in the app.

So the rules answer to a name, and the app asks for it
(`src/lib/cloud/rules.js`): on a coach's account, Settings → Account says when
the ones that are live aren't the ones it was written for. A change to the
rules that the app relies on adds a name in both places.

```bash
npm run deploy:rules
```

That publishes `firebase/firestore.rules` and `firebase/storage.rules` to the
`repertoire-lab` project. The first run needs `npx firebase-tools login` (a
browser sign-in as the project's owner); after that it's one command. Pasting
each file into Firebase console → Firestore Database → Rules (or Storage →
Rules) → Publish does the same job.

### Cloud Storage (chapter videos)

The project is on the Blaze plan with a default bucket,
`repertoire-lab.firebasestorage.app` (the app assumes `<project id>
.firebasestorage.app` unless `VITE_FIREBASE_STORAGE_BUCKET` says otherwise).
Chapter videos upload there from the device they're added on and stream or
save for offline everywhere else — see `src/lib/cloud/videos.js`.

Saving a video for offline downloads it in the browser, which the bucket only
allows once its CORS setting is in place — once, from Cloud Shell in the
Google Cloud console:

```bash
gcloud storage buckets update gs://repertoire-lab.firebasestorage.app --cors-file=cors.json
```

with `firebase/cors.json` saved there as `cors.json` first. Streaming works
without it; only "Save for offline" needs it.

`npm run zip` still produces `repertoire-lab-site.zip` for a hand-drop onto
Netlify, as a fallback if a build ever needs to bypass Git.
