import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Bookmark,
  Check,
  Cloud,
  CloudOff,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  Link2,
  LogIn,
  LogOut,
  MapPin,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { isFirebaseConfigured } from '../config/firebaseConfig';
import type {
  CatalogCategory,
  CatalogCategoryDef,
  CatalogEntry,
  CatalogKind,
} from '../types/catalog';
import type { CloudPrivateRoute, PrivateRouteStatus } from '../types/cloud';
import type { ComputedRoute, CountryCode, KnowledgeNode, PersonalProfile } from '../types/graph';
import {
  getCategoryLabel,
  parseImportedCatalogJson,
  validateCatalogEntryDetailed,
} from '../lib/catalogStore';
import {
  buildGeminiCatalogPrompt,
  parsePastedPlaces,
  parsedPlaceToCatalogEntry,
  type PlacePasteParseResult,
} from '../lib/placeImportParser';
import {
  buildUserAccountExportJson,
  downloadUserAccountExportJson,
  privateRouteFromComputedRoute,
} from '../lib/cloudSync';
import {
  clearCloudConsent,
  deleteCurrentAuthAccount,
  hasCloudConsent,
  isAdminUser,
  setCloudConsent,
  signInWithGoogle,
  signOutUser,
} from '../lib/firebase';

export type AccountTab = 'routes' | 'places' | 'privacy';

interface AccountModalProps {
  user: User | null;
  personalProfile: PersonalProfile;
  activeRoute: ComputedRoute | null;
  nodeMap: Map<string, KnowledgeNode>;
  travelDate: string;
  privateRoutes: CloudPrivateRoute[];
  privatePlaces: CatalogEntry[];
  localUserPlaces: CatalogEntry[];
  categories: CatalogCategoryDef[];
  pickedCoords: [number, number] | null;
  onClearPickedCoords: () => void;
  onRequestMapPick: () => void;
  onSavePrivateRoute: (route: CloudPrivateRoute) => Promise<void>;
  onDeletePrivateRoute: (routeId: string) => Promise<void>;
  onLoadPrivateRoute: (route: CloudPrivateRoute) => void;
  onSavePrivatePlace: (entry: CatalogEntry) => Promise<void>;
  onDeletePrivatePlace: (placeId: string) => Promise<void>;
  onSyncProfileToCloud: () => Promise<void>;
  onDeleteAllCloudData: () => Promise<void>;
  onOpenAdminCatalog: () => void;
  onOpenPrivacyDocs: () => void;
  onConsentChanged: (accepted: boolean) => void;
  onClose: () => void;
}

const ROUTE_STATUS_LABELS: Record<PrivateRouteStatus, string> = {
  planned: 'Geplant',
  done: 'Gefahren',
  favorite: 'Favorit',
};

function makePlaceSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
  return `priv-${base || 'ort'}-${Date.now().toString(36)}`.slice(0, 90);
}

export default function AccountModal({
  user,
  personalProfile,
  activeRoute,
  nodeMap,
  travelDate,
  privateRoutes,
  privatePlaces,
  localUserPlaces,
  categories,
  pickedCoords,
  onClearPickedCoords,
  onRequestMapPick,
  onSavePrivateRoute,
  onDeletePrivateRoute,
  onLoadPrivateRoute,
  onSavePrivatePlace,
  onDeletePrivatePlace,
  onSyncProfileToCloud,
  onDeleteAllCloudData,
  onOpenAdminCatalog,
  onOpenPrivacyDocs,
  onConsentChanged,
  onClose,
}: AccountModalProps) {
  const configured = isFirebaseConfigured();
  const isAdmin = isAdminUser(user);

  const [tab, setTab] = useState<AccountTab>('routes');
  const [consentChecked, setConsentChecked] = useState<boolean>(() => hasCloudConsent());
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [browserFallbackUrl, setBrowserFallbackUrl] = useState<string | null>(null);

  // Private route quick-save state
  const [routeStatus, setRouteStatus] = useState<PrivateRouteStatus>('planned');
  const [routeNote, setRouteNote] = useState('');

  // Private place quick-add state
  const [placeName, setPlaceName] = useState('');
  const [placeKind, setPlaceKind] = useState<CatalogKind>('camp');
  const [placeCategory, setPlaceCategory] = useState<CatalogCategory>('camp_bike');
  const [placeCountry, setPlaceCountry] = useState<CountryCode>('DE');
  const [placeLat, setPlaceLat] = useState('47.9977');
  const [placeLon, setPlaceLon] = useState('7.8414');
  const [placeRailAccess, setPlaceRailAccess] = useState('');
  const [placeBikeNotes, setPlaceBikeNotes] = useState('');
  const [placeUrl, setPlaceUrl] = useState('https://');
  const [placePasteJsonOpen, setPlacePasteJsonOpen] = useState(false);
  const [placePasteJsonText, setPlacePasteJsonText] = useState('');
  const [placeMapsOpen, setPlaceMapsOpen] = useState(false);
  const [placeMapsText, setPlaceMapsText] = useState('');
  const [placeMapsPreview, setPlaceMapsPreview] = useState<PlacePasteParseResult | null>(null);

  // DSGVO delete confirmation
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);

  useEffect(() => {
    if (pickedCoords) {
      setPlaceLat(pickedCoords[0].toFixed(5));
      setPlaceLon(pickedCoords[1].toFixed(5));
      setTab('places');
      onClearPickedCoords();
    }
  }, [pickedCoords, onClearPickedCoords]);

  const handleSignIn = async () => {
    if (!consentChecked) {
      setStatusMsg({
        kind: 'error',
        text: 'Bitte bestätige zuerst die freiwillige Einwilligung zur Konto-Anmeldung.',
      });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    setBrowserFallbackUrl(null);
    try {
      setCloudConsent(true);
      onConsentChanged(true);
      const res = await signInWithGoogle();
      if (!res.ok) {
        if (res.needsExternalBrowser && res.standaloneUrl) {
          setBrowserFallbackUrl(res.standaloneUrl);
        }
        setStatusMsg({ kind: 'error', text: res.error || 'Anmeldung fehlgeschlagen.' });
      } else {
        setStatusMsg({ kind: 'ok', text: 'Erfolgreich mit Google angemeldet.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await signOutUser();
      setStatusMsg({ kind: 'ok', text: 'Abgemeldet. Lokale Daten bleiben offline erhalten.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCurrentRoute = async () => {
    if (!user || !activeRoute) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const item = privateRouteFromComputedRoute(
        activeRoute,
        nodeMap,
        travelDate,
        personalProfile,
        user.uid,
        { status: routeStatus, notes: routeNote }
      );
      await onSavePrivateRoute(item);
      setRouteNote('');
      setStatusMsg({ kind: 'ok', text: `Route „${item.label}“ privat gespeichert.` });
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Route konnte nicht gespeichert werden.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddPrivatePlace = async () => {
    if (!user) return;
    const lat = Number(placeLat.replace(',', '.'));
    const lon = Number(placeLon.replace(',', '.'));
    const today = new Date().toISOString().slice(0, 10);
    const candidate: CatalogEntry = {
      id: makePlaceSlug(placeName),
      kind: placeKind,
      category: placeCategory,
      country: placeCountry,
      name: placeName.trim(),
      coords: [lat, lon],
      railAccess: placeRailAccess.trim() || 'Bahnanreise noch ergänzen.',
      bikeNotes: placeBikeNotes.trim() || 'Eigener privater Ort.',
      sourceUrl: placeUrl.trim() || (typeof window !== 'undefined' ? window.location.origin : 'https://example.org'),
      verifiedAt: today,
      source: 'user',
    };
    const check = validateCatalogEntryDetailed(candidate, 'Privater Ort');
    if (!check.valid) {
      setStatusMsg({ kind: 'error', text: check.errors.slice(0, 2).join(' | ') });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      await onSavePrivatePlace(check.entry);
      setPlaceName('');
      setPlaceRailAccess('');
      setPlaceBikeNotes('');
      setPlaceUrl('https://');
      setStatusMsg({ kind: 'ok', text: `Ort „${check.entry.name}“ privat gespeichert.` });
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Ort konnte nicht gespeichert werden.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSyncLocalPlaces = async () => {
    if (!user || localUserPlaces.length === 0) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      let count = 0;
      for (const entry of localUserPlaces) {
        await onSavePrivatePlace({ ...entry, source: 'user' });
        count += 1;
      }
      setStatusMsg({
        kind: 'ok',
        text: `${count} lokale Orte in deinen privaten Account übernommen.`,
      });
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Übernahme fehlgeschlagen.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCopyPrivateGeminiPrompt = async () => {
    const prompt = buildGeminiCatalogPrompt(categories, 'private');
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(prompt);
        setStatusMsg({
          kind: 'ok',
          text: 'KI-Prompt für Gemini kopiert! Kriterien ergänzen und das JSON-Ergebnis unter „JSON einfügen (KI-Import)“ einfügen.',
        });
      }
    } catch {
      setStatusMsg({ kind: 'error', text: 'Zwischenablage nicht verfügbar.' });
    }
  };

  const handlePrivatePasteJsonImport = async () => {
    if (!user) return;
    const cleaned = placePasteJsonText
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    if (!cleaned) {
      setStatusMsg({ kind: 'error', text: 'Bitte zuerst das JSON-Ergebnis einfügen.' });
      return;
    }
    const parsed = parseImportedCatalogJson(cleaned, 'private-paste-catalog.json');
    if (!parsed.ok) {
      setStatusMsg({ kind: 'error', text: parsed.error });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      let imported = 0;
      for (const entry of parsed.entries) {
        await onSavePrivatePlace({ ...entry, source: 'user' });
        imported += 1;
      }
      const droppedInfo =
        parsed.dropped > 0
          ? ` (${parsed.dropped} fehlerhafte verworfen${parsed.errors[0] ? `: ${parsed.errors[0]}` : ''})`
          : '';
      setPlacePasteJsonText('');
      setPlacePasteJsonOpen(false);
      setStatusMsg({
        kind: parsed.dropped > 0 ? 'error' : 'ok',
        text: `${imported} private(r) Ort(e) geprüft & gespeichert${droppedInfo}.`,
      });
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'KI-Import fehlgeschlagen.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleParsePrivateMaps = () => {
    const res = parsePastedPlaces(placeMapsText);
    setPlaceMapsPreview(res);
    if (res.places.length === 1 && res.shortLinksDetected.length === 0) {
      const p = res.places[0];
      setPlaceName(p.name);
      setPlaceLat(String(p.lat));
      setPlaceLon(String(p.lon));
      setPlaceCountry(p.country);
      if (p.sourceUrl) setPlaceUrl(p.sourceUrl);
      setStatusMsg({
        kind: 'ok',
        text: `Ort „${p.name}“ (${p.lat.toFixed(5)}, ${p.lon.toFixed(5)} · ${p.country}) ins Formular übernommen.`,
      });
    } else if (res.places.length === 0 && res.errors.length > 0 && res.shortLinksDetected.length === 0) {
      setStatusMsg({ kind: 'error', text: res.errors[0] });
    } else {
      setStatusMsg(null);
    }
  };

  const handleBulkImportPrivateMaps = async () => {
    if (!user || !placeMapsPreview || placeMapsPreview.places.length === 0) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      let imported = 0;
      for (const p of placeMapsPreview.places) {
        const entry = parsedPlaceToCatalogEntry(p, {
          idPrefix: 'priv',
          kind: placeKind,
          category: placeCategory,
          source: 'user',
        });
        await onSavePrivatePlace(entry);
        imported += 1;
      }
      setPlaceMapsText('');
      setPlaceMapsPreview(null);
      setPlaceMapsOpen(false);
      setStatusMsg({
        kind: 'ok',
        text: `${imported} Ort(e) aus Link/Koordinaten privat gespeichert.`,
      });
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Kartenlink-Import fehlgeschlagen.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExportCloudData = () => {
    if (!user) return;
    const payload = buildUserAccountExportJson(
      user.uid,
      personalProfile,
      privateRoutes,
      privatePlaces
    );
    downloadUserAccountExportJson(payload);
    setStatusMsg({
      kind: 'ok',
      text: 'Cloud-Datenexport heruntergeladen (Art. 20 DSGVO).',
    });
  };

  const handleFullDelete = async () => {
    if (!user) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await onDeleteAllCloudData();
      const authDel = await deleteCurrentAuthAccount();
      clearCloudConsent();
      onConsentChanged(false);
      setConsentChecked(false);
      setConfirmDeleteAccount(false);
      if (!authDel.ok) {
        setStatusMsg({
          kind: 'error',
          text: `Cloud-Daten gelöscht, aber Konto-Löschung fehlgeschlagen: ${authDel.error}`,
        });
      } else {
        setStatusMsg({
          kind: 'ok',
          text: 'Alle Cloud-Daten und dein Konto wurden gelöscht (Art. 17 DSGVO).',
        });
      }
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Löschung fehlgeschlagen.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Konto, private Routen und Datenschutz"
      onClick={onClose}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="modal-sheet cloud-modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <div>
            <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
              {user ? <Cloud size={18} /> : <CloudOff size={18} />}
              Konto &amp; Privat
              {isAdmin && <span className="badge badge--rail">Admin</span>}
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: 'var(--ink-secondary)' }}>
              {user
                ? `${user.displayName || user.email} · Synchronisation aktiv (kein Tracking)`
                : 'Optionales Konto (0 € Spark-Tarif) – MODUM bleibt auch ohne Login voll nutzbar.'}
            </p>
          </div>
          <button type="button" className="close-btn" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </header>

        <div className="modal-body cloud-modal-body">
          {statusMsg && (
            <div
              role={statusMsg.kind === 'error' ? 'alert' : 'status'}
              className={`alert-banner ${statusMsg.kind === 'error' ? 'alert-banner--warning' : 'alert-banner--info'}`}
            >
              <span>{statusMsg.text}</span>
            </div>
          )}

          {!configured && (
            <section className="cloud-card">
              <h3 className="cloud-card-title">
                <Shield size={15} /> Firebase Spark (0 €) noch nicht verbunden
              </h3>
              <p className="cloud-card-text">
                Der gesamte Code, die DSGVO-Einwilligung und die geprüften{' '}
                <code>firestore.rules</code> sind fertig vorbereitet. Um Google-Login &amp;
                Live-Sync kostenlos (ohne Kreditkarte) zu aktivieren:
              </p>
              <ol className="cloud-setup-steps">
                <li>
                  In der{' '}
                  <a
                    href="https://console.firebase.google.com/?utm_source=antigravity"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Firebase Console
                  </a>{' '}
                  ein Projekt im <strong>Spark-Tarif</strong> anlegen (ohne Analytics).
                </li>
                <li>
                  <em>Authentication → Google</em> aktivieren &amp; unter{' '}
                  <em>Autorisierte Domains</em> deine App-Domain eintragen.
                </li>
                <li>
                  <em>Firestore Database</em> in <code>europe-west3</code> (Frankfurt) anlegen &amp;
                  <code>firestore.rules</code> veröffentlichen.
                </li>
                <li>
                  Öffentliche Web-App-Config in <code>src/config/firebaseConfig.ts</code> (oder als{' '}
                  <code>VITE_FIREBASE_*</code>-Secrets) eintragen.
                </li>
              </ol>
            </section>
          )}

          {!user ? (
            <section className="cloud-card">
              <h3 className="cloud-card-title">
                <ShieldCheck size={15} /> Freiwillige Anmeldung (Opt-in · kein Tracking)
              </h3>
              <p className="cloud-card-text">
                Mit einem Google-Konto kannst du eigene private Routen, private Orte/Camps und dein
                Radprofil geräteübergreifend sichern. Es wird <strong>kein Analytics</strong> geladen;
                das Firebase-SDK startet erst nach deiner Zustimmung.
              </p>
              <label className="cloud-consent-row">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                />
                <span>
                  Ich stimme der optionalen Konto-Anmeldung über Google / Firebase (EU-Standort
                  Frankfurt, kein Tracking) zu. Jederzeit widerruf- und löschbar.{' '}
                  <button
                    type="button"
                    className="cloud-link-btn"
                    onClick={onOpenPrivacyDocs}
                  >
                    Datenschutz lesen
                  </button>
                </span>
              </label>

              <div className="cloud-actions-row">
                <button
                  type="button"
                  className="btn btn--primary cloud-btn-touch"
                  disabled={busy || !configured}
                  onClick={handleSignIn}
                >
                  <LogIn size={15} />
                  {busy ? 'Anmeldung …' : 'Mit Google anmelden'}
                </button>
              </div>

              {browserFallbackUrl && (
                <a
                  href={browserFallbackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn--secondary cloud-btn-touch"
                >
                  <ExternalLink size={14} /> Im Browser öffnen zum Anmelden
                </a>
              )}
            </section>
          ) : (
            <>
              {isAdmin && (
                <div className="cloud-admin-strip">
                  <span>
                    <strong>Admin-Zugang aktiv</strong> (Katalog-Verwaltung)
                  </span>
                  <button
                    type="button"
                    className="btn btn--primary cloud-btn-touch"
                    onClick={onOpenAdminCatalog}
                  >
                    <Shield size={14} /> Live-Katalog verwalten
                  </button>
                </div>
              )}

              <div className="legal-tabs-bar" role="tablist" aria-label="Account-Bereiche">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'routes'}
                  className={`preset-chip cloud-tab-chip${tab === 'routes' ? ' preset-chip--active' : ''}`}
                  onClick={() => setTab('routes')}
                >
                  <Bookmark size={12} /> Private Routen ({privateRoutes.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'places'}
                  className={`preset-chip cloud-tab-chip${tab === 'places' ? ' preset-chip--active' : ''}`}
                  onClick={() => setTab('places')}
                >
                  <MapPin size={12} /> Private Orte ({privatePlaces.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'privacy'}
                  className={`preset-chip cloud-tab-chip${tab === 'privacy' ? ' preset-chip--active' : ''}`}
                  onClick={() => setTab('privacy')}
                >
                  <ShieldCheck size={12} /> Konto &amp; DSGVO
                </button>
              </div>

              {tab === 'routes' && (
                <section className="cloud-section">
                  <div className="cloud-card">
                    <h3 className="cloud-card-title">Aktuelle Route privat speichern</h3>
                    {activeRoute ? (
                      <>
                        <p className="cloud-card-text">
                          <strong>{activeRoute.label}</strong> ({activeRoute.totalDistanceKm} km ·{' '}
                          {activeRoute.totalDurationMin} Min.)
                        </p>
                        <div className="cloud-form-grid">
                          <label className="cloud-field">
                            <span>Status</span>
                            <select
                              value={routeStatus}
                              onChange={(e) => setRouteStatus(e.target.value as PrivateRouteStatus)}
                            >
                              <option value="planned">Geplant</option>
                              <option value="done">Gefahren</option>
                              <option value="favorite">Favorit</option>
                            </select>
                          </label>
                          <label className="cloud-field">
                            <span>Notiz (optional)</span>
                            <input
                              type="text"
                              maxLength={1000}
                              placeholder="z. B. Anhänger-tauglich, Reservierung nötig"
                              value={routeNote}
                              onChange={(e) => setRouteNote(e.target.value)}
                            />
                          </label>
                        </div>
                        <button
                          type="button"
                          className="btn btn--primary cloud-btn-touch"
                          disabled={busy}
                          onClick={handleSaveCurrentRoute}
                        >
                          <Bookmark size={14} /> Privat speichern
                        </button>
                      </>
                    ) : (
                      <p className="cloud-card-text">
                        Berechne zuerst im Planer eine Route, um sie privat in deinem Account zu
                        speichern.
                      </p>
                    )}
                  </div>

                  {privateRoutes.length === 0 ? (
                    <p className="cloud-empty">Noch keine privaten Routen gespeichert.</p>
                  ) : (
                    <div className="cloud-list">
                      {privateRoutes.map((route) => (
                        <article key={route.id} className="cloud-list-item">
                          <div>
                            <strong>{route.label}</strong>
                            <div className="cloud-list-meta">
                              <span className="badge badge--rail">
                                {ROUTE_STATUS_LABELS[route.status]}
                              </span>{' '}
                              {route.travelDate} · {route.departTime} Uhr
                            </div>
                            {route.notes && <div className="cloud-list-note">{route.notes}</div>}
                          </div>
                          <div className="cloud-item-actions">
                            <button
                              type="button"
                              className="btn btn--secondary cloud-btn-touch"
                              onClick={() => onLoadPrivateRoute(route)}
                            >
                              Laden
                            </button>
                            <button
                              type="button"
                              className="close-btn cloud-icon-touch"
                              aria-label={`Route ${route.label} löschen`}
                              onClick={() => onDeletePrivateRoute(route.id)}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {tab === 'places' && (
                <section className="cloud-section">
                  <div className="cloud-actions-row">
                    <button
                      id="btn-private-json-import"
                      type="button"
                      className="btn btn--primary cloud-btn-touch"
                      onClick={() => setPlacePasteJsonOpen((v) => !v)}
                    >
                      <FileJson size={14} /> JSON einfügen (KI-Import)
                    </button>
                    <button
                      id="btn-private-copy-prompt"
                      type="button"
                      className="btn btn--secondary cloud-btn-touch"
                      onClick={handleCopyPrivateGeminiPrompt}
                    >
                      <Copy size={14} /> KI-Prompt kopieren
                    </button>
                    <button
                      id="btn-private-maps-import"
                      type="button"
                      className="btn btn--secondary cloud-btn-touch"
                      onClick={() => setPlaceMapsOpen((v) => !v)}
                    >
                      <Link2 size={14} /> Google Maps / Link
                    </button>
                  </div>

                  {placePasteJsonOpen && (
                    <div className="cloud-card">
                      <h3 className="cloud-card-title">
                        <FileJson size={15} /> JSON aus Gemini / KI privat importieren
                      </h3>
                      <p className="cloud-card-text">
                        Füge hier das JSON-Array aus Gemini ein. Alle Einträge werden geprüft und
                        strikt privat in deinem Konto gespeichert (nur für dich sichtbar).
                      </p>
                      <textarea
                        rows={6}
                        className="cloud-textarea"
                        placeholder='[ { "id": "priv-spot-2027", "kind": "camp", ... } ]'
                        aria-label="JSON für private Orte einfügen"
                        value={placePasteJsonText}
                        onChange={(e) => setPlacePasteJsonText(e.target.value)}
                      />
                      <div className="cloud-actions-row">
                        <button
                          type="button"
                          className="btn btn--primary cloud-btn-touch"
                          disabled={busy || !placePasteJsonText.trim()}
                          onClick={handlePrivatePasteJsonImport}
                        >
                          <Check size={14} /> {busy ? 'Importiere …' : 'Prüfen & privat speichern'}
                        </button>
                        <button
                          type="button"
                          className="btn btn--secondary cloud-btn-touch"
                          onClick={() => setPlacePasteJsonOpen(false)}
                        >
                          Schließen
                        </button>
                      </div>
                    </div>
                  )}

                  {placeMapsOpen && (
                    <div className="cloud-card">
                      <h3 className="cloud-card-title">
                        <Link2 size={15} /> Google Maps / Link / Koordinaten einfügen
                      </h3>
                      <p className="cloud-card-text">
                        Unterstützt lange Google-Maps-Links, Apple Maps, OpenStreetMap,{' '}
                        <code>geo:</code>-Links sowie Dezimal-/DMS-Koordinaten (einzeln oder mehrere
                        Zeilen).
                      </p>
                      <textarea
                        rows={4}
                        className="cloud-textarea"
                        placeholder="https://www.google.com/maps/place/... oder 47.9977, 7.8414"
                        aria-label="Google-Maps-Link oder Koordinaten einfügen"
                        value={placeMapsText}
                        onChange={(e) => setPlaceMapsText(e.target.value)}
                      />
                      <div className="cloud-actions-row">
                        <button
                          type="button"
                          className="btn btn--primary cloud-btn-touch"
                          disabled={busy || !placeMapsText.trim()}
                          onClick={handleParsePrivateMaps}
                        >
                          <Check size={14} /> Auswerten
                        </button>
                        <button
                          type="button"
                          className="btn btn--secondary cloud-btn-touch"
                          onClick={() => {
                            setPlaceMapsOpen(false);
                            setPlaceMapsPreview(null);
                          }}
                        >
                          Schließen
                        </button>
                      </div>

                      {placeMapsPreview && placeMapsPreview.shortLinksDetected.length > 0 && (
                        <div className="alert-banner alert-banner--warning" role="alert">
                          <span>
                            Kurzlink erkannt (<code>maps.app.goo.gl</code> / <code>goo.gl/maps</code>
                            ). Browser blockieren die Weiterleitung per CORS – bitte den Link einmal
                            im Browser öffnen und die lange URL oder Koordinaten kopieren (oder in
                            Gemini mit dem KI-Prompt umwandeln).
                          </span>
                        </div>
                      )}

                      {placeMapsPreview && placeMapsPreview.places.length > 1 && (
                        <div className="cloud-list">
                          {placeMapsPreview.places.map((p, idx) => (
                            <div key={`${p.lat}-${p.lon}-${idx}`} className="cloud-list-item">
                              <div>
                                <strong>{p.name}</strong>
                                <div className="cloud-list-meta">
                                  {p.country} · {p.lat.toFixed(5)}, {p.lon.toFixed(5)} · {p.provider}
                                </div>
                              </div>
                            </div>
                          ))}
                          <button
                            type="button"
                            className="btn btn--primary cloud-btn-touch"
                            disabled={busy}
                            onClick={handleBulkImportPrivateMaps}
                          >
                            <Plus size={14} /> Alle {placeMapsPreview.places.length} Orte privat
                            speichern
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="cloud-card">
                    <h3 className="cloud-card-title">Neuen privaten Ort anlegen</h3>
                    <div className="cloud-form-grid">
                      <label className="cloud-field">
                        <span>Name *</span>
                        <input
                          type="text"
                          maxLength={200}
                          placeholder="z. B. Lieblingscamp Vogesen"
                          value={placeName}
                          onChange={(e) => setPlaceName(e.target.value)}
                        />
                      </label>
                      <label className="cloud-field">
                        <span>Land</span>
                        <select
                          value={placeCountry}
                          onChange={(e) => setPlaceCountry(e.target.value as CountryCode)}
                        >
                          <option value="DE">DE</option>
                          <option value="FR">FR</option>
                          <option value="CH">CH</option>
                          <option value="AT">AT</option>
                          <option value="IT">IT</option>
                        </select>
                      </label>
                      <label className="cloud-field">
                        <span>Typ</span>
                        <select
                          value={placeKind}
                          onChange={(e) => setPlaceKind(e.target.value as CatalogKind)}
                        >
                          <option value="camp">Camp</option>
                          <option value="shelter">Unterkunft / Schutz</option>
                          <option value="event">Event</option>
                          <option value="hub">Hub / Startpunkt</option>
                        </select>
                      </label>
                      <label className="cloud-field">
                        <span>Kategorie</span>
                        <select
                          value={placeCategory}
                          onChange={(e) => setPlaceCategory(e.target.value as CatalogCategory)}
                        >
                          {categories.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.label}
                            </option>
                          ))}
                          {!categories.some((c) => c.id === placeCategory) && (
                            <option value={placeCategory}>{placeCategory}</option>
                          )}
                        </select>
                      </label>
                      <label className="cloud-field">
                        <span>Breitengrad (lat)</span>
                        <input
                          type="text"
                          value={placeLat}
                          onChange={(e) => setPlaceLat(e.target.value)}
                        />
                      </label>
                      <label className="cloud-field">
                        <span>Längengrad (lon)</span>
                        <input
                          type="text"
                          value={placeLon}
                          onChange={(e) => setPlaceLon(e.target.value)}
                        />
                      </label>
                      <label className="cloud-field cloud-field--full">
                        <span>Bahnanreise</span>
                        <input
                          type="text"
                          maxLength={1000}
                          placeholder="z. B. TER bis Colmar, dann 8 km Radweg"
                          value={placeRailAccess}
                          onChange={(e) => setPlaceRailAccess(e.target.value)}
                        />
                      </label>
                      <label className="cloud-field cloud-field--full">
                        <span>Rad-Notizen</span>
                        <input
                          type="text"
                          maxLength={1500}
                          placeholder="z. B. Ruhige Zeltwiese, Strom für E-Bike"
                          value={placeBikeNotes}
                          onChange={(e) => setPlaceBikeNotes(e.target.value)}
                        />
                      </label>
                      <label className="cloud-field cloud-field--full">
                        <span>Quellen-URL (http/https)</span>
                        <input
                          type="url"
                          maxLength={2048}
                          value={placeUrl}
                          onChange={(e) => setPlaceUrl(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="cloud-actions-row">
                      <button
                        type="button"
                        className="btn btn--secondary cloud-btn-touch"
                        onClick={onRequestMapPick}
                      >
                        <MapPin size={14} /> Auf Karte wählen
                      </button>
                      <button
                        type="button"
                        className="btn btn--primary cloud-btn-touch"
                        disabled={busy || !placeName.trim()}
                        onClick={handleAddPrivatePlace}
                      >
                        <Plus size={14} /> Privat speichern
                      </button>
                    </div>
                  </div>

                  {localUserPlaces.length > 0 && (
                    <div className="cloud-inline-banner">
                      <span>
                        {localUserPlaces.length} lokale Einträge aus diesem Browser in die Cloud
                        übernehmen?
                      </span>
                      <button
                        type="button"
                        className="btn btn--secondary cloud-btn-touch"
                        disabled={busy}
                        onClick={handleSyncLocalPlaces}
                      >
                        <RefreshCw size={13} /> Synchronisieren
                      </button>
                    </div>
                  )}

                  {privatePlaces.length === 0 ? (
                    <p className="cloud-empty">Noch keine privaten Orte in der Cloud.</p>
                  ) : (
                    <div className="cloud-list">
                      {privatePlaces.map((place) => (
                        <article key={place.id} className="cloud-list-item">
                          <div>
                            <strong>{place.name}</strong>
                            <div className="cloud-list-meta">
                              {getCategoryLabel(place.category, categories)} · {place.country} ·{' '}
                              {place.coords[0].toFixed(4)}, {place.coords[1].toFixed(4)}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="close-btn cloud-icon-touch"
                            aria-label={`Ort ${place.name} löschen`}
                            onClick={() => onDeletePrivatePlace(place.id)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {tab === 'privacy' && (
                <section className="cloud-section">
                  <div className="cloud-card">
                    <h3 className="cloud-card-title">Profil-Synchronisation</h3>
                    <p className="cloud-card-text">
                      Deine anonyme Konto-UID: <code>{user.uid}</code>{' '}
                      <button
                        type="button"
                        className="cloud-link-btn"
                        onClick={() => {
                          if (typeof navigator !== 'undefined' && navigator.clipboard) {
                            navigator.clipboard.writeText(user.uid).catch(() => {});
                            setStatusMsg({ kind: 'ok', text: 'Anonyme UID kopiert.' });
                          }
                        }}
                      >
                        UID kopieren
                      </button>
                    </p>
                    <div className="cloud-actions-row">
                      <button
                        type="button"
                        className="btn btn--secondary cloud-btn-touch"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          setStatusMsg(null);
                          try {
                            await onSyncProfileToCloud();
                            setStatusMsg({ kind: 'ok', text: 'Profil in die Cloud gesichert.' });
                          } catch (err) {
                            setStatusMsg({
                              kind: 'error',
                              text: err instanceof Error ? err.message : 'Sync fehlgeschlagen.',
                            });
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        <Check size={14} /> Profil jetzt sichern
                      </button>
                      <button
                        type="button"
                        className="btn btn--secondary cloud-btn-touch"
                        onClick={handleExportCloudData}
                      >
                        <Download size={14} /> Daten exportieren (Art. 20)
                      </button>
                    </div>
                  </div>

                  <div className="cloud-card">
                    <h3 className="cloud-card-title">Sitzung &amp; Löschung (Art. 17 DSGVO)</h3>
                    <div className="cloud-actions-row">
                      <button
                        type="button"
                        className="btn btn--secondary cloud-btn-touch"
                        disabled={busy}
                        onClick={handleSignOut}
                      >
                        <LogOut size={14} /> Abmelden
                      </button>
                      {!confirmDeleteAccount ? (
                        <button
                          type="button"
                          className="btn btn--secondary cloud-btn-touch cloud-btn-danger-outline"
                          onClick={() => setConfirmDeleteAccount(true)}
                        >
                          <Trash2 size={14} /> Cloud-Daten &amp; Konto löschen
                        </button>
                      ) : (
                        <div className="cloud-actions-row">
                          <button
                            type="button"
                            className="btn btn--secondary cloud-btn-touch"
                            onClick={() => setConfirmDeleteAccount(false)}
                          >
                            Abbrechen
                          </button>
                          <button
                            type="button"
                            className="btn btn--primary cloud-btn-touch cloud-btn-danger"
                            disabled={busy}
                            onClick={handleFullDelete}
                          >
                            Endgültig löschen
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
