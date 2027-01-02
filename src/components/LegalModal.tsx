import { useState } from 'react';
import {
  AlertTriangle,
  FileText,
  Scale,
  Shield,
  Trash2,
  X,
} from 'lucide-react';

export type LegalTab = 'disclaimer' | 'privacy' | 'rules' | 'imprint';

interface LegalModalProps {
  initialTab: LegalTab;
  onClose: () => void;
  onClearLocalData: () => void;
  schemaVersion?: string;
}

const TABS: Array<{ id: LegalTab; label: string; icon: typeof AlertTriangle }> = [
  { id: 'disclaimer', label: 'Haftungsausschluss', icon: AlertTriangle },
  { id: 'privacy', label: 'Datenschutz (DSGVO)', icon: Shield },
  { id: 'rules', label: 'Regeln & Lizenzen', icon: FileText },
  { id: 'imprint', label: 'Impressum', icon: Scale },
];

export default function LegalModal({
  initialTab,
  onClose,
  onClearLocalData,
  schemaVersion = '1.5.0',
}: LegalModalProps) {
  const [tab, setTab] = useState<LegalTab>(initialTab);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearedNotice, setClearedNotice] = useState(false);

  const handleConfirmDelete = () => {
    onClearLocalData();
    setConfirmClear(false);
    setClearedNotice(true);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Rechtliche Hinweise, Datenschutz und Impressum"
      onClick={onClose}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="modal-sheet legal-modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <div>
            <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
              Rechtliches &amp; Transparenz
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.76rem', color: 'var(--ink-secondary)' }}>
              Haftungsausschluss, Datenschutzhinweise (DSGVO), Community-Regeln, Open-Data-Lizenzen
              &amp; Impressum.
            </p>
          </div>
          <button type="button" className="close-btn" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </header>

        <div className="legal-tabs-bar" role="tablist" aria-label="Rechtliche Bereiche">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`preset-chip${tab === id ? ' preset-chip--active' : ''}`}
              onClick={() => setTab(id)}
            >
              <Icon size={12} /> {label}
            </button>
          ))}
        </div>

        <div className="modal-body legal-body">
          <div className="legal-callout legal-callout--warning">
            <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              <strong>Entwurf / Muster für den Prototyp:</strong> Diese Angaben dienen der
              Transparenz während der Testphase und ersetzen keine individuelle Rechtsberatung.
              Vor einem öffentlichen Produktivbetrieb müssen insbesondere Impressum und
              Datenschutzerklärung mit realen Betreiberdaten ergänzt und juristisch geprüft werden.
            </span>
          </div>

          {tab === 'disclaimer' && (
            <section className="legal-section">
              <h3>1. Prototyp-Status &amp; keine Gewähr</h3>
              <p>
                <strong>MODUM (Intermodale Mobilität)</strong> ist ein experimenteller, nicht-kommerzieller Prototyp
                für intermodale Reiseplanung (Bahn, Fernbus, Fahrrad, Fußweg) in Deutschland, der
                Schweiz, Frankreich, Österreich und Norditalien. Sämtliche Inhalte werden ohne
                Gewähr auf Richtigkeit, Vollständigkeit oder Aktualität bereitgestellt.
              </p>

              <h3>2. Fahrpläne, Anschlüsse, Aufzüge &amp; Radmitnahme</h3>
              <ul className="legal-list">
                <li>
                  Angezeigte Zeiten, Gleise, Umstiegspuffer, Aufzugshinweise und
                  Fahrradmitnahme-Regeln stammen teilweise aus kuratierten Beispielen oder offenen
                  Dritt-APIs (Transitous, SBB OpenData) und können sich kurzfristig ändern.
                </li>
                <li>
                  Verbindliche Tarif-, Reservierungs- und Beförderungsbedingungen gelten
                  ausschließlich bei den jeweiligen Verkehrsunternehmen (z. B. DB, SBB, SNCF, ÖBB,
                  Trenitalia, Trenord, FlixBus).
                </li>
                <li>
                  Für Event-Termine 2027 (mit „Richtwert“ markiert) bitte stets die offizielle
                  Veranstalter-Website prüfen.
                </li>
              </ul>

              <h3>3. Fahrrad-Routing, E-Bike-Akku &amp; Verkehrssicherheit</h3>
              <ul className="legal-list">
                <li>
                  Berechnete Rad- und Fußrouten (BRouter / OSRM / Open-Meteo) sind unverbindliche
                  Planungsvorschläge. Beschaffenheit, Sperrungen, Baustellen, Wetterlage und
                  Steigungen müssen unterwegs eigenverantwortlich eingeschätzt werden.
                </li>
                <li>
                  <strong>E-Bike-Reichweiten- und Ladestopp-Prognosen</strong> basieren auf
                  physikalischen Näherungsmodellen (Systemgewicht, Höhenmeter, Unterstützung) und
                  können durch Wind, Temperatur, Reifendruck, Akkualterung oder Stop-and-Go stark
                  abweichen. Plane stets Sicherheitsreserve ein.
                </li>
                <li>
                  Die Einhaltung der jeweiligen Straßenverkehrs- und Wegeregeln liegt vollständig
                  bei dir: u. a. <strong>StVO</strong> (DE), <strong>SVG</strong> (CH),{' '}
                  <strong>Code de la route</strong> (FR), <strong>StVO</strong> (AT),{' '}
                  <strong>Codice della Strada</strong> (IT) sowie lokale Naturschutz-,
                  Forst- und Trailregeln (z. B. 2-Meter-Regel in Baden-Württemberg).
                </li>
              </ul>

              <h3>4. Externe Links</h3>
              <p>
                Deep-Links zu Buchungs- und Fahrplanportalen, Veranstaltern sowie Navigations-Apps
                (z. B. OsmAnd) führen zu Angeboten Dritter. Für deren Inhalte, Verfügbarkeit und
                Datenschutzpraxis übernehmen wir keine Haftung.
              </p>

              <h3>5. Haftungsbeschränkung</h3>
              <p>
                Soweit gesetzlich zulässig, ist eine Haftung für Schäden (einschließlich verpasster
                Anschlüsse, Mehrkosten oder Tourenabbrüche), die aus der Nutzung dieses Prototyps
                entstehen, ausgeschlossen. Unberührt bleiben zwingende gesetzliche Ansprüche, z. B.
                bei Vorsatz, grober Fahrlässigkeit oder Verletzung von Leben, Körper und Gesundheit.
              </p>
            </section>
          )}

          {tab === 'privacy' && (
            <section className="legal-section">
              <h3>1. Verantwortliche Stelle</h3>
              <p>
                <span className="legal-placeholder">
                  [PLATZHALTER: Vor- und Nachname / Organisation, Anschrift, E-Mail-Adresse – identisch
                  zum Impressum]
                </span>
              </p>

              <h3>2. Grundsatz: Local-First, kein Login-Zwang, kein Tracking</h3>
              <p>
                MODUM funktioniert vollständig ohne Benutzerkonto und setzt{' '}
                <strong>keine Analyse-, Werbe- oder Tracking-Cookies</strong> ein (auch kein Firebase
                Analytics). Ohne deine ausdrückliche Einwilligung im Konto-Dialog verbleiben alle
                persönlichen Einstellungen, Kommentare, Favoriten und eigenen Touren ausschließlich
                lokal in deinem Browser (<code>localStorage</code>) und es wird keine Verbindung zu
                Firebase aufgebaut.
              </p>

              <h3>3. Lokal gespeicherte Daten (localStorage)</h3>
              <ul className="legal-list">
                <li>
                  <code>spurwechsel_personal_profile_v1</code> – Fahrzeugklasse, Fitness-/Watt-Wert,
                  Radanteil, Akku- und Ladegerät-Daten.
                </li>
                <li>
                  <code>spurwechsel_comments_v1</code> – von dir lokal angelegte Hinweise &amp;
                  Kommentare.
                </li>
                <li>
                  <code>spurwechsel_weekend_overrides_v1</code> &amp;{' '}
                  <code>spurwechsel_weekend_custom_v1</code> – eigene oder angepasste
                  Wochenendtouren.
                </li>
                <li>
                  <code>spurwechsel_quick_trips_v1</code> – deine lokal gespeicherten und
                  bearbeiteten Schnelltouren.
                </li>
                <li>
                  <code>spurwechsel_favorite_places_v1</code> – deine gespeicherten Lieblingsorte.
                </li>
                <li>
                  <code>spurwechsel_custom_events_v1</code> – lokal angelegte oder per{' '}
                  <code>.ics</code> importierte Events.
                </li>
                <li>
                  <code>modum:user-catalog:v1</code> – deine eigenen importierten Katalog-Einträge (
                  <code>source: &apos;user&apos;</code>).
                </li>
                <li>
                  <code>modum:last-tour:v1</code> – Offline-Snapshot der letzten erfolgreichen Route
                  (max. 14 Tage TTL).
                </li>
                <li>
                  <code>modum:cloud-consent:v1</code> – deine optionale Einwilligung zur
                  Cloud-Anmeldung (jederzeit widerrufbar).
                </li>
                <li>
                  <code>spurwechsel_legal_ack_v1</code> – Speicherung, dass der Erstbesuchs-Hinweis
                  bestätigt wurde.
                </li>
              </ul>

              <div className="legal-delete-box">
                <div>
                  <strong>Lokale Browserdaten verwalten</strong>
                  <div style={{ fontSize: '0.73rem', color: 'var(--ink-secondary)' }}>
                    Löscht Profil, Kommentare, eigene Touren, Offline-Snapshot, Cloud-Einwilligung
                    und Hinweis-Status sofort aus diesem Browser.
                  </div>
                </div>
                {!confirmClear ? (
                  <button
                    type="button"
                    className="btn btn--secondary"
                    style={{ padding: '6px 10px', fontSize: '0.74rem', flexShrink: 0 }}
                    onClick={() => {
                      setClearedNotice(false);
                      setConfirmClear(true);
                    }}
                  >
                    <Trash2 size={13} /> Alle lokalen Browserdaten löschen
                  </button>
                ) : (
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn btn--secondary"
                      style={{ padding: '6px 10px', fontSize: '0.73rem' }}
                      onClick={() => setConfirmClear(false)}
                    >
                      Abbrechen
                    </button>
                    <button
                      type="button"
                      className="btn btn--primary"
                      style={{
                        padding: '6px 10px',
                        fontSize: '0.73rem',
                        background: 'var(--color-alert-crimson)',
                        borderColor: 'var(--color-alert-crimson)',
                      }}
                      onClick={handleConfirmDelete}
                    >
                      Endgültig löschen
                    </button>
                  </div>
                )}
              </div>
              {clearedNotice && (
                <div className="legal-callout legal-callout--ok">
                  Alle lokalen <code>spurwechsel_*</code>- und <code>modum:*</code>-Daten wurden aus
                  diesem Browser entfernt und auf den Ausgangszustand zurückgesetzt.
                </div>
              )}

              <h3>4. Hosting &amp; externe Datenabrufe (IP-Übermittlung)</h3>
              <p>
                Bei Aufruf dieser statischen Web-App über <strong>GitHub Pages</strong> (GitHub
                Inc., USA) werden technisch notwendige Server-Logs (u. a. IP-Adresse, Zeitpunkt,
                Browser) verarbeitet. Es werden <strong>keine externen Schriftarten</strong>{' '}
                (z. B. Google Fonts) geladen – MODUM nutzt datensparsame Systemschriften. Außerdem
                ruft dein Browser bei aktiver Planung direkt folgende offene Drittanbieter auf
                (technisch bedingt mit IP-Adresse und abgefragtem Koordinaten-/Suchbereich):
              </p>
              <ul className="legal-list">
                <li>
                  <strong>OpenFreeMap / OpenStreetMap-Vektorkacheln</strong> (
                  <code>tiles.openfreemap.org</code>) – Kartendarstellung.
                </li>
                <li>
                  <strong>Transitous (MOTIS)</strong> (<code>api.transitous.org</code>) –
                  europaweite ÖV-/Bahn-/Fernbus-Fahrpläne und Ortssuche.
                </li>
                <li>
                  <strong>SBB / ÖV Schweiz OpenData</strong> (<code>transport.opendata.ch</code>) –
                  Schweizer Live-Abfahrten.
                </li>
                <li>
                  <strong>BRouter</strong> (<code>brouter.de</code>) – Rad- und Fußrouting inkl.
                  Höhenprofil.
                </li>
                <li>
                  <strong>OSRM / OpenStreetMap DE</strong> (<code>routing.openstreetmap.de</code>) –
                  Fallback-Routing bei Zeitüberschreitung.
                </li>
                <li>
                  <strong>Open-Meteo Elevation API</strong> (<code>api.open-meteo.com</code>) –
                  Höhendaten im Fallback-Modus.
                </li>
              </ul>

              <h3>5. Rechtsgrundlagen &amp; deine Rechte (DSGVO)</h3>
              <p>
                Rechtsgrundlage für die technisch erforderliche Auslieferung und von dir aktiv
                ausgelösten Routen-/Fahrplanabfragen ist Art. 6 Abs. 1 lit. f DSGVO (berechtigtes
                Interesse am funktionsfähigen Betrieb). Für die optionale Konto-Anmeldung gilt deine
                ausdrückliche Einwilligung (Art. 6 Abs. 1 lit. a DSGVO, § 25 TDDDG) bzw. die
                Bereitstellung der von dir gewünschten Synchronisationsfunktion (Art. 6 Abs. 1
                lit. b DSGVO). Dir stehen gegenüber der verantwortlichen Stelle die Rechte auf{' '}
                <strong>Auskunft (Art. 15)</strong>, <strong>Berichtigung (Art. 16)</strong>,{' '}
                <strong>Löschung (Art. 17)</strong>, <strong>Einschränkung (Art. 18)</strong>,{' '}
                <strong>Datenübertragbarkeit (Art. 20)</strong>,{' '}
                <strong>Widerspruch (Art. 21)</strong>,{' '}
                <strong>Widerruf deiner Einwilligung (Art. 7 Abs. 3)</strong> sowie ein{' '}
                <strong>Beschwerderecht bei einer Aufsichtsbehörde (Art. 77 DSGVO)</strong> zu.
              </p>

              <h3>6. Optionale Konten &amp; Cloud-Sync (Firebase Auth &amp; Cloud Firestore)</h3>
              <ul className="legal-list">
                <li>
                  <strong>Striktes Opt-in (kein Tracking):</strong> Das Firebase-SDK wird erst nach
                  deiner ausdrücklichen Zustimmung im Dialog <em>Konto &amp; Privat</em> geladen.
                  Es ist <strong>kein Firebase Analytics</strong> eingebunden.
                </li>
                <li>
                  <strong>Anbieter &amp; Speicherort:</strong> Google Ireland Limited / Google LLC
                  (Absicherung über EU-US Data Privacy Framework &amp; Standardvertragsklauseln).
                  Empfohlener Firestore-Standort: <code>europe-west3</code> (Frankfurt am Main, EU).
                </li>
                <li>
                  <strong>Gespeicherte Kontodaten:</strong> Firebase-UID, dein Mobilitätsprofil (
                  <code>/users/{'{uid}'}</code>), deine privaten Routen (
                  <code>/users/{'{uid}'}/routes</code>) und deine privaten Orte (
                  <code>/users/{'{uid}'}/places</code>). Andere Nutzer:innen haben darauf keinen
                  Zugriff. Der öffentliche Katalog (<code>/catalog</code>) enthält keine
                  personenbezogenen Daten Dritter.
                </li>
                <li>
                  <strong>Self-Service-Rechte direkt in der App:</strong> Im Tab{' '}
                  <em>Konto &amp; DSGVO</em> kannst du jederzeit alle deine Cloud-Daten als JSON
                  exportieren (<strong>Art. 20 DSGVO</strong>) oder alle Cloud-Daten inklusive
                  Firebase-Konto endgültig löschen (<strong>Art. 17 DSGVO</strong>).
                </li>
                <li>
                  <strong>Betreiber-Hinweis vor breiter Veröffentlichung:</strong> Vor dem
                  öffentlichen Produktivbetrieb müssen im Impressum reale Betreiberdaten (§ 5 DDG,
                  § 18 Abs. 2 MStV) eingetragen und in der Firebase Console das Data Processing
                  Addendum (AVV/DPA) bestätigt werden.
                </li>
              </ul>
            </section>
          )}

          {tab === 'rules' && (
            <section className="legal-section">
              <h3>1. Community- &amp; Kommentarregeln</h3>
              <ul className="legal-list">
                <li>
                  <strong>Sachlich &amp; hilfreich:</strong> Fokus auf reale Umstiege,
                  Aufzugsmaße, Rampen, Radmitnahme, Lade- oder Einkehrmöglichkeiten.
                </li>
                <li>
                  <strong>Datenschutz Dritter:</strong> Keine vollständigen Namen, Telefonnummern,
                  Kennzeichen oder privaten Adressen Dritter eintragen.
                </li>
                <li>
                  <strong>Keine Werbung / kein Spam:</strong> Keine irreführenden Links,
                  eigenwirtschaftliche Werbung oder diskriminierenden Inhalte.
                </li>
                <li>
                  <strong>Urheberrecht:</strong> Nur eigene Texte/Beobachtungen teilen.
                </li>
                <li>
                  <strong>Speicherung &amp; Moderation:</strong> Im aktuellen Prototyp bleiben
                  Kommentare lokal in deinem Browser. In einer künftigen geteilten Cloud-Version
                  gilt eine Moderations- und Meldefunktion.
                </li>
              </ul>

              <h3>2. Open-Data-Lizenzen &amp; Quellen-Attribution</h3>
              <ul className="legal-list">
                <li>
                  <strong>Kartendaten:</strong> ©{' '}
                  <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                    OpenStreetMap
                  </a>
                  -Mitwirkende (ODbL 1.0).
                </li>
                <li>
                  <strong>Kartenkacheln &amp; Renderer:</strong>{' '}
                  <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">
                    OpenFreeMap
                  </a>{' '}
                  &amp; MapLibre GL JS (BSD-3-Clause).
                </li>
                <li>
                  <strong>Fahrplandaten:</strong>{' '}
                  <a href="https://transitous.org/" target="_blank" rel="noreferrer">
                    Transitous (MOTIS)
                  </a>{' '}
                  auf Basis offener GTFS-Feeds (u. a. DELFI, SBB/opentransportdata.swiss, SNCF,
                  ÖBB, Trenitalia/Regionen) sowie{' '}
                  <a href="https://transport.opendata.ch/" target="_blank" rel="noreferrer">
                    transport.opendata.ch
                  </a>
                  .
                </li>
                <li>
                  <strong>Rad-/Fußrouting &amp; Höhe:</strong> BRouter (brouter.de), OSRM
                  (routing.openstreetmap.de) und Open-Meteo Elevation API (CC BY 4.0).
                </li>
              </ul>
            </section>
          )}

          {tab === 'imprint' && (
            <section className="legal-section">
              <h3>Angaben gemäß § 5 DDG (ehem. TMG)</h3>
              <p>
                <span className="legal-placeholder">
                  [Vor- und Nachname bzw. Organisation einsetzen]
                  <br />
                  [Straße und Hausnummer einsetzen]
                  <br />
                  [PLZ und Ort, Land einsetzen]
                </span>
              </p>

              <h3>Kontakt</h3>
              <p>
                E-Mail: <code>modum-support@googlegroups.com</code>
                <br />
                Telefon: <span className="legal-placeholder">[Telefonnummer optional einsetzen]</span>
              </p>

              <h3>Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV</h3>
              <p>
                <span className="legal-placeholder">
                  [Vor- und Nachname, Anschrift wie oben einsetzen]
                </span>
              </p>

              <h3>Projektstatus &amp; technische Version</h3>
              <p>
                MODUM ist ein nicht-kommerzieller, offener Konzept-Prototyp ohne
                Vertragsabschluss- oder Verkaufsfunktion.
                <br />
                Wissensgraph-Schema: <code>v{schemaVersion}</code> · Hosting: GitHub Pages
              </p>
            </section>
          )}
        </div>

        <footer
          className="modal-footer"
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            padding: '12px 18px',
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <button type="button" className="btn btn--primary" onClick={onClose}>
            Schließen
          </button>
        </footer>
      </div>
    </div>
  );
}
