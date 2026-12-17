// The themes from Chess Arcade (wavys-chess-prep), brought across intact.
//
// Chess Arcade names its palette tokens after a card table (--surface, --ink,
// --brass); Repertoire Lab names its after the page (--panel, --text,
// --accent). Same idea, different vocabulary, so each skin below is that app's
// palette translated into this one's tokens — with the two colours it has and
// Chess Arcade doesn't (--card-hover, --track) picked by hand to sit a step
// off the surface they belong to, and --accent-dim chosen for what white text
// sits on rather than as a mechanical tint of --accent.
//
// Each skin carries a full light and dark palette, because both apps already
// had one: choosing a skin doesn't take away Dark / Light / Auto, it changes
// what each of those looks like.
//
// The board and piece colours ride along inside each mode. Chess Arcade's
// board tones differ between its light and dark palettes (Game Boy's LCD goes
// from bright pea-green to dark olive, Tournament Felt's baize deepens), and
// flattening that to one pair per skin would lose the half of each theme you
// see most: the board.

import { DEFAULT_SETTINGS } from './settingsDefaults.js';

// Every skin bar Custom paints these; Custom leaves them alone so the app's
// own palette shows through. Listed once so applySkin can clear exactly what
// it sets — a leftover token from a previous skin is the one way this could
// go wrong.
export const SKIN_TOKENS = [
  '--bg', '--panel', '--card', '--card-hover', '--border', '--text', '--muted',
  '--accent', '--accent-dim', '--green', '--red', '--amber', '--track',
];

export const SKINS = {
  felt: {
    id: 'felt',
    name: 'Tournament Felt',
    blurb: 'Brass, green baize and ivory — what the app opens on.',
    light: {
      // Chess Arcade's light felt is the green baize itself (#3a6b4a). That
      // works there because its content sits on ivory cards, but this app puts
      // secondary text straight on the page — and #665d49 on that green is
      // 1.05:1, which is not "low contrast", it's invisible. The light face is
      // the table linen instead: same cloth, same weave over it, 4.3:1 for
      // muted text and 11.5:1 for body. The dark face below keeps the green.
      '--bg': '#dcd2b4',
      '--panel': '#fdfaf1',
      '--card': '#eee2c6',
      '--card-hover': '#e4d5b2',
      '--border': '#c9ba90',
      '--text': '#1e1a12',
      '--muted': '#665d49',
      '--accent': '#8a6a16',
      '--accent-dim': '#a9841f',
      '--green': '#2f7d4f',
      '--red': '#b6392f',
      '--amber': '#b4691a',
      '--track': '#ddd0ad',
      boardLight: '#ecdfc0',
      boardDark: '#55684f',
      pieceLight: '#f7f0dd',
      pieceDark: '#20180c',
    },
    dark: {
      '--bg': '#142a1b',
      '--panel': '#1b2117',
      '--card': '#232a1d',
      '--card-hover': '#2d3526',
      '--border': '#343a28',
      '--text': '#ede6d3',
      '--muted': '#a89f88',
      '--accent': '#e0b13c',
      '--accent-dim': '#8a6a16',
      '--green': '#4fb374',
      '--red': '#e2665a',
      '--amber': '#e0a63e',
      '--track': '#101d13',
      boardLight: '#e9dfc3',
      boardDark: '#3a4a3a',
      pieceLight: '#f4ecd6',
      pieceDark: '#20180c',
    },
  },

  hustler: {
    id: 'hustler',
    name: 'Hustler',
    blurb: 'Park-bench marble and quarried stone, with a jade accent.',
    light: {
      '--bg': '#c9c6bd',
      '--panel': '#deded4',
      '--card': '#c2bfb5',
      '--card-hover': '#b7b4a9',
      '--border': '#a5a196',
      '--text': '#1c1e20',
      '--muted': '#585d61',
      '--accent': '#3f8a76',
      '--accent-dim': '#357462',
      '--green': '#2f7d4f',
      '--red': '#b23a2c',
      '--amber': '#b4691a',
      '--track': '#b4b1a7',
      boardLight: '#efece3',
      boardDark: '#242423',
      pieceLight: '#f4f2ea',
      pieceDark: '#17171a',
    },
    dark: {
      '--bg': '#191b1d',
      '--panel': '#232629',
      '--card': '#2d3134',
      '--card-hover': '#383d41',
      '--border': '#3a3f43',
      '--text': '#e9e6df',
      '--muted': '#979da1',
      '--accent': '#5fcab0',
      '--accent-dim': '#2f6b5d',
      '--green': '#4fb374',
      '--red': '#e2665a',
      '--amber': '#e0a63e',
      '--track': '#141618',
      boardLight: '#efece3',
      boardDark: '#242423',
      pieceLight: '#f4f2ea',
      pieceDark: '#17171a',
    },
  },

  bauhaus: {
    id: 'bauhaus',
    name: 'Bauhaus',
    blurb: 'Flat primaries and hard black rules — yellow, blue, red.',
    light: {
      '--bg': '#ece7dc',
      '--panel': '#faf7f0',
      '--card': '#e6e0d2',
      '--card-hover': '#dbd4c3',
      '--border': '#141414',
      '--text': '#141414',
      '--muted': '#5c5850',
      '--accent': '#1a4fa0',
      '--accent-dim': '#16407f',
      '--green': '#1a4fa0',
      '--red': '#d8232a',
      '--amber': '#e0a500',
      '--track': '#d5cebd',
      boardLight: '#f2ede1',
      boardDark: '#1a4fa0',
      pieceLight: '#faf7f0',
      pieceDark: '#141414',
    },
    dark: {
      '--bg': '#121212',
      '--panel': '#1e1e1e',
      '--card': '#2a2a2a',
      '--card-hover': '#353535',
      '--border': '#4a4a4a',
      '--text': '#f5f2ea',
      '--muted': '#a8a29a',
      '--accent': '#f2c200',
      // White on Bauhaus yellow is unreadable, so the "selected" fill is the
      // primary blue the skin already uses for its board.
      '--accent-dim': '#1a4fa0',
      '--green': '#3d7bd1',
      '--red': '#e8453c',
      '--amber': '#f2c200',
      '--track': '#0c0c0c',
      boardLight: '#e8e2d5',
      boardDark: '#1a4fa0',
      pieceLight: '#f5f2ea',
      pieceDark: '#141414',
    },
  },

  gameboy: {
    id: 'gameboy',
    name: 'Game Boy',
    blurb: 'Dot-matrix green LCD, in a grey plastic shell with a pink button.',
    light: {
      '--bg': '#c9cdb6',
      '--panel': '#dee2cf',
      '--card': '#c3c7ac',
      '--card-hover': '#b7bba0',
      '--border': '#93967f',
      '--text': '#1c1d14',
      '--muted': '#5f6350',
      '--accent': '#b8236b',
      '--accent-dim': '#9a1c59',
      '--green': '#2f9e44',
      '--red': '#c23b3b',
      '--amber': '#c2701a',
      '--track': '#b5b99e',
      boardLight: '#9bbc0f',
      boardDark: '#306230',
      pieceLight: '#e8f0c0',
      pieceDark: '#0f380f',
    },
    dark: {
      '--bg': '#1c2016',
      '--panel': '#262b1d',
      '--card': '#313629',
      '--card-hover': '#3c4133',
      '--border': '#3c4130',
      '--text': '#e4e8d4',
      '--muted': '#9aa088',
      '--accent': '#e2528f',
      '--accent-dim': '#8f2f5a',
      '--green': '#4bbf5e',
      '--red': '#e2665a',
      '--amber': '#e0a63e',
      '--track': '#161a11',
      boardLight: '#8bac0f',
      boardDark: '#0f380f',
      pieceLight: '#e4e8d4',
      pieceDark: '#0b280b',
    },
  },

  outerspace: {
    id: 'outerspace',
    name: 'Outer Space',
    blurb: 'Void black and one hot orange — Cowboy Bebop, not generic sci-fi.',
    light: {
      '--bg': '#161b26',
      '--panel': '#1d2330',
      '--card': '#262d3d',
      '--card-hover': '#313949',
      '--border': '#323a4d',
      '--text': '#eee8d8',
      '--muted': '#8b93a3',
      '--accent': '#ff5a36',
      '--accent-dim': '#b8351a',
      '--green': '#4fd6c4',
      '--red': '#ff3b3b',
      '--amber': '#ffb347',
      '--track': '#11151e',
      boardLight: '#e8b578',
      boardDark: '#12141c',
      pieceLight: '#f3ecda',
      pieceDark: '#14161e',
    },
    dark: {
      '--bg': '#0b0e14',
      '--panel': '#12151f',
      '--card': '#191d29',
      '--card-hover': '#232839',
      '--border': '#252b3a',
      '--text': '#f0ead8',
      '--muted': '#7c8494',
      '--accent': '#ff6a45',
      '--accent-dim': '#c03f22',
      '--green': '#5eead4',
      '--red': '#ff4d4d',
      '--amber': '#ffc266',
      '--track': '#070910',
      boardLight: '#e8b578',
      boardDark: '#0d0f16',
      pieceLight: '#f0ead8',
      pieceDark: '#101219',
    },
  },

  // The three below were made for Chess Arcade in October 2026 and arrived
  // here the same week, so each app offers the same set of themes.
  //
  // Drive-Thru's pieces are its loudest idea: a golden army against a grape
  // one. This app's piece art strokes the white pieces in the dark ink, so
  // here the gold pieces wear a grape outline. In Chess Arcade they have a
  // brown one. Same pair of colours, one less ink. The cream "sticker" rim
  // that keeps grape readable on the red squares is in styles.css.
  //
  // Its dark accent is mustard, and white text on mustard is unreadable, so
  // styles.css sets dark text on the few accent fills. Rose and Chess Book
  // after dark have the same problem and get the same fix.
  drivethru: {
    id: 'drivethru',
    name: 'Drive-Thru',
    blurb: 'Ketchup-red tiles, mustard and grape: a fifties burger counter, with a late shift after dark.',
    light: {
      '--bg': '#fff4de',
      '--panel': '#ffffff',
      '--card': '#fff3d1',
      '--card-hover': '#ffe9b5',
      '--border': '#ecd396',
      '--text': '#2a1810',
      '--muted': '#6b4a35',
      '--accent': '#c8221a',
      '--accent-dim': '#a51b14',
      '--green': '#237a33',
      '--red': '#b81d14',
      '--amber': '#9a6000',
      '--track': '#f3e3bd',
      boardLight: '#fff6e3',
      boardDark: '#d7261e',
      pieceLight: '#ffc72c',
      pieceDark: '#5b2c8e',
    },
    dark: {
      '--bg': '#140e0c',
      '--panel': '#22170f',
      '--card': '#2c1e15',
      '--card-hover': '#37271c',
      '--border': '#3e2a1f',
      '--text': '#fff4e0',
      '--muted': '#c9a98f',
      '--accent': '#ffc72c',
      '--accent-dim': '#b01e16',
      '--green': '#5fd17a',
      '--red': '#ff5a47',
      '--amber': '#ffa94d',
      '--track': '#0e0907',
      boardLight: '#f3e2c0',
      boardDark: '#b01e16',
      pieceLight: '#ffc72c',
      pieceDark: '#5b2c8e',
    },
  },

  rose: {
    id: 'rose',
    name: 'Rosé',
    blurb: 'Blush satin, raspberry and pearl in Bodoni italics. Velvet plum after dark.',
    light: {
      '--bg': '#fbeef1',
      '--panel': '#fffcfd',
      '--card': '#fbe3ea',
      '--card-hover': '#f7d6e0',
      '--border': '#e9c6d1',
      '--text': '#3a1a2a',
      '--muted': '#7d5867',
      '--accent': '#a3245e',
      '--accent-dim': '#8a1d4f',
      '--green': '#1b6e51',
      '--red': '#b5352a',
      '--amber': '#a85a14',
      '--track': '#f3dbe3',
      boardLight: '#fbe6eb',
      boardDark: '#d58ca2',
      pieceLight: '#fff8f3',
      pieceDark: '#5a1e3d',
    },
    dark: {
      '--bg': '#1e0f17',
      '--panel': '#2a1622',
      '--card': '#341c2b',
      '--card-hover': '#3f2334',
      '--border': '#4a2a3d',
      '--text': '#f8e6ec',
      '--muted': '#c7a1b0',
      '--accent': '#f48fb1',
      '--accent-dim': '#a3245e',
      '--green': '#5ed1a8',
      '--red': '#ff6b6b',
      '--amber': '#ffae5c',
      '--track': '#170b11',
      boardLight: '#e8c3cd',
      boardDark: '#a9576f',
      pieceLight: '#fff8f3',
      pieceDark: '#4a1230',
    },
  },

  // A printed chess book. Its dark squares are hatched paper, as in a
  // diagram, not a colour. styles.css paints them, so boardDark here is only
  // the tone the small previews use.
  chessbook: {
    id: 'chessbook',
    name: 'Chess Book',
    blurb: 'Paper, ink and hatched diagrams over a designer’s pencil sheet, set in Garamond. Calm for long study.',
    light: {
      '--bg': '#ece4d4',
      '--panel': '#f8f4ea',
      '--card': '#efe8d9',
      '--card-hover': '#e6dcc8',
      '--border': '#d8cdb6',
      '--text': '#1c1a17',
      '--muted': '#5e574c',
      '--accent': '#7a2e1f',
      '--accent-dim': '#6b2819',
      '--green': '#2f6b3f',
      '--red': '#9e2b1f',
      '--amber': '#8a5010',
      '--track': '#e0d6c2',
      boardLight: '#f6f1e5',
      boardDark: '#c9bda4',
      pieceLight: '#fbf8f1',
      pieceDark: '#1c1a17',
    },
    dark: {
      '--bg': '#1b1814',
      '--panel': '#24201a',
      '--card': '#2c2720',
      '--card-hover': '#363027',
      '--border': '#3a342a',
      '--text': '#e9e1cf',
      '--muted': '#a89e8a',
      '--accent': '#d98c6e',
      '--accent-dim': '#8a3a28',
      '--green': '#7dbf8a',
      '--red': '#e2735e',
      '--amber': '#e0a35e',
      '--track': '#14120f',
      boardLight: '#e3dac6',
      boardDark: '#b9ad94',
      pieceLight: '#fbf8f1',
      pieceDark: '#1c1a17',
    },
  },

  // Uptown Express: a subway station, built for Chess Arcade in October 2026
  // and brought straight over. Its light accent after dark (lit teal) gets the
  // same dark-text fix as the other three, in styles.css.
  uptown: {
    id: 'uptown',
    name: 'Uptown Express',
    blurb: 'White station tile, black signs in Helvetica, and a line colour for every piece.',
    light: {
      '--bg': '#e8e6e0', '--panel': '#fcfcfa', '--card': '#f4f3ef', '--card-hover': '#eceae3',
      '--border': '#d6d4cd', '--text': '#121314', '--muted': '#4a4e55',
      '--accent': '#1e5a6d', '--accent-dim': '#141517',
      '--green': '#006e36', '--red': '#b5122b', '--amber': '#8a4f00', '--track': '#d6d4cd',
      boardLight: '#eceae3', boardDark: '#5094aa',
      // var() is safe here: paint() writes inks into inline style, and nothing does colour maths on
      // them (react-chessboard appends 'aa' to boardLight/boardDark, so those stay plain hex).
      pieceLight: 'var(--ux-pl, #ffffff)', pieceDark: '#161719',
    },
    dark: {
      '--bg': '#0c0d0f', '--panel': '#17191c', '--card': '#202328', '--card-hover': '#2a2d33',
      '--border': '#2e3238', '--text': '#f2f1ec', '--muted': '#aeb3ba',
      '--accent': '#7fc4d6', '--accent-dim': '#2b6a80',
      '--green': '#4ade8f', '--red': '#ff6b6b', '--amber': '#ffb52e', '--track': '#2e3238',
      boardLight: '#d8d6ce', boardDark: '#5094aa',
      pieceLight: 'var(--ux-pl, #fafaf6)', pieceDark: '#131416',
    },
  },

  // Court Cards: a fine printed deck, built for Chess Arcade in November 2026
  // and brought straight over. The blue deck by day, the red deck in gold foil
  // after dark; its gold accent after dark gets the dark-text fix in
  // styles.css. The piece inks are var()s for the same reason as Uptown's:
  // styles.css gives White a laminated ivory and Black a laminated black with
  // gilt detail lines (--cc-pl, --cc-pd on [data-pc]); anywhere those can't
  // reach (a piece drawn as a picture) the plain colour after the comma shows.
  cards: {
    id: 'cards',
    name: 'Court Cards',
    blurb: 'A fine printed deck: linen card stock, court red and a blue card-back board. The red deck in gold foil after dark.',
    light: {
      '--bg': '#ece5d6', '--panel': '#fdfbf6', '--card': '#f4eee2', '--card-hover': '#ece4d4',
      '--border': '#ddd2c0', '--text': '#1c1b22', '--muted': '#5a5560',
      '--accent': '#a3182e', '--accent-dim': '#8c1426',
      '--green': '#2a7a4f', '--red': '#b3332b', '--amber': '#b0641a', '--track': '#ddd2c0',
      boardLight: '#f3ede0', boardDark: '#5a73a1',
      pieceLight: 'var(--cc-pl, #fbf7ec)', pieceDark: 'var(--cc-pd, #1b1c27)',
    },
    dark: {
      '--bg': '#0e1018', '--panel': '#171a24', '--card': '#1f2330', '--card-hover': '#282d3c',
      '--border': '#2d3243', '--text': '#f0ebe0', '--muted': '#aaa4b2',
      '--accent': '#dcb664', '--accent-dim': '#8a6a2a',
      '--green': '#5cc08a', '--red': '#ec6d6d', '--amber': '#e7a650', '--track': '#2d3243',
      boardLight: '#e2d9c6', boardDark: '#ab4547',
      pieceLight: 'var(--cc-pl, #f6f1e4)', pieceDark: 'var(--cc-pd, #181923)',
    },
  },

  // Stained Glass: a leaded rose window, built for Chess Arcade in November 2026 and brought straight over (7f5f5de).
  // Vellum and limestone by day, deep night blue after dark, where its amber accent gets the dark-text fix in
  // styles.css (the @glass block). The board is a leaded window (boardArt: the squares clear over its panes, drawn by
  // styles.css), lit by the real sun or the moon (lib/glassLight.js); the colors below still go to the coordinates,
  // the promotion picker and the review. Its move marks are Chess Arcade's (marks): yellow glass for White's piece,
  // burgundy for Black's, captures as four cut-glass corners. The piece inks are var()s as Court Cards' are:
  // styles.css gives the Default set milk glass for White and smoked garnet glass with gold-stain detail for Black
  // (--sg-pl, --sg-pd on [data-pc]); a picture of a piece gets the plain color after the comma.
  glass: {
    id: 'glass',
    name: 'Stained Glass',
    blurb: 'A leaded rose window in ruby, cobalt and amber. The real sun crosses the sky behind the tracery and its colored light moves over the board with the hours; by night, lantern light and the moon.',
    boardArt: true,
    lastMoveTo: true,
    marks: { side: true, corners: true },
    light: {
      '--bg': '#d6cfc2', '--panel': '#fbf8f2', '--card': '#f1ece2', '--card-hover': '#e9e2d4',
      '--border': '#d9d0c0', '--text': '#1d1a22', '--muted': '#56515d',
      '--accent': '#9b1730', '--accent-dim': '#7e1227',
      '--green': '#2a7a4f', '--red': '#b0302b', '--amber': '#a65c16', '--track': '#d9d0c0',
      boardLight: '#e9e4d1', boardDark: '#4a669e',
      pieceLight: 'var(--sg-pl, #f6f2e7)', pieceDark: 'var(--sg-pd, #1f1822)',
    },
    dark: {
      '--bg': '#0b0e1a', '--panel': '#151a2a', '--card': '#1c2236', '--card-hover': '#242b42',
      '--border': '#2a3148', '--text': '#ece6d8', '--muted': '#a9a6b6',
      '--accent': '#e0a843', '--accent-dim': '#8a6420',
      '--green': '#5cc08a', '--red': '#ec6d6d', '--amber': '#e7a650', '--track': '#2a3148',
      boardLight: '#d8ccb1', boardDark: '#3e5987',
      pieceLight: 'var(--sg-pl, #f0ebdf)', pieceDark: 'var(--sg-pd, #1a1520)',
    },
  },
  // Grand Theft: an 80s Florida bayfront, built for Chess Arcade in December 2026 and brought straight over (the
  // picker name is the user's own, exactly "Grand Theft"). The golden hour over the bay by day, the city lit in
  // pink and teal neon after dark. The board is one picture, teal and cream squares with palms printed on them
  // (boardArt: the squares are clear over it, styles.css paints it); boardLight and boardDark stay the real
  // colors for the coordinates, the promotion picker and the review. Its night accent is a light pink (Chess
  // Arcade's --brass-text: #d1166f is 3.47:1 as text on the panel), so its fills take the dark-text fix
  // (styles.css, the @neon block), and #d1166f carries white text as --accent-dim. By day the accent is Chess
  // Arcade's text pink too (its --brass-text, #7d0a42 since its cards turned to glass over the photographs; the pink
  // buttons keep #c8166c, styles.css), and the muted ink, green, red and amber are Chess Arcade's glass-card inks (4.5:1
  // or more over the pictures' darkest 5% through the cream glass). Captures are marked by four corners, as in Chess Arcade; its
  // marks don't change with the side.
  //
  // Caught up with Chess Arcade 6eb02dc and offered since 2026-12-09 (the user: "port the Grand Theft theme to
  // Repertoire Lab and ship it"): the user's photographs of the bayfront with the sky living over them, glass cards
  // and a glass board, its own sounds and Twilight (lib/neonSky.js, styles.css @neon).
  neon: {
    id: 'neon',
    name: 'Grand Theft',
    blurb: 'An 80s Florida bayfront: the boulevard in the morning (Light), the sun going down over the bay (Twilight), the city lit in pink and teal neon after dark (Dark); following the clock or this device, it keeps the real time. A teal and cream board with palms printed on the squares.',
    boardArt: true,
    lastMoveTo: true,
    marks: { corners: true },
    light: {
      '--bg': '#e9b3ad', '--panel': '#fff6ef', '--card': '#fbe6de', '--card-hover': '#f4d9cf',
      '--border': '#eec3c2', '--text': '#24132e', '--muted': '#432f4a',
      '--accent': '#7d0a42', '--accent-dim': '#6b0838',
      '--green': '#0b4a30', '--red': '#7c1629', '--amber': '#8a4214', '--track': '#eec3c2',
      boardLight: '#f7e3c6', boardDark: '#167b80',
      pieceLight: '#fff4e2', pieceDark: '#1a1222',
    },
    dark: {
      '--bg': '#140a26', '--panel': '#1c1031', '--card': '#26173f', '--card-hover': '#2f1d4d',
      '--border': '#3b2558', '--text': '#f8eaf6', '--muted': '#bba7cb',
      '--accent': '#ff6cb4', '--accent-dim': '#d1166f',
      '--green': '#4fd39a', '--red': '#ff6b8a', '--amber': '#ffae5c', '--track': '#3b2558',
      boardLight: '#f7e3c6', boardDark: '#167b80',
      pieceLight: '#fff4e2', pieceDark: '#17111f',
    },
  },
  // Dino Land (skin 'dino', 2026-12-16; Chess Arcade's theme): dinosaurs doodled in ink for one of the user's first
  // graders, "playful but crafted". Every drawing is our own (no movie, toy, show or brand). Day: cream canvas and
  // black ink; Dark: the same doodles on black. Cards are paper outlined in ink with a printed offset under them; the
  // board is cream and fern green with a small print in each square, in an ink frame stitched like a cap's brim
  // (boardArt: the squares clear over its picture); a legal move is a little three-toed footprint and a capture four
  // coral corners (marks); its own Dino Doodle Chess Set and sounds (styles.css @dino, lib/sound.js).
  dino: {
    id: 'dino',
    name: 'Dino Land',
    blurb: 'Dinosaurs doodled in ink on cream canvas by day and on black by night, with stars and sparkles all round; a cream and fern-green board with little prints on the squares, and a footprint for every move.',
    boardArt: true,
    marks: { corners: true, foot: true },
    light: {
      '--bg': '#f5eedb', '--panel': '#fffaf0', '--card': '#f7efdb', '--card-hover': '#efe4ca',
      '--border': '#e0d3b4', '--text': '#1e1b17', '--muted': '#564e44',
      '--accent': '#1f6b36', '--accent-dim': '#257c3f',
      '--green': '#18703a', '--red': '#b4322a', '--amber': '#9a5212', '--track': '#e0d3b4',
      boardLight: '#f3e9cf', boardDark: '#7fb565',
      pieceLight: '#fdf8ea', pieceDark: '#1e1b17',
    },
    dark: {
      '--bg': '#1b1915', '--panel': '#25221d', '--card': '#2e2a24', '--card-hover': '#36312a',
      '--border': '#3c372f', '--text': '#f3ead6', '--muted': '#bcb09b',
      '--accent': '#7fd994', '--accent-dim': '#257c3f',
      '--green': '#5cc98a', '--red': '#f07563', '--amber': '#eba85a', '--track': '#3c372f',
      boardLight: '#f3e9cf', boardDark: '#7fb565',
      pieceLight: '#fdf8ea', pieceDark: '#1e1b17',
    },
  },
};

// Every theme here, in Chess Arcade's own order (the piece-set scripts read Chess Arcade's sets for each of them).
export const SKIN_ORDER = ['felt', 'hustler', 'bauhaus', 'gameboy', 'outerspace', 'drivethru', 'rose', 'chessbook', 'uptown', 'cards', 'glass', 'neon', 'dino'];

// HELD: a theme with `held: true` (Grand Theft, until its catch-up; user, 2026-12-07) is in the code but never
// worn or offered. Settings > Themes offers SKIN_CHOICES, which leaves it out; its own piece set is held with it
// (pieceStyles.js HELD_PIECE_STYLES); its drawings aren't pinned for offline (scripts/precache.mjs); and a saved
// choice of it, from anywhere (this device, a synced setting), quietly wears the default theme instead (skinOf,
// skinId below, which every page, board and the Game Review frame's look go through). Nothing saved is rewritten.
export const SKIN_HELD_FALLBACK = DEFAULT_SETTINGS.skin;
const worn = (id) => (SKINS[id]?.held === true ? SKIN_HELD_FALLBACK : id);

// The order they're offered in — Chess Arcade's own, with Custom last.
export const SKIN_CHOICES = SKIN_ORDER.filter((id) => SKINS[id]?.held !== true);

export const CUSTOM_SKIN = {
  id: 'custom',
  name: 'Custom',
  blurb: 'Your own palette — the app’s own colours, and the board you set in The board.',
  // Only for drawing Custom's card. The card can't read the live page for
  // these: with a skin on, the page IS that skin, and Custom's swatches would
  // show the very theme you're being offered an escape from. These mirror
  // :root and :root[data-theme="light"] in styles.css — the app's own palette,
  // which is what choosing Custom gives you back.
  light: {
    '--bg': '#f4f6fa', '--card': '#ffffff', '--accent': '#1f6fd0', '--green': '#1a9c53', '--red': '#d03a32',
  },
  dark: {
    '--bg': '#14171d', '--card': '#232833', '--accent': '#3b9cff', '--green': '#2ecc71', '--red': '#e5534b',
  },
};

// Anything that isn't a known skin is Custom, which is also what every
// settings file written before this existed resolves to: no `skin` key means
// the colours already in there are the ones to keep using.
// A held theme (above) is never one of them: it wears the default theme.
export const skinOf = (settings) => SKINS[worn(settings?.skin)] ?? null;

export const skinId = (settings) => {
  const id = worn(settings?.skin);
  return SKINS[id] ? id : 'custom';
};

// How a theme marks a picked piece's moves (components/LegalDots): an entry's `marks`, { side, corners }, or
// undefined for the usual dots and rings. side: the overlay says whose piece it is (data-pick="w" | "b"), for
// marks in that side's color; corners: a capture is four corner wedges, not a ring (Chess Arcade's .move-cap).
export const skinMarks = (settings) => SKINS[skinId(settings)]?.marks;
