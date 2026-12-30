# Larry-Duet for Repertoire Lab — what the Mac accepts and delivers

Contract v1, 2026-12-14. For the session that works on the Mac's Larry-Duet
(`tools/duet`, `~/duet-work`). Repertoire Lab builds its side to this; the Mac
builds its side to the same text. Anything not said here works exactly as it
does for Chess Arcade today (phase 3: the request line, the check-in, the pause
switch, the packet and its door).

## 0. What this is

Repertoire Lab is for **over-the-board games added by hand** (a pasted PGN, a
scanned scoresheet, a game typed in), the coach's own and their students'. Every
such game gets **Larry-Duet's full analysis automatically**: Repertoire Lab asks
for it the moment the game is added, and once for every game already in its
library. The coach can ask again from a button on any game.

Repertoire Lab and Chess Arcade are **separate environments**:

- Repertoire Lab has studies of its own (section 1). It never reads or writes
  Chess Arcade's ("Chess Arcade Larry-Duet", "Chess Arcade Larry-Duet
  reviews"), and Chess Arcade never reads Repertoire Lab's.
- No game, review or mark is copied from one app to the other.
- It is a coach's feature: what the Mac delivers is shown to the coach alone,
  as suggestions, and a student sees only what the coach accepts (section 7).
- A Repertoire Lab game is not on Lichess or Chess.com: **the request carries
  the whole game** (section 3). The Mac never looks for it anywhere else.

## 1. The studies

Both private, in the coach's own Lichess account (the same account Chess
Arcade uses). The Mac creates them when it is set up for Repertoire Lab, as it
did Chess Arcade's.

| Study | Holds |
|---|---|
| **Repertoire Lab Larry-Duet** (the desk) | the requests `rq-<id>`, the Mac's check-in `hb-mac`, the pause switch `pz-mac` |
| **Repertoire Lab Larry-Duet reviews** (then ` (2)`, ` (3)` …) | one chapter a game, `dz-<id>`, holding its delivery |

Repertoire Lab finds them by these exact names in the account's study list
(`/api/study/by/<user>`), reads them with the coach's sign-in (`study:read`)
and writes the desk (`study:write`). Neither name starts with
"Chess Arcade · " nor "Chess Arcade Larry-Duet", so nothing of Chess Arcade's
ever reads them.

## 2. A game's id

`r_` and six base-36 characters, e.g. `r_k3x9q0`: the id Repertoire Lab's Game
Review already gives the game (`arcadeId` in `src/lib/gameReviewBridge.js`). It
matches Chess Arcade's `^\w{8}$`, so the Mac's existing checks on ids hold.
The same game always has the same id.

## 3. The request (Repertoire Lab → the Mac)

A chapter in the desk named `rq-<id>`, written with `import-pgn`. **Its PGN is
the game itself**, its moves as played, with one comment before them:

```
[Event "Spring Scholastic, round 3"]
[Site "OTB"]
[Date "2026.12.12"]
[Round "3"]
[White "Ana R."]
[Black "Theo M."]
[WhiteElo "1180"]
[BlackElo "1240"]
[Result "0-1"]
[ChapterName "rq-r_k3x9q0"]

{ rl-request v=1 id=r_k3x9q0 at=1765580000000 pk=deep me=w n=74 s=1a2b3c4d dt=1765497600000 pri=0 by=ab12cd h=9f8e7d6c end=1 } 1. e4 e5 2. Nf3 ... 0-1
```

| Field | Meaning |
|---|---|
| `id` | the game's id (section 2); the chapter's name is `rq-<id>` |
| `at` | when it was asked (ms). A newer request for the same id replaces the older: the coach asked again |
| `pk` | always `deep`: the full analysis |
| `me` | `w` or `b`: the side of the player whose game it is — the student's (or the coach's, for the coach's own games). The review is written for that player; CLAMP letters of yours (`k`, `q`) go on `me`'s moves, letters of theirs (`o`) on the other side's |
| `n` | the number of plies in the game's moves |
| `s` | FNV-1a (32-bit, over the string's UTF-16 code units, as 8 lower-case hex digits: Chess Arcade's `gnFnv`) of the moves in UCI, joined by single spaces — the same `s` the packet carries |
| `dt` | the game's date (ms, noon that day); 0 when unknown |
| `pri` | `1` when the coach has the game open and is waiting on it, or has pressed *Analyse next* for its player (below); else `0` |
| `by` | the asking device (6 characters), as Chess Arcade's |
| `h` | FNV-1a of `id|at|pk|me|s` |

*Added 2026-12-25, optional:* **what the student already knows**, in the
coach's words, so the review is written for that reader. It is a second marker
in the same comment, after the request line, which stays exactly as it is:

```
{ rl-request v=1 id=… h=9f8e7d6c end=1 rl-level v=1 h=5a6b7c8d t=First%20grader%2C%20has%20beaten%201000s%2C%20knows%20forks%20and%20pins end=1 }
```

`t` is the note, URL-encoded (`encodeURIComponent`), at most 200 characters
before encoding; `h` is FNV-1a of `t` as it stands. Repertoire Lab adds it only
when the Mac's check-in says it reads it (`lv`, section 5), only on a student's
game, and only when the coach wrote one; a damaged one is to be left aside, and
the game analysed as before. It never holds the student's name: where the coach
used it, it reads "the student". It is the coach's private note: it is there to
write from, and nothing of it is ever repeated in the review, a comment or a
note (section 6, *Written for its reader*). A note the coach changes later
sends no game again; the coach's Ask again does.

Headers: `Event`, `Site` (`OTB`), `Date`, `Round`, `White`, `Black`,
`WhiteElo`, `BlackElo`, `Result` — each only when Repertoire Lab has it.
The names are the coach's own students; they stay in the coach's private study.

The Mac:

1. Reads the request's moves from the chapter's PGN (the study's export), turns
   them into UCI, and works only when there are `n` of them, they are legal
   from the standard starting position, and their FNV-1a is `s`. Otherwise:
   failed, code `game` (section 5).
2. Puts the request in its own line, then **deletes the `rq-` chapter**, so the
   desk stays under Lichess's 64 chapters. From then on the check-in's `q`
   says where the game is.
3. Order: `pri=1` first; then the game's date `dt`, newest first; then `at`.
   A request with `pri=1` for a game already in the line moves it up.
4. Every request from Repertoire Lab is an asked-for full analysis. How the
   Mac shares its time between Chess Arcade and Repertoire Lab is the Mac's
   call; Repertoire Lab only needs the check-in to say where each game is.

Repertoire Lab keeps **at most 30 requests in the desk** at a time; the rest
wait in Repertoire Lab until the Mac has taken some (the one-time scan of the
library goes through that way). It never writes a request for a game whose
delivery it already has, unless the coach asks again.

*Added 2026-12-30* (nothing new in the request's form):

- **Analyse next.** On a player's page the coach can move all of that player's
  waiting games to the front of the line. Repertoire Lab asks for each with
  `pri=1`: at once for as many as the desk has room for, the rest as the Mac
  takes some. A game already in the Mac's line is asked for again that way and
  moves up (3 above); one that failed starts over.
- **Once more, by itself.** A game that came to nothing is asked for one more
  time: `failed` with any code but `game`, or a delivery that was refused or
  can't be read, an hour later; or a game asked for more than two hours ago
  that is nowhere — not in the desk, not in the line, not in the reviews
  studies — while the Mac is idle. Never a third time, unless the coach asks.
- The `at` of such a request is always later than the `ms` of the failure it
  follows, even where the two clocks differ.

## 4. The pause switch

`pz-mac` in Repertoire Lab's desk, written and read exactly as Chess Arcade's
(`duet-pause v=1 on=… at=… by=… h=… end=1`). It pauses Repertoire Lab's
requests only. Repertoire Lab may leave the switch out of its first version.

## 5. The check-in

`hb-mac` in Repertoire Lab's desk, in the same form as the check-in the Mac
writes for Chess Arcade (marker `dzh`, `cv` ≥ 1), with Repertoire Lab's games
only:

- `q`: the games in its line, `[id, state, ms, code, pk]` — `asked`, `queued`,
  `working`, `failed` (code from `engine`, `larry`, `claude`, `checks`,
  `lichess`, `game`), `done`. `ms` is when the game got to that state (not when
  the check-in was written): Repertoire Lab shows it with a failure, and reads
  one older than the coach's last ask as the answer to an earlier one.
- *Added 2026-12-25, optional:* after a failure with the code `checks`, which
  check it was: `[id, "failed", ms, "checks", pk, check, move]`. `check` is the
  name of the first of the door's checks that failed, in Chess Arcade's words
  for them: `size`, `form`, `acct`, `game`, `live`, `moves`, `ply`, `line`,
  `marks`, `codes`, `squares`, `count`, `text`, `html`, `links`. `move`, when
  the check was about one, is the move as written (`23...Qxe4`; letters,
  digits, spaces and `.+#=-`, at most 24), else left out. The game's card says
  it in words. A row without them reads as before.
  The Mac makes more checks than the door; these five name them: `eval` (an
  engine number in the text, an evaluation or a mate's length, is not the
  engine's), `board` (something said about the board is not so), `clock` (the
  text talks about time on the clock), `outside` (it names something outside
  the game: an account, a site, another game), `edits` (Larry's text was
  changed more than Claude may). A check with no name here sends none.
- *Added 2026-12-25, optional:* `lv`: `1` when the Mac reads what the student
  already knows (section 3, `rl-level v=1`) and writes for that reader. Without
  it Repertoire Lab sends no such note, and its requests are as they were.
- `d`: the deliveries made, `[id, x, studyId, chapterId]`, so Repertoire Lab
  reads only the chapters that changed.
- *Added 2026-12-30, optional:* `parts`, as for Chess Arcade: how much each
  reviews study holds, `[studyId, chapters, x]`: how many chapters with a
  delivery, and the newest one's `x`.
  `d` lists only the newest deliveries, so those made while Repertoire Lab was
  closed can have dropped off it; with `parts` Repertoire Lab sees that a study
  holds more than it knows, and reads that study whole, once. Without `parts`
  it reads every reviews study whole once on each device, and again every six
  hours while a game it asked for is unaccounted for.
- `st`, `g`, `since`, `pr`, `pu`, `pz` as for Chess Arcade. `nw` is not used:
  there are no nightly passes for Repertoire Lab (section 6).
- Every 30 minutes while idle, and at every change of state.

## 6. The delivery (the Mac → Repertoire Lab)

A chapter `dz-<id>` in Repertoire Lab's reviews study, holding the packet in
**exactly Chess Arcade's form**: marker `dzp v=1`, the JSON gzipped and
base64url, in parts (`p=k/K`, `n`, `h`, `x`, at most 19,800 characters in all).

The packet's JSON, as for Chess Arcade, with these values:

| Field | Value |
|---|---|
| `v` | 1 |
| `id` | the game's id |
| `x` | when it was delivered (ms); a newer packet for the game has a larger `x` |
| `ac` | the coach's Lichess username, lower case |
| `me` | the request's `me` |
| `n`, `mv`, `s` | the game's plies, its moves in UCI, their FNV-1a — the request's |
| `pk` | `deep` |
| `en` | the engine, e.g. `Stockfish 18` |
| `at` | when it was made (ms) |
| `rq` | the request's `at` |
| `rv` | Larry-Duet's written review (200–10,000 characters, with its `**White:**` line, as for Chess Arcade). It reads as the coach's own once accepted: section 7, *No name on it* |
| `mk` | the marks (below) |

**Everything in one delivery.** A Repertoire Lab game gets no nightly letters
or tactics passes, so its one `deep` packet carries every kind of mark
Larry-Duet makes:

| `mk` | What | Limits (as Chess Arcade's door) |
|---|---|---|
| `c` | comments `[ply or side-line ref, text]` | ≤ 20, each ≤ 600 characters, one line |
| `m` | arrows and squares `[ply, "Ge2e4 …", "Ge4 …"]` | ≤ 3 arrows and ≤ 4 squares a move, ≤ 40 in all; colours `R O Y G B P W` |
| `b` | badges `[ply, code]` | ≤ 20; codes `r` !!, `t` !, `i` ?!, `m` ?, `w` miss, `x` ?? (not `s`, `e`, `g`, `k`) |
| `k`, `q` | CLAMP letters of yours and their squares `[ply, letter, note?]`, `[ply, letter, squares]` | on `me`'s moves; letters `C L A M P` |
| `o` | CLAMP letters of theirs `[ply, letter, note?, …]` | on the other side's moves; `k` + `o` ≤ 60 |
| `t` | tactics, as Chess Arcade's tactics rows | ≤ 8, each one's moves legal from its position |
| `l` | side lines `[ply, uci, …]` | ≤ 10, legal, none starting with the game's own move |
| `h` | highlights `[ref, colour]` | colours `y g b p w r` |

Every other rule of Chess Arcade's door holds as it is: the text's characters,
no links or code, every move written in the review or a comment legal from the
game, a slot used once, the marks in Chess Arcade's own order and form, `mk`'s
JSON at most 9,000 characters.

Repertoire Lab refuses a whole packet that fails any check, as Chess Arcade
does, and says why on the game. A refused packet is never partly added.

*Added 2026-12-25:* **Written for its reader.** With an `rl-level` note, the
review (`rv`) and the comments (`mk.c`) are written for that student, to read
on their own:

- An idea gets its context the first time it comes up: what the move did on the
  board, then the idea's name. "Moving your c-pawn opened a path to b7. White's
  queen could go to f3 and attack your bishop and your b7-pawn together. That's
  a double attack: one move, two threats."
- Short sentences and everyday words, for the reader the note describes. What
  the note says they know is used, not explained from nothing.
- The same chess as without the note: the same moments, moves, lines and
  engine numbers, passing the same checks, with the `**White:**` line and the
  same limits.
- The note itself is never quoted or hinted at (no "for a first grader").

Without a note, reviews are written as before. In both, the title is
"Game Analysis — …" and nothing says who or what wrote it (section 7, *No name
on it*).

## 7. What Repertoire Lab does with a delivery

For the Mac's information (no change on the Mac's side). Revised 2026-12-25:
**everything delivered is a suggestion to the coach.** What the coach accepts
becomes part of the coach's own review of the game, which a linked student
sees; a student has no access to the rest of any kind, in their app or in
their data.

- A delivery that passes the door is kept **on the coach's devices only**
  (each device's own storage; another of the coach's devices fetches it from
  the reviews study itself). None of it is written into a game's review, which
  reaches a linked student, nor into anything else that syncs to one, until
  the coach accepts it.
- The coach sees it beside the game: in Game Review (under each move of the
  move list, on the board, and in the comment card), on the analysis board (a
  Larry-Duet card, the board and the move list), and in each player's CLAMP
  and Tactics pages. A game's card says how much of it there is.
- **Accepting** is one suggestion at a time — a move's comment, its badge, its
  arrows and squares together, a CLAMP letter with its squares, a tactic, or a
  side line with its comments — or *Accept all* for the whole game. The
  written review has an Accept of its own and is never part of *Accept all*.
- **Dismissing** is one suggestion at a time: it goes from the coach's screens
  on all their devices, *Accept all* passes it over, and it is written nowhere
  but the coach's own account settings. The coach can bring back what they
  dismissed on a game.
- *Added 2026-12-30:* **It stays with the coach's account.** What Repertoire
  Lab notes for the coach alone (which games were sent and how they stand,
  what was dismissed, each student's level note) never goes into the account
  of somebody else who signs in on the coach's device. A student's account it
  went into before this rule loses it at that student's next sync.
- **No name on it.** A student reads an accepted review as their coach's, so
  nothing of a delivery says who made it: Repertoire Lab takes out the names
  Larry, Larry-Duet, Claude, ChatGPT and AI before the coach is even shown
  its written review, comments and notes. A title or a heading loses only the
  name ("Larry's Game Analysis — Italian Game" is "Game Analysis — Italian
  Game"); a sentence that says one is left out whole. So the text had best
  never use them, nor speak of itself: a title of "Game Analysis — …", and
  sentences about the game. (A player with such a name is a player.) Reviews
  accepted before this rule are corrected the same way, a linked student's
  copy included.
- *Added 2026-12-25:* **Rewritten for the student.** The coach can have a
  written review put in words for its reader in Repertoire Lab itself, by the
  coach's own Claude key: for the games delivered before the note existed, or
  whenever they want it plainer. It happens on the coach's device, only from
  the coach's button, and is the coach's to read, change and accept, like the
  original. The Mac has no part in it.
- What is accepted is written into the game's review as the coach's own work,
  add-only: a badge, letter, tactic or arrow of the coach's in the same place
  stays as it is (and nothing is suggested there), and a comment goes after
  the coach's words. A game's review holds 10,000 characters; what doesn't fit
  stays a suggestion, and the coach is told.
- *Added 2026-12-30:* a player's page tells the coach how many of the player's
  games are analysed, being analysed, waiting or stopped, with *Analyse next*;
  a game's card says why its CLAMP letters are empty. The coach's alone, too.
- What was taken in, accepted, dismissed, refused, or hidden is kept in the coach's own
  account settings, which no student reads, and which stay with the coach's
  account when somebody else signs in on the same device: a suggestion
  accepted and later reworded or deleted isn't made again. Hide takes the suggestions off all the
  coach's devices until the coach asks again; what was accepted stays. A new
  delivery starts the suggestions over, less what the review already has: what
  was dismissed of the one before counts no more.
- A student's app has no Larry-Duet screen, line, suggestion or setting, and never
  talks to Lichess about it.

## 8. Versions

The request's marker is `rl-request v=1`. A later change to it is `v=2`, and
the Mac answers only the versions it knows, leaving any other in the desk for
a newer build. The note beside it is `rl-level v=1`, sent only to a Mac whose
check-in has `lv` ≥ 1; a version the Mac doesn't know is left aside, and the
request answered as before. The packet's versions are Chess Arcade's (`dzp v=1`
for a full analysis).
