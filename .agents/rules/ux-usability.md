---
trigger: model_decision
description: UX, Usability and Intermodal Calm-UI Guidelines (Rail, Bike, Walk).
---
# UX & Usability Leitlinien

1. **Map-First & Ruhiges UI (Calm Technology):**
   - Die Karte nimmt mindestens 70 % der mobilen Ansicht ein.
   - Steuerelemente sitzen in einem ausziehbaren Bottom-Sheet (einhandbedienbar, Daumenzone).
   - Keine blinkenden Banner, Gamification-Popups oder aggressive Farben.

2. **Umsteige-Klarheit (Stress-Reduktion):**
   - Zeige bei jedem Bahnhof/Hub zuerst nur die 3 Kerninfos: Umsteigezeit, Fahrradmitnahme-Status und Aufzug/Barrierefreiheit.
   - Klare visuelle Trennung der Modi über die Tokens in `design/tokens.css` (Bahn: `--color-transit-cyan`, Rad: `--color-eco-emerald`, Hub/Warnung: `--color-hub-amber`, Akzent/CTAs: `--color-alpine-forest`).

3. **Kontextsensitives Feedback:**
   - Während eines aktiven Umstiegs (Zeitfenster um Ankunft/Abfahrt) bleibt die App still.
   - Feedback-Abfragen erscheinen ausschließlich in entspannten Phasen (im Zug oder nach Reiseende) als kompakte 1-Klick-Karte (z. B. Daumen hoch/runter + optionaler Kurzkommentar).

4. **Usability & Barrierefreiheit (Mobile-First):**
   - Touch-Targets mindestens 44×44 px.
   - Hoher Kontrast (mindestens WCAG AA, Text in `--color-ink-charcoal` auf `--color-clean-slate`).
   - Akku-schonendes Design: sparsame Animationen, kein dauerhaftes Hintergrund-Polling.
