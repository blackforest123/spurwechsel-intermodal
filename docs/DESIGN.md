# Design-System: MODUM × Spurwechsel

Verbindliche Farb-, Typografie-, UI- und Markenrichtlinien für die nachhaltige, intermodale Mobilitäts-App (**Bahn · Fahrrad · Fußweg**). Dieses Dokument übersetzt das Produktkonzept (`App-Konzept_Intermodale_Mobilitaet.md`) und die zentrale Token-Quelle ([`design/tokens.json`](../design/tokens.json) / [`design/tokens.css`](../design/tokens.css)) in konkrete Regeln für Komponenten, Karte und Brand-Assets.

---

## 1. Marke & Gestaltungsprinzipien

1. **Map-First & Minimalismus:** Die Karte ist die primäre Orientierungsfläche. Standardmäßig werden nur die für die aktuelle Route oder Wochenendtour relevanten Knotenpunkte gezeigt; alle übrigen Orte und Events bleiben optional per Overlay zuschaltbar.
2. **Ruhig & akku-schonend:** Keine Dauer-Animationen, keine grellen Vollflächen, keine überladene Kommerzialisierung. Helle, neutrale Arbeitsflächen (`Clean Slate`, `Surface White`) halten Kontraste auch bei direktem Sonnenlicht am Bahnsteig stabil.
3. **Kontextsensitiv („Still beim Umstieg“):** Während kritischer Umstiege zeigt die UI nur das Nötigste (Gleis, Puffer, Aufzug, Radmitnahme). Rückmeldungen und Community-Beiträge bleiben ruhig und freiwillig.
4. **Privacy by Design & Transparenz:** Datenschutz-, Haftungs- und Open-Data-Hinweise sind klar auffindbar, aber niemals aggressiv blockierend gestaltet.

---

## 2. Farbsystem (Single Source of Truth)

**Verbindliche Regel:** [`design/tokens.css`](../design/tokens.css) ist die einzige Farb- und Typografiequelle der App. Neue Hex-Werte dürfen **nicht** direkt in Komponenten oder in `src/index.css` hardcodiert werden – jede Ergänzung beginnt in `design/tokens.json` und `design/tokens.css`.

### 2.1 Basis-Tokens

| Token (`tokens.json`) | CSS-Variable (`tokens.css`) | Hex | Semantische Rolle | Kontrast-Hinweis |
| :--- | :--- | :--- | :--- | :--- |
| `alpineForest` | `--color-alpine-forest` | `#0F4C3E` | Primäre Markenfarbe, aktive CTAs, Fußweg, Natur-Anker | AA/AAA mit `surfaceWhite` / `cleanSlate` |
| `ecoEmerald` | `--color-eco-emerald` | `#10B981` | Fahrrad, Aktiv-Mobilität, CO₂-Ersparnis, positive Status-Akzente | **Nicht** als kleiner Text auf Weiß (nur Icon/Linie/Flächen-Mix); Text immer dunkel mit `alpineForest` mischen |
| `transitCyan` | `--color-transit-cyan` | `#0284C7` | Bahn, S-Bahn, ÖV-Korridore, Buchungs-Links | Für Fließtext auf hellem Grund dunkleren Mix mit `inkCharcoal` nutzen |
| `hubAmber` | `--color-hub-amber` | `#F59E0B` | Bus, Umstiegsknoten, Warnungen, E-Bike-Ladestopps, Marker-Dot | **Nicht** als Textfarbe auf Weiß; für Text/Labels mit `inkCharcoal` abdunkeln |
| `cleanSlate` | `--color-clean-slate` | `#F8FAFC` | Primärer App-Hintergrund, ruhige Canvas- & Elevations-Fläche | Sehr ruhige Basis unter `surfaceWhite`-Karten |
| `inkCharcoal` | `--color-ink-charcoal` | `#0F172A` | Primäre Typografie, Schatten-Basis, dunkler Umstiegs-Fokus | Maximale Lesbarkeit auf `cleanSlate` / `surfaceWhite` |
| `surfaceWhite` | `--color-surface-white` | `#FFFFFF` | Karten, Modals, Eingabefelder, Marker-Ränder | Klarer Kontrast auf `cleanSlate` |
| `alertCrimson` | `--color-alert-crimson` | `#DC2626` | Fehler, kritischer Akku, unwiderrufliche Löschaktionen | Für kleine Text-Badges mit `inkCharcoal` abdunkeln |

### 2.2 Verkehrsmodi-Farbcodierung

| Modus | Primärfarbe (Linie / Pin / Swatch) | Abgeleitete Text-/Badge-Logik |
| :--- | :--- | :--- |
| **Bahn / S-Bahn** | `--color-transit-cyan` (`#0284C7`) | Helle Fläche via `color-mix(..., 12%, white)`, dunkler Text via `color-mix(..., 68%, inkCharcoal)` |
| **Fahrrad / Bikepacking** | `--color-eco-emerald` (`#10B981`) | Helle Fläche via `color-mix(..., 14%, white)`, dunkler Text via `--color-alpine-forest` |
| **Fußweg / Wandern** | `--color-alpine-forest` (`#0F4C3E`) | Direkt mit `surfaceWhite` auf Pins/Badges oder als Text auf `pine-100` |
| **Bus / Transfer / Warnung** | `--color-hub-amber` (`#F59E0B`) | Helle Fläche via `color-mix(..., 16%, white)`, dunkler Text via `color-mix(..., 38%, inkCharcoal)` |
| **Fehler / Kritisch** | `--color-alert-crimson` (`#DC2626`) | Helle Fläche via `color-mix(..., 11%, white)`, dunkler Text via `color-mix(..., 70%, inkCharcoal)` |

### 2.3 Ableitungsregel für CSS & WebGL/MapLibre
- **CSS (`src/index.css`):** Alle semantischen Alias-Variablen (`--surface-*`, `--border-*`, `--ink-*`, `--pine-*`, `--rail-*`, `--trail-*`, `--bus-*`, `--danger-*`, `--shadow-*`) werden ausschließlich über `var(--color-*)` und `color-mix(in srgb, ...)` erzeugt.
- **JavaScript / MapLibre (`src/lib/designTokens.ts`):** WebGL-Layer (`line-color`, GeoJSON-Properties) lesen die aktiven CSS-Custom-Properties über `getComputedStyle(document.documentElement)` (mit Fallback auf `design/tokens.json`), sodass `tokens.css` auch auf der Karte die zentrale Quelle bleibt.
- **Barrierefreier Kontrast:** Fließtext und kleine Labels erfüllen mindestens **WCAG AA (4,5 : 1)**.

---

## 3. Typografie-Regeln

- **Primärschrift (`--font-sans`):** `"Inter", "Plus Jakarta Sans", system-ui, sans-serif`
- **Monospace (`--font-mono`):** `"JetBrains Mono", ui-monospace, SFMono-Regular, monospace`

| Ebene | Größe | Gewicht | Zeilenhöhe | Einsatz |
| :--- | :--- | :--- | :--- | :--- |
| **H1 (Brand)** | `1.08rem` | `800` | `1.2` | App-Titel im Sidebar-Header |
| **H2 (Modal / Inspektor)** | `1.02–1.05rem` | `800` | `1.25` | Modaltitel, Bahnhofsnamen |
| **H3 (Abschnitt)** | `0.82–0.84rem` | `800` | `1.3` | Profil-, Legal- und Detail-Abschnitte |
| **Body** | `0.81–0.85rem` | `400–500` | `1.45–1.5` | Hinweise, Beschreibungen, Rechtstexte |
| **Meta / Field-Label** | `0.68–0.75rem` | `600–700` | `1.3` | Badges, Footer, Eingabe-Labels |
| **Zahlen & Zeiten** | `0.72–0.98rem` | `600–700` | `1.2` | `--font-mono` + `tabular-nums` für Uhrzeiten, Gleise, km, Hm, Watt, Wh und % |

---

## 4. UI-, Layout- & Komponenten-Regeln

### 4.1 Layout & Raster
- **Desktop (`> 960px`):** Zweispaltiges Grid (`452px` Sidebar + `1fr` interaktive Karte, `height: 100vh`, kein Seiten-Scrollen).
- **Mobil (`≤ 960px`):** Klare Einzelansicht mit schwebendem Umschalter (`Karte anzeigen` / `Routenplaner`), `100dvh`, Modals als Vollbild-Sheet (`≤ 640px`).
- **Abstandsraster:** Vielfache von `4px` (`4`, `8`, `12`, `16`, `20`).

### 4.2 Formen & Tiefenwirkung
- **Eckenradien:** `--radius-sm: 8px` (Inputs, Alerts, Buttons), `--radius-md: 12px` (Karten, Legende), `--radius-lg: 16px` (Modals, Inspektor), `999px` (Pins, Chips, Pills).
- **Schatten:** Ruhige, kühle Elevation auf Basis von `color-mix(in srgb, var(--color-ink-charcoal) 8–14%, transparent)`. Keine harten Schlagschatten oder Glaseffekte über Fließtext.

### 4.3 Interaktions- & Kartenregeln
- **Kompakte Karten-Pins:** `26px` (Standard/Overlay) bzw. `28px` (`A`/`B`/Fokus), kreisförmig mit weißem `2px`-Rand (`--color-surface-white`), Initiale und Modusfarbe.
- **MapLibre-Positionierung:** Marker-Elemente nutzen `position: absolute; top: 0; left: 0;`. Hover-Vergrößerung erfolgt ausschließlich über CSS `scale` (niemals `transform`), damit MapLibres `transform: translate(...)` unangetastet bleibt.
- **Kartenlegende:** Schwebt unten links oberhalb der OpenFreeMap-/OSM-Attribution (`bottom: 34px`).
- **Modals:** Werden über `ModalPortal` direkt in `document.body` gerendert, sperren den Hintergrund-Scroll (`html.modal-open` + `body`-Fixierung) sowie alle MapLibre-Gesten (`scrollZoom`, `dragPan`, `touchZoomRotate`, `doubleClickZoom`, `boxZoom`) und schließen per `Esc` oder Hintergrund-Klick.
- **Barrierefreiheit & Akku-Schonung:** Deutliche `:focus-visible`-Ringe, `role="alert"` für Fehler, `aria-modal="true"` auf Dialogen und globale Unterstützung für `@media (prefers-reduced-motion: reduce)`.

---

## 5. Brand-Assets (`public/brand/`)

Beide Assets sind **rein geometrische, wasserzeichenfreie Vektor-SVGs** ohne `<text>`-Elemente oder eingebettete Rasterbilder und verwenden ausschließlich Hex-Farben aus `design/tokens.json`.

| Datei | Format & ViewBox | Hintergrund | Einsatz |
| :--- | :--- | :--- | :--- |
| [`public/brand/logo-mark.svg`](../public/brand/logo-mark.svg) | `SVG`, `64 × 64` | Transparent | Browser-Favicon, Dokumentation, helle UI-Header |
| [`public/brand/app-icon.svg`](../public/brand/app-icon.svg) | `SVG`, `512 × 512` (Squircle `rx="112"`) | `alpineForest` (`#0F4C3E`) | Sidebar-Brand-Mark, Apple Touch Icon, PWA-Homescreen |

### Geometrie & Schutzregeln
- **Bildidee („MODUM-Spurwechsel-M“):** Linker vertikaler Schienen-Anker (`alpineForest` bzw. `cleanSlate`-Akzent) + diagonale Bahn-Weiche (`transitCyan`) wechseln über den zentralen **Umstiegsknoten (`hubAmber`)** in einen ansteigenden Rad-/Aktiv-Pfad (`ecoEmerald`).
- **Mindestgröße:** `logo-mark.svg` ab `24 × 24 px`, `app-icon.svg` ab `32 × 32 px`.
- **Schutzzone:** Mindestens `18 %` freier Rand um die Innengeometrie (bei `app-icon.svg` für Maskable-Crop eingehalten).
- **Verbote:** Keine Wasserzeichen, keine Farbverläufe außerhalb von `tokens.json`, keine Verzerrung des Seitenverhältnisses und keine Schatteneffekte hinter der Marke.
