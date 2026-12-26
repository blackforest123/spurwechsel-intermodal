# Design-System: MODUM · Intermodale Mobilität

Verbindliche Farb-, Typografie-, UI- und Markenrichtlinien für **MODUM · Intermodale Mobilität** (**Bahn · Fahrrad · Fußweg**). Dieses Dokument übersetzt das Produktkonzept (`App-Konzept_Intermodale_Mobilitaet.md`), das MODUM Brand Sheet und die zentrale Token-Quelle ([`design/tokens.json`](../design/tokens.json) / [`design/tokens.css`](../design/tokens.css)) in konkrete Regeln für Komponenten, Karte und Brand-Assets.

---

## 1. Marke & Gestaltungsprinzipien

1. **Map-First & Minimalismus:** Die Karte ist die primäre Orientierungsfläche. Standardmäßig werden nur die für die aktuelle Route oder Wochenendtour relevanten Knotenpunkte gezeigt; alle übrigen Orte und Events bleiben optional per Overlay zuschaltbar.
2. **Ruhig & akku-schonend:** Keine Dauer-Animationen, keine grellen Vollflächen, keine überladene Kommerzialisierung. Helle, neutrale Arbeitsflächen (`Clean Slate`, `Surface White`) halten Kontraste auch bei direktem Sonnenlicht am Bahnsteig stabil.
3. **Kontextsensitiv („Still beim Umstieg“):** Während kritischer Umstiege zeigt die UI nur das Nötigste (Gleis, Puffer, Aufzug, Radmitnahme). Das **1-Klick-Mikro-Feedback** im Hub-Inspektor ist ruhig, freiwillig und lässt sich jederzeit wegklicken.
4. **Privacy by Design & Transparenz:** Datenschutz-, Haftungs- und Open-Data-Hinweise sind klar auffindbar, aber niemals aggressiv blockierend gestaltet.

---

## 2. Farbsystem (Single Source of Truth)

**Verbindliche Regel:** [`design/tokens.css`](../design/tokens.css) ist die einzige Farb- und Typografiequelle der App. Neue Hex-Werte dürfen **nicht** direkt in Komponenten oder in `src/index.css` hardcodiert werden – jede Ergänzung beginnt in `design/tokens.json` und `design/tokens.css`.

### 2.1 Basis-Tokens

| Token (`tokens.json`) | CSS-Variable (`tokens.css`) | Hex | Semantische Rolle | Kontrast-Hinweis |
| :--- | :--- | :--- | :--- | :--- |
| `alpineForest` | `--color-alpine-forest` | `#0F4C3E` | Primäre Markenfarbe, aktive CTAs, Fußweg, Natur-Anker | AA/AAA mit `surfaceWhite` / `cleanSlate` |
| `ecoEmerald` | `--color-eco-emerald` | `#10B981` | Fahrrad, Aktiv-Mobilität, CO₂-Ersparnis, Check-Häkchen | **Nicht** als kleiner Text auf Weiß; Text immer dunkel mit `alpineForest` mischen |
| `transitCyan` | `--color-transit-cyan` | `#0284C7` | Bahn, S-Bahn, ÖV-Korridore, Buchungs-Links | Für Fließtext auf hellem Grund dunkleren Mix mit `inkCharcoal` nutzen |
| `hubAmber` | `--color-hub-amber` | `#F59E0B` | Bus, Umstiegsknoten, Warnungen, E-Bike-Ladestopps, Marker-Dot | **Nicht** als Textfarbe auf Weiß; für Text/Labels mit `inkCharcoal` abdunkeln |
| `cleanSlate` | `--color-clean-slate` | `#F8FAFC` | Primärer App-Hintergrund, ruhige Canvas- & Elevations-Fläche | Sehr ruhige Basis unter `surfaceWhite`-Karten |
| `inkCharcoal` | `--color-ink-charcoal` | `#0F172A` | Primäre Typografie, Schatten-Basis, dunkler Umstiegs-Fokus | Maximale Lesbarkeit auf `cleanSlate` / `surfaceWhite` |
| `surfaceWhite` | `--color-surface-white` | `#FFFFFF` | Karten, Modals, App-Icon-Kachel, Eingabefelder, Marker-Ränder | Klarer Kontrast auf `cleanSlate` |
| `alertCrimson` | `--color-alert-crimson` | `#DC2626` | Fehler, kritischer Akku, unwiderrufliche Löschaktionen | Für kleine Text-Badges mit `inkCharcoal` abdunkeln |

### 2.2 Verkehrsmodi-Farbcodierung

| Modus | Primärfarbe (Linie / Pin / Balken) | Abgeleitete Text-/Badge-Logik |
| :--- | :--- | :--- |
| **Bahn / S-Bahn** | `--color-transit-cyan` (`#0284C7`) | Helle Fläche via `color-mix(..., 11%, white)`, dunkler Text via `color-mix(..., 76%, inkCharcoal)` |
| **Fahrrad / Bikepacking** | `--color-eco-emerald` (`#10B981`) | Helle Fläche via `color-mix(..., 14%, white)`, dunkler Text via `color-mix(..., 52%, alpineForest)` |
| **Fußweg / Wandern** | `--color-alpine-forest` (`#0F4C3E`) | Direkt mit `surfaceWhite` auf Pins/Badges oder als Text auf `pine-100` |
| **Bus / Transfer / Warnung** | `--color-hub-amber` (`#F59E0B`) | Helle Fläche via `color-mix(..., 14%, white)`, dunkler Text via `color-mix(..., 48%, inkCharcoal)` |
| **Fehler / Kritisch** | `--color-alert-crimson` (`#DC2626`) | Helle Fläche via `color-mix(..., 11%, white)`, dunkler Text via `color-mix(..., 76%, inkCharcoal)` |

### 2.3 Ableitungsregel & WebGL/MapLibre
- **CSS (`src/index.css`):** Alle Alias-Variablen werden ausschließlich über `var(--color-*)` und `color-mix(in srgb, ...)` erzeugt.
- **JavaScript / MapLibre (`src/lib/designTokens.ts`):** WebGL-Layer lesen die aktiven CSS-Custom-Properties über `getComputedStyle(document.documentElement)` (mit Fallback auf `design/tokens.json`).

---

## 3. Typografie-Regeln

- **Primärschrift (`--font-sans`):** `"Inter", "Plus Jakarta Sans", system-ui, sans-serif`
- **Monospace (`--font-mono`):** `"JetBrains Mono", ui-monospace, SFMono-Regular, monospace` (`font-variant-numeric: tabular-nums` für Uhrzeiten, Gleise, Distanzen, Höhenmeter, Watt, Wh und %).

| Ebene | Größe | Gewicht | Zeilenhöhe | Einsatz |
| :--- | :--- | :--- | :--- | :--- |
| **H1 (Brand)** | `1.08rem` | `800` | `1.2` | `MODUM` im Sidebar-Header |
| **H2 (Modal / Inspektor)** | `1.02–1.05rem` | `800` | `1.25` | Modaltitel, Bahnhofsnamen |
| **H3 (Abschnitt)** | `0.82–0.84rem` | `800` | `1.3` | Profil-, Legal- und Detail-Abschnitte |
| **Body** | `0.81–0.85rem` | `400–500` | `1.45–1.5` | Hinweise, Beschreibungen, Rechtstexte |
| **Meta / Field-Label** | `0.68–0.75rem` | `600–700` | `1.3` | Badges, Footer, Eingabe-Labels |

---

## 4. Kernkomponenten des MODUM Brand Sheets

1. **Intermodale Zeitleiste ([`IntermodalTimelineBar.tsx`](../src/components/IntermodalTimelineBar.tsx)):**
   - Proportionale horizontale Balken-Kette (`Bahn` in `transitCyan`, `Rad` in `ecoEmerald`, `Fuß` in `alpineForest`, `Bus` in `hubAmber`) mit klaren Minuten-Angaben (`tabular-nums`) und Umstiegspuffern (`› 8'`).
   - Kompakt in jeder Routen-Auswahlkarte und erweitert (mit Kopfzeile `Nahtlos intermodal · Klare Zeiten · Akku-schonend`) im aktiven Routen-Detail.
2. **Umstiegs-Checkliste & 1-Klick-Mikro-Feedback ([`HubInspector.tsx`](../src/components/HubInspector.tsx)):**
   - Strukturierte Checkliste für Fahrradmitnahme, Aufzug/Zugang und Umstiegspuffer mit klaren Status-Icons (`CheckCircle2` / `AlertCircle`).
   - Ruhige, schließbare 1-Klick-Feedback-Karte (`Eingeschränkt` / `Gut`), die direkt lokal in den Wissensgraphen zurückspeist.
3. **Karten- & Modal-Regeln:**
   - Kompakte Pins (`26–28px`, `position: absolute; top: 0; left: 0;`, Hover über CSS `scale`), Legende oberhalb der Attribution (`bottom: 34px`).
   - Modals über `ModalPortal` mit Scroll- & Map-Gesture-Lock; globale Unterstützung für `@media (prefers-reduced-motion: reduce)`.

---

## 5. Brand-Assets (`public/brand/`)

Beide Assets sind **rein geometrische, wasserzeichenfreie Vektor-SVGs** ohne `<text>` oder Rasterbilder und nutzen ausschließlich Farben aus `design/tokens.json`.

| Datei | Format & ViewBox | Hintergrund | Einsatz |
| :--- | :--- | :--- | :--- |
| [`public/brand/logo-mark.svg`](../public/brand/logo-mark.svg) | `SVG`, `64 × 64` | Transparent | Browser-Favicon, Dokumentation, helle/dunkle Flächen |
| [`public/brand/app-icon.svg`](../public/brand/app-icon.svg) | `SVG`, `512 × 512` (Squircle `rx="116"`) | Weiß / `Clean Slate` mit feinem Rahmen | Sidebar-Brand-Mark, Apple Touch Icon, PWA-Homescreen |

### Geometrie („Verschlungenes MODUM-M“)
- Mathematisch symmetrische, G1-stetige Bandführung in **Alpine Forest** (`#0F4C3E`, linker unterer Bogen & Aufstieg), **Transit Cyan** (`#0284C7`, oberer linker Scheitel & zentrale Kreuzungsdiagonale) und **Eco Emerald** (`#10B981`, rechter Scheitel & unterer rechter Bogen).
- Echte transparente Über-/Unterkreuzung per SVG-`<mask>` — gestochen scharf auch bei `24 × 24 px`.
- **Schutzzone:** Mindestens `18 %` freier Rand um die Innengeometrie (bei `app-icon.svg` eingehalten). Keine Wasserzeichen, keine Verzerrungen.
