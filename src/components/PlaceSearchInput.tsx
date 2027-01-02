import { useEffect, useRef, useState } from 'react';
import { Crosshair, MapPin, Search, TrainFront } from 'lucide-react';
import type { KnowledgeNode, RouteEndpoint } from '../types/graph';
import { nodeToEndpoint, searchRegionalPlaces } from '../lib/freeRouting';

interface PlaceSearchInputProps {
  id: string;
  label: string;
  dotVariant: 'start' | 'end';
  value: RouteEndpoint;
  graphNodes: KnowledgeNode[];
  customNodes: KnowledgeNode[];
  pickingOnMap?: boolean;
  hideMapPick?: boolean;
  onSelect: (endpoint: RouteEndpoint) => void;
  onStartMapPick?: () => void;
  onInputFocus?: () => void;
}

export default function PlaceSearchInput({
  id,
  label,
  dotVariant,
  value,
  graphNodes,
  customNodes,
  pickingOnMap = false,
  hideMapPick = false,
  onSelect,
  onStartMapPick,
  onInputFocus,
}: PlaceSearchInputProps) {
  const [query, setQuery] = useState(value.name);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [suggestions, setSuggestions] = useState<RouteEndpoint[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const focusScrollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setQuery(value.name);
  }, [value.id, value.name]);

  useEffect(() => {
    return () => {
      if (focusScrollTimerRef.current !== null) {
        window.clearTimeout(focusScrollTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const handleOutside = (evt: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(evt.target as Node)) {
        setOpen(false);
        setQuery(value.name);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [value.name]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const trimmed = query.trim();

    // When input matches current selected value or is empty, show favorites first, then core hubs + regions
    if (!trimmed || trimmed === value.name) {
      const favoriteNodes = customNodes.filter((n) => n.region_label.startsWith('★'));
      const otherCustomNodes = customNodes.filter((n) => !n.region_label.startsWith('★'));
      const seen = new Set<string>();
      const ordered: KnowledgeNode[] = [];
      for (const n of [
        ...favoriteNodes,
        ...graphNodes.filter((x) => x.is_core_hub),
        ...graphNodes.filter((x) => x.type === 'region' || x.type === 'poi'),
        ...otherCustomNodes,
      ]) {
        if (seen.has(n.id)) continue;
        seen.add(n.id);
        ordered.push(n);
      }
      setSuggestions(ordered.map(nodeToEndpoint));
      setSearching(false);
      return;
    }

    setSearching(true);
    const timer = window.setTimeout(async () => {
      const found = await searchRegionalPlaces(trimmed, graphNodes, customNodes);
      if (!cancelled) {
        setSuggestions(found);
        setSearching(false);
      }
    }, 240);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, open, value.name, graphNodes, customNodes]);

  return (
    <div
      ref={containerRef}
      className={`place-search-wrap${open ? ' place-search-wrap--open' : ''}`}
    >
      <div className={`field-row${pickingOnMap ? ' field-row--picking' : ''}`}>
        <span className={`field-dot field-dot--${dotVariant}`} />
        <div className="field-control-wrap">
          <label className="field-label" htmlFor={id}>
            {label}
          </label>
          <input
            ref={inputRef}
            id={id}
            type="text"
            enterKeyHint="search"
            className="field-input"
            value={query}
            placeholder="Ort, Bahnhof oder Ziel in DE / CH / FR / AT / Nord-IT …"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            onFocus={(e) => {
              const target = e.currentTarget;
              setOpen(true);
              onInputFocus?.();
              target.select();
              target.scrollIntoView({ block: 'nearest' });
              if (focusScrollTimerRef.current !== null) {
                window.clearTimeout(focusScrollTimerRef.current);
              }
              focusScrollTimerRef.current = window.setTimeout(() => {
                inputRef.current?.scrollIntoView({ block: 'nearest' });
                focusScrollTimerRef.current = null;
              }, 140);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
          />
        </div>
        {!hideMapPick && onStartMapPick && (
          <button
            type="button"
            className={`pin-pick-btn${pickingOnMap ? ' pin-pick-btn--active' : ''}`}
            onClick={onStartMapPick}
            title={`${label} direkt auf der Karte antippen`}
            aria-label={`${label} direkt auf der Karte wählen`}
          >
            <Crosshair size={14} />
          </button>
        )}
      </div>

      {open && (
        <div className="place-dropdown" role="listbox" aria-label={`${label}-Vorschläge`}>
          {!hideMapPick && onStartMapPick && (
            <button
              type="button"
              className="place-option place-option--action"
              onClick={() => {
                setOpen(false);
                onStartMapPick();
              }}
            >
              <Crosshair size={14} />
              <span>
                <strong>Direkt auf der Karte wählen</strong>
                <span className="place-option-sub">
                  Beliebigen Punkt in DE, CH, FR, AT oder Nord-IT antippen
                </span>
              </span>
            </button>
          )}

          {searching && (
            <div className="place-status">
              <Search size={13} /> Suche Orte &amp; Bahnhöfe in DE, CH, FR, AT &amp; Nord-IT …
            </div>
          )}

          {!searching && suggestions.length === 0 && (
            <div className="place-status">
              Kein Ort gefunden – probiere z. B. „Berlin Hbf“, „Staufen“, „Innsbruck“ oder „Bozen“.
            </div>
          )}

          {suggestions.map((item) => (
            <button
              key={`${item.kind}-${item.id}`}
              type="button"
              role="option"
              aria-selected={item.id === value.id}
              className={`place-option${item.id === value.id ? ' place-option--selected' : ''}`}
              onClick={() => {
                onSelect(item);
                setQuery(item.name);
                setOpen(false);
              }}
            >
              {item.kind === 'node' ? (
                <TrainFront size={14} color="var(--pine-700)" style={{ flexShrink: 0 }} />
              ) : (
                <MapPin size={14} color="var(--trail-600)" style={{ flexShrink: 0 }} />
              )}
              <span style={{ minWidth: 0, flex: 1 }}>
                <span className="place-option-name">{item.name}</span>
                <span className="place-option-sub">{item.subtitle}</span>
              </span>
              <span className="badge badge--neutral">{item.country}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
