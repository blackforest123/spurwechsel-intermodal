import { useMemo, useState } from 'react';
import {
  Calendar,
  Compass,
  ExternalLink,
  Home,
  MapPin,
  MessageSquare,
  Mountain,
  Route,
  Search,
  Tent,
  X,
} from 'lucide-react';
import {
  searchDiscoverCatalog,
  type DiscoverCategory,
  type DiscoverCountryFilter,
  type DiscoverItem,
} from '../lib/discoverSearch';

interface DiscoverSearchPanelProps {
  catalog: DiscoverItem[];
  onPlanTripToItem: (item: DiscoverItem) => void;
  onStartWeekendFromItem: (item: DiscoverItem) => void;
  onFocusItemOnMap: (item: DiscoverItem) => void;
}

const QUICK_TERMS = ['Gravel', 'Hütte', 'Camping', 'Alpen', 'Südtirol', 'Tirol', 'Vogesen', 'Schwarzwald', 'Gîte'];

const CATEGORY_META: Record<
  DiscoverItem['category'],
  { label: string; badgeClass: string }
> = {
  event: { label: 'Event 2027', badgeClass: 'badge--bus' },
  region: { label: 'Zielregion', badgeClass: 'badge--walk' },
  accommodation: { label: 'Unterkunft', badgeClass: 'badge--bike' },
  weekend: { label: 'Wochenende (Fr–So)', badgeClass: 'badge--rail' },
};

function CategoryIcon({ category }: { category: DiscoverItem['category'] }) {
  if (category === 'event') return <Calendar size={11} />;
  if (category === 'accommodation') return <Home size={11} />;
  if (category === 'weekend') return <Tent size={11} />;
  return <Mountain size={11} />;
}

export default function DiscoverSearchPanel({
  catalog,
  onPlanTripToItem,
  onStartWeekendFromItem,
  onFocusItemOnMap,
}: DiscoverSearchPanelProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<DiscoverCategory>('all');
  const [country, setCountry] = useState<DiscoverCountryFilter>('ALL');

  const countsByCategory = useMemo(() => {
    const base = searchDiscoverCatalog(catalog, query, 'all', country);
    const counts = { all: base.length, event: 0, region: 0, accommodation: 0, weekend: 0 };
    for (const item of base) {
      counts[item.category] += 1;
    }
    return counts;
  }, [catalog, query, country]);

  const results = useMemo(
    () => searchDiscoverCatalog(catalog, query, category, country),
    [catalog, query, category, country]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
      {/* Instant Search Box */}
      <section className="planner-card" aria-label="Suche nach Events, Zielregionen und Unterkünften">
        <div className="discover-search-box">
          <Search size={15} color="var(--pine-700)" style={{ flexShrink: 0 }} />
          <input
            id="input-discover-search"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Suche Events, Regionen, Hütten, Camping, Gîtes …"
            aria-label="Events, Zielregionen, Unterkünfte und Touren durchsuchen"
          />
          {query && (
            <button
              type="button"
              className="discover-clear-btn"
              onClick={() => setQuery('')}
              aria-label="Suche leeren"
            >
              <X size={13} />
            </button>
          )}
        </div>

        {/* Category Filter Pills */}
        <div className="presets-bar" role="group" aria-label="Kategorie filtern">
          {(
            [
              { id: 'all', label: `Alle (${countsByCategory.all})` },
              { id: 'event', label: `Events (${countsByCategory.event})` },
              { id: 'region', label: `Regionen (${countsByCategory.region})` },
              { id: 'accommodation', label: `Unterkünfte (${countsByCategory.accommodation})` },
              { id: 'weekend', label: `Wochenenden (${countsByCategory.weekend})` },
            ] as const
          ).map((c) => (
            <button
              key={c.id}
              type="button"
              className={`preset-chip${category === c.id ? ' preset-chip--active' : ''}`}
              onClick={() => setCategory(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>

        {/* Country + Quick Terms */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
          <div className="presets-bar" role="group" aria-label="Land filtern">
            {(
              [
                { id: 'ALL', label: 'Alle' },
                { id: 'DE', label: 'DE' },
                { id: 'FR', label: 'FR' },
                { id: 'CH', label: 'CH' },
                { id: 'AT', label: 'AT' },
                { id: 'IT', label: 'IT' },
              ] as const
            ).map((ct) => (
              <button
                key={ct.id}
                type="button"
                className={`preset-chip${country === ct.id ? ' preset-chip--active' : ''}`}
                onClick={() => setCountry(ct.id)}
              >
                {ct.label}
              </button>
            ))}
          </div>

          {!query && (
            <div className="presets-bar">
              {QUICK_TERMS.map((term) => (
                <button
                  key={term}
                  type="button"
                  className="discover-quick-tag"
                  onClick={() => setQuery(term)}
                >
                  #{term}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      <div className="section-heading">
        <span>
          {results.length} {results.length === 1 ? 'Treffer' : 'Treffer'}
          {query ? ` für „${query}“` : ''}
        </span>
        <span>Direkt in die Planung starten</span>
      </div>

      {results.length === 0 ? (
        <div className="itinerary-card" style={{ textAlign: 'center', padding: '20px 14px' }}>
          <Compass size={22} color="var(--ink-muted)" style={{ margin: '0 auto 6px' }} />
          <strong style={{ fontSize: '0.86rem' }}>Keine passenden Treffer gefunden</strong>
          <p style={{ margin: '4px 0 10px', fontSize: '0.77rem', color: 'var(--ink-secondary)' }}>
            Probiere einen allgemeineren Suchbegriff (z. B. „Gravel“, „Hütte“, „Vogesen“, „Jura“) oder setze die Filter zurück.
          </p>
          <button
            type="button"
            className="btn"
            style={{ margin: '0 auto' }}
            onClick={() => {
              setQuery('');
              setCategory('all');
              setCountry('ALL');
            }}
          >
            Filter zurücksetzen
          </button>
        </div>
      ) : (
        results.map((item) => {
          const meta = CATEGORY_META[item.category];
          return (
            <article key={item.id} className="itinerary-card discover-result-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 4 }}>
                    <span className={`badge ${meta.badgeClass}`}>
                      <CategoryIcon category={item.category} /> {meta.label}
                    </span>
                    <span className="badge badge--neutral">{item.countries.join(' / ')}</span>
                    {item.dateLabel && (
                      <span className="badge badge--rail">{item.dateLabel}</span>
                    )}
                    {item.commentCount > 0 && (
                      <span className="badge badge--walk">
                        <MessageSquare size={10} /> {item.commentCount}
                      </span>
                    )}
                  </div>
                  <h2 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800, lineHeight: 1.28 }}>
                    {item.title}
                  </h2>
                  <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                    {item.subtitle}
                    {item.metricsLabel ? ` · ${item.metricsLabel}` : ''}
                  </span>
                </div>

                {item.url && (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="icon-btn"
                    title="Offizielle Website öffnen"
                  >
                    <ExternalLink size={13} />
                  </a>
                )}
              </div>

              {item.description && (
                <p style={{ margin: 0, fontSize: '0.79rem', lineHeight: 1.46, color: 'var(--ink-secondary)' }}>
                  {item.description}
                </p>
              )}

              {item.tags.length > 0 && (
                <div className="mode-chain">
                  {item.tags.slice(0, 4).map((t) => (
                    <span key={t} className="badge badge--neutral" style={{ fontSize: '0.68rem' }}>
                      {t}
                    </span>
                  ))}
                </div>
              )}

              <div className="discover-action-row">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => onPlanTripToItem(item)}
                >
                  <Route size={13} />
                  {item.category === 'weekend' ? 'Anreise planen' : 'Anreise / Tour'}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => onStartWeekendFromItem(item)}
                >
                  <Tent size={13} />
                  {item.category === 'weekend' ? '7 Sequenzen öffnen' : 'Als Wochenende'}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => onFocusItemOnMap(item)}
                  title="Auf der Karte anzeigen"
                >
                  <MapPin size={13} /> Karte
                </button>
              </div>
            </article>
          );
        })
      )}
    </div>
  );
}
