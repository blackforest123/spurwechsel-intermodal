import type { CountryCode, CommentCategory, KnowledgeNode, NodeComment } from '../types/graph';

const STORAGE_KEY = 'spurwechsel_comments_v1';

export interface NewCommentInput {
  targetId: string;
  targetType: NodeComment['targetType'];
  targetName: string;
  targetCoordinates: [number, number];
  targetCountry: CountryCode;
  category: CommentCategory;
  rating?: number;
  tags: string[];
  text: string;
  authorLabel?: string;
}

export const COMMENT_CATEGORY_META: Record<
  CommentCategory,
  { label: string; quickTags: string[] }
> = {
  accessibility: {
    label: 'Aufzug & Barrierefreiheit',
    quickTags: ['Aufzug frei', 'Aufzug eng mit Rad', 'Aufzug defekt', 'Stufenlose Rampe'],
  },
  bike: {
    label: 'Fahrrad & Radweg',
    quickTags: ['Viel Platz im Radabteil', 'Voll am Wochenende', 'Top Radweg', 'Gute Radabstellung'],
  },
  transfer: {
    label: 'Umstieg & Zeitpuffer',
    quickTags: ['Entspannter Umstieg', 'Mehr Puffer einplanen', 'Kurzer Weg', 'Gute Beschilderung'],
  },
  tip: {
    label: 'Ziel-Tipp & Einkehr',
    quickTags: ['Lohnendes Ziel', 'Schöne Einkehr', 'Trinkwasser vorhanden', 'Ruhige Naturroute'],
  },
};

export function loadComments(): NodeComment[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as NodeComment[]) : [];
  } catch {
    return [];
  }
}

export function saveComments(comments: NodeComment[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(comments));
  } catch {
    // Storage quota or private browsing restriction
  }
}

export function addComment(input: NewCommentInput): NodeComment[] {
  const existing = loadComments();
  const cleanText = input.text.trim();
  const cleanAuthor = (input.authorLabel || '').trim() || 'Anonym';

  const nextComment: NodeComment = {
    id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    targetId: input.targetId,
    targetType: input.targetType,
    targetName: input.targetName,
    targetCoordinates: input.targetCoordinates,
    targetCountry: input.targetCountry,
    category: input.category,
    rating: input.rating,
    tags: input.tags,
    text: cleanText,
    authorLabel: cleanAuthor,
    createdAt: new Date().toISOString(),
    storage: 'local_prototype',
  };

  const updated = [nextComment, ...existing];
  saveComments(updated);
  return updated;
}

export function deleteComment(commentId: string): NodeComment[] {
  const updated = loadComments().filter((c) => c.id !== commentId);
  saveComments(updated);
  return updated;
}

export function exportCommentsAsJson(comments: NodeComment[]): void {
  const payload = {
    schema_version: '1.0.0',
    exported_at: new Date().toISOString(),
    note: 'Lokale Kommentare aus dem MODUM-Prototyp – kompatibel mit dem Sprint-2-Firestore-Schema.',
    comments,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'spurwechsel-kommentare.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Computes effective bike transfer rating by gently blending user comment ratings
 * into the curated baseline rating.
 */
export function computeEffectiveRating(
  baseRating: number,
  nodeComments: NodeComment[]
): { rating: number; userRatingCount: number } {
  const rated = nodeComments.filter((c) => typeof c.rating === 'number' && c.rating >= 1 && c.rating <= 5);
  if (rated.length === 0) {
    return { rating: baseRating, userRatingCount: 0 };
  }
  const baseWeight = 3;
  const sum = baseRating * baseWeight + rated.reduce((acc, c) => acc + (c.rating || 0), 0);
  const avg = sum / (baseWeight + rated.length);
  return {
    rating: Number(avg.toFixed(1)),
    userRatingCount: rated.length,
  };
}

/**
 * Converts comments pinned to custom destinations (outside the curated graph nodes)
 * into interactive KnowledgeNode pins on the map.
 */
export function buildCustomDestinationNodes(
  comments: NodeComment[],
  existingNodeIds: Set<string>
): KnowledgeNode[] {
  const grouped = new Map<string, NodeComment[]>();
  for (const c of comments) {
    if (existingNodeIds.has(c.targetId)) continue;
    const list = grouped.get(c.targetId) || [];
    list.push(c);
    grouped.set(c.targetId, list);
  }

  const nodes: KnowledgeNode[] = [];
  for (const [targetId, list] of grouped.entries()) {
    const latest = list[0];
    const rated = list.filter((c) => typeof c.rating === 'number');
    const avgRating =
      rated.length > 0
        ? rated.reduce((sum, c) => sum + (c.rating || 0), 0) / rated.length
        : 4.5;

    nodes.push({
      id: targetId,
      type: 'custom_destination',
      is_core_hub: false,
      name: latest.targetName,
      short_name:
        latest.targetName.length > 22
          ? `${latest.targetName.slice(0, 20)}…`
          : latest.targetName,
      region_label: 'Eigener Ziel-Pin (Community)',
      country: latest.targetCountry,
      coordinates: latest.targetCoordinates,
      elevation_m: 300,
      available_modes: ['bike', 'walk'],
      accessibility_notes: 'Benutzerdefiniertes Ziel in der Region Freiburg / Elsass / Schweiz.',
      elevator_status: 'step_free',
      elevator_notes: 'Individueller Zielpunkt mit eigenen Kommentaren.',
      bike_transfer_rating: Number(avgRating.toFixed(1)),
      recommended_transfer_min: { walk: 3, bike: 5, accessible: 5 },
      bike_infrastructure: ['Freie Anreise per Bahn + Rad/Fuß über nächsten Hub'],
      community_notes: [],
      last_verified_at: latest.createdAt.slice(0, 10),
      placeholders: {
        community_feedback_count: list.length,
        linked_accommodations: [],
        linked_events: [],
      },
    });
  }

  return nodes;
}
