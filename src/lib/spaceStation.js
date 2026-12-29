// Outer Space: the space station behind the page, the little every screen needs to know about it (Settings > Themes >
// Space station). The sky itself (lib/spaceSky.js, with its worker and its pictures) is loaded only while it shows.
// Chess Arcade's (657890f, 2026-12-29; the setting there is lookPrefs.osView), one setting here for Repertoire Lab and its
// Game Review, across your devices like the rest: settings.osView, 'still' or 'off'; nothing kept means Live.
import { backgroundFor } from './theme';

export const OS_CHOICES = [['live', 'Live'], ['still', 'Still'], ['off', 'Off']];

// NASA's "Space Station Views", the station's own cameras, live on YouTube. A link, not a picture behind the app:
// YouTube allows nothing on top of its player.
export const OS_LIVE = 'https://www.youtube.com/playlist?list=PL2aBZuCeDwlQMf6xMgQAUAY_nbHAgW5jz';

export function osPref(settings) {
  const v = settings?.osView;
  return v === 'still' || v === 'off' ? v : 'live';
}

// Whether the sky shows: Outer Space is worn with its wallpaper, no background picture of your own lies over it, and the
// setting isn't Off. Without it the theme keeps its plain stars and its solid board.
export function osShown(settings) {
  return settings?.skin === 'outerspace' && settings?.skinWallpaper !== false && !backgroundFor(settings)
    && osPref(settings) !== 'off';
}
