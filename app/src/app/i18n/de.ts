/**
 * All German UI strings (informal "du"). Structure is shared with future locales:
 * `en.ts` must export an object of type `Strings`.
 *
 * Wording rules (see app/README.md): "Keine sinnvollen Züge mehr" (never "verloren"),
 * "Stapel umdrehen" (never "mischen"), foundations are "Ablagen".
 */

const fmtTime = (ms: number): string => {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

export const de = {
  lang: 'de',
  appName: 'Solitär Kollektion',
  appNameBeta: 'Solitär Kollektion (Test)',
  fmtTime,
  fmtInt: (n: number): string => n.toLocaleString('de-DE'),
  fmtPercent: (x: number): string => `${Math.round(x * 100)} %`,

  launcher: {
    title: 'Solitär Kollektion',
    testBadge: 'Test',
    subtitle: 'Kartenspiele ohne Werbung, ohne Konto, offline spielbar.',
    betaNote:
      'Testversion: Deine Spielstände und Statistik hier sind eine Kopie und getrennt von der bisherigen App. Die bisherige App bleibt unverändert.',
    play: 'Spielen',
    resume: 'Weiterspielen',
    newGame: 'Neues Spiel',
    resumeInfo: (moves: number, ms: number): string => `Laufende Partie: ${moves} ${moves === 1 ? 'Zug' : 'Züge'}, ${fmtTime(ms)}`,
    stats: 'Statistik',
    settings: 'Einstellungen',
    about: 'Über & Lizenzen',
    footer: 'Läuft komplett offline. Keine Werbung, kein Konto, keine Daten verlassen das Gerät.',
    version: (v: string): string => `Version ${v}`,
  },

  hud: {
    time: 'Zeit',
    moves: 'Züge',
    score: 'Punkte',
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
    menu: 'Menü',
    menuLabel: 'Menü öffnen',
  },

  board: {
    label: 'Spielfeld',
    autoComplete: 'Automatisch ablegen',
  },

  menu: {
    dealNumber: (n: string): string => `Spiel Nr. ${n}`,
    newGame: 'Neues Spiel',
    restart: 'Partie neu starten',
    settings: 'Einstellungen',
    stats: 'Statistik',
    home: 'Alle Spiele',
    fullscreen: 'Vollbild',
    close: 'Schließen',
    offline: 'Läuft komplett offline. Keine Werbung, kein Konto, keine Daten verlassen das Gerät. Der Spielstand wird automatisch gespeichert.',
    fullscreenUnsupported: 'Vollbild wird hier nicht unterstützt.',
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
    undo: 'Zug zurücknehmen',
    restart: 'Partie neu starten',
    newGame: 'Neues Spiel',
    look: 'Weiter ansehen',
  },

  win: {
    title: 'Geschafft!',
    summary: (ms: number, moves: number): string => `${fmtTime(ms)} Minuten, ${moves} Züge`,
    score: (n: number): string => `${n.toLocaleString('de-DE')} Punkte`,
    newBestTime: 'Neue Bestzeit!',
    newFewestMoves: 'So wenige Züge wie noch nie!',
    restarted: 'Wiederholung – zählt nicht für Rekorde.',
    newGame: 'Neues Spiel',
    home: 'Alle Spiele',
  },

  hint: {
    draw: 'Karte vom Stapel ziehen',
    recycle: 'Stapel umdrehen – tippe auf den leeren Stapel',
    noPasses: 'Keine Durchgänge mehr – der Stapel kann nicht mehr umgedreht werden.',
    none: 'Kein Tipp gefunden – probier es selbst weiter.',
  },

  toast: {
    noMove: 'Diese Karte kann gerade nirgendwohin.',
    offlineReady: 'Bereit für offline – du kannst ohne Internet spielen.',
    updateAvailable: 'Neue Version verfügbar',
    update: 'Aktualisieren',
    later: 'Später',
    restoredWithoutUndo: 'Spielstand wiederhergestellt (ohne Zug-Verlauf).',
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
    autoPlayNote: '„Wenn sicher“ legt nur Karten ab, die du im Spiel nicht mehr brauchst.',
    tap: 'Antippen einer Karte',
    tapChoices: { move: 'Bewegt sie automatisch', select: 'Auswählen, dann Ziel antippen' },
    autoComplete: '„Automatisch ablegen“ anbieten, wenn sicher gewonnen',
    leftHanded: 'Linkshänder-Modus (Stapel rechts)',
    sound: 'Ton',
    haptics: 'Vibration',
    comingLater: 'kommt in einer späteren Version',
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
    largePrintNote: 'Größere, fettere Werte, ohne Bild in der Kartenmitte. Die offenen Karten liegen weiter auseinander.',
    suitColors: 'Farben der Kartensymbole',
    suitColorChoices: { two: '2\u00a0Farben', international: '4\u00a0Farben', tournament: 'Turnierbild' },
    suitColorNote: '4 Farben: Karo blau, Kreuz grün. Turnierbild (wie beim Skat-Turnier): Pik grün, Karo gelb-braun.',
    aboutButton: 'Über & Lizenzen',
    aboutText: 'Solitär ohne Werbung und ohne Konto. Alle Daten bleiben auf deinem Gerät.',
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
    none: '–',
    close: 'Schließen',
  },
};

export type Strings = typeof de;
