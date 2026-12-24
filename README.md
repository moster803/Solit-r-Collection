# Solitär Kollektion

Kartenspiele fürs Handy – ohne Werbung, ohne Konto, ohne Internetzwang. Sieben Spiele: Klondike, FreeCell, Spider,
Yukon, TriPeaks, Golf und Pyramide. Einmal geöffnet, läuft alles offline; als App installierbar.

Adresse: <https://moster803.github.io/solit-r-collection/>

## Aufbau

```
app/        die App (TypeScript + Vite, ohne Framework): Quellcode, Tests, Bau- und Veröffentlichungsskript
            → app/README.md
docs/       Pläne und Analysen (docs/ROADMAP.md: Phasen und Stand)
legacy/     die erste App (nur Klondike), unverändert aufbewahrt für einen Rückfall → legacy/README.md
.github/    CI (Prüfen, Testen, Bauen) und Veröffentlichung auf GitHub Pages (deploy.yml)
```

## Veröffentlichung

Jeder Push auf `main` baut die App (`APP_CHANNEL=stable`) und veröffentlicht sie an der Hauptadresse
(`.github/workflows/deploy.yml`). Eine installierte App bekommt neue Versionen über den Hinweis
„Neue Version verfügbar – Aktualisieren“.

Die frühere App (nur Klondike) lief bis zum Umstieg an derselben Adresse. Eine damals installierte App wird beim
nächsten Öffnen von selbst zur neuen; laufende Partie, Statistik und Einstellung „1 oder 3 Karten“ werden
übernommen. Rückfall auf die alte App: in GitHub unter Actions → Deploy → „Run workflow“ die Fassung `alt` wählen.
Einzelheiten: `app/README.md`, Abschnitt „Channels, deploy and rollback“.
