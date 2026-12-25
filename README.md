# Spurwechsel · Intermodale Mobilität (Prototyp Sprint 1)

**Pilotregion:** Südbaden · Schwarzwald · Vogesen (DE / FR)  
Digitaler Prototyp für konsequent autofreie, intermodale Mobilität – verknüpft Bahn/S-Bahn, Fahrrad und Fußwege über einen erweiterbaren Wissensgraphen mit realen Umstiegs- und Fahrradmitnahme-Hinweisen.

## Funktionsumfang (Sprint 1)

- **Wissensgraph Südbaden / Schwarzwald / Vogesen** (`data/knowledge-graph.json`):
  - **7 Start-Hubs:** Freiburg Hbf, Offenburg, Titisee, Lörrach, Müllheim, Breisach und Colmar.
  - **Kuratierte Naturziele:** Feldberg, Kaiserstuhl (Ihringen), Neuf-Brisach, Munster (Vogesen), Schluchsee.
  - **Vorbereitete Knoten-Typen:** Platzhalter für kuratierte Unterkünfte und zeitliche Events (als zuschaltbare Karten-Ebene).
  - **20 intermodale Verbindungen:** Höllentalbahn, Rheintalbahn, Breisgau-S-Bahn, Dreiseenbahn, TER Colmar–Munster, Grenzbus 1076 sowie regionale & grenzüberschreitende Rad-/Wanderrouten.
- **Intermodale Routenplanung:** Bis zu 3 Alternativen für die Profile *Mit Rad*, *Zu Fuß* und *Stufenarm*, inklusive profilspezifischem Umstiegspuffer, Durchgangserkennung und CO₂-Vergleich vs. Pkw.
- **Offene Karte (MapLibre GL JS):** OpenFreeMap-Vektor-Tiles (mit OSM-Raster-Fallback), klickbare Hub-Detailkarten und optionale OSM-Radstrecken-Verfeinerung (BRouter).
- **Hub-Exporte:** GPX-1.1-Download, Kalender-Export (`.ics`) mit 15-Min.-Erinnerung und Deep-Links zu DB/`bahn.de`, `bwegt` und `Fluo Grand Est / SNCF`.
- **Umstiegs-Modus:** Ruhige Schritt-für-Schritt-Ansicht ohne Ablenkung während Umstiegen (inkl. Vorschau auf die Sprint-2-Feedback-Schleife im Zug).

## Architektur & Übergang zu Google Cloud (Sprint 2+)

Der Prototyp ist bewusst **dual aufgebaut**:

- **Sprint 1 (GitHub Pages):** Läuft komplett statisch, kostenlos und ohne Rechnungskonto über `.github/workflows/deploy-pages.yml` (`dist/data/knowledge-graph.json`).
- **Sprint 2+ (Google Cloud Run):** Der produktionsfertige Node.js-Server (`server.js` auf `$PORT`, inkl. `/api/graph`, `/api/bike-route` Proxy und `.gcloudignore`) liegt bereits im Repository und kann jederzeit ohne Umbau auf Google Cloud Run deployed und um Firestore (persistenter Wissensgraph & Feedback-Schleife) erweitert werden.

## Lokal starten

```bash
npm install
npm run build
npm start
```
