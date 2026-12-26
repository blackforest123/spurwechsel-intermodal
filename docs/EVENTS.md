# Events hinzufügen

MODUM kennt drei Wege, neue Events aufzunehmen:

| Weg | Wer | Wirkt für | Wie |
|---|---|---|---|
| **In der App** | jede:r Nutzer:in | nur dieses Gerät (localStorage) | Tab *Events* → **Event hinzufügen** (Name, Datum, Ort, Kategorie, Website) |
| **.ics-Import** | jede:r Nutzer:in | nur dieses Gerät | Im Dialog *Mehr: .ics importieren*. Ort (`LOCATION`) wird automatisch geocodiert (Transitous), vergangene Termine und Orte außerhalb DE/CH/FR/AT/Nord-IT werden übersprungen. Max. 40 Termine je Datei. |
| **Admin / für alle** | Repo-Betreuer:in | alle Nutzer:innen | Einträge in `public/data/events-extra.json` ergänzen (Array). Dialog → *Meine Events als JSON kopieren* liefert das exakte Format. Danach committen → GitHub Pages deployt automatisch. Größere kuratierte Events mit Beschreibung/Anreisehinweisen weiter in `data/knowledge-graph.json` (`type: "event"`). |

## Format `events-extra.json`

```json
[
  {
    "name": "Sellaronda Bike Day 2027",
    "date": "2027-06-12",
    "category": "Autofreier Radtag",
    "url": "https://www.sellarondabikeday.com/",
    "coordinates": [11.869, 46.548],
    "country": "IT",
    "region_label": "Dolomiten · Südtirol"
  }
]
```

`coordinates` sind `[lng, lat]`. `id` ist optional (sonst `evt-custom-<name>-<datum>`).

## Hinweis Fahrplandaten

Die offene Fahrplan-API (Transitous) lädt Fahrpläne nur ca. 3–4 Monate im Voraus. Für spätere
Event-Termine nutzt MODUM einen typischen gleichen Wochentag und blendet einen Hinweis ein.
