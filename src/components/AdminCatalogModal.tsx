import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileJson,
  Link2,
  MapPin,
  Plus,
  Shield,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  CatalogCategory,
  CatalogCategoryDef,
  CatalogEntry,
  CatalogKind,
  CatalogSeasonality,
  ModumCatalogFile,
} from '../types/catalog';
import type { CountryCode } from '../types/graph';
import {
  CATEGORY_SLUG_RE,
  getCategoryLabel,
  parseImportedCatalogJson,
  slugifyCategoryId,
  validateCatalogEntryDetailed,
} from '../lib/catalogStore';
import {
  buildGeminiCatalogPrompt,
  parsePastedPlaces,
  parsedPlaceToCatalogEntry,
  type PlacePasteParseResult,
} from '../lib/placeImportParser';

type AdminFilter = 'all' | 'needs_check' | 'hidden' | 'events' | 'places';

interface AdminCatalogModalProps {
  liveItems: CatalogEntry[];
  staticItems: CatalogEntry[];
  categories: CatalogCategoryDef[];
  pickedCoords: [number, number] | null;
  onClearPickedCoords: () => void;
  onRequestMapPick: () => void;
  onSaveItem: (entry: CatalogEntry) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onSaveCategory: (cat: CatalogCategoryDef) => Promise<void>;
  onDeleteCategory: (categoryId: string) => Promise<void>;
  onSeedFromStatic: () => Promise<{ uploaded: number; skipped: number }>;
  onClose: () => void;
}

function makeEmptyForm(): CatalogEntry {
  return {
    id: '',
    kind: 'event',
    category: 'gravel',
    country: 'DE',
    name: '',
    coords: [47.9977, 7.8414],
    railAccess: '',
    bikeNotes: '',
    sourceUrl: 'https://',
    verifiedAt: new Date().toISOString().slice(0, 10),
    seasonality: 'seasonal',
    source: 'curated',
    needsCoordCheck: false,
  };
}

function slugifyId(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 64);
}

export default function AdminCatalogModal({
  liveItems,
  staticItems,
  categories,
  pickedCoords,
  onClearPickedCoords,
  onRequestMapPick,
  onSaveItem,
  onDeleteItem,
  onSaveCategory,
  onDeleteCategory,
  onSeedFromStatic,
  onClose,
}: AdminCatalogModalProps) {
  const [filter, setFilter] = useState<AdminFilter>('all');
  const [form, setForm] = useState<CatalogEntry>(() => makeEmptyForm());
  const [latText, setLatText] = useState('47.9977');
  const [lonText, setLonText] = useState('7.8414');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [mapsOpen, setMapsOpen] = useState(false);
  const [mapsText, setMapsText] = useState('');
  const [mapsPreview, setMapsPreview] = useState<PlacePasteParseResult | null>(null);
  const [catPanelOpen, setCatPanelOpen] = useState(false);
  const [newCatLabel, setNewCatLabel] = useState('');
  const [newCatId, setNewCatId] = useState('');
  const [newCatIdTouched, setNewCatIdTouched] = useState(false);
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);

  useEffect(() => {
    if (pickedCoords) {
      const [lat, lon] = pickedCoords;
      setLatText(lat.toFixed(5));
      setLonText(lon.toFixed(5));
      setForm((curr) => ({
        ...curr,
        coords: [Number(lat.toFixed(5)), Number(lon.toFixed(5))],
        needsCoordCheck: false,
        bikeNotes: curr.bikeNotes.replace(/\s*needsCoordCheck:\s*true[^.]*\.?/gi, '').trim(),
      }));
      setStatusMsg({
        kind: 'ok',
        text: `Koordinate aus Karte übernommen: ${lat.toFixed(5)}, ${lon.toFixed(5)} (needsCoordCheck entfernt).`,
      });
      onClearPickedCoords();
    }
  }, [pickedCoords, onClearPickedCoords]);

  const combinedList = useMemo(() => {
    const map = new Map<string, { item: CatalogEntry; isLive: boolean }>();
    for (const item of staticItems) map.set(item.id, { item, isLive: false });
    for (const item of liveItems) map.set(item.id, { item, isLive: true });
    return Array.from(map.values()).sort((a, b) => a.item.name.localeCompare(b.item.name, 'de'));
  }, [staticItems, liveItems]);

  const filteredList = useMemo(() => {
    return combinedList.filter(({ item }) => {
      if (filter === 'needs_check') {
        return Boolean(item.needsCoordCheck || item.bikeNotes.includes('needsCoordCheck: true'));
      }
      if (filter === 'hidden') return item.hidden === true;
      if (filter === 'events') return item.kind === 'event';
      if (filter === 'places') return item.kind !== 'event';
      return true;
    });
  }, [combinedList, filter]);

  const selectForEdit = (entry: CatalogEntry) => {
    setForm({
      ...entry,
      source: 'curated',
    });
    setLatText(String(entry.coords[0]));
    setLonText(String(entry.coords[1]));
    setStatusMsg(null);
  };

  const handleSave = async () => {
    const lat = Number(latText.replace(',', '.'));
    const lon = Number(lonText.replace(',', '.'));
    const candidate: CatalogEntry = {
      ...form,
      id: (form.id.trim() || slugifyId(form.name)).toLowerCase(),
      name: form.name.trim(),
      coords: [lat, lon],
      startDate: form.startDate?.trim() || undefined,
      endDate: form.endDate?.trim() || undefined,
      seasonNote: form.seasonNote?.trim() || undefined,
      nearestHubId: form.nearestHubId?.trim() || undefined,
      regionLabel: form.regionLabel?.trim() || undefined,
      verifiedAt: form.verifiedAt.trim() || new Date().toISOString().slice(0, 10),
      source: 'curated',
    };
    const check = validateCatalogEntryDetailed(candidate, 'Katalog-Eintrag');
    if (!check.valid) {
      setStatusMsg({ kind: 'error', text: check.errors.slice(0, 3).join(' | ') });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      await onSaveItem(check.entry);
      setStatusMsg({ kind: 'ok', text: `„${check.entry.name}“ live in Firestore gespeichert.` });
      setForm(check.entry);
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Speichern fehlgeschlagen.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSeed = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await onSeedFromStatic();
      setStatusMsg({
        kind: 'ok',
        text: `Seed abgeschlossen: ${res.uploaded} hochgeladen, ${res.skipped} bereits live vorhanden.`,
      });
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Seed fehlgeschlagen.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExportJson = () => {
    const today = new Date().toISOString().slice(0, 10);
    const payload: ModumCatalogFile = {
      schemaVersion: 1,
      exportedAt: today,
      corridor: 'upper-rhine-black-forest-alsace-basel-switzerland',
      coordOrder: 'lat-lon',
      items: combinedList.map((x) => ({ ...x.item, source: 'curated' })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `modum-catalog-2027.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatusMsg({
      kind: 'ok',
      text: `modum-catalog-2027.json mit ${payload.items.length} Einträgen exportiert.`,
    });
  };

  const needsCheckCount = combinedList.filter(
    ({ item }) => item.needsCoordCheck || item.bikeNotes.includes('needsCoordCheck: true')
  ).length;
  const hiddenCount = combinedList.filter(({ item }) => item.hidden === true).length;

  const handleToggleHidden = async (entry: CatalogEntry) => {
    const nextHidden = !entry.hidden;
    setBusy(true);
    setStatusMsg(null);
    try {
      await onSaveItem({ ...entry, hidden: nextHidden, source: 'curated' });
      setStatusMsg({
        kind: 'ok',
        text: nextHidden
          ? `„${entry.name}“ ausgeblendet (für Nutzer auf Karte/Suche nicht mehr sichtbar).`
          : `„${entry.name}“ wieder eingeblendet.`,
      });
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Sichtbarkeit konnte nicht geändert werden.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCopyGeminiPrompt = async () => {
    const prompt = buildGeminiCatalogPrompt(categories, 'public');
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(prompt);
        setStatusMsg({
          kind: 'ok',
          text: 'KI-Prompt für Gemini kopiert (inkl. aller Live-Kategorien)! Einfach einfügen, Kriterien ergänzen und das JSON-Ergebnis unten einfügen.',
        });
      }
    } catch {
      setStatusMsg({ kind: 'error', text: 'Zwischenablage nicht verfügbar.' });
    }
  };

  const handleParseAdminMaps = () => {
    const res = parsePastedPlaces(mapsText);
    setMapsPreview(res);
    if (res.places.length === 1 && res.shortLinksDetected.length === 0) {
      const p = res.places[0];
      setLatText(String(p.lat));
      setLonText(String(p.lon));
      setForm((curr) => ({
        ...curr,
        name: p.name,
        country: p.country,
        coords: [p.lat, p.lon],
        sourceUrl: p.sourceUrl || curr.sourceUrl,
        needsCoordCheck: false,
        bikeNotes: curr.bikeNotes.replace(/\s*needsCoordCheck:\s*true[^.]*\.?/gi, '').trim(),
      }));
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

  const handleBulkImportAdminMaps = async () => {
    if (!mapsPreview || mapsPreview.places.length === 0) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      let imported = 0;
      for (const p of mapsPreview.places) {
        const entry = parsedPlaceToCatalogEntry(p, {
          kind: form.kind,
          category: form.category,
          source: 'curated',
        });
        await onSaveItem({ ...entry, source: 'curated' });
        imported += 1;
      }
      setMapsText('');
      setMapsPreview(null);
      setMapsOpen(false);
      setStatusMsg({
        kind: 'ok',
        text: `${imported} Ort(e) aus Link/Koordinaten live in Firestore importiert.`,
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

  const handleSaveCategory = async () => {
    const label = newCatLabel.trim();
    const id = (newCatId.trim() || slugifyCategoryId(label)).toLowerCase();
    if (!label || label.length > 80) {
      setStatusMsg({ kind: 'error', text: 'Bitte eine Kategorie-Bezeichnung (1–80 Zeichen) angeben.' });
      return;
    }
    if (!CATEGORY_SLUG_RE.test(id)) {
      setStatusMsg({
        kind: 'error',
        text: 'Kategorie-ID ungültig (2–40 Zeichen: Kleinbuchstaben a–z, 0–9, _ oder -).',
      });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      await onSaveCategory({ id, label });
      setNewCatLabel('');
      setNewCatId('');
      setNewCatIdTouched(false);
      setForm((curr) => ({ ...curr, category: id }));
      setStatusMsg({ kind: 'ok', text: `Kategorie „${label}“ (${id}) live gespeichert.` });
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Kategorie konnte nicht gespeichert werden.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCategoryClick = async (categoryId: string, label: string) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await onDeleteCategory(categoryId);
      setConfirmDeleteCatId(null);
      setStatusMsg({ kind: 'ok', text: `Kategorie „${label}“ gelöscht.` });
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Kategorie konnte nicht gelöscht werden.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePasteImport = async () => {
    const cleaned = pasteText
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    if (!cleaned) {
      setStatusMsg({ kind: 'error', text: 'Bitte zuerst das JSON-Ergebnis einfügen.' });
      return;
    }
    const parsed = parseImportedCatalogJson(cleaned, 'admin-paste-catalog.json');
    if (!parsed.ok) {
      setStatusMsg({ kind: 'error', text: parsed.error });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      let imported = 0;
      for (const entry of parsed.entries) {
        await onSaveItem({ ...entry, source: 'curated' });
        imported += 1;
      }
      const droppedInfo =
        parsed.dropped > 0
          ? ` (${parsed.dropped} fehlerhafte verworfen${parsed.errors[0] ? `: ${parsed.errors[0]}` : ''})`
          : '';
      setPasteText('');
      setPasteOpen(false);
      setStatusMsg({
        kind: parsed.dropped > 0 ? 'error' : 'ok',
        text: `${imported} Einträge geprüft & live in Firestore importiert${droppedInfo}.`,
      });
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Bulk-Import fehlgeschlagen.',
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
      aria-label="Admin Live-Katalog"
      onClick={onClose}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="modal-sheet cloud-modal cloud-modal--wide" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <div>
            <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Shield size={18} /> Admin · Live-Katalog
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: 'var(--ink-secondary)' }}>
              {liveItems.length} live in Firestore · {staticItems.length} statisch · {needsCheckCount} mit{' '}
              <code>needsCoordCheck</code>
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

          <div className="cloud-actions-row">
            <button
              type="button"
              className="btn btn--primary cloud-btn-touch"
              onClick={() => setPasteOpen((v) => !v)}
            >
              <FileJson size={14} /> JSON einfügen (KI-Import)
            </button>
            <button
              type="button"
              className="btn btn--secondary cloud-btn-touch"
              onClick={handleCopyGeminiPrompt}
            >
              <Copy size={14} /> KI-Prompt kopieren
            </button>
            <button
              id="btn-admin-maps-import"
              type="button"
              className="btn btn--secondary cloud-btn-touch"
              onClick={() => setMapsOpen((v) => !v)}
            >
              <Link2 size={14} /> Google Maps / Link
            </button>
            <button
              id="btn-admin-categories"
              type="button"
              className="btn btn--secondary cloud-btn-touch"
              onClick={() => setCatPanelOpen((v) => !v)}
            >
              <Tag size={14} /> Kategorien ({categories.length})
            </button>
            <button
              type="button"
              className="btn btn--secondary cloud-btn-touch"
              disabled={busy}
              onClick={handleSeed}
            >
              <Upload size={14} /> 22 statische Einträge seeden
            </button>
            <button
              type="button"
              className="btn btn--secondary cloud-btn-touch"
              onClick={handleExportJson}
            >
              <Download size={14} /> JSON-Backup exportieren
            </button>
            <button
              type="button"
              className="btn btn--secondary cloud-btn-touch"
              onClick={() => {
                setForm(makeEmptyForm());
                setLatText('47.9977');
                setLonText('7.8414');
                setStatusMsg(null);
              }}
            >
              <Plus size={14} /> Neuer Eintrag
            </button>
          </div>

          {mapsOpen && (
            <section className="cloud-card">
              <h3 className="cloud-card-title">
                <Link2 size={15} /> Google Maps / Link / Koordinaten einfügen
              </h3>
              <p className="cloud-card-text">
                Unterstützt lange Google-Maps-Links, Apple Maps, OpenStreetMap, <code>geo:</code>
                -Links sowie Dezimal-/DMS-Koordinaten (einzeln oder mehrere Zeilen).
              </p>
              <textarea
                rows={4}
                className="cloud-textarea"
                placeholder="https://www.google.com/maps/place/... oder 47.9977, 7.8414"
                aria-label="Google-Maps-Link oder Koordinaten einfügen"
                value={mapsText}
                onChange={(e) => setMapsText(e.target.value)}
              />
              <div className="cloud-actions-row">
                <button
                  type="button"
                  className="btn btn--primary cloud-btn-touch"
                  disabled={busy || !mapsText.trim()}
                  onClick={handleParseAdminMaps}
                >
                  <Check size={14} /> Auswerten
                </button>
                <button
                  type="button"
                  className="btn btn--secondary cloud-btn-touch"
                  onClick={() => {
                    setMapsOpen(false);
                    setMapsPreview(null);
                  }}
                >
                  Schließen
                </button>
              </div>

              {mapsPreview && mapsPreview.shortLinksDetected.length > 0 && (
                <div className="alert-banner alert-banner--warning" role="alert">
                  <span>
                    Kurzlink erkannt (<code>maps.app.goo.gl</code> / <code>goo.gl/maps</code>).
                    Browser blockieren die Weiterleitung per CORS – bitte den Link einmal im Browser
                    öffnen und die lange URL oder Koordinaten kopieren (oder in Gemini mit dem
                    KI-Prompt umwandeln).
                  </span>
                </div>
              )}

              {mapsPreview && mapsPreview.places.length > 1 && (
                <div className="cloud-list">
                  {mapsPreview.places.map((p, idx) => (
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
                    onClick={handleBulkImportAdminMaps}
                  >
                    <Plus size={14} /> Alle {mapsPreview.places.length} Orte live importieren
                  </button>
                </div>
              )}
            </section>
          )}

          {catPanelOpen && (
            <section className="cloud-card">
              <h3 className="cloud-card-title">
                <Tag size={15} /> Katalog-Kategorien verwalten
              </h3>
              <p className="cloud-card-text">
                Die 6 Standard-Kategorien sind offline verfügbar; neue Kategorien werden live in
                Firestore gespeichert und erscheinen sofort in Admin-Katalog, Private Orte &amp;
                KI-Prompt.
              </p>
              <div className="cloud-category-list">
                {categories.map((cat) => (
                  <span key={cat.id} className="cloud-category-chip">
                    <strong>{cat.label}</strong>
                    <code>{cat.id}</code>
                    {cat.builtIn ? (
                      <span className="badge badge--neutral" style={{ fontSize: '0.62rem' }}>
                        Standard
                      </span>
                    ) : confirmDeleteCatId === cat.id ? (
                      <button
                        type="button"
                        className="btn btn--primary cloud-btn-danger"
                        style={{ padding: '2px 8px', fontSize: '0.68rem', minHeight: 28 }}
                        disabled={busy}
                        onClick={() => handleDeleteCategoryClick(cat.id, cat.label)}
                      >
                        Löschen?
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="cloud-cat-delete-btn"
                        aria-label={`Kategorie ${cat.label} löschen`}
                        onClick={() => setConfirmDeleteCatId(cat.id)}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </span>
                ))}
              </div>
              <div className="cloud-form-grid">
                <label className="cloud-field">
                  <span>Bezeichnung *</span>
                  <input
                    type="text"
                    placeholder="z. B. E-Bike Ladepunkt"
                    maxLength={80}
                    value={newCatLabel}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewCatLabel(val);
                      if (!newCatIdTouched) {
                        setNewCatId(slugifyCategoryId(val));
                      }
                    }}
                  />
                </label>
                <label className="cloud-field">
                  <span>ID-Slug (a-z, 0-9, _, -)</span>
                  <input
                    type="text"
                    placeholder="z. B. ebike_ladepunkt"
                    maxLength={40}
                    value={newCatId}
                    onChange={(e) => {
                      setNewCatIdTouched(true);
                      setNewCatId(e.target.value);
                    }}
                  />
                </label>
              </div>
              <div className="cloud-actions-row">
                <button
                  type="button"
                  className="btn btn--primary cloud-btn-touch"
                  disabled={busy || !newCatLabel.trim()}
                  onClick={handleSaveCategory}
                >
                  <Plus size={14} /> Kategorie speichern
                </button>
                <button
                  type="button"
                  className="btn btn--secondary cloud-btn-touch"
                  onClick={() => setCatPanelOpen(false)}
                >
                  Schließen
                </button>
              </div>
            </section>
          )}

          {pasteOpen && (
            <section className="cloud-card">
              <h3 className="cloud-card-title">
                <FileJson size={15} /> JSON aus Gemini / KI direkt importieren
              </h3>
              <p className="cloud-card-text">
                Füge hier das JSON-Array (oder eine <code>modum-catalog-2027.json</code>) aus Gemini
                ein. Markdown-Codeblöcke (<code>```json</code>) werden automatisch entfernt; jeder
                Eintrag wird vor dem Live-Speichern streng geprüft.
              </p>
              <textarea
                rows={7}
                className="cloud-textarea"
                placeholder='[ { "id": "gravel-event-2027", "kind": "event", ... } ]'
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
              />
              <div className="cloud-actions-row">
                <button
                  type="button"
                  className="btn btn--primary cloud-btn-touch"
                  disabled={busy || !pasteText.trim()}
                  onClick={handlePasteImport}
                >
                  <Check size={14} /> {busy ? 'Importiere …' : 'Prüfen & Live importieren'}
                </button>
                <button
                  type="button"
                  className="btn btn--secondary cloud-btn-touch"
                  onClick={() => setPasteOpen(false)}
                >
                  Schließen
                </button>
              </div>
            </section>
          )}

          <section className="cloud-card">
            <h3 className="cloud-card-title">
              {form.id ? `Bearbeiten: ${form.id}` : 'Neuer Katalog-Eintrag'}
            </h3>
            <div className="cloud-form-grid">
              <label className="cloud-field">
                <span>ID (a-z, 0-9, -, _)</span>
                <input
                  type="text"
                  value={form.id}
                  placeholder="auto aus Name"
                  onChange={(e) => setForm({ ...form, id: e.target.value })}
                />
              </label>
              <label className="cloud-field">
                <span>Name *</span>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </label>
              <label className="cloud-field">
                <span>Typ</span>
                <select
                  value={form.kind}
                  onChange={(e) => setForm({ ...form, kind: e.target.value as CatalogKind })}
                >
                  <option value="event">event</option>
                  <option value="camp">camp</option>
                  <option value="shelter">shelter</option>
                  <option value="hub">hub</option>
                </select>
              </label>
              <label className="cloud-field">
                <span>Kategorie</span>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value as CatalogCategory })}
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label} ({cat.id})
                    </option>
                  ))}
                  {!categories.some((c) => c.id === form.category) && (
                    <option value={form.category}>{form.category}</option>
                  )}
                </select>
              </label>
              <label className="cloud-field">
                <span>Land</span>
                <select
                  value={form.country}
                  onChange={(e) => setForm({ ...form, country: e.target.value as CountryCode })}
                >
                  <option value="DE">DE</option>
                  <option value="FR">FR</option>
                  <option value="CH">CH</option>
                  <option value="AT">AT</option>
                  <option value="IT">IT</option>
                </select>
              </label>
              <label className="cloud-field">
                <span>Saisonalität</span>
                <select
                  value={form.seasonality || 'seasonal'}
                  onChange={(e) =>
                    setForm({ ...form, seasonality: e.target.value as CatalogSeasonality })
                  }
                >
                  <option value="year_round">year_round</option>
                  <option value="seasonal">seasonal</option>
                  <option value="unconfirmed">unconfirmed</option>
                </select>
              </label>
              <label className="cloud-field">
                <span>Breitengrad (lat)</span>
                <input type="text" value={latText} onChange={(e) => setLatText(e.target.value)} />
              </label>
              <label className="cloud-field">
                <span>Längengrad (lon)</span>
                <input type="text" value={lonText} onChange={(e) => setLonText(e.target.value)} />
              </label>
              <label className="cloud-field">
                <span>Startdatum (YYYY-MM-DD)</span>
                <input
                  type="text"
                  placeholder="optional"
                  value={form.startDate || ''}
                  onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                />
              </label>
              <label className="cloud-field">
                <span>Enddatum (YYYY-MM-DD)</span>
                <input
                  type="text"
                  placeholder="optional"
                  value={form.endDate || ''}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                />
              </label>
              <label className="cloud-field cloud-field--full">
                <span>Bahnanreise *</span>
                <input
                  type="text"
                  value={form.railAccess}
                  onChange={(e) => setForm({ ...form, railAccess: e.target.value })}
                />
              </label>
              <label className="cloud-field cloud-field--full">
                <span>Rad-Hinweise *</span>
                <input
                  type="text"
                  value={form.bikeNotes}
                  onChange={(e) => setForm({ ...form, bikeNotes: e.target.value })}
                />
              </label>
              <label className="cloud-field cloud-field--full">
                <span>Quellen-URL (http/https) *</span>
                <input
                  type="url"
                  value={form.sourceUrl}
                  onChange={(e) => setForm({ ...form, sourceUrl: e.target.value })}
                />
              </label>
              <label className="cloud-field">
                <span>nearestHubId</span>
                <input
                  type="text"
                  placeholder="z. B. freiburg-hbf"
                  value={form.nearestHubId || ''}
                  onChange={(e) => setForm({ ...form, nearestHubId: e.target.value })}
                />
              </label>
              <label className="cloud-field">
                <span>verifiedAt (YYYY-MM-DD)</span>
                <input
                  type="text"
                  value={form.verifiedAt}
                  onChange={(e) => setForm({ ...form, verifiedAt: e.target.value })}
                />
              </label>
            </div>
            <label className="cloud-consent-row">
              <input
                type="checkbox"
                checked={Boolean(form.needsCoordCheck)}
                onChange={(e) => setForm({ ...form, needsCoordCheck: e.target.checked })}
              />
              <span>Koordinate muss noch geprüft werden (<code>needsCoordCheck</code>)</span>
            </label>
            <div className="cloud-actions-row">
              <button
                type="button"
                className="btn btn--secondary cloud-btn-touch"
                onClick={onRequestMapPick}
              >
                <MapPin size={14} /> Punkt auf Karte setzen
              </button>
              <button
                type="button"
                className="btn btn--primary cloud-btn-touch"
                disabled={busy}
                onClick={handleSave}
              >
                <Check size={14} /> Live speichern
              </button>
            </div>
          </section>

          <div className="legal-tabs-bar" role="tablist" aria-label="Katalogfilter">
            {(
              [
                ['all', `Alle (${combinedList.length})`],
                ['needs_check', `Prüfen (${needsCheckCount})`],
                ['hidden', `Ausgeblendet (${hiddenCount})`],
                ['events', 'Events'],
                ['places', 'Camps & Orte'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                className={`preset-chip cloud-tab-chip${filter === key ? ' preset-chip--active' : ''}`}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="cloud-list">
            {filteredList.map(({ item, isLive }) => (
              <article key={item.id} className="cloud-list-item">
                <div>
                  <strong>{item.name}</strong>
                  <div className="cloud-list-meta">
                    <span className={`badge ${isLive ? 'badge--walk' : 'badge--rail'}`}>
                      {isLive ? 'Live' : 'Statisch'}
                    </span>{' '}
                    {item.hidden && (
                      <>
                        <span className="badge badge--bus">Ausgeblendet</span>{' '}
                      </>
                    )}
                    {item.kind} · {getCategoryLabel(item.category, categories)} · {item.country}{' '}
                    {item.startDate ? `· ${item.startDate}` : ''}
                    {(item.needsCoordCheck || item.bikeNotes.includes('needsCoordCheck: true')) && (
                      <>
                        {' '}
                        · <code>needsCoordCheck</code>
                      </>
                    )}
                  </div>
                </div>
                <div className="cloud-item-actions">
                  <button
                    type="button"
                    className="btn btn--secondary cloud-btn-touch"
                    disabled={busy}
                    onClick={() => handleToggleHidden(item)}
                    title={
                      item.hidden
                        ? 'Wieder auf Karte, Suche & Events anzeigen'
                        : 'Für alle Nutzer ausblenden (bleibt im Admin-Katalog erhalten)'
                    }
                  >
                    {item.hidden ? <Eye size={14} /> : <EyeOff size={14} />}
                    {item.hidden ? 'Einblenden' : 'Ausblenden'}
                  </button>
                  <button
                    type="button"
                    className="btn btn--secondary cloud-btn-touch"
                    onClick={() => selectForEdit(item)}
                  >
                    Bearbeiten
                  </button>
                  {isLive &&
                    (confirmDeleteId === item.id ? (
                      <button
                        type="button"
                        className="btn btn--primary cloud-btn-touch cloud-btn-danger"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await onDeleteItem(item.id);
                            setConfirmDeleteId(null);
                            setStatusMsg({ kind: 'ok', text: `„${item.name}“ gelöscht.` });
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        Löschen?
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="close-btn cloud-icon-touch"
                        aria-label={`${item.name} löschen`}
                        onClick={() => setConfirmDeleteId(item.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
