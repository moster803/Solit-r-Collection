# Solitär Kollektion

Kartenspiele fürs Handy – ohne Werbung, ohne Konto, ohne Internetzwang.
Alles sind statische Dateien (HTML, CSS, JavaScript ohne Abhängigkeiten).
Ein Service Worker legt sie beim ersten Aufruf im Cache ab, danach läuft die Sammlung komplett offline.

## Spiele

| Spiel | Ordner | Stand |
|---|---|---|
| Klondike | `klondike/` | spielbar: 1 oder 3 Karten ziehen, Rückgängig, Tipp, automatisches Ablegen, Statistik, Spielstand wird gespeichert |

## Auf dem Handy installieren

1. Die GitHub-Pages-Adresse des Repos in Samsung Internet oder Chrome öffnen.
2. Browser-Menü → „Zum Startbildschirm hinzufügen“ bzw. „App installieren“.
3. Fertig – die App startet ab jetzt auch ohne Netz.

## Aufbau

```
index.html             Startseite der Sammlung
klondike/index.html    Klondike (alles in einer Datei)
manifest.webmanifest   App-Manifest (Name, Farben, Icons)
sw.js                  Service Worker für den Offline-Betrieb
icons/                 App-Icons
```

## Ein neues Spiel hinzufügen

1. Ordner anlegen, z. B. `spider/index.html`.
2. Im Spiel `../manifest.webmanifest` verlinken und `../sw.js` registrieren (siehe `klondike/index.html`).
3. Eine Kachel in `index.html` ergänzen.
4. Die neuen Dateien in `FILES` in `sw.js` eintragen und `VERSION` erhöhen.

Spielstände liegen im `localStorage` des Browsers, je Spiel mit eigenem Präfix (z. B. `klondike.game`).

## Lokal testen

```bash
python3 -m http.server 8000
```

Dann <http://localhost:8000/> öffnen.
