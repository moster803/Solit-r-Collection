/**
 * All German UI strings (informal "du"). Structure is shared with future locales:
 * `en.ts` must export an object of type `Strings`.
 *
 * Wording rules (see app/README.md): "Keine sinnvollen Züge mehr" (never "verloren"),
 * "Stapel umdrehen" (never "mischen"), foundations are "Ablagen".
 */

/** "1 Spiel" / "1.234 Spiele". */
const played = (n: number): string => (n === 1 ? '1 Spiel' : `${n.toLocaleString('de-DE')} Spiele`);

const fmtTime = (ms: number): string => {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

const fmtInt = (n: number): string => n.toLocaleString('de-DE');
/** A result that may be negative (Golf): a real minus sign (U+2212), never "-0". */
const fmtSigned = (n: number): string => (n < 0 ? `\u2212${fmtInt(-n)}` : fmtInt(Math.abs(n)));

/** One game's "So geht’s" text (t.intro.games[id]). */
export interface IntroText {
  goal: string;
  bullets: readonly string[];
  /** An extra paragraph per variant key (GameModule.variantKey) where the rules differ (Yukon 'russian'). */
  variants?: Readonly<Record<string, string>>;
}

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'] as const;
const MONTHS_SHORT = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.'] as const;
/** Sunday first, as Date counts them. */
const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'] as const;
/**
 * Calendar days are text ('2026-12-24', src/daily/days.ts). Own names instead of Intl: the start page
 * writes one on every render, and setting up a DateTimeFormat costs milliseconds on a phone.
 */
const month = (day: string): number => Number(day.slice(5, 7)) - 1;
const dayNumber = (day: string): string => String(Number(day.slice(8, 10)));
/** "24. Dezember", with the year when it is not `ref`'s. */
const fmtDay = (day: string, ref: string): string => `${dayNumber(day)}.\u00a0${MONTHS[month(day)]}${day.slice(0, 4) === ref.slice(0, 4) ? '' : `\u00a0${day.slice(0, 4)}`}`;
/** "Donnerstag, 24. Dezember". */
const fmtWeekday = (day: string, ref: string): string => `${WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]}, ${fmtDay(day, ref)}`;

/** Best results on a game tile, as [text before, number, text after] ("Rekord ", "810", " Punkte"). */
type Parts = readonly [string, string, string];
const bestPointsParts = (n: number): Parts => ['Rekord ', fmtInt(n), ' Punkte'];
const bestLeftParts = (n: number): Parts => ['Bestes Ergebnis ', fmtSigned(n), ''];
const bestRoundParts = (n: number): Parts => ['Beste Runde ', fmtSigned(n), ''];

export const de = {
  lang: 'de',
  appName: 'Solitär Kollektion',
  appNameBeta: 'Solitär Kollektion (Test)',
  fmtTime,
  fmtInt,
  fmtSigned,
  fmtPercent: (x: number): string => `${Math.round(x * 100)} %`,

  launcher: {
    title: 'Solitär Kollektion',
    testBadge: 'Test',
    subtitle: 'Kartenspiele ohne Werbung, ohne Konto, offline spielbar.',
    betaNote:
      'Testversion: Deine Spielstände und Statistik hier sind eine Kopie und getrennt von der bisherigen App. Die bisherige App bleibt unverändert.',
    quickLinks: 'Schnellzugriff',
    // "Weiterspielen" card
    running: 'Laufende Partie',
    resume: 'Weiterspielen',
    // label first, as in the game's header ("Zeit 0:07  Züge 27")
    time: 'Zeit',
    moves: 'Züge',
    progress: (done: number, total: number): string => `${done} von ${total} Karten abgelegt`,
    /** Games counting finished runs (GameShelf.progressUnit 'run', Spider). */
    progressRuns: (done: number, total: number): string => `${done} von ${total} Folgen fertig`,
    /** Games counting cleared tableau cards (GameShelf.progressUnit 'cleared': TriPeaks, Golf, Pyramide). */
    progressCleared: (done: number, total: number): string => `${done} von ${total} Karten abgeräumt`,
    resumeLabel: (game: string, variant: string, ms: number, moves: number): string =>
      `Weiterspielen: ${game}${variant ? `, ${variant}` : ''}, Zeit ${fmtTime(ms)}, ${moves} ${moves === 1 ? 'Zug' : 'Züge'}`,
    // game tiles
    games: 'Spiele',
    /** Launcher sections (GameEntry.group). */
    groupClassic: 'Klassiker',
    groupQuick: 'Schnelle Spiele',
    groupQuickNote: 'Kurze Runden für zwischendurch.',
    play: 'Spielen',
    newGame: 'Neues Spiel',
    newLabel: (game: string): string => `Neues Spiel: ${game}`,
    winRate: 'gewonnen',
    played,
    notPlayed: 'Noch nicht gespielt',
    firstRunning: 'Deine erste Partie läuft',
    bestTime: (ms: number): string => `Bestzeit ${fmtTime(ms)}`,
    streak: (n: number): string => `Serie ${n}`,
    /** Tile extras of result games (GameShelf.result). */
    bestPoints: (n: number): string => bestPointsParts(n).join(''),
    bestLeft: (n: number): string => bestLeftParts(n).join(''),
    bestRound: (n: number): string => bestRoundParts(n).join(''),
    /** The same as [text before, number, text after], for a tile that leads with its result (number in bold). */
    bestPointsParts,
    bestLeftParts,
    bestRoundParts,
    /** "0 % gewonnen" as plain text (a result-led tile: second place, after the games played). */
    rateText: (pct: number): string => `${pct} % gewonnen`,
    /** Screen reader text of a tile's numbers; `extra` = best time, streak. */
    statsLabel: (game: string, pct: number, n: number, extra: readonly string[] = []): string => [`${game}: ${pct} % gewonnen`, played(n), ...extra].join(', '),
    /** Screen reader text of a result-led tile (no game won yet): the result first. */
    statsLabelLead: (game: string, lead: string, pct: number, n: number): string => `${game}: ${lead}, ${played(n)}, ${pct} % gewonnen`,
    // one-time question (design.md §3: sound is off by default and asked once)
    askTitle: 'Töne einschalten?',
    askText: 'Leise Klänge zu jedem Zug und eine kleine Melodie zum Gewinn. Jederzeit änderbar in den Einstellungen.',
    askYes: 'Töne an',
    askNo: 'Nein danke',
    askDone: 'Töne sind an. Lautstärke und Vibration: Einstellungen → Ton und Vibration.',
    stats: 'Statistik',
    settings: 'Einstellungen',
    about: 'Über & Lizenzen',
    footer: 'Läuft komplett offline. Keine Werbung, kein Konto, keine Daten verlassen das Gerät.',
    version: (v: string): string => `Version ${v}`,
  },

  /**
   * "Tagesaufgabe" (src/daily, src/app/daily). No pressure: no streaks, nothing "missed" or "lost",
   * a day that was not played is simply still open.
   */
  daily: {
    title: 'Tagesaufgabe',
    dayNumber,
    /** "24. Dezember"; `ref` = the player's today (another year is named). */
    fmtDay,
    fmtWeekday,
    /** "Do, 24. Dezember": the start page's card, on one line down to 320 px. */
    fmtShort: (day: string): string => fmtWeekday(day, day).replace(/^(..).*?,/, '$1,'),
    /** "Dezember 2026" from '2026-12'. */
    fmtMonth: (m: string): string => `${MONTHS[month(m)]} ${m.slice(0, 4)}`,
    monthShort: (day: string): string => MONTHS_SHORT[month(day)] ?? '',
    /** Column heads of the calendar, Monday first: [short, spoken]. */
    weekdays: [...WEEKDAYS.slice(1), WEEKDAYS[0]].map((d) => [d.slice(0, 2), d] as const),
    /** The game's header ("24. Dez. · Mittel", "24. Dez. · 3 Karten · Mittel"). */
    tag: (day: string): string => `${dayNumber(day)}. ${MONTHS_SHORT[month(day)]}`,
    /** The menu and the win sheet ("Geschafft!") name the day in full. */
    of: (day: string, ref: string): string => `Tagesaufgabe vom ${fmtDay(day, ref)}`,
    /** State of a day on the start page. */
    open: 'Offen',
    /** … there with the game and the level a tap begins (a running or solved day needs no introduction). */
    openCard: (level: string): string => `Klondike · ${level}`,
    running: 'Läuft',
    solved: 'Geschafft',
    /** Start page: the card (its tap) and the button beside it. */
    cardAria: (day: string, level: string, state: string): string => `Tagesaufgabe, ${fmtWeekday(day, day)}. Klondike, ${level}: ${state}.`,
    calendar: 'Kalender',
    /** Its second line on the start page: the other levels are there. */
    calendarLevels: '& Stufen',
    calendarAria: 'Kalender & Stufen der Tagesaufgabe',

    /* calendar */
    prevMonth: 'Vorheriger Monat',
    nextMonth: 'Nächster Monat',
    count: (done: number, all: number): string => `${done} von ${all} geschafft`,
    today: 'heute',
    future: 'noch nicht spielbar',
    stateOpen: 'Noch offen',
    /** The day is solved, just not in the level looked at ("Geschafft in Leicht und Mittel"); spoken for every solved day. */
    solvedIn: (levels: readonly string[]): string => `Geschafft in ${levels.join(', ').replace(/, (?=\S+$)/, ' und ')}`,
    stateFuture: 'Noch nicht spielbar',
    stateRunning: (ms: number, moves: number): string => `Läuft: Zeit ${fmtTime(ms)}, ${moves === 1 ? '1 Zug' : `${fmtInt(moves)} Züge`}`,
    /** The day's best time and fewest moves (0 = unknown). */
    best: (ms: number, moves: number): string =>
      ['Geschafft', ...(ms ? [`Bestzeit ${fmtTime(ms)}`] : []), ...(moves ? [moves === 1 ? '1 Zug' : `${fmtInt(moves)} Züge`] : [])].join(' · '),
    play: 'Spielen',
    resume: 'Weiterspielen',
    again: 'Nochmal spielen',
    note: 'Jeden Tag ein Klondike-Spiel in drei Stufen, für alle gleich. Für das Häkchen genügt eine Stufe. Jede ist lösbar: mit perfektem Spiel und Kenntnis aller Karten. Verlieren kannst du trotzdem.',
    /** Below the levels in the menu of a challenge. */
    levelNote: 'Für das Häkchen des Tages genügt eine Stufe.',
    close: 'Schließen',

    /* another day or level while one is running (one running challenge at a time) */
    otherTitle: 'Andere Tagesaufgabe beginnen?',
    /** The running one's name in the text: "24. Dezember", with the level when that is what differs. */
    withLevel: (day: string, level: string): string => `${day} (${level})`,
    /** `solved`: the running day has its tick already (it is played again). */
    otherText: (running: string, solved: boolean): string =>
      `Die Aufgabe vom ${running} läuft noch. Sie wird dann beendet und zählt als nicht gewonnen. ${solved ? 'Dein Häkchen bleibt, und du' : 'Du'} kannst sie später von vorn spielen.`,
    otherKeep: (running: string): string => `${running} weiterspielen`,
    otherStart: (day: string): string => `${day} beginnen`,
    /** An address for a day without a challenge (before 2026, or still to come). */
    none: 'Für diesen Tag gibt es keine Tagesaufgabe.',

    /* "Neues Spiel" while a challenge is on the table (it has only this one deal) */
    newTitle: 'Was möchtest du spielen?',
    newText: 'Deine Tagesaufgabe bleibt gespeichert, bis du eine andere beginnst.',
    newGame: 'Neues Klondike-Spiel',
    newResume: 'Laufende Klondike-Partie',
    newDay: 'Andere Tagesaufgabe',
    newStay: 'Hier weiterspielen',

    /* win sheet */
    replay: 'Wiederholung – zählt für diesen Tag, aber nicht für Rekorde.',
    monthCount: (m: string, done: number, all: number): string => `${MONTHS[month(m)]}: ${done} von ${all} geschafft`,
    playDay: (day: string): string => `${day} spielen`,
    /** Settings → Klondike, opened from a challenge. */
    settingsNote: 'In der Tagesaufgabe gilt davon nur, ob du 1 oder 3 Karten ziehst und wie Punkte gezählt werden. Den Stapel darfst du dort immer beliebig oft umdrehen.',
  },

  /**
   * "Schwierigkeit" (games/level.ts): the level chooses the cards, never a rule. The names are also the
   * HUD tag's ("Nr. 617 · Schwer") and the daily challenge's.
   */
  level: {
    title: 'Schwierigkeit',
    any: 'Zufällig',
    names: { easy: 'Leicht', medium: 'Mittel', hard: 'Schwer' },
    note: 'Die Stufe ändert die Karten, nicht die Regeln. Leicht, Mittel und Schwer sind lösbar, Schwer gelingt nur selten.',
    /** Settings → Klondike "Nur lösbare Spiele" while a level is chosen. */
    solvable: 'Bei Leicht, Mittel und Schwer immer an: Diese Spiele sind alle lösbar.',
  },

  hud: {
    time: 'Zeit',
    moves: 'Züge',
    score: 'Punkte',
    home: 'Alle Spiele',
    /** HUD tag of games with numbered deals ("Nr. 11.982"). */
    dealTag: (n: string): string => `Nr. ${n}`,
    /** Added to the tag with "Nur lösbare Spiele" ("1 Karte · lösbar"); also in the menu's deal line. */
    solvable: 'lösbar',
    /** Score label of games whose result is the cards left (Golf). */
    left: 'Rest',
    /** HUD tag in a round (Golf "Loch 3/9"). */
    hole: (n: number, of: number): string => `Loch ${n}/${of}`,
  },

  bar: {
    newGame: 'Neu',
    newGameLabel: 'Neues Spiel',
    undo: 'Zurück',
    undoLabel: 'Zug zurücknehmen (gedrückt halten: mehrere)',
    redo: 'Vor',
    redoLabel: 'Zug wiederholen',
    hint: 'Tipp',
    hintLabel: 'Tipp anzeigen',
    /** Hint button while the solver is still searching. */
    hintBusy: 'Suche Tipp …',
    menu: 'Menü',
    menuLabel: 'Menü öffnen',
  },

  board: {
    label: 'Spielfeld',
    autoComplete: 'Automatisch ablegen',
    /** Chain pill next to the waste (TriPeaks, Golf), from 2 on. */
    chain: (n: number): string => `Kette ${n}`,
    /** Caption at the stock with limited passes (Pyramide 1 or 3): pass n of N, n counts from 1. */
    passCaption: (n: number, of: number): string => `Durchgang ${n} von ${of}`,
  },

  menu: {
    dealNumber: (n: string): string => `Spiel Nr. ${n}`,
    chooseDeal: 'Spiel wählen …',
    newGame: 'Neues Spiel',
    restart: 'Partie neu starten',
    settings: 'Einstellungen',
    stats: 'Statistik',
    home: 'Alle Spiele',
    fullscreen: 'Vollbild',
    /** The game's short introduction (intro-sheet.ts), any time. U+2019 apostrophe. */
    howTo: 'So geht’s',
    close: 'Schließen',
    offline: 'Läuft komplett offline. Keine Werbung, kein Konto, keine Daten verlassen das Gerät. Der Spielstand wird automatisch gespeichert.',
    fullscreenUnsupported: 'Vollbild wird hier nicht unterstützt.',
  },

  chooseDeal: {
    title: 'Spiel wählen',
    text: (min: string, max: string): string =>
      `Gib eine Spielnummer von ${min} bis ${max} ein. Dieselbe Nummer ergibt immer dieselbe Verteilung.`,
    label: 'Spielnummer',
    placeholder: 'z. B. 617',
    play: 'Spielen',
    random: 'Zufällige Nummer',
    cancel: 'Abbrechen',
    invalid: (min: string, max: string): string => `Bitte eine Zahl von ${min} bis ${max} eingeben.`,
  },

  confirm: {
    newTitle: 'Neues Spiel?',
    newText: 'Die laufende Partie wird beendet und zählt als nicht gewonnen.',
    newYes: 'Neues Spiel',
    restartTitle: 'Partie neu starten?',
    restartText:
      'Du beginnst dieselbe Verteilung von vorn. Der bisherige Versuch zählt als nicht gewonnen, und die Wiederholung zählt nicht für Bestzeit und Rekorde.',
    restartYes: 'Neu starten',
    keepPlaying: 'Weiterspielen',
  },

  stuck: {
    title: 'Keine sinnvollen Züge mehr',
    text: 'Es gibt keinen Zug mehr, der dich weiterbringt. Du kannst Züge zurücknehmen, die Partie neu starten oder ein neues Spiel beginnen.',
    /** With the way back (Klondike, Yukon): never promises that the game can be won from there. */
    textBack:
      'Du kannst zu der letzten Stellung zurück, in der noch ein anderer Weg offen war. Ob er zum Ziel führt, zeigt sich erst beim Spielen.',
    /** The look back before the sheet opened was not finished in time (Yukon): there may be none. */
    textMaybe:
      'Vielleicht war in einer früheren Stellung noch ein anderer Weg offen. Ob er zum Ziel führt, zeigt sich erst beim Spielen.',
    /** The look back before the sheet opened found nothing (Yukon). */
    textNone: 'Es gibt keinen Zug mehr, der dich weiterbringt. Auch in den früheren Stellungen war kein anderer Weg zu finden.',
    /** Undo to the newest board with another way on (engine/way-back.ts). */
    back: 'Zurück, bis es weitergeht',
    /** It took `n` moves back (the "Züge" counter fell by `n`); the hint shows the other way, and again on "Tipp". */
    backDone: (n: number): string => `${n === 1 ? 'Einen Zug' : `${n} Züge`} zurückgenommen. „Tipp“ zeigt dir den anderen Weg.`,
    /** No such board (or none found in time); nothing was taken back. */
    noWayBack: 'Auch in den früheren Stellungen war kein neuer Weg mehr zu finden.',
    undo: 'Zug zurücknehmen',
    restart: 'Partie neu starten',
    newGame: 'Neues Spiel',
    look: 'Weiter ansehen',
  },

  /** Quick games: no move is left (GameModule.isOver); never "verloren". */
  over: {
    title: 'Keine Züge mehr',
    deal: (n: string, variant = ''): string => `Spiel Nr. ${n}${variant ? ` · ${variant}` : ''}`,
    points: (n: number): string => `${fmtInt(n)} Punkte`,
    left: (n: number): string => (n === 1 ? 'Noch 1 Karte übrig' : `Noch ${n} Karten übrig`),
    cleared: (done: number, total: number): string => `${done} von ${total} Karten abgeräumt`,
    newBest: 'Neuer Rekord!',
    newGame: 'Neues Spiel',
    restart: 'Partie neu starten',
    home: 'Alle Spiele',
    look: 'Ansehen',
  },

  /** Golf: a round over 9 holes (stats/round.ts). */
  round: {
    caption: 'Runde über 9 Löcher',
    hole: 'Loch',
    result: 'Ergebnis',
    total: 'Gesamt',
    next: (n: number, of: number): string => `Nächstes Loch (${n} von ${of})`,
    done: (total: number): string => `Runde beendet – Gesamt ${fmtSigned(total)}`,
    newRound: 'Neue Runde',
    newBest: 'Beste Runde bisher!',
  },

  win: {
    title: 'Geschafft!',
    summary: (ms: number, moves: number): string => `In ${fmtTime(ms)} Min. mit ${moves} ${moves === 1 ? 'Zug' : 'Zügen'}`,
    /** Numbered deals (games with `dealRange`). */
    dealSolved: (n: string, variant = ''): string => `Spiel Nr. ${n} gelöst${variant ? ` · ${variant}` : ''}`,
    nextDeal: (n: string): string => `Nächstes Spiel (Nr. ${n})`,
    /** Instead of "Neue Bestzeit!" and "So wenige Züge …" on the very first win of a game. */
    firstWin: (game: string): string => `Dein erster Sieg in ${game}!`,
    score: (n: number): string => `${n.toLocaleString('de-DE')} Punkte`,
    newBestTime: 'Neue Bestzeit!',
    newFewestMoves: 'So wenige Züge wie noch nie!',
    restarted: 'Wiederholung – zählt nicht für Rekorde.',
    newGame: 'Neues Spiel',
    home: 'Alle Spiele',
    /** Golf won: the result is −(stock cards left). */
    cleared: (n: number): string => `Alles abgeräumt – Ergebnis ${fmtSigned(-n)}`,
    /** Result games: the best result improved. */
    newBest: 'Neuer Rekord!',
  },

  hint: {
    draw: 'Karte vom Stapel ziehen',
    recycle: 'Stapel umdrehen – tippe auf den leeren Stapel',
    /** Spider: the hint is "deal a row". */
    dealRow: 'Teile neue Karten aus – tippe auf den Stapel',
    /** Spider: the hint fills an empty column because the deal is blocked until none is empty. */
    fillFirst: 'Erst die leeren Spalten füllen – dann austeilen.',
    noPasses: 'Keine Durchgänge mehr – der Stapel kann nicht mehr umgedreht werden.',
    none: 'Kein Tipp gefunden – probier es selbst weiter.',
    /**
     * No hint, the stock is used up and the search ran out of time without a proof either way
     * (Spider): nothing new comes from the stock, so going back is the honest advice.
     */
    noWayForward: 'Kein Weg mehr gefunden – der Stapel ist leer.',
    /** The button of `noWayForward`. */
    undoMove: 'Zug zurücknehmen',
    /** Only when the solver PROVED it (never said unasked). */
    unsolvable: 'Von hier aus ist die Partie nicht mehr lösbar – nimm ein paar Züge zurück.',
    unsolvableDeal: 'Diese Verteilung ist nicht lösbar – starte ein neues Spiel.',
    /** The button of `unsolvable`: undo to the newest position the solver can still win (freecell.md §20). */
    backToSolvable: 'Zurück bis lösbar',
    /** That button while the search runs. */
    backSearching: 'Suche …',
    /** The search found a solvable position and took `n` moves back (its hint shows next). */
    backDone: (n: number): string => `${n === 1 ? 'Einen Zug' : `${n} Züge`} zurückgenommen – von hier aus ist die Partie lösbar.`,
    /** The search found nothing in time; nothing was taken back. */
    backNotFound: 'Auf die Schnelle keine lösbare Stellung gefunden – nimm selbst ein paar Züge zurück.',
  },

  toast: {
    noMove: 'Diese Karte kann gerade nirgendwohin.',
    offlineReady: 'Bereit für offline – du kannst ohne Internet spielen.',
    updateAvailable: 'Neue Version verfügbar',
    update: 'Aktualisieren',
    later: 'Später',
    restoredWithoutUndo: 'Spielstand wiederhergestellt (ohne Zug-Verlauf).',
    /** A lazy view (Erfolge) could not load, e.g. an old page after an update. */
    viewFailed: 'Das ließ sich gerade nicht öffnen. Lade die App neu und versuche es noch einmal.',
    /** A run longer than the free cells and columns allow (FreeCell). */
    tooMany: (n: number, toEmpty: boolean): string =>
      toEmpty
        ? `Auf eine leere Spalte nur ${n} ${n === 1 ? 'Karte' : 'Karten'} auf einmal.`
        : `Nur ${n} ${n === 1 ? 'Karte' : 'Karten'} auf einmal – mach Zellen oder Spalten frei.`,
    /** Only runs of one suit move as a unit (Spider). */
    mixedRun: 'Nur Karten einer Farbe lassen sich zusammen verschieben.',
    /** Only a descending run in alternating colours moves as a unit (FreeCell). */
    notRun: 'Nur absteigende Folgen in wechselnden Farben lassen sich zusammen verschieben.',
    /** No row is dealt while a column is empty (Spider). */
    dealBlocked: 'Erst alle leeren Spalten füllen – dann kannst du austeilen.',
    /** A card still covered by other cards (Pyramide, Golf). */
    covered: 'Diese Karte ist noch bedeckt – erst die Karten darauf abräumen.',
    /** Classic Golf: nothing goes on a King on the waste. */
    kingStop: 'Auf einen König passt hier nichts – zieh eine Karte vom Stapel.',
    /** Pyramide: no free card makes 13 with this one. */
    noPair: 'Keine freie Karte ergibt mit dieser zusammen 13.',
    /** TriPeaks, Golf: a stock tap with an empty stock. */
    stockEmpty: 'Der Stapel ist leer.',
    /** Yukon: a card that is not a King, for an empty column. */
    kingOnly: 'Auf eine leere Spalte passt nur ein König.',
    /** Yukon "Russisch": the value fits, the suit does not. */
    sameSuit: 'Bei Russisch passt nur dieselbe Farbe, zum Beispiel Herz 7 auf Herz 8.',
    /** Yukon: a card that would go to its foundation if nothing lay on it. */
    notFree: 'Auf die Ablage geht nur die unterste Karte einer Spalte.',
    noSuchDeal: (min: string, max: string): string => `Diese Spielnummer gibt es nicht (${min} bis ${max}). Hier ist ein zufälliges Spiel.`,
    /** "Nur lösbare Spiele" is on, but there is no list to choose from (it could not be loaded). */
    noSolvable: 'Die Liste der lösbaren Spiele fehlt gerade. Dieses Spiel ist zufällig und vielleicht nicht lösbar.',
    /** A level is chosen, but there is no list to choose from (it could not be loaded, or there is none for these rules). */
    noLevel: 'Die Spiele dieser Stufe fehlen gerade. Dieses Spiel ist zufällig, kann also auch leichter oder schwerer sein.',
    nextGame: 'Gilt ab dem nächsten Spiel.',
    newerData:
      'Deine gespeicherten Daten stammen aus einer neueren Version. Diese Version ändert sie nicht – Spielstände und Einstellungen werden gerade nicht gespeichert.',
  },

  settings: {
    title: 'Einstellungen',
    gameOptions: (game: string): string => `${game}: Spielregeln`,
    appliesNext: 'Gilt ab dem nächsten Spiel.',
    autoPlay: 'Karten automatisch auf die Ablagen legen',
    autoPlayChoices: { off: 'Aus', safe: 'Wenn sicher', always: 'Immer' },
    autoPlayNote: '„Wenn sicher“ legt nur Karten ab, die du im Spiel nicht mehr brauchst. In FreeCell gilt „Immer“ wie „Wenn sicher“: Abgelegte Karten kommen dort nicht zurück. In Spider kommen fertige Folgen immer von selbst auf die Ablage.',
    tap: 'Antippen einer Karte',
    tapChoices: { move: 'Bewegt sie automatisch', select: 'Auswählen, dann Ziel antippen' },
    /** Shown under "Antippen" when the quick games are installed (GameModule.ownTap). */
    tapNote: 'In TriPeaks, Golf und Pyramide spielt Antippen die Karte immer sofort. Passen in Pyramide mehrere Karten, tippst du danach die zweite an.',
    /** Appended to autoPlayNote when the quick games are installed. */
    autoPlayQuickNote: 'TriPeaks, Golf und Pyramide legen nichts automatisch ab.',
    autoComplete: '„Automatisch ablegen“ anbieten, wenn sicher gewonnen',
    /** GlobalSettings.intros (Kurze Einführung). */
    intros: 'Kurze Einführung beim ersten Start',
    introsNote: 'Erklärt Ziel und Regeln, wenn du ein Spiel zum ersten Mal öffnest. Im Spiel jederzeit über Menü → „So geht’s“.',
    leftHanded: 'Linkshänder-Modus (Spielfeld gespiegelt)',
    sound: 'Töne',
    // Web Audio on Android plays on the media stream: the ringer's silent mode does not mute it
    soundNote: 'Selbst erzeugte, leise Klänge für Karten, Ablagen und den Gewinn. Sie folgen der Medienlautstärke deines Handys und sind auch im Lautlos-Modus zu hören.',
    noSound: 'Dieser Browser kann keine Töne erzeugen.',
    volume: 'Lautstärke',
    volumeValue: (pct: number): string => `${pct} Prozent`,
    vibration: 'Vibration',
    vibrationChoices: { off: 'Aus', light: 'Leicht', normal: 'Normal', strong: 'Stark' },
    noVibration: 'Dieses Gerät oder dieser Browser kann nicht vibrieren.',
    feedbackNote: 'Im Energiesparmodus oder bei „Nicht stören“ kann die Vibration ausbleiben.',
    on: 'An',
    off: 'Aus',
    close: 'Fertig',
    groupLook: 'Darstellung',
    groupCards: 'Karten',
    groupPlay: 'Steuerung',
    groupFeedback: 'Ton und Vibration',
    groupAbout: 'Über diese App',
    theme: 'Design',
    animation: 'Animationen',
    animationChoices: { normal: 'Normal', reduced: 'Reduziert', off: 'Aus' },
    animationNote: '„Reduziert“: Karten springen statt zu fliegen, nur kurze Überblendungen. Folgt auch der Einstellung „Animationen entfernen“ deines Geräts.',
    scheme: 'Hell oder dunkel',
    schemeChoices: { system: 'System', light: 'Hell', dark: 'Dunkel' },
    schemeNote: (dark: string, light: string): string => `„System“ folgt der Einstellung deines Geräts. Dunkel heißt „${dark}“, hell heißt „${light}“.`,
    cardLabels: 'Beschriftung',
    // non-breaking spaces (\u00a0): the letters never wrap apart on narrow phones
    cardLabelChoices: { de: 'Deutsch (B,\u00a0D,\u00a0K)', intl: 'International (J,\u00a0Q,\u00a0K)' },
    largePrint: 'Großdruck',
    largePrintNote: 'Größere, fettere Werte und ein großes Kartensymbol auf den Zahlenkarten. Die offenen Karten liegen weiter auseinander.',
    suitColors: 'Farben der Kartensymbole',
    suitColorChoices: { two: '2\u00a0Farben', international: '4\u00a0Farben', tournament: 'Turnierbild' },
    suitColorNote: '4 Farben: Karo blau, Kreuz grün. Turnierbild (wie beim Skat-Turnier): Pik grün, Karo gelb-braun.',
    aboutButton: 'Über & Lizenzen',
    aboutText: 'Solitär ohne Werbung und ohne Konto. Alle Daten bleiben auf deinem Gerät.',
  },

  /**
   * "Kurze Einführung" (src/app/intro): goal and a few bullets per game id. U+2019 apostrophes,
   * German quotes „…“.
   */
  intro: {
    title: (game: string): string => `So geht’s: ${game}`,
    goal: 'Ziel:',
    ok: 'Los geht’s',
    later: 'Diese Hilfe findest du jederzeit im Menü unter „So geht’s“.',
    games: {
      klondike: {
        goal: 'Lege alle Karten nach Farben geordnet von Ass bis König auf die vier Ablagen.',
        bullets: [
          'In den Spalten legst du absteigend und abwechselnd rot und schwarz an, zum Beispiel eine rote 9 auf eine schwarze 10.',
          'Auf eine leere Spalte passt nur ein König.',
          'Tippe auf den Stapel für neue Karten. Ist er leer, tippe noch einmal, um ihn umzudrehen (so oft es die Spielregeln erlauben).',
          'Antippen legt eine Karte an die beste Stelle. Ziehen geht auch.',
        ],
      },
      freecell: {
        goal: 'Lege alle Karten nach Farben geordnet von Ass bis König auf die vier Ablagen.',
        bullets: [
          'Alle Karten liegen offen. Fast jede Partie ist lösbar.',
          'In den Spalten legst du absteigend und abwechselnd rot und schwarz an.',
          'Jede freie Zelle oben nimmt eine Karte auf. Auf eine leere Spalte passt jede Karte.',
          'Mehrere Karten auf einmal ziehst du nur, wenn genug Zellen oder Spalten frei sind.',
        ],
      },
      spider: {
        goal: 'Bilde in den Spalten Folgen vom König bis zum Ass in einer Farbe. Fertige Folgen räumen sich selbst ab.',
        bullets: [
          'Du legst absteigend an, egal in welcher Farbe. Zusammen ziehen lassen sich nur Karten einer Farbe.',
          'Auf eine leere Spalte passt jede Karte.',
          'Tippe auf den Stapel, um auf jede Spalte eine Karte auszuteilen. Dafür darf keine Spalte leer sein.',
        ],
      },
      yukon: {
        goal: 'Lege alle Karten nach Farben geordnet von Ass bis König auf die vier Ablagen.',
        bullets: [
          'Du darfst jede offene Karte bewegen, auch mitten aus einer Spalte. Alles, was auf ihr liegt, zieht mit – egal in welcher Reihenfolge.',
          'Sie passt auf die nächsthöhere Karte, abwechselnd rot und schwarz, etwa eine rote 9 auf eine schwarze 10.',
          'Auf eine leere Spalte passt nur ein König, mit allem, was auf ihm liegt.',
          'Einen Stapel gibt es nicht. Verdeckte Karten drehen sich um, sobald sie frei liegen.',
        ],
        variants: {
          classic: 'Schwerer ist die Spielart Russisch: im Menü unter „Einstellungen“.',
          russian: 'Spielart Russisch: Hier passt statt rot auf schwarz nur dieselbe Farbe, zum Beispiel Herz 9 auf Herz 10.',
        },
      },
      tripeaks: {
        goal: 'Räume alle Karten der drei Gipfel ab.',
        bullets: [
          'Tippe eine freie Karte an (auf ihr liegt keine andere), die einen Wert höher oder niedriger ist als die offene Karte unten. Sie wird zur neuen offenen Karte.',
          'Ass und König schließen aneinander an (änderbar in den Spielregeln).',
          'Geht nichts mehr, tippe auf den Stapel. Lange Ketten ohne neue Stapelkarte bringen mehr Punkte.',
        ],
      },
      golf: {
        goal: 'Räume alle sieben Spalten ab.',
        bullets: [
          'Tippe die unterste Karte einer Spalte an, wenn sie einen Wert höher oder niedriger ist als die offene Karte unten.',
          'Ass und König schließen aneinander an (änderbar in den Spielregeln).',
          'Geht nichts mehr, tippe auf den Stapel.',
          'Je weniger Karten in den Spalten liegen bleiben, desto besser. Räumst du alle ab, zählt jede Karte im Stapel als Minuspunkt.',
        ],
      },
      pyramid: {
        goal: 'Räume die Pyramide ab.',
        bullets: [
          'Zwei freie Karten, die zusammen 13 ergeben, verschwinden. Bube zählt 11, Dame 12. Ein König geht allein.',
          'Frei ist eine Karte, auf der keine andere mehr liegt. Auch die offene Karte neben dem Stapel und die oberste Karte des Abwurfstapels sind frei.',
          'Tippe auf den Stapel für eine neue Karte. Wie oft du ihn umdrehen darfst, stellst du in den Spielregeln ein.',
        ],
      },
    } as Readonly<Record<string, IntroText>>,
  },

  /** "Erfolge" (src/achievements, src/app/achievements): texts per id (catalogue.ts). */
  achievements: {
    title: 'Erfolge',
    count: (a: number, n: number): string => `${a} von ${n} erreicht`,
    general: 'Allgemein',
    unlockedOn: (date: string): string => `Erreicht am ${date}`,
    earlier: 'Aus früheren Spielen',
    locked: 'Noch offen',
    progress: (have: number, need: number): string => `${have} von ${need}`,
    bestChain: (n: number): string => `Längste Kette bisher: ${n}`,
    bestTime: (time: string): string => `Bestzeit bisher: ${time}`,
    note: 'Erfolge sind nur für dich. Sie laufen nicht ab, du kannst sie in Ruhe sammeln.',
    close: 'Schließen',
    stripOne: (title: string): string => `Neuer Erfolg: ${title}`,
    stripMany: (n: number): string => `${n} neue Erfolge`,
    stripShow: 'Erfolge',
    stripShowAria: 'Erfolge ansehen',
    /** The tag on achievements unlocked just now (the view opened from the strip). */
    fresh: 'Neu',
    launcherLabel: 'Erfolge',
    launcherCount: (a: number, n: number): string => `${a} von ${n}`,
    launcherAria: (a: number, n: number): string => `Erfolge: ${a} von ${n} erreicht`,
    summaryTitle: 'Neu: Erfolge',
    summaryText: (a: number, n: number): string => `Mit deinen bisherigen Spielen hast du schon ${a} von ${n} Erfolgen erreicht.`,
    summaryShow: 'Ansehen',
    summaryClose: 'Schließen',
    itemAria: (title: string, status: string): string => `${title}. ${status}`,
    items: {
      'first-win': { title: 'Erster Sieg', desc: 'Gewinne ein Spiel.' },
      'wins-25': { title: 'Eingespielt', desc: 'Gewinne insgesamt 25 Spiele.' },
      'wins-100': { title: 'Hundert Siege', desc: 'Gewinne insgesamt 100 Spiele.' },
      'all-games': { title: 'Rundreise', desc: 'Gewinne jedes Spiel der Sammlung mindestens einmal.' },
      'no-help': { title: 'Ohne Netz', desc: 'Gewinne einen Klassiker, ohne „Zurück“ oder einen Tipp zu nutzen.' },
      'days-10': { title: 'Stammgast', desc: 'Gewinne an 10 verschiedenen Tagen.' },
      'klondike-win': { title: 'Goldrausch', desc: 'Gewinne Klondike.' },
      'klondike-draw3': { title: 'Drei auf einmal', desc: 'Gewinne Klondike mit 3 Karten vom Stapel.' },
      'klondike-fast': { title: 'Flinke Finger', desc: 'Gewinne Klondike in weniger als 3 Minuten.' },
      'freecell-win': { title: 'Freie Bahn', desc: 'Gewinne FreeCell.' },
      'freecell-10': { title: 'Zellenkunde', desc: 'Gewinne FreeCell zehnmal.' },
      'freecell-2cells': { title: 'Mit wenig Platz', desc: 'Gewinne FreeCell mit nur 2 freien Zellen.' },
      'spider-win': { title: 'Erstes Netz', desc: 'Gewinne Spider.' },
      'spider-2': { title: 'Zweifarbig', desc: 'Gewinne Spider mit 2 Farben.' },
      'spider-4': { title: 'Vierfarbig', desc: 'Gewinne Spider mit 4 Farben.' },
      'yukon-win': { title: 'Am Yukon', desc: 'Gewinne Yukon.' },
      'yukon-10': { title: 'Goldgräber', desc: 'Gewinne 10 Partien Yukon.' },
      'yukon-russian': { title: 'Russische Schule', desc: 'Gewinne Yukon in der Spielart Russisch.' },
      'tripeaks-win': { title: 'Gipfelstürmer', desc: 'Räume in TriPeaks alle drei Gipfel ab.' },
      'tripeaks-chain': { title: 'Lange Kette', desc: 'Spiele in TriPeaks eine Kette aus 10 Karten.' },
      'golf-win': { title: 'Eingelocht', desc: 'Räume in Golf alle sieben Spalten ab.' },
      'golf-under': { title: 'Unter Par', desc: 'Räume in Golf alle Spalten ab, während noch mindestens 3 Karten im Stapel liegen.' },
      'golf-round': { title: 'Neun Löcher', desc: 'Spiele eine Runde Golf über 9 Löcher zu Ende.' },
      'pyramid-win': { title: 'Ganz oben', desc: 'Räume die Pyramide ab.' },
      'pyramid-pass1': { title: 'Im ersten Anlauf', desc: 'Räume die Pyramide ab, ohne den Stapel umzudrehen.' },
    } as Readonly<Record<string, { title: string; desc: string }>>,
  },

  /** Theme names (src/app/theme.ts): the theme and its dark / light variant. */
  themes: {
    kiefer: { label: 'Kiefer', dark: 'Kiefer', light: 'Salbei' },
  },

  about: {
    title: 'Über & Lizenzen',
    version: (v: string): string => `Version ${v}`,
    privacyTitle: 'Datenschutz',
    privacy: [
      'Die App läuft komplett offline, sobald sie einmal geladen ist.',
      'Keine Werbung, kein Konto, keine Anmeldung.',
      'Spielstände, Statistik und Einstellungen bleiben auf deinem Gerät. Die App sendet nichts ins Internet und nutzt keine Analyse- oder Tracking-Dienste.',
    ],
    artTitle: 'Gestaltung',
    art: 'Kartenbilder, Bildkarten-Motive, Kartenrückseite, Symbole und Animationen sind eigene Gestaltung.',
    fontsTitle: 'Schriften',
    fontsIntro: 'Die App bringt diese Schriften mit. Sie stehen unter der SIL Open Font License 1.1 und wurden für die App auf die benötigten Zeichen verkleinert.',
    fontUse: { ranks: 'Kartenwerte', large: 'Kartenwerte im Großdruck', headings: 'Überschriften' },
    license: 'Lizenz: SIL Open Font License 1.1',
    showLicense: 'Lizenztext anzeigen',
    close: 'Schließen',
  },

  stats: {
    title: 'Statistik',
    /** Label of the game switch (more than one game). */
    game: 'Spiel',
    all: 'Gesamt',
    allNote: 'inkl. frühere Spiele',
    legacy: 'Frühere Spiele',
    legacyNote: 'Aus der bisherigen App übernommen. Diese Spiele lassen sich nicht nach 1 oder 3 Karten trennen.',
    empty: 'Noch keine Spiele in dieser Variante.',
    played: 'Gespielt',
    won: 'Gewonnen',
    rate: 'Quote',
    streak: 'Serie',
    bestStreak: 'Beste Serie',
    bestTime: 'Bestzeit',
    fewestMoves: 'Wenigste Züge',
    avgTime: 'Ø Zeit',
    bestScore: 'Beste Punkte',
    /** Result games (GameModule.result). */
    bestResult: 'Bestes Ergebnis',
    avgResult: 'Ø Ergebnis',
    rounds: 'Runden',
    bestRound: 'Beste Runde',
    none: '–',
    close: 'Schließen',
    /** Second action of the Statistik sheet: the achievements view. */
    achievements: 'Erfolge',
  },
  /**
   * Static pages outside the app bundle (they cannot import this file, so
   * tests/unit/static-pages.test.ts checks that they contain exactly these texts):
   * public/klondike/index.html (old deep link) and deploy/next/index.html (retired beta).
   */
  staticPages: {
    klondikeMoved: 'Klondike ist umgezogen.',
    klondikeLink: 'Weiter zu Klondike',
    nextRetired: 'Die Testversion ist beendet. Die Solitär Kollektion läuft jetzt unter der Hauptadresse.',
    nextLink: 'Zur Solitär Kollektion',
    /** index.html boot watchdog: the app's scripts could not be loaded (offline in the middle of the switch). */
    bootFailed: 'Die neue Version ist noch nicht vollständig geladen. Bitte die App einmal mit Internetverbindung öffnen.',
    bootReload: 'Neu laden',
  },
};

export type Strings = typeof de;
