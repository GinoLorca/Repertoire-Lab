// Written by scripts/sync-arcade.mjs — run `npm run sync:arcade` to update.
// Chess Arcade's Game Review, as Repertoire Lab's Game Review tab loads it.
export const ARCADE_REVIEW_URL = '/arcade/review.8f313e95b3.html';
export const ARCADE_FROM = "85c47f6 A structure's page on an iPad on its side: from a 1172px window (where the Info tab comes in on the left) to 1439px the column takes the window less 52px each side (96 with the Info button at the top) and the page lays out in two columns by its own width, as on the Mac - a left column of 300 to 360px fitted to the width (name, board, breaks, key squares), Plans and the other sections beside it, How you play it below in the same columns; the plans above the picked plan's card until the right column has 760px (1180/1210 above, 1366/1376 beside); the Mac (1440 and up), 1024px and upright iPads, phones and the open Info drawer unchanged";
// Whether that copy has Positions (pawn structures): the player page's Positions tab, and Game Review's "Find games with…".
export const ARCADE_POSITIONS = true;
