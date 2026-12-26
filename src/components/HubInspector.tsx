import { useState } from 'react';
import {
  Accessibility,
  AlertCircle,
  ArrowRight,
  Bike,
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  MessageSquarePlus,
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

interface HubInspectorProps {
  node: KnowledgeNode;
  comments: NodeComment[];
  onClose: () => void;
  onSetStart: (node: KnowledgeNode) => void;
  onSetEnd: (node: KnowledgeNode) => void;
  onAddComment: (input: NewCommentInput) => void;
  onDeleteComment: (commentId: string) => void;
  onOpenLegalRules?: () => void;
}

const ELEVATOR_LABELS: Record<ElevatorStatus, { label: string; badgeClass: string }> = {
  step_free: { label: 'Komplett ebenerdig', badgeClass: 'badge--walk' },
  ramp_only: { label: 'Stufenfreie Rampen', badgeClass: 'badge--walk' },
  operational: { label: 'Aufzüge vorhanden', badgeClass: 'badge--rail' },
  caution: { label: 'Aufzug prüfen / Puffer', badgeClass: 'badge--bus' },
};

const NODE_TYPE_LABELS: Record<KnowledgeNode['type'], string> = {
  hub: 'Start-Hub · Bahnhof',
  region: 'Kuratierte Naturregion',
  poi: 'Zwischenziel / Grenzpunkt',
  accommodation: 'Unterkunfts-Platzhalter',
  event: 'Event-Knoten (Zeitpunkt)',
  custom_destination: 'Freies Ziel · Community-Pin',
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
}: HubInspectorProps) {
  const [composerOpen, setComposerOpen] = useState(node.type === 'custom_destination');
  const [category, setCategory] = useState<CommentCategory>(
    node.type === 'hub' ? 'accessibility' : 'tip'
  );
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [rating, setRating] = useState<number>(0);
  const [text, setText] = useState('');
  const [authorLabel, setAuthorLabel] = useState('');
  const [microFeedback, setMicroFeedback] = useState<Record<string, 'dismissed' | 'answered'>>({});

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
  const feedbackStatus = microFeedback[node.id];

  const bikeChecklistLabel =
    effectiveRating >= 4.2
      ? 'Sehr gut'
      : effectiveRating >= 3.6
        ? 'Gut'
        : effectiveRating >= 3.0
          ? 'Prüfen'
          : 'Eingeschränkt';
  const bikeChecklistTone =
    effectiveRating >= 3.6 ? 'ok' : effectiveRating >= 3.0 ? 'warn' : 'danger';

  const elevatorChecklistLabel =
    node.elevator_status === 'operational'
      ? 'In Betrieb'
      : node.elevator_status === 'caution'
        ? 'Puffer / prüfen'
        : elevatorMeta.label;
  const elevatorChecklistTone = node.elevator_status === 'caution' ? 'warn' : 'ok';

  const microQuestion =
    node.type === 'hub' || node.type === 'event'
      ? 'Wie war die Fahrradmitnahme?'
      : 'War der Zugang gut erreichbar?';

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleQuickFeedback = (isPositive: boolean) => {
    const targetType: NodeComment['targetType'] =
      node.type === 'hub'
        ? 'hub'
        : node.type === 'region'
          ? 'region'
          : node.type === 'poi'
            ? 'poi'
            : 'custom_destination';
    const tag =
      node.type === 'hub' || node.type === 'event'
        ? isPositive
          ? 'Fahrradmitnahme gut'
          : 'Fahrradmitnahme eng'
        : isPositive
          ? 'Zugang gut erreichbar'
          : 'Zugang eingeschränkt';

    onAddComment({
      targetId: node.id,
      targetType,
      targetName: node.name,
      targetCoordinates: node.coordinates,
      targetCountry: node.country,
      category: node.type === 'hub' ? 'bike' : 'tip',
      rating: isPositive ? 5 : 2,
      tags: [tag],
      text: `${microQuestion} → ${isPositive ? 'Gut' : 'Eingeschränkt'} (1-Klick-Rückmeldung).`,
      authorLabel: '1-Klick-Feedback',
    });
    setMicroFeedback((prev) => ({ ...prev, [node.id]: 'answered' }));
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
        <div>
          <span className="badge badge--neutral">
            {NODE_TYPE_LABELS[node.type]} · {node.country}
          </span>
          <h2>{node.name}</h2>
          <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
            {node.region_label} · {node.coordinates[1].toFixed(4)}, {node.coordinates[0].toFixed(4)}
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

      {node.type !== 'custom_destination' && (
        <div className="hub-checklist" aria-label="Umstiegs-Checkliste">
          <h3 className="inspector-section-title" style={{ margin: 0 }}>
            Umstiegs-Checkliste
          </h3>
          <div className="hub-checklist-row">
            <span className="hub-checklist-label">
              <Bike size={15} />
              <span>
                Fahrradmitnahme: <strong>{bikeChecklistLabel}</strong>
              </span>
            </span>
            {bikeChecklistTone === 'ok' ? (
              <CheckCircle2 size={17} color="var(--color-eco-emerald)" aria-hidden="true" />
            ) : bikeChecklistTone === 'warn' ? (
              <AlertCircle size={17} color="var(--color-hub-amber)" aria-hidden="true" />
            ) : (
              <AlertCircle size={17} color="var(--color-alert-crimson)" aria-hidden="true" />
            )}
          </div>
          <div className="hub-checklist-row">
            <span className="hub-checklist-label">
              <Accessibility size={15} />
              <span>
                Aufzug / Zugang: <strong>{elevatorChecklistLabel}</strong>
              </span>
            </span>
            {elevatorChecklistTone === 'ok' ? (
              <CheckCircle2 size={17} color="var(--color-eco-emerald)" aria-hidden="true" />
            ) : (
              <AlertCircle size={17} color="var(--color-hub-amber)" aria-hidden="true" />
            )}
          </div>
          {node.type === 'hub' && (
            <div className="hub-checklist-row">
              <span className="hub-checklist-label">
                <Clock size={15} />
                <span>
                  Umstiegspuffer:{' '}
                  <strong style={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }}>
                    {node.recommended_transfer_min.bike} Min. Rad · {node.recommended_transfer_min.walk} Min. Fuß
                  </strong>
                </span>
              </span>
            </div>
          )}
        </div>
      )}

      {node.type !== 'custom_destination' && feedbackStatus !== 'dismissed' && (
        <div className="micro-feedback-card" role="region" aria-label="Kurzes Feedback">
          {feedbackStatus === 'answered' ? (
            <div className="micro-feedback-done">
              <CheckCircle2 size={16} color="var(--color-eco-emerald)" style={{ flexShrink: 0 }} />
              <span>Danke! Hinweis lokal im Wissensgraphen gespeichert.</span>
            </div>
          ) : (
            <>
              <div className="micro-feedback-head">
                <span className="micro-feedback-kicker">Kurzes, unaufdringliches Feedback</span>
                <button
                  type="button"
                  className="close-btn"
                  style={{ width: 22, height: 22 }}
                  onClick={() => setMicroFeedback((prev) => ({ ...prev, [node.id]: 'dismissed' }))}
                  aria-label="Feedback-Hinweis schließen"
                >
                  <X size={12} />
                </button>
              </div>
              <div className="micro-feedback-question">
                <Bike size={15} color="var(--pine-700)" aria-hidden="true" />
                <strong>{microQuestion}</strong>
              </div>
              <div className="micro-feedback-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => handleQuickFeedback(false)}
                >
                  Eingeschränkt
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => handleQuickFeedback(true)}
                >
                  Gut
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {node.type !== 'custom_destination' && (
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
      )}

      {node.type !== 'custom_destination' && (
        <div>
          <h3 className="inspector-section-title">Barrierefreiheit &amp; Umstieg</h3>
          <p style={{ margin: '0 0 5px', fontSize: '0.79rem', lineHeight: 1.45 }}>
            {node.accessibility_notes}
          </p>
          <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--ink-secondary)', lineHeight: 1.4 }}>
            {node.elevator_notes}
          </p>
        </div>
      )}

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

      {/* Community Comments Section */}
      <div className="comment-section">
        <div className="comment-section-header">
          <h3 className="inspector-section-title" style={{ margin: 0 }}>
            Kommentare &amp; Hinweise ({comments.length + node.community_notes.length})
          </h3>
          <button
            id="btn-toggle-comment-form"
            type="button"
            className="icon-btn"
            style={{ padding: '4px 9px', fontSize: '0.73rem' }}
            onClick={() => setComposerOpen((v) => !v)}
          >
            <MessageSquarePlus size={13} />
            <span>{composerOpen ? 'Abbrechen' : 'Kommentar'}</span>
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
                  style={{ fontSize: '0.69rem', padding: '3px 8px' }}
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
                    style={{ fontSize: '0.69rem', padding: '3px 8px' }}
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
              placeholder={`Deine Erfahrung zu ${node.short_name} (z. B. Aufzug, Radabteil, Einkehr, Wegzustand) …`}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />

            <div style={{ display: 'flex', gap: 6 }}>
              <input
                type="text"
                className="comment-author-input"
                placeholder="Name / Kürzel (optional, sonst Anonym)"
                value={authorLabel}
                onChange={(e) => setAuthorLabel(e.target.value)}
              />
              <button
                id="btn-submit-node-comment"
                type="submit"
                className="btn btn--primary"
                style={{ padding: '7px 12px', fontSize: '0.76rem' }}
                disabled={!text.trim() && selectedTags.length === 0}
              >
                Speichern
              </button>
            </div>
            <span style={{ fontSize: '0.68rem', color: 'var(--ink-muted)' }}>
              Lokal im Browser gespeichert (als JSON exportierbar · gemeinsamer Cloud-Sync folgt in
              Sprint 2). Bitte sachlich bleiben &amp; keine Daten Dritter posten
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

        {/* User-added comments */}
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
                      style={{ width: 22, height: 22 }}
                      onClick={() => onDeleteComment(cmt.id)}
                      title="Kommentar löschen"
                      aria-label="Kommentar löschen"
                    >
                      <Trash2 size={11} />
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

        {/* Curated baseline notes */}
        {node.community_notes.length > 0 && (
          <ul className="inspector-list" style={{ marginTop: 4 }}>
            {node.community_notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </div>

      {node.type !== 'custom_destination' && (
        <div>
          <h3 className="inspector-section-title">Infrastruktur &amp; Anschlüsse</h3>
          <ul className="inspector-list">
            {node.bike_infrastructure.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
    </aside>
  );
}
