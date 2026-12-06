# Fahrplan: Solitär-Sammlung

Ziel: eine Kartenspiel-Sammlung fürs Handy, die mindestens so gut ist wie die großen kommerziellen Apps und in den wichtigen Punkten besser. Sie läuft komplett offline, zeigt keine Werbung, braucht kein Konto, sammelt keine Daten und startet sofort. Alle Funktionen sind frei verfügbar: Tagesaufgaben samt Archiv, alle Designs und lösbare Spiele.

Die ausführlichen Analysen, auf denen dieser Plan beruht, liegen in [`docs/analyse/`](analyse/):

| Datei | Inhalt |
|---|---|
| `audit.md` | Fehler im aktuellen Code |
| `funktionsvergleich.md` | Vergleich mit anderen Apps |
| `architektur.md` | Technische Grundlage |
| `design.md` | Design und Bedienung |
| `spielekatalog.md` | Weitere Spiele |
| `kritik-am-plan.md` | Gegenprüfung dieses Plans |

---

## Stand der Phasen

| Phase | Inhalt | Stand |
|---|---|---|
| 0 | Bestätigte Fehler in der jetzigen App beheben | fertig, live |
| 1a | Neues Fundament: Spielkern, Klondike darauf, Tests, Testversion unter `/next/` | fertig, live unter `/next/` |
| 1b | Neues Design und Animationen | fertig, live unter /next/ (mit Bildkarten Variante A) |
| 2 | Komfort, Feinschliff von Bedienung und Optik, Umstieg auf die Hauptadresse | Teil 1 live unter /next/ (Töne, Vibration, neue Startseite, App-Symbol); Umstieg erst nach Test auf dem Handy |
| 3 | Lösbare Spiele, Tagesaufgabe, Punkte-Modi, Statistik, weitere Designs | offen |
| 4 | FreeCell | live unter /next/ (klassische Spielnummern 1–1.000.000 mit "Spiel wählen", 4/3/2 freie Zellen, Mehrfachzüge, Tipps vom Löser im Hintergrund, "nicht lösbar"-Hinweis); Test auf dem Handy steht aus |
| 5 | Spider (1, 2 oder 4 Farben) | live unter /next/ (Spielnummern 1–1.000.000, 1/2/4 Farben, fertige Folgen wandern von selbst auf die Ablage, Austeilen Spalte für Spalte, Hinweise wenn Austeilen oder ein gemischter Lauf nicht geht, Tipps ohne Blick auf verdeckte Karten, große Kartenecken auf schmalen Handys, optional Punkte); Test auf dem Handy steht aus |
| 6 | Schnelle Spiele: TriPeaks, Golf, Pyramide | fertig auf dem Branch (Spielnummern 1–1.000.000, ein Tippen spielt die Karte, Ketten mit Anzeige "Kette n" und Punkten, Paare zu 13 in der Pyramide mit Auswahl bei zwei Partnern, Tipps ohne Blick auf verdeckte Karten, genaues Spielende mit "Keine Züge mehr", Ergebnisse und Bestwerte in der Statistik, Rundlauf König–Ass als Standard, klassische Regeln wählbar, Golf auf Wunsch als Runde über 9 Löcher mit Wertungskarte, Startseite mit den Bereichen "Klassiker" und "Schnelle Spiele"); Test auf dem Handy steht aus |
| 7 | Weitere Spiele, Erfolge, Bedienung mit Screenreader und Tastatur | offen |

---

## Phase 0: Reparatur der jetzigen App

Die Klondike-Regeln selbst sind korrekt. Die Analyse hat aber echte Fehler gefunden:

- **Kaputter Spielstand:** Ein kaputter oder veralteter Spielstand führt zu einem leeren Spielfeld. Er wird jetzt geprüft, im Zweifel beginnt ein neues Spiel.
- **Versehentliches neues Spiel:** „Neues Spiel“ und „Partie neu starten“ löschen eine laufende Partie jetzt nur nach einer Rückfrage.
- **Automatisches Ablegen** lief im neuen Spiel weiter. Es wird jetzt sauber abgebrochen.
- **Ungültige Züge beim Ziehen:** Kam während des Ziehens eine zweite Eingabe dazu (zweiter Finger, Knopf, Taste), konnten ungültige Züge entstehen. Jedes Ziehen wird jetzt abgebrochen, sobald sich der Spielstand ändert.
- **Ablagen:** Ein Tipp auf eine Karte in einer Ablage (Zielstapel) holt sie nicht mehr aufs Spielfeld zurück.
- **Gewonnen-Fenster:** Es erscheint nicht mehr über einem neuen Spiel.
- **Querformat:** Karten werden nicht mehr bis zur Unlesbarkeit zusammengeschoben.
- **Updates** kommen zuverlässig an, auch wenn die installierte App lange im Hintergrund offen bleibt.
- **Kleinigkeiten:**
  - Tastenkürzel sind gesperrt, solange ein Menü offen ist.
  - Zoomen ist wieder erlaubt.
  - Der Tipp-Knopf sagt „Stapel umdrehen“ statt „mischen“ und meldet „Keine sinnvollen Züge mehr“.
  - Die Serie wird in der Statistik angezeigt.
  - Eine neu gestartete Partie zählt nicht als Bestzeit.
- **Vorbereitung für später:** Der Spielstand bekommt eine Versionsnummer. Der Offline-Dienst ignoriert die künftige Testversion unter `/next/`.

## Phase 1a: Neues Fundament

### Technik
- **TypeScript + Vite**, automatisch geprüft und getestet bei jedem Hochladen.
- **Ein gemeinsamer Spielkern** für alle Spiele: Karten, Mischen mit Spielnummer, Rückgängig *und* Wiederholen, Tipps, automatisches Ablegen, Speichern, Statistik.
- **Pro Spiel nur ein Regelpaket.** Neue Spiele dauern dadurch eine Sitzung statt einer Woche.
- **Eigener Speicherbereich** (`solitaire/…`), weil sich alle GitHub-Seiten eines Kontos den Browserspeicher teilen. Ein kaputter Spielstand bringt die App nie wieder zum Absturz.

### Daten aus der alten Version
- Alte Daten werden nur gelesen und kopiert, die Originale bleiben als Rückfall erhalten.
- Die alte Statistik lässt sich nicht nachträglich nach 1 oder 3 Karten trennen. Sie erscheint als „frühere Spiele“.

### Bedienung
- Tippen wählt automatisch das beste Ziel. Alternativ: erst tippen zum Auswählen, dann aufs Ziel tippen.
- Automatisch auf die Ablage legen, einstellbar: aus, nur sicher, immer.
- Gezogene Karten schweben leicht über dem Finger. Gültige Ziele leuchten auf, und die Trefferflächen sind großzügig.
- Eigenes Layout für Hochformat, Querformat und Tablet.
- Die Android-Zurück-Taste schließt Menüs.
- Linkshänder-Modus.

### Testversion
- Sie erscheint unter `…/Solit-r-Collection/next/` mit eigenem App-Namen „Solitär (Test)“. Die jetzige App bleibt unberührt.
- Das Aussehen ist zunächst wie heute. Das neue Design kommt in Phase 1b.

## Phase 1b: Neues Design
- **Standard-Design** nach deiner Wahl, siehe die Entscheidungen weiter unten.
- **Kartenbilder:** eigene Bildkarten-Motive als Grafik, gut lesbare große Werte und eine neue Rückseite.
- **Animationen:** Karte hebt sich beim Anfassen, rastet per Magnet ein, eine Austeil-Animation, eine Umdreh-Animation, ein Puls beim Ablegen und eine eigene Siegesanimation.
- **Zusätzliche Kartenoptionen:** Großdruck-Karten, ein 4-Farben-Deck, und die Kartenbeschriftung wählbar zwischen B/D/K (wie bisher) und J/Q/K.
- **Lizenzen:** Schriften werden mitgeliefert, mit Lizenzdateien und einer Seite „Über / Lizenzen“.

## Phase 2: Komfort und Umstieg
- **Neue Startseite:** „Weiterspielen“ mit Mini-Vorschau, Spielkacheln mit Gewinnquote.
- **Töne** (selbst erzeugt, standardmäßig aus) und **Vibration** in mehreren Stufen.
- **Bildschirm bleibt an**, abschaltbar.
- **Sicherung als Datei** exportieren und importieren. Damit ziehst du beim Handywechsel ohne Konto um.
- **Umstieg:**
  - Die neue App ersetzt die alte unter der normalen Adresse. Deine Daten werden übernommen.
  - `klondike/` leitet weiter, damit alte Lesezeichen funktionieren.
  - Die Testversion unter `/next/` wird abgemeldet.
- **Vorher:**
  - Test auf deinem echten Samsung: Samsung Internet, installierte App, Zurück-Wischgeste, Dunkelmodus.
  - Name und Logo der App festlegen, denn eine spätere Änderung benennt das installierte Symbol erneut um.

## Phase 3: Fair spielen und Motivation (größere Phase)

### Nur lösbare Spiele
- Die Spielnummern werden vorab berechnet und mitgeliefert, deshalb funktioniert das offline.
- „Lösbar“ heißt: mit perfektem Spiel und Kenntnis aller Karten. Verlieren kannst du trotzdem.
- Stufen wie leicht, mittel und schwer sind optional.

### Tagesaufgabe
- Monatskalender mit Häkchen und Serie.
- Das komplette Archiv ist frei spielbar.

### Spielnummern
- Eine Spielnummer eingeben, um eine bestimmte Partie zu spielen.
- Eine Partie per Link teilen, ganz ohne Server.

### Punkte-Modi
- Standard, Kassen-Modus (Einsatz pro Spiel, Gewinn pro Karte, Kontostand über mehrere Spiele) oder ganz ohne Punkte.
- Durchgänge durch den Stapel: 1, 3 oder unbegrenzt.

### Statistik
- Quote, Bestzeit, wenigste Züge, Durchschnitt, Serien und der Verlauf der letzten 30 Spiele.

### Zusätzliche Designs
- Zwei weitere Designs, jeweils hell, dunkel oder wie das System.

Der Löser für Klondike ist der aufwendigste Teil. Er wird eventuell zuerst an FreeCell erprobt, weil dort das Lösen einfach und schnell ist.

## Phase 4–7: Weitere Spiele

| Phase | Spiel | Was neu dazukommt |
|---|---|---|
| 4 | **FreeCell** | Freie Zellen, Mehrfachzüge. Fast jedes Spiel ist lösbar, der Löser läuft direkt auf dem Handy. |
| 5 | **Spider** (1, 2 oder 4 Farben) | Zwei Kartendecks, 10 Reihen, fertige Folgen verschwinden automatisch. Lösbare Listen für 4 Farben sind ein Zusatzziel. |
| 6 | **TriPeaks, Golf, Pyramide** | Schnelle Spiele für 2–5 Minuten. Golf mit klassischer 9-Loch-Wertung. |
| 7 | **Yukon, Skorpion oder Spiderette** | Dazu Erfolge, Bedienung mit Screenreader und Tastatur und eine kurze Einführung beim ersten Start. |

Später möglich: Canfield, Easthaven, Simple Simon, Aces Up, Baker's Dozen und weitere, siehe `analyse/spielekatalog.md`.

---

## Vorschläge zur Auswahl

Diese Ideen sind kein Muss. Such dir aus, was dir gefällt.

| Idee | Warum |
|---|---|
| Knopf „Ist das noch lösbar?“ (Ja / Nein / Unklar) | Du weißt, ob sich Weiterspielen lohnt. So genutzte Partien werden in der Statistik als „mit Hilfe“ markiert. |
| Tipp mit Vorschau | Eine halbdurchsichtige Karte zeigt den Zug, statt nur zu leuchten. |
| Zen-Modus | Zeit und Züge werden ausgeblendet. Nur entspannen. |
| Ansteigende Töne beim Ablegen | Ein wachsender Stapel spielt eine Tonleiter. Automatisches Ablegen wird zur kleinen Melodie. |
| Leichte Neigung der Karte beim Ziehen | Fühlt sich an wie echte Karten. |
| Stapel unten | Nachziehstapel und Ablage liegen in Daumennähe, gut auf großen Handys. |
| Eigenes Foto als Tischhintergrund | Bleibt nur auf deinem Gerät. |
| Spielnummer teilen | Ihr spielt dieselbe Partie und vergleicht Zeiten, ohne Server. |
| Abzeichen ohne Druck | Zum Beispiel „ohne Rückgängig gewonnen“ oder „unter 2 Minuten“. Keine Münzen, keine Energie, keine Benachrichtigungen. |
| Turnier-Farben | Kreuz schwarz, Pik grün, Herz rot, Karo orange. Weniger Verwechslungen. |
| Eigener App-Name und eigenes Logo | Wirkt fertiger und klar eigenständig. |

## Getroffene Entscheidungen

| Thema | Entscheidung |
|---|---|
| Standard-Design | „Kiefer“ (dunkel) mit hellem „Salbei“, folgt dem Dunkelmodus des Handys |
| Bildkarten | Variante A „Klassisch modern“ mit passender Rückseite (Rautengitter mit Rosette) |
| App-Name | „Solitär Kollektion“ |
| Veröffentlichung | Über GitHub Actions; neue Version unter `/next/`, bisherige App an der Hauptadresse |
| Reihenfolge | Erst Funktion und Optik optimieren und Komfort (Phase 2), darauf aufbauend die weiteren Spiele: FreeCell, dann Spider |

