import rawTokens from '../../design/tokens.json';
import type { TransportMode } from '../types/graph';

export interface ModumTokens {
  alpineForest: string;
  ecoEmerald: string;
  transitCyan: string;
  hubAmber: string;
  cleanSlate: string;
  inkCharcoal: string;
  surfaceWhite: string;
  alertCrimson: string;
  mutedSlate: string;
}

function readCssVar(styles: CSSStyleDeclaration | null, name: string, fallback: string): string {
  const val = styles?.getPropertyValue(name)?.trim();
  return val || fallback;
}

/**
 * Reads active MODUM design tokens from design/tokens.css at runtime
 * (for WebGL / MapLibre layers that cannot consume CSS var() strings directly).
 */
export function getDesignTokens(): ModumTokens {
  const styles =
    typeof document !== 'undefined' ? window.getComputedStyle(document.documentElement) : null;
  const c = rawTokens.colors;

  return {
    alpineForest: readCssVar(styles, '--color-alpine-forest', c.alpineForest),
    ecoEmerald: readCssVar(styles, '--color-eco-emerald', c.ecoEmerald),
    transitCyan: readCssVar(styles, '--color-transit-cyan', c.transitCyan),
    hubAmber: readCssVar(styles, '--color-hub-amber', c.hubAmber),
    cleanSlate: readCssVar(styles, '--color-clean-slate', c.cleanSlate),
    inkCharcoal: readCssVar(styles, '--color-ink-charcoal', c.inkCharcoal),
    surfaceWhite: readCssVar(styles, '--color-surface-white', c.surfaceWhite),
    alertCrimson: readCssVar(styles, '--color-alert-crimson', c.alertCrimson),
    mutedSlate: readCssVar(styles, '--ink-muted', c.inkCharcoal),
  };
}

export function getModeColorMap(tokens: ModumTokens = getDesignTokens()): Record<TransportMode, string> {
  return {
    rail: tokens.transitCyan,
    sbahn: tokens.transitCyan,
    tram: tokens.transitCyan,
    bike: tokens.ecoEmerald,
    walk: tokens.alpineForest,
    bus: tokens.hubAmber,
  };
}
