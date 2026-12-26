import { useState } from 'react';
import {
  Accessibility,
  AlertCircle,
  ArrowRight,
  Bike,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  MapPin,
  MessageSquarePlus,
  RefreshCw,
  Star,
  Trash2,
  TrainFront,
  X,
} from 'lucide-react';
import type {
  CommentCategory,
  ElevatorStatus,
  KnowledgeNode,
  NodeComment,
} from '../types/graph';
import {
  COMMENT_CATEGORY_META,
  computeEffectiveRating,
  type NewCommentInput,
} from '../lib/commentStore';
import { getHubPrimaryStatus } from '../lib/transferContext';
import { fetchNearbyOsmBikePlaces, type OsmBikePlace } from '../lib/osmBikePlaces';

interface HubInspectorProps {
  node: KnowledgeNode;
  comments: NodeComment[];
  onClose: () => void;
  onSetStart: (node: KnowledgeNode) => void;
  onSetEnd: (node: KnowledgeNode) => void;
  onAddComment: (input: NewCommentInput) => void;
  onDeleteComment: (commentId: string) => void;
  onOpenLegalRules?: () => void;
  linkedEvents?: KnowledgeNode[];
  linkedAccommodations?: KnowledgeNode[];
  onSelectNode?: (node: KnowledgeNode) => void;
}

const ELEVATOR_LABELS: Record<ElevatorStatus, { label: string; badgeClass: string }> = {
  step_free: { label: 'Komplett ebenerdig', badgeClass: 'badge--walk' },
  ramp_only: { label: 'Stufenfreie Rampen', badgeClass: 'badge--walk' },
  operational: { label: 'Aufzüge vorhanden', badgeClass: 'badge--rail' },
  caution: { label: 'Aufzug prüfen / Puffer', badgeClass: 'badge--bus' },
};

const NODE_TYPE_LABELS: Record<KnowledgeNode['type'], string> = {
  hub: 'Bahnhof · Hub',
  region: 'Naturregion',
  poi: 'Zwischenziel / Grenzpunkt',
  accommodation: 'Unterkunft',
  event: 'Event-Knoten',
  custom_destination: 'Freies Ziel',
};

function formatDateShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export default function HubInspector({
  node,
  comments,
  onClose,
  onSetStart,
  onSetEnd,
  onAddComment,
  onDeleteComment,
  onOpenLegalRules,
  linkedEvents = [],
  linkedAccommodations = [],
  onSelectNode,
}: HubInspectorProps) {
  const [detailsOpen, setDetailsOpen] = useState(node.type === 'custom_destination');
  const [composerOpen, setComposerOpen] = useState(node.type === 'custom_destination');
  const [category, setCategory] = useState<CommentCategory>(
    node.type === 'hub' ? 'accessibility' : 'tip'
  );
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [rating, setRating] = useState<number>(0);
  const [text, setText] = useState('');
  const [authorLabel, setAuthorLabel] = useState('');
  const [nearbyPlaces, setNearbyPlaces] = useState<OsmBikePlace[] | null>(null);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyError, setNearbyError] = useState<string | null>(null);

  const handleLoadNearbyPlaces = async () => {
    setNearbyLoading(true);
    setNearbyError(null);
    try {
      const found = await fetchNearbyOsmBikePlaces(node.coordinates, 5000);
      setNearbyPlaces(found);
    } catch {
      setNearbyError('OpenStreetMap Overpass ist gerade nicht erreichbar – bitte später erneut versuchen.');
    } finally {
      setNearbyLoading(false);
    }
  };

  const elevatorMeta = ELEVATOR_LABELS[node.elevator_status];
  const isRoutable =
    node.type === 'hub' ||
    node.type === 'region' ||
    node.type === 'poi' ||
    node.type === 'event' ||
    node.type === 'accommodation' ||
    node.type === 'custom_destination';

  const { rating: effectiveRating, userRatingCount } = computeEffectiveRating(
    node.bike_transfer_rating,
    comments
  );
  const ratingPct = Math.round((effectiveRating / 5) * 100);
  const categoryMeta = COMMENT_CATEGORY_META[category];
  const primaryStatusItems = getHubPrimaryStatus(node, effectiveRating);
  const totalNotesCount = comments.length + node.community_notes.length;

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmit = (evt: React.FormEvent) => {
    evt.preventDefault();
    if (!text.trim() && selectedTags.length === 0) return;

    const targetType: NodeComment['targetType'] =
      node.type === 'hub'
        ? 'hub'
        : node.type === 'region'
          ? 'region'
          : node.type === 'poi'
            ? 'poi'
            : 'custom_destination';

    onAddComment({
      targetId: node.id,
      targetType,
      targetName: node.name,
      targetCoordinates: node.coordinates,
      targetCountry: node.country,
      category,
      rating: rating > 0 ? rating : undefined,
      tags: selectedTags,
      text: text.trim() || selectedTags.join(' · '),
      authorLabel: authorLabel.trim() || 'Anonym',
    });

    setText('');
    setSelectedTags([]);
    setRating(0);
    setComposerOpen(false);
  };

  return (
    <aside className="inspector-panel" aria-label={`Details zu ${node.name}`}>
      <div className="inspector-header">
        <div style={{ minWidth: 0 }}>
          <span className="badge badge--neutral">
            {NODE_TYPE_LABELS[node.type]} · {node.country}
          </span>
          <h2>{node.name}</h2>
          <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
            {node.region_label}
          </span>
        </div>
        <button
          type="button"
          className="close-btn"
          onClick={onClose}
          aria-label="Detailkarte schließen"
        >
          <X size={16} />
        </button>
      </div>

      {/* Primary 3-Status Hierarchy (Rule 2: max. 3 Kerninfos pro Hub) */}
      {node.type !== 'custom_destination' && (
        <div className="hub-primary-grid" aria-label="Kernstatus am Umstieg">
          {primaryStatusItems.map((item) => (
            <div
              key={item.key}
              className={`hub-primary-item hub-primary-item--${item.tone}`}
            >
              <span className="hub-primary-label">
                {item.key === 'transfer' ? (
                  <Clock size={14} aria-hidden="true" />
                ) : item.key === 'bike' ? (
                  <Bike size={14} aria-hidden="true" />
                ) : (
                  <Accessibility size={14} aria-hidden="true" />
                )}
                <span>{item.label}</span>
              </span>
              <span className="hub-primary-value">
                <strong>{item.value}</strong>
                {item.tone === 'ok' ? (
                  <CheckCircle2 size={15} color="var(--trail-700)" aria-hidden="true" />
                ) : item.tone === 'warn' ? (
                  <AlertCircle size={15} color="var(--bus-700)" aria-hidden="true" />
                ) : item.tone === 'danger' ? (
                  <AlertCircle size={15} color="var(--danger-700)" aria-hidden="true" />
                ) : null}
              </span>
            </div>
          ))}
        </div>
      )}

      {isRoutable && (
        <div className="action-row">
          <button type="button" className="btn" onClick={() => onSetStart(node)}>
            <MapPin size={14} /> Als Start
          </button>
          <button type="button" className="btn btn--primary" onClick={() => onSetEnd(node)}>
            {node.type === 'event' ? 'Anreise planen' : 'Als Ziel'} <ArrowRight size={14} />
          </button>
        </div>
      )}

      {node.event_date && (
        <div className="alert-banner alert-banner--info" style={{ flexDirection: 'column', gap: 5 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Calendar size={15} style={{ flexShrink: 0 }} />
            <strong>{node.event_date_label || node.event_date}</strong>
            {node.event_category && <span>· {node.event_category}</span>}
          </div>
          {node.event_url && (
            <a
              href={node.event_url}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--pine-800)', fontWeight: 700, fontSize: '0.76rem' }}
            >
              Offizielle Event-Website öffnen ↗
            </a>
          )}
        </div>
      )}

      {/* All secondary hub details tucked cleanly behind expandable accordion */}
      <div className="hub-accordion">
        <button
          id="btn-hub-toggle-details"
          type="button"
          className="hub-accordion-toggle"
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((v) => !v)}
        >
          <span>
            Mehr Details &amp; Hinweise
            {totalNotesCount > 0 ? ` (${totalNotesCount})` : ''}
          </span>
          {detailsOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        {detailsOpen && (
          <div className="hub-accordion-body">
            {node.type !== 'custom_destination' && (
              <>
                <div className="rating-bar-wrap">
                  <div className="rating-bar-top">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Bike size={14} /> Rad-Umstiegsqualität
                    </span>
                    <span style={{ fontFamily: 'var(--font-mono)' }}>
                      {effectiveRating.toFixed(1)} / 5.0
                      {userRatingCount > 0 ? ` (+${userRatingCount})` : ''}
                    </span>
                  </div>
                  <div className="rating-track">
                    <div className="rating-fill" style={{ width: `${ratingPct}%` }} />
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                    <span className={`badge ${elevatorMeta.badgeClass}`}>
                      <Accessibility size={12} /> {elevatorMeta.label}
                    </span>
                    {node.platforms && (
                      <span className="badge badge--neutral">
                        <TrainFront size={12} /> {node.platforms} Gleise
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="inspector-section-title">Barrierefreiheit &amp; Umstieg</h3>
                  <p style={{ margin: '0 0 5px', fontSize: '0.79rem', lineHeight: 1.45 }}>
                    {node.accessibility_notes}
                  </p>
                  <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--ink-secondary)', lineHeight: 1.4 }}>
                    {node.elevator_notes}
                  </p>
                </div>

                {node.type === 'hub' && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, 1fr)',
                      gap: 6,
                      fontSize: '0.74rem',
                    }}
                  >
                    <div className="stat-tile">
                      <div style={{ fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
                        {node.recommended_transfer_min.walk} Min.
                      </div>
                      <div className="stat-label">Puffer Fuß</div>
                    </div>
                    <div className="stat-tile">
                      <div style={{ fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
                        {node.recommended_transfer_min.bike} Min.
                      </div>
                      <div className="stat-label">Puffer Rad</div>
                    </div>
                    <div className="stat-tile">
                      <div style={{ fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
                        {node.recommended_transfer_min.accessible} Min.
                      </div>
                      <div className="stat-label">Barrierefrei</div>
                    </div>
                  </div>
                )}

                {node.bike_infrastructure.length > 0 && (
                  <div>
                    <h3 className="inspector-section-title">Infrastruktur &amp; Anschlüsse</h3>
                    <ul className="inspector-list">
                      {node.bike_infrastructure.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}

            {/* Linked Events & Bike-Friendly Accommodations (via nearest_hub_id / placeholders) */}
            {linkedEvents.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <h3 className="inspector-section-title" style={{ margin: 0 }}>
                  Events ab diesem Hub ({linkedEvents.length})
                </h3>
                <div className="deeplink-list">
                  {linkedEvents.map((evt) => (
                    <button
                      key={evt.id}
                      type="button"
                      className="deeplink-item"
                      style={{ width: '100%', textAlign: 'left', cursor: 'pointer', font: 'inherit' }}
                      onClick={() => onSelectNode?.(evt)}
                    >
                      <div>
                        <strong>{evt.name}</strong>
                        <span className="deeplink-scope">
                          {evt.event_date_label || evt.event_date || ''}
                          {evt.event_category ? ` · ${evt.event_category}` : ''}
                          {evt.elevator_notes ? ` · ${evt.elevator_notes}` : ''}
                        </span>
                      </div>
                      <ArrowRight size={13} color="var(--rail-700)" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {linkedAccommodations.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <h3 className="inspector-section-title" style={{ margin: 0 }}>
                  Radfreundliche Unterkünfte ({linkedAccommodations.length})
                </h3>
                <div className="deeplink-list">
                  {linkedAccommodations.map((stay) => (
                    <button
                      key={stay.id}
                      type="button"
                      className="deeplink-item"
                      style={{ width: '100%', textAlign: 'left', cursor: 'pointer', font: 'inherit' }}
                      onClick={() => onSelectNode?.(stay)}
                    >
                      <div>
                        <strong>{stay.name}</strong>
                        <span className="deeplink-scope">
                          {stay.region_label}
                          {stay.bike_infrastructure.length > 0
                            ? ` · ${stay.bike_infrastructure.join(' · ')}`
                            : ''}
                        </span>
                      </div>
                      <ArrowRight size={13} color="var(--rail-700)" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Live OpenStreetMap search for bike repair stations, shops, campsites, huts & bike hotels */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <button
                id="btn-load-nearby-bike-places"
                type="button"
                className="btn btn--full"
                style={{ minHeight: 44 }}
                disabled={nearbyLoading}
                onClick={handleLoadNearbyPlaces}
              >
                <RefreshCw size={14} />
                {nearbyLoading
                  ? 'Suche in OpenStreetMap …'
                  : 'Rad-Werkstätten & Unterkünfte live (5 km)'}
              </button>
              {nearbyError && (
                <div role="status" className="alert-banner alert-banner--warning">
                  <span>{nearbyError}</span>
                </div>
              )}
              {nearbyPlaces && nearbyPlaces.length === 0 && (
                <div style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
                  Keine Einträge im Umkreis von 5 km gefunden.
                </div>
              )}
              {nearbyPlaces && nearbyPlaces.length > 0 && (
                <div className="deeplink-list">
                  {nearbyPlaces.map((p) => (
                    <a
                      key={p.id}
                      href={p.website || p.osmUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="deeplink-item"
                    >
                      <div>
                        <strong>{p.name}</strong>
                        <span className="deeplink-scope">
                          {p.kindLabel} · {p.distanceKm} km
                        </span>
                      </div>
                      <ExternalLink size={13} color="var(--rail-700)" />
                    </a>
                  ))}
                </div>
              )}
            </div>

            {/* Community Comments Section */}
            <div className="comment-section">
              <div className="comment-section-header">
                <h3 className="inspector-section-title" style={{ margin: 0 }}>
                  Kommentare &amp; Hinweise ({totalNotesCount})
                </h3>
                <button
                  id="btn-toggle-comment-form"
                  type="button"
                  className="icon-btn"
                  style={{ padding: '4px 9px', fontSize: '0.73rem' }}
                  onClick={() => setComposerOpen((v) => !v)}
                >
                  <MessageSquarePlus size={13} />
                  <span>{composerOpen ? 'Abbrechen' : 'Hinweis'}</span>
                </button>
              </div>

              {composerOpen && (
                <form className="comment-form" onSubmit={handleSubmit}>
                  <div className="presets-bar">
                    {(Object.keys(COMMENT_CATEGORY_META) as CommentCategory[]).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        className={`preset-chip${category === cat ? ' preset-chip--active' : ''}`}
                        onClick={() => {
                          setCategory(cat);
                          setSelectedTags([]);
                        }}
                      >
                        {COMMENT_CATEGORY_META[cat].label}
                      </button>
                    ))}
                  </div>

                  <div className="presets-bar">
                    {categoryMeta.quickTags.map((tag) => {
                      const active = selectedTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          className={`preset-chip${active ? ' preset-chip--active' : ''}`}
                          onClick={() => toggleTag(tag)}
                        >
                          + {tag}
                        </button>
                      );
                    })}
                  </div>

                  <div className="star-row" role="group" aria-label="Optionale Bewertung">
                    <span style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                      Bewertung (optional):
                    </span>
                    {[1, 2, 3, 4, 5].map((starVal) => (
                      <button
                        key={starVal}
                        type="button"
                        className={`star-btn${rating >= starVal ? ' star-btn--active' : ''}`}
                        onClick={() => setRating((r) => (r === starVal ? 0 : starVal))}
                        aria-label={`${starVal} von 5 Sternen`}
                      >
                        <Star size={14} fill={rating >= starVal ? 'currentColor' : 'none'} />
                      </button>
                    ))}
                  </div>

                  <textarea
                    id="textarea-node-comment"
                    className="comment-textarea"
                    rows={3}
                    placeholder={`Deine Erfahrung zu ${node.short_name} (z. B. Aufzug, Radabteil, Wegzustand) …`}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />

                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      type="text"
                      className="comment-author-input"
                      placeholder="Name / Kürzel (optional)"
                      value={authorLabel}
                      onChange={(e) => setAuthorLabel(e.target.value)}
                    />
                    <button
                      id="btn-submit-node-comment"
                      type="submit"
                      className="btn btn--primary"
                      disabled={!text.trim() && selectedTags.length === 0}
                    >
                      Speichern
                    </button>
                  </div>
                  <span style={{ fontSize: '0.68rem', color: 'var(--ink-muted)' }}>
                    Lokal gespeichert · Sachlich bleiben &amp; keine Daten Dritter posten
                    {onOpenLegalRules ? (
                      <>
                        {' · '}
                        <button
                          type="button"
                          className="legal-footer-link"
                          style={{ textDecoration: 'underline', fontSize: '0.68rem' }}
                          onClick={onOpenLegalRules}
                        >
                          Nutzungsregeln
                        </button>
                      </>
                    ) : (
                      '.'
                    )}
                  </span>
                </form>
              )}

              {comments.length > 0 && (
                <div className="comment-list">
                  {comments.map((cmt) => (
                    <div key={cmt.id} className="comment-item">
                      <div className="comment-item-top">
                        <span className="badge badge--walk">
                          {COMMENT_CATEGORY_META[cmt.category]?.label || 'Hinweis'}
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {cmt.rating && (
                            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', fontWeight: 700 }}>
                              ★ {cmt.rating}/5
                            </span>
                          )}
                          <button
                            type="button"
                            className="close-btn"
                            onClick={() => onDeleteComment(cmt.id)}
                            title="Kommentar löschen"
                            aria-label="Kommentar löschen"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                      {cmt.tags.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {cmt.tags.map((t) => (
                            <span key={t} className="badge badge--neutral">
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                      <p style={{ margin: 0, fontSize: '0.79rem', lineHeight: 1.45 }}>{cmt.text}</p>
                      <span style={{ fontSize: '0.69rem', color: 'var(--ink-muted)' }}>
                        {cmt.authorLabel} · {formatDateShort(cmt.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {node.community_notes.length > 0 && (
                <ul className="inspector-list" style={{ marginTop: 4 }}>
                  {node.community_notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
