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
| 1a | Neues Fundament: Spielkern, Klondike darauf, Tests, Testversion unter `/next/` | fertig, live an der Hauptadresse (bis zum Umstieg unter `/next/`) |
| 1b | Neues Design und Animationen | fertig, live an der Hauptadresse (mit Bildkarten Variante A) |
| 2 | Komfort, Feinschliff von Bedienung und Optik, Umstieg auf die Hauptadresse | Umstieg fertig, live an der Hauptadresse: die installierte App wird beim nächsten Öffnen von selbst zur neuen Solitär Kollektion, mit laufender Klondike-Partie, Statistik und Karten-ziehen-Einstellung der alten App; `klondike/` leitet weiter, `/next/` ist abgemeldet, was in der Testversion gespielt wurde, wird einmalig übernommen; den Handy-Test machst du direkt in der installierten App. Töne, Vibration, neue Startseite, App-Symbol und Feinschliff ebenfalls live. Offen: Sicherung als Datei, Bildschirm bleibt an |
| 3 | Lösbare Spiele, Tagesaufgabe, Punkte-Modi, Statistik, weitere Designs | „Nur lösbare Spiele“ (Klondike) und Tagesaufgabe mit Kalender live an der Hauptadresse; Schwierigkeitsstufen für alle sieben Spiele und die Tagesaufgabe live an der Hauptadresse; Test auf dem Handy steht aus. Offen: Partie per Link teilen, Kassen-Modus über mehrere Spiele, Verlauf in der Statistik, weitere Designs |
| 4 | FreeCell | live an der Hauptadresse (klassische Spielnummern 1–1.000.000 mit "Spiel wählen", 4/3/2 freie Zellen, Mehrfachzüge, Tipps vom Löser im Hintergrund, "nicht lösbar"-Hinweis mit "Zurück bis lösbar", Tipps, die zuerst wie ein Mensch spielen statt die Zellen zu füllen); Test auf dem Handy steht aus |
| 5 | Spider (1, 2 oder 4 Farben) | live an der Hauptadresse (Spielnummern 1–1.000.000, 1/2/4 Farben, fertige Folgen wandern von selbst auf die Ablage, Austeilen Spalte für Spalte, Hinweise wenn Austeilen oder ein gemischter Lauf nicht geht, Tipps ohne Blick auf verdeckte Karten, große Kartenecken auf schmalen Handys, optional Punkte); Test auf dem Handy steht aus |
| 6 | Schnelle Spiele: TriPeaks, Golf, Pyramide | live an der Hauptadresse (Spielnummern 1–1.000.000, ein Tippen spielt die Karte, Ketten mit Anzeige "Kette n" und Punkten, Paare zu 13 in der Pyramide mit Auswahl bei zwei Partnern, Tipps ohne Blick auf verdeckte Karten, genaues Spielende mit "Keine Züge mehr", Ergebnisse und Bestwerte in der Statistik, Rundlauf König–Ass als Standard, klassische Regeln wählbar, Golf auf Wunsch als Runde über 9 Löcher mit Wertungskarte, Startseite mit den Bereichen "Klassiker" und "Schnelle Spiele"); Test auf dem Handy steht aus |
| 7 | Weitere Spiele, Erfolge, Bedienung mit Screenreader und Tastatur | Erfolge und Einführung fertig: 25 Erfolge für die sieben Spiele (Startseite „Erfolge · n von 25“, Statistik → „Erfolge“, ein ruhiger Hinweis im Gewonnen- bzw. „Keine Züge mehr“-Fenster mit leisem Ton; was deine bisherigen Spiele schon zeigen, auch die übernommene Klondike-Statistik der alten App, zählt sofort und wird einmal zusammengefasst; keine Serien, kein Zeitdruck außer dem freiwilligen „Flinke Finger“), dazu „So geht’s: <Spiel>“ beim ersten Start jedes Spiels (nie für Spiele, die du schon gespielt hast, jederzeit im Menü, in den Einstellungen abschaltbar). Yukon live an der Hauptadresse (siebtes Spiel, Spielnummern 1–1.000.000, Spielart Klassisch oder Russisch, jede offene Karte zieht mit allem um, was auf ihr liegt, Tipps ohne Blick auf verdeckte Karten, „Zurück, bis es weitergeht“, drei eigene Erfolge); Test auf dem Handy steht aus. Offen: Bedienung mit Screenreader und Tastatur |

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
- **Umstieg (erledigt, live an der Hauptadresse):**
  - Die neue App ersetzt die alte unter der normalen Adresse. Deine Daten werden übernommen: die laufende Klondike-Partie (mit Rückgängig), die Statistik und „1 oder 3 Karten ziehen“.
  - Die installierte App bleibt dieselbe (gleiche Adresse, gleiche App-Identität) und wechselt beim nächsten Öffnen von selbst, ohne Rückfrage. Danach kommt jede neue Version wie gewohnt mit „Neue Version verfügbar – Aktualisieren“.
  - `klondike/` leitet weiter, damit alte Lesezeichen funktionieren.
  - Die Testversion unter `/next/` wird abgemeldet. Was du dort im Browser gespielt oder eingestellt hast, wird einmal übernommen, ohne etwas doppelt zu zählen.
  - Rückfall jederzeit möglich: die alte App liegt unverändert in `legacy/` und lässt sich mit einem Klick wieder veröffentlichen.
- **Entschieden:** Kein Umweg über die Testversion; der Test auf deinem Samsung (Samsung Internet, installierte App, Zurück-Wischgeste, Dunkelmodus) passiert direkt in der installierten App. Name „Solitär Kollektion“ und Kurzname „Solitär“ bleiben wie bisher.

### Feinschliff (nach dem Handy-Test von Klondike)
Alle Spiele sollen sich fertig und hochwertig anfühlen. Erledigt:
- **Meldungen:** Kurze Hinweise verschwinden mit dem nächsten Zug oder sobald sich ein Fenster öffnet und verdecken nie dessen Knöpfe. Hinweise mit Knopf („Zug zurücknehmen“, „Zurück bis lösbar“) bleiben stehen, bis du weiterspielst, statt nach ein paar Sekunden zu verschwinden. Die Warnung „Daten aus einer neueren Version“ geht nicht mehr unter.
- **Tipps:** Was leuchtet, lässt sich antippen und spielt den Zug, auch eine Karte, die von der Ablage zurück in eine Spalte soll (Klondike). In der Pyramide leuchtet bei einem König nur der König. FreeCell: „Zurück bis lösbar“ und Tipps, die zuerst wie ein Mensch spielen. Spider: Tipps räumen öfter vor dem Austeilen auf, halten leere Spalten frei und sagen ehrlich, wenn es nicht mehr weitergeht.
- **Rückmeldung:** Spider und FreeCell sagen schon beim Ziehen, warum sich Karten nicht zusammen bewegen lassen. Ein leicht verrutschtes Antippen zählt weiter als Antippen, auch im Modus „Auswählen, dann Ziel antippen“.
- **Kopfzeile:** Spielnummer und Variante werden auf schmalen Handys nicht mehr abgeschnitten, auch in Klondike („3 Karten · 3 Durchgänge“). Negative Punkte mit echtem Minuszeichen. Im Querformat ein Pfeil zur Startseite und eine saubere, gestapelte Varianten-Anzeige.
- **Startseite und Statistik:** Die Knöpfe einer Kachelreihe stehen auf einer Höhe und brechen nicht um, Ergebniszeilen trennen sauber, eine einzelne letzte Kachel ist kompakt, die Statistik-Kacheln füllen jede Reihe, leere Ablagen in der Vorschau zeigen ihre Farbe.
- **Pyramide und Gewinn:** „Durchgang 1 von 3“ am Stapel. Während der Gewinn-Animation treten Beschriftungen, Zähler und leere Rahmen zurück.
- **App-Symbol** kleiner gespeichert: Die Offline-Daten schrumpfen von 703 auf 546 KiB.

Danach verbessert:
- **Spider-Tipps mit 2 und 4 Farben** planen jetzt weit voraus. Wer nur den Tipps folgt, gewinnt mit 2 Farben 141 von 200 Partien (vorher 46), mit 4 Farben 52 von 200 (vorher 2). Mit 1 Farbe bleibt alles wie bisher.
- **Klondike-Sackgasse:** „Zurück, bis es weitergeht“ nimmt so viele Züge zurück, bis noch ein anderer Weg offen ist, und zeigt ihn als Tipp. Ob er zum Gewinn führt, weiß die App nicht, denn sie schaut nicht unter verdeckte Karten.
- **Tipp-Anzeige:** Statt einer halbdurchsichtigen Karte zeigt ein Rahmen, was sich bewegt, und ein gestrichelter Rahmen gleitet einmal dorthin, wo die Karten landen.
- **Großdruck:** Zahlenkarten und Asse tragen ein großes Kartensymbol, die 10 hat eine einfache Null ohne Strich.
- **Entschieden:** Die Knöpfe der Leiste im Querformat bleiben 40 px hoch. Das ist groß genug, und der Pfeil zur Startseite bleibt immer sichtbar.

Noch offen:
- Spider-Sackgasse: Auch dort wäre ein Rückweg wie in Klondike schön; bisher nimmt der Hauptknopf nur einen Zug zurück, und der nächste Tipp kann wieder in dieselbe Sackgasse führen.
- Spider mit 4 Farben bleibt schwer: Auch mit Tipps gehen etwa drei von vier Partien verloren.

## Phase 3: Fair spielen und Motivation (größere Phase)

### Nur lösbare Spiele (fertig, für Klondike)
- Ein Schalter in den Klondike-Einstellungen, am Anfang aus. Für jede Einstellung (1 oder 3 Karten, 1, 3 oder beliebig viele Durchgänge) gibt es eine eigene Liste.
- Die Spielnummern werden vorab berechnet und mitgeliefert, deshalb funktioniert das offline.
- „Lösbar“ heißt: mit perfektem Spiel und Kenntnis aller Karten. Verlieren kannst du trotzdem.
- Mit einer Schwierigkeitsstufe (siehe unten) ist das immer eingeschlossen.

### Schwierigkeitsstufen (fertig, für alle Spiele)
- Zufällig, Leicht, Mittel oder Schwer, für jedes Spiel einzeln. Am Anfang steht alles auf Zufällig, und wer nichts ändert, merkt keinen Unterschied.
- **Die Stufe ändert nur die Karten, nie die Regeln.** Sie gilt für die Regeln, die du eingestellt hast: „Leicht“ bei Spider mit 4 Farben ist leicht für 4 Farben.
- Jedes Spiel dieser Stufen ist lösbar, nachgerechnet mit den echten Regeln der App. Verlieren kannst du trotzdem.
- Wie schwer ein Spiel ist, wurde mit einem einfachen Spieler gemessen, der wie du nur die offenen Karten sieht. Beispiel Klondike mit 1 Karte: Er gewinnt Leicht in 98 von 100 Partien, Mittel in 49 und Schwer in 1 bis 2.
- Wählen kannst du im Menü, bei „Neues Spiel?“, nach einer Partie und in den Einstellungen. Eine laufende Partie bleibt, wie sie ist; die Stufe gilt ab dem nächsten Spiel. Oben neben der Spielnummer steht, welche Stufe auf dem Tisch liegt.
- Alles liegt fertig in der App und funktioniert ohne Internet. Statistik und Erfolge laufen weiter wie bisher, ohne Trennung nach Stufen.
- Bekannte Grenzen: In Golf räumt auch bei Leicht kaum jemand alles ab, es bleiben nur weniger Karten liegen. In Klondike mit nur einem Durchgang, in Spider mit 2 oder 4 Farben und in Golf mit den strengeren Regeln unterscheiden sich Mittel und Schwer vor allem darin, wie weit man kommt. Bei Yukon Russisch ist selbst Schwer oft leichter als Zufällig, weil dort nur etwa 7 von 100 zufälligen Spielen überhaupt lösbar sind.

### Tagesaufgabe (fertig)
- Jeden Tag ein Klondike-Spiel in Leicht, Mittel und Schwer, für alle dasselbe, immer lösbar, ganz ohne Internet. Eine geschaffte Stufe genügt für das Häkchen. Schwer ist auch hier schwer: Der einfache Test-Spieler gewinnt es mit 1 Karte in etwa 4 von 100 Partien, mit 3 Karten fast nie. Auf der Startseite steht, ob es offen ist, läuft oder geschafft ist.
- Monatskalender mit Häkchen und einer Zahl wie „12 von 31 geschafft“, dazu Bestzeit und Züge für jeden geschafften Tag und jede Stufe. Was du vor den Stufen geschafft hast, zählt als Leicht.
- **Keine Serie, kein Countdown, keine Erinnerung.** Ein Tag, den du nicht gespielt hast, ist einfach noch offen. Alle Tage seit dem 1. Januar 2026 sind jederzeit spielbar.
- Die Tagesaufgabe hat ihren eigenen Speicherplatz: Eine laufende Klondike-Partie bleibt, wie sie ist.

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

Der Löser für Klondike war der aufwendigste Teil. Er läuft nur beim Erstellen der Listen auf dem Rechner, nie in der App: Er kennt alle Karten, und Tipps dürfen nichts über verdeckte Karten verraten.

## Phase 4–7: Weitere Spiele

| Phase | Spiel | Was neu dazukommt |
|---|---|---|
| 4 | **FreeCell** | Freie Zellen, Mehrfachzüge. Fast jedes Spiel ist lösbar, der Löser läuft direkt auf dem Handy. |
| 5 | **Spider** (1, 2 oder 4 Farben) | Zwei Kartendecks, 10 Reihen, fertige Folgen verschwinden automatisch. Lösbare Listen für 4 Farben sind ein Zusatzziel. |
| 6 | **TriPeaks, Golf, Pyramide** | Schnelle Spiele für 2–5 Minuten. Golf mit klassischer 9-Loch-Wertung. |
| 7 | **Yukon, Skorpion oder Spiderette** | Dazu Erfolge, Bedienung mit Screenreader und Tastatur und eine kurze Einführung beim ersten Start. Erfolge, Einführung und Yukon sind fertig. |

### Yukon (fertig)
- Wie Klondike, aber ohne Stapel: Du darfst jede offene Karte bewegen, auch mitten aus einer Spalte. Alles, was auf ihr liegt, zieht mit.
- Zwei Spielarten: „Klassisch“ (rot auf schwarz) und „Russisch“ (nur dieselbe Farbe, deutlich schwerer), jede mit eigener Statistik.
- Tipps schauen nie unter verdeckte Karten. Wer nur den Tipps folgt, gewinnt klassisch 594 von 1.000 Partien, bei Russisch 40 von 1.000. Mit „Zurück, bis es weitergeht“ in jeder Sackgasse sind es 756 und 50.
- „Automatisch ablegen“ erscheint, sobald alle Karten offen liegen und bis zum Gewinn höchstens noch drei Züge zwischen den Spalten nötig sind.
- Ein Stand aus der neuen Version stört nicht, falls die App einmal auf die vorige Version zurückgestellt wird: Sie lässt ihn unberührt, danach geht die Partie weiter.
- Bekannte Grenze: Liegen in einer Spalte sehr viele Karten, werden die Zahlen unten angeschnitten. Auf dem Handy im Querformat ab 30 Karten (Großdruck ab 27), hochkant erst ab etwa 40. So lange Spalten sind selten.

Später möglich: Canfield, Easthaven, Simple Simon, Aces Up, Baker's Dozen und weitere, siehe `analyse/spielekatalog.md`.

---

## Vorschläge zur Auswahl

Diese Ideen sind kein Muss. Such dir aus, was dir gefällt.

| Idee | Warum |
|---|---|
| Knopf „Ist das noch lösbar?“ (Ja / Nein / Unklar) | Du weißt, ob sich Weiterspielen lohnt. So genutzte Partien werden in der Statistik als „mit Hilfe“ markiert. |
| Tipp mit Vorschau | Ein gestrichelter Rahmen gleitet dorthin, wo die Karte landet, statt dass sie nur leuchtet (umgesetzt). |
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
| Veröffentlichung | Über GitHub Actions; die neue App direkt an der Hauptadresse (seit dem Umstieg), jede Änderung auf `main` kommt per „Neue Version verfügbar“ in die installierte App. Keine Testversion unter `/next/` mehr. Rückfall auf die alte App: Deploy von Hand mit „alt“ starten |
| Reihenfolge | Erst Funktion und Optik optimieren und Komfort (Phase 2), darauf aufbauend die weiteren Spiele: FreeCell, dann Spider |

