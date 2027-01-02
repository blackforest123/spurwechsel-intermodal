import type { ComputedRoute, KnowledgeNode, RouteLeg } from '../types/graph';
import type { ResolvedRouteBookingStations } from './stationIdLookup';

function escapeXml(value: string): string {
  // Strip XML 1.0 disallowed control chars before escaping entities
  return String(value)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

/**
 * Produces an iOS- / OsmAnd-safe ASCII filename ending explicitly in `.gpx`.
 */
export function sanitizeGpxFilename(rawName: string): string {
  const withoutExt = String(rawName || '').trim().replace(/\.gpx$/i, '');
  const stem = slugify(withoutExt).slice(0, 56).replace(/(^-|-$)/g, '');
  return `${stem || 'modum-route'}.gpx`;
}

/**
 * Checks whether a GeoJSON coordinate pair `[lon, lat]` is finite and in WGS84 bounds.
 */
export function isValidGpxCoord(pt: unknown): pt is [number, number] {
  if (!Array.isArray(pt) || pt.length !== 2) return false;
  const [lon, lat] = pt;
  return (
    typeof lon === 'number' &&
    typeof lat === 'number' &&
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    lon >= -180 &&
    lon <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

/**
 * Validates that a GPX 1.1 XML string is safe for OsmAnd import:
 * - contains `<gpx version="1.1" creator="MODUM"`
 * - contains `<trk>` and `<trkseg>`
 * - contains at least one valid `<trkpt lat="..." lon="...">` with finite WGS84 coordinates
 * - contains no empty or `NaN` coordinate attributes
 */
export function validateGpxForOsmAnd(xml: string): {
  valid: boolean;
  trackPointCount: number;
  errors: string[];
} {
  const errors: string[] = [];
  if (!xml || typeof xml !== 'string') {
    return { valid: false, trackPointCount: 0, errors: ['GPX-Inhalt ist leer.'] };
  }
  if (!/<gpx\b[^>]*version="1\.1"[^>]*creator="MODUM"/i.test(xml)) {
    errors.push('GPX-Header (<gpx version="1.1" creator="MODUM">) fehlt.');
  }
  if (!/<trk\b/i.test(xml) || !/<trkseg\b/i.test(xml)) {
    errors.push('GPX enthält keinen <trk>/<trkseg>-Abschnitt.');
  }
  if (/\b(?:lat|lon)="(?:\s*|NaN|undefined|null)"/i.test(xml)) {
    errors.push('GPX enthält leere oder ungültige lat/lon-Koordinaten.');
  }

  let trackPointCount = 0;
  const trkptRe = /<trkpt\b[^>]*lat="([^"]*)"[^>]*lon="([^"]*)"[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = trkptRe.exec(xml)) !== null) {
    const lat = Number(match[1]);
    const lon = Number(match[2]);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    ) {
      errors.push(`Ungültiger Trackpunkt lat="${match[1]}" lon="${match[2]}".`);
      continue;
    }
    trackPointCount += 1;
  }

  if (trackPointCount === 0) {
    errors.push('GPX enthält keinen gültigen <trkpt>-Punkt.');
  }

  return { valid: errors.length === 0, trackPointCount, errors };
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const isGpx = mimeType.toLowerCase().includes('gpx') || /\.gpx$/i.test(filename);
  const safeName = isGpx ? sanitizeGpxFilename(filename) : filename;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Builds an official OsmAnd iOS / Android URL scheme link to jump directly into
 * OsmAnd Maps at a destination coordinate (separate action — never mixed with `files` sharing).
 */
export function getOsmAndDirectUrl(
  lat: number,
  lng: number,
  title: string,
  mode: 'navigate' | 'show' = 'navigate'
): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return 'osmandmaps://';
  }
  const path = mode === 'navigate' ? 'navigate' : '';
  return `osmandmaps://${path}?lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}&z=14&title=${encodeURIComponent(title)}`;
}

/**
 * Creates a sanitized `.gpx` File object with explicit MIME type (`application/gpx+xml` by default).
 */
export function buildGpxFile(
  filename: string,
  xml: string,
  mimeType = 'application/gpx+xml'
): File {
  return new File([xml], sanitizeGpxFilename(filename), { type: mimeType });
}

/**
 * Builds a strict file-only Web Share payload (`{ files: [file] }`).
 * Intentionally omits `url`, `text`, and `title`, because passing them alongside a `.gpx` file
 * causes iOS Safari to filter out GPX-only targets such as OsmAnd Maps.
 */
export function buildGpxSharePayload(
  filename: string,
  xml: string,
  mimeType = 'application/gpx+xml'
): { files: File[] } {
  return { files: [buildGpxFile(filename, xml, mimeType)] };
}

/**
 * Opens the native iOS / Android Share Sheet (e.g. "OsmAnd Maps") with `{ files: [File] }` only,
 * and falls back cleanly to a `.gpx` file download ("In Dateien sichern").
 */
export async function shareOrDownloadGpx(
  filename: string,
  xml: string,
  _title: string,
  mode: 'share' | 'download' = 'share'
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const safeName = sanitizeGpxFilename(filename);
  const validation = validateGpxForOsmAnd(xml);
  if (!validation.valid) {
    return 'cancelled';
  }

  if (
    mode === 'share' &&
    typeof navigator !== 'undefined' &&
    typeof File !== 'undefined' &&
    typeof navigator.share === 'function'
  ) {
    const mimeCandidates = [
      'application/gpx+xml',
      'application/xml',
      'text/xml',
      'application/octet-stream',
    ];

    for (const mime of mimeCandidates) {
      const payload = buildGpxSharePayload(safeName, xml, mime);
      const canShare =
        typeof navigator.canShare === 'function' ? navigator.canShare(payload) : true;
      if (!canShare) continue;

      try {
        await navigator.share(payload);
        return 'shared';
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'cancelled';
        }
        // Try next compatible MIME type or fall through to download
      }
    }
  }

  triggerDownload(safeName, xml, 'application/gpx+xml;charset=utf-8');
  return 'downloaded';
}

export function buildBikeLegsGpxString(
  bikeLegs: RouteLeg[],
  nodeMap: Map<string, KnowledgeNode>,
  title: string
): string {
  const waypoints: string[] = [];
  const tracks: string[] = [];

  bikeLegs.forEach((leg, idx) => {
    const validPts = (leg.geometry || []).filter(isValidGpxCoord);
    if (validPts.length < 2) return;

    const fromName =
      leg.fromLabelOverride || nodeMap.get(leg.fromNodeId)?.name || leg.fromNodeId;
    const toName =
      leg.toLabelOverride || nodeMap.get(leg.toNodeId)?.name || leg.toNodeId;

    const firstPt = validPts[0];
    const lastPt = validPts[validPts.length - 1];
    waypoints.push(
      `  <wpt lat="${firstPt[1].toFixed(6)}" lon="${firstPt[0].toFixed(6)}">\n` +
        `    <name>${escapeXml(`Start Rad: ${fromName}`)}</name>\n` +
        `    <sym>Flag, Green</sym>\n` +
        `  </wpt>`
    );
    waypoints.push(
      `  <wpt lat="${lastPt[1].toFixed(6)}" lon="${lastPt[0].toFixed(6)}">\n` +
        `    <name>${escapeXml(`Ziel Rad: ${toName}`)}</name>\n` +
        `    <sym>Flag, Red</sym>\n` +
        `  </wpt>`
    );

    const points = validPts
      .map((pt) => `      <trkpt lat="${pt[1].toFixed(6)}" lon="${pt[0].toFixed(6)}"></trkpt>`)
      .join('\n');

    tracks.push(
      `  <trk>\n` +
        `    <name>${escapeXml(
          bikeLegs.length === 1
            ? `Rad: ${fromName} → ${toName}`
            : `Rad-Etappe ${idx + 1}: ${fromName} → ${toName}`
        )}</name>\n` +
        `    <type>cycling</type>\n` +
        `    <desc>${escapeXml(`${leg.distanceKm} km, +${leg.elevationGainM} hm, ~${leg.durationMin} Min. (${leg.operator})`)}</desc>\n` +
        `    <trkseg>\n${points}\n    </trkseg>\n` +
        `  </trk>`
    );
  });

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<gpx version="1.1" creator="MODUM" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `  <metadata>\n` +
    `    <name>${escapeXml(title)}</name>\n` +
    `    <desc>${escapeXml('Reiner Fahrrad-Track ohne Bahnabschnitte – kompatibel mit gängigen GPX-Navigations-Apps.')}</desc>\n` +
    `    <time>${new Date().toISOString()}</time>\n` +
    `  </metadata>\n` +
    `${waypoints.join('\n')}\n` +
    `${tracks.join('\n')}\n` +
    `</gpx>\n`
  );
}

export async function exportBikeOnlyGpx(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>,
  mode: 'share' | 'download' = 'share'
) {
  const bikeLegs = route.legs.filter(
    (l) => l.mode === 'bike' && (l.geometry || []).filter(isValidGpxCoord).length >= 2
  );
  if (bikeLegs.length === 0) return 'cancelled' as const;

  const first = bikeLegs[0];
  const last = bikeLegs[bikeLegs.length - 1];
  const start =
    first.fromLabelOverride || nodeMap.get(first.fromNodeId)?.short_name || 'start';
  const end =
    last.toLabelOverride || nodeMap.get(last.toNodeId)?.short_name || 'ziel';
  const title = `Radroute ${start} → ${end}`;
  const xml = buildBikeLegsGpxString(bikeLegs, nodeMap, title);
  return shareOrDownloadGpx(
    sanitizeGpxFilename(`modum-rad-${start}-${end}`),
    xml,
    title,
    mode
  );
}

export function downloadBikeOnlyGpx(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>
) {
  return exportBikeOnlyGpx(route, nodeMap, 'download');
}

export async function exportSingleBikeLegGpx(
  leg: RouteLeg,
  nodeMap: Map<string, KnowledgeNode>,
  mode: 'share' | 'download' = 'share'
) {
  if ((leg.geometry || []).filter(isValidGpxCoord).length < 2) return 'cancelled' as const;
  const start = leg.fromLabelOverride || nodeMap.get(leg.fromNodeId)?.short_name || 'start';
  const end = leg.toLabelOverride || nodeMap.get(leg.toNodeId)?.short_name || 'ziel';
  const title = `Rad-Etappe ${start} → ${end}`;
  const xml = buildBikeLegsGpxString([leg], nodeMap, title);
  return shareOrDownloadGpx(
    sanitizeGpxFilename(`modum-rad-${start}-${end}`),
    xml,
    title,
    mode
  );
}

export function downloadSingleBikeLegGpx(
  leg: RouteLeg,
  nodeMap: Map<string, KnowledgeNode>
) {
  return exportSingleBikeLegGpx(leg, nodeMap, 'download');
}

export function buildGpxString(route: ComputedRoute, nodeMap: Map<string, KnowledgeNode>): string {
  const firstLeg = route.legs[0];
  const lastLeg = route.legs[route.legs.length - 1];
  const startLabel =
    firstLeg?.fromLabelOverride || nodeMap.get(firstLeg?.fromNodeId || '')?.short_name || 'Start';
  const endLabel =
    lastLeg?.toLabelOverride || nodeMap.get(lastLeg?.toNodeId || '')?.short_name || 'Ziel';
  const routeTitle = `${startLabel} nach ${endLabel} (${route.label})`;

  const visitedNodeIds = new Set<string>();
  const waypoints: string[] = [];

  for (const leg of route.legs) {
    for (const id of [leg.fromNodeId, leg.toNodeId]) {
      if (visitedNodeIds.has(id)) continue;
      visitedNodeIds.add(id);
      const node = nodeMap.get(id);
      if (!node || !isValidGpxCoord(node.coordinates)) continue;
      const desc = `${node.accessibility_notes} | Rad-Umstiegsbewertung: ${node.bike_transfer_rating.toFixed(1)}/5`;
      waypoints.push(
        `  <wpt lat="${node.coordinates[1].toFixed(6)}" lon="${node.coordinates[0].toFixed(6)}">\n` +
          `    <ele>${Number.isFinite(node.elevation_m) ? node.elevation_m : 0}</ele>\n` +
          `    <name>${escapeXml(node.name)}</name>\n` +
          `    <desc>${escapeXml(desc)}</desc>\n` +
          `  </wpt>`
      );
    }
  }

  const tracks = route.legs
    .map((leg, idx) => {
      const validPts = (leg.geometry || []).filter(isValidGpxCoord);
      if (validPts.length < 2) return null;
      const fromName =
        leg.fromLabelOverride || nodeMap.get(leg.fromNodeId)?.short_name || leg.fromNodeId;
      const toName = leg.toLabelOverride || nodeMap.get(leg.toNodeId)?.short_name || leg.toNodeId;
      const points = validPts
        .map((pt) => `      <trkpt lat="${pt[1].toFixed(6)}" lon="${pt[0].toFixed(6)}"></trkpt>`)
        .join('\n');
      return (
        `  <trk>\n` +
        `    <name>${escapeXml(`Etappe ${idx + 1}: ${leg.lineName} (${fromName} → ${toName})`)}</name>\n` +
        `    <type>${escapeXml(leg.mode)}</type>\n` +
        `    <desc>${escapeXml(`${leg.departTime}–${leg.arriveTime} | ${leg.distanceKm} km | ${leg.bikeCarriage.cost}`)}</desc>\n` +
        `    <trkseg>\n${points}\n    </trkseg>\n` +
        `  </trk>`
      );
    })
    .filter((t): t is string => t !== null)
    .join('\n');

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<gpx version="1.1" creator="MODUM" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `  <metadata>\n` +
    `    <name>${escapeXml(routeTitle)}</name>\n` +
    `    <desc>${escapeXml(`Intermodale Route: ${route.totalDistanceKm} km, ${route.totalDurationMin} Min., CO2-Ersparnis ca. ${route.co2SavedKg} kg`)}</desc>\n` +
    `    <time>${new Date().toISOString()}</time>\n` +
    `  </metadata>\n` +
    `${waypoints.join('\n')}\n` +
    `${tracks}\n` +
    `</gpx>\n`
  );
}

export function downloadRouteGpx(route: ComputedRoute, nodeMap: Map<string, KnowledgeNode>) {
  const firstLeg = route.legs[0];
  const lastLeg = route.legs[route.legs.length - 1];
  const start =
    firstLeg?.fromLabelOverride || nodeMap.get(firstLeg?.fromNodeId || '')?.short_name || 'start';
  const end =
    lastLeg?.toLabelOverride || nodeMap.get(lastLeg?.toNodeId || '')?.short_name || 'ziel';
  const filename = sanitizeGpxFilename(`modum-${start}-${end}`);
  triggerDownload(filename, buildGpxString(route, nodeMap), 'application/gpx+xml;charset=utf-8');
}

export function downloadWeekendTourGpx(tour: import('../types/graph').WeekendTour) {
  const sequences =
    tour.sequences && tour.sequences.length > 0
      ? [...tour.sequences].sort((a, b) => a.order - b.order)
      : null;

  const waypoints: string[] = [];
  const tracks: string[] = [];

  if (sequences) {
    for (const seq of sequences) {
      if (seq.kind === 'overnight' && isValidGpxCoord(seq.location_coordinates)) {
        waypoints.push(
          `  <wpt lat="${seq.location_coordinates[1].toFixed(6)}" lon="${seq.location_coordinates[0].toFixed(6)}">\n` +
            `    <name>${escapeXml(`${seq.order}. ${seq.day_label}: ${seq.location_name || seq.title}`)}</name>\n` +
            `    <desc>${escapeXml(`${seq.overnight_type || 'Übernachtung'} | ${seq.summary}${seq.notes ? ` | ${seq.notes}` : ''}`)}</desc>\n` +
            `  </wpt>`
        );
      } else if (seq.kind === 'transit' && isValidGpxCoord(seq.to_coordinates)) {
        const pt =
          seq.order === 1
            ? seq.to_coordinates
            : isValidGpxCoord(seq.from_coordinates)
              ? seq.from_coordinates
              : seq.to_coordinates;
        waypoints.push(
          `  <wpt lat="${pt[1].toFixed(6)}" lon="${pt[0].toFixed(6)}">\n` +
            `    <name>${escapeXml(`${seq.order}. ${seq.title}`)}</name>\n` +
            `    <desc>${escapeXml(`${seq.summary}${seq.bike_carriage_note ? ` | Rad: ${seq.bike_carriage_note}` : ''}`)}</desc>\n` +
            `  </wpt>`
        );
      } else if (seq.kind === 'bike_stage') {
        const rawPts =
          seq.geometry && seq.geometry.length >= 2
            ? seq.geometry
            : seq.from_coordinates && seq.to_coordinates
              ? [seq.from_coordinates, seq.to_coordinates]
              : [];
        const pts = rawPts.filter(isValidGpxCoord);
        if (pts.length >= 2) {
          const segXml = pts
            .map((pt) => `      <trkpt lat="${pt[1].toFixed(6)}" lon="${pt[0].toFixed(6)}"></trkpt>`)
            .join('\n');
          tracks.push(
            `  <trk>\n` +
              `    <name>${escapeXml(`${seq.order}. ${seq.day_label}: ${seq.title}`)}</name>\n` +
              `    <desc>${escapeXml(`${seq.distance_km ?? '?'} km, +${seq.elevation_gain_m ?? 0} hm | ${seq.summary}`)}</desc>\n` +
              `    <trkseg>\n${segXml}\n    </trkseg>\n` +
              `  </trk>`
          );
        }
      }
    }
  }

  if (tracks.length === 0) {
    if (isValidGpxCoord(tour.start_station.coordinates)) {
      waypoints.push(
        `  <wpt lat="${tour.start_station.coordinates[1].toFixed(6)}" lon="${tour.start_station.coordinates[0].toFixed(6)}">\n` +
          `    <name>${escapeXml(`Start-Bahnhof: ${tour.start_station.name}`)}</name>\n` +
          `    <desc>${escapeXml(tour.rail_tip)}</desc>\n` +
          `  </wpt>`
      );
    }
    for (const day of tour.days) {
      if (!isValidGpxCoord(day.waypoint)) continue;
      waypoints.push(
        `  <wpt lat="${day.waypoint[1].toFixed(6)}" lon="${day.waypoint[0].toFixed(6)}">\n` +
          `    <name>${escapeXml(`${day.day_label}: ${day.overnight?.name || day.stage_title}`)}</name>\n` +
          `    <desc>${escapeXml(`${day.stage_title} (~${day.bike_duration_h} Std., ${day.distance_km} km, +${day.elevation_gain_m} hm)`)}</desc>\n` +
          `  </wpt>`
      );
    }
    const validTourPts = (tour.geometry || []).filter(isValidGpxCoord);
    if (validTourPts.length >= 2) {
      const points = validTourPts
        .map((pt) => `      <trkpt lat="${pt[1].toFixed(6)}" lon="${pt[0].toFixed(6)}"></trkpt>`)
        .join('\n');
      tracks.push(
        `  <trk>\n    <name>${escapeXml(tour.title)}</name>\n    <trkseg>\n${points}\n    </trkseg>\n  </trk>`
      );
    }
  }

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<gpx version="1.1" creator="MODUM" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `  <metadata>\n` +
    `    <name>${escapeXml(`Wochenendtour: ${tour.title}`)}</name>\n` +
    `    <desc>${escapeXml(`${tour.summary} | ${tour.rail_tip}`)}</desc>\n` +
    `    <time>${new Date().toISOString()}</time>\n` +
    `  </metadata>\n` +
    `${waypoints.join('\n')}\n` +
    `${tracks.join('\n')}\n` +
    `</gpx>\n`;

  return shareOrDownloadGpx(
    sanitizeGpxFilename(`modum-wochenende-${tour.id}`),
    xml,
    `Wochenendtour: ${tour.title}`,
    'share'
  );
}

export function downloadSequenceGpx(
  tour: import('../types/graph').WeekendTour,
  seq: import('../types/graph').TourSequence
) {
  const rawPts =
    seq.geometry && seq.geometry.length >= 2
      ? seq.geometry
      : seq.from_coordinates && seq.to_coordinates
        ? [seq.from_coordinates, seq.to_coordinates]
        : seq.location_coordinates
          ? [seq.location_coordinates]
          : [];
  const pts = rawPts.filter(isValidGpxCoord);

  const waypoints: string[] = [];
  if (isValidGpxCoord(seq.from_coordinates)) {
    waypoints.push(
      `  <wpt lat="${seq.from_coordinates[1].toFixed(6)}" lon="${seq.from_coordinates[0].toFixed(6)}">\n` +
        `    <name>${escapeXml(`Start: ${seq.from_name || 'Etappenstart'}`)}</name>\n` +
        `    <sym>Flag, Green</sym>\n` +
        `  </wpt>`
    );
  }
  if (isValidGpxCoord(seq.to_coordinates)) {
    waypoints.push(
      `  <wpt lat="${seq.to_coordinates[1].toFixed(6)}" lon="${seq.to_coordinates[0].toFixed(6)}">\n` +
        `    <name>${escapeXml(`Ziel: ${seq.to_name || 'Etappenziel'}`)}</name>\n` +
        `    <sym>Flag, Red</sym>\n` +
        `  </wpt>`
    );
  }
  if (isValidGpxCoord(seq.location_coordinates)) {
    waypoints.push(
      `  <wpt lat="${seq.location_coordinates[1].toFixed(6)}" lon="${seq.location_coordinates[0].toFixed(6)}">\n` +
        `    <name>${escapeXml(seq.location_name || seq.title)}</name>\n` +
        `    <desc>${escapeXml(`${seq.summary}${seq.notes ? ` | ${seq.notes}` : ''}`)}</desc>\n` +
        `    <sym>Campground</sym>\n` +
        `  </wpt>`
    );
  }

  const trkXml =
    pts.length >= 2
      ? `  <trk>\n` +
        `    <name>${escapeXml(`${tour.title} – Sequenz ${seq.order}: ${seq.title}`)}</name>\n` +
        `    <type>cycling</type>\n` +
        `    <trkseg>\n` +
        pts.map((pt) => `      <trkpt lat="${pt[1].toFixed(6)}" lon="${pt[0].toFixed(6)}"></trkpt>`).join('\n') +
        `\n    </trkseg>\n` +
        `  </trk>\n`
      : '';

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<gpx version="1.1" creator="MODUM" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `  <metadata>\n` +
    `    <name>${escapeXml(`${seq.day_label} · ${seq.title}`)}</name>\n` +
    `    <desc>${escapeXml(`${seq.summary}${seq.bailout_station ? ` | Ausstieg: ${seq.bailout_station}` : ''}`)}</desc>\n` +
    `    <time>${new Date().toISOString()}</time>\n` +
    `  </metadata>\n` +
    `${waypoints.join('\n')}\n` +
    trkXml +
    `</gpx>\n`;

  return shareOrDownloadGpx(
    sanitizeGpxFilename(`modum-${tour.id}-seq-${seq.order}-${seq.day_label}`),
    xml,
    `${seq.day_label} · ${seq.title}`,
    'share'
  );
}

export function downloadWeekendTourJson(tour: import('../types/graph').WeekendTour) {
  const payload = {
    schema_version: '1.3.0',
    exported_at: new Date().toISOString(),
    firestore_collection_hint: 'weekend_tours',
    tour,
  };
  triggerDownload(
    `spurwechsel-tour-${slugify(tour.id)}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8'
  );
}

export function downloadWeekendTourIcs(
  tour: import('../types/graph').WeekendTour,
  startFridayIso: string
) {
  const sequences =
    tour.sequences && tour.sequences.length > 0
      ? [...tour.sequences].sort((a, b) => a.order - b.order)
      : [];

  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const addDays = (iso: string, d: number) => {
    const [y, m, day] = iso.split('-').map(Number);
    if (!y || !m || !day) return iso;
    return new Date(Date.UTC(y, m - 1, day + d)).toISOString().slice(0, 10);
  };

  const events: string[] = [];
  for (const seq of sequences) {
    const dayOffset = seq.day_label === 'Samstag' ? 1 : seq.day_label === 'Sonntag' ? 2 : 0;
    const dateIso = addDays(startFridayIso, dayOffset);
    const startHhmm =
      seq.departure_time ||
      (seq.kind === 'overnight'
        ? '18:30'
        : seq.day_label === 'Freitag' && seq.kind === 'bike_stage'
          ? '16:00'
          : '09:30');
    const durHours =
      seq.kind === 'transit'
        ? seq.train_duration_h || 2.5
        : seq.kind === 'bike_stage'
          ? seq.bike_duration_h || 4
          : 12;
    const [sh, sm] = startHhmm.split(':').map(Number);
    const totalStartMin = (sh || 9) * 60 + (sm || 0);
    const totalEndMin = Math.min(23 * 60 + 45, totalStartMin + Math.round(durHours * 60));
    const endHhmm = `${String(Math.floor(totalEndMin / 60)).padStart(2, '0')}:${String(totalEndMin % 60).padStart(2, '0')}`;

    const descParts = [
      `Tour: ${tour.title}`,
      `Sequenz ${seq.order} (${seq.day_label}) | Status: ${seq.status}`,
      seq.summary,
    ];
    if (seq.distance_km) descParts.push(`Distanz: ${seq.distance_km} km | Höhenmeter: +${seq.elevation_gain_m || 0} hm`);
    if (seq.bike_carriage_note) descParts.push(`Radmitnahme: ${seq.bike_carriage_note}`);
    if (seq.bailout_station) descParts.push(`Schlechtwetter-Ausstieg: ${seq.bailout_station}`);
    if (seq.bike_storage_note) descParts.push(`Radstellplatz: ${seq.bike_storage_note}`);
    if (seq.notes) descParts.push(`Notizen: ${seq.notes}`);

    const location = seq.location_name || seq.from_name || tour.region;
    events.push(
      [
        'BEGIN:VEVENT',
        `UID:${slugify(tour.id)}-${slugify(seq.id)}-${dateIso}@spurwechsel.local`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART:${toIcsTimestamp(dateIso, startHhmm)}`,
        `DTEND:${toIcsTimestamp(dateIso, endHhmm)}`,
        `SUMMARY:${escapeIcsText(`[${seq.order}] ${seq.title}`)}`,
        `LOCATION:${escapeIcsText(location)}`,
        `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
        'END:VEVENT',
      ].join('\r\n')
    );
  }

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MODUM//Weekend Sequence Planner//DE',
    'CALSCALE:GREGORIAN',
    ...events,
    'END:VCALENDAR',
    '',
  ].join('\r\n');

  triggerDownload(
    `spurwechsel-wochenende-${slugify(tour.id)}.ics`,
    ics,
    'text/calendar;charset=utf-8'
  );
}

function toIcsTimestamp(dateIso: string, hhmm: string): string {
  const cleanDate = dateIso.replace(/-/g, '');
  const [h, m] = hhmm.split(':');
  return `${cleanDate}T${String(h || '09').padStart(2, '0')}${String(m || '00').padStart(2, '0')}00`;
}

function escapeIcsText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

export function buildIcsString(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>,
  travelDateIso: string
): string {
  const firstLeg = route.legs[0];
  const lastLeg = route.legs[route.legs.length - 1];
  const startName =
    firstLeg?.fromLabelOverride || nodeMap.get(firstLeg?.fromNodeId || '')?.short_name || 'Start';
  const endName =
    lastLeg?.toLabelOverride || nodeMap.get(lastLeg?.toNodeId || '')?.short_name || 'Ziel';
  const summary = `MODUM: ${startName} → ${endName} (${route.label})`;

  const lines: string[] = [
    `Intermodale Reise (${route.totalDurationMin} Min., ${route.totalDistanceKm} km, ~${route.co2SavedKg} kg CO2 gespart)`,
    '',
  ];

  for (const leg of route.legs) {
    const fromName =
      leg.fromLabelOverride || nodeMap.get(leg.fromNodeId)?.short_name || leg.fromNodeId;
    const toName = leg.toLabelOverride || nodeMap.get(leg.toNodeId)?.short_name || leg.toNodeId;
    if (leg.transferBefore) {
      lines.push(
        `Umstieg ${leg.transferBefore.hubName} (${leg.transferBefore.bufferMin} Min. Puffer): ${leg.transferBefore.elevatorNotes}`
      );
    }
    lines.push(
      `${leg.departTime}–${leg.arriveTime} | ${leg.lineName} (${fromName} → ${toName}, ${leg.distanceKm} km) | Rad: ${leg.bikeCarriage.cost}`
    );
  }

  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const dtStart = toIcsTimestamp(travelDateIso, route.departTime);
  const dtEnd = toIcsTimestamp(travelDateIso, route.arriveTime);
  const uid = `${slugify(route.id)}-${travelDateIso}@spurwechsel.local`;

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MODUM//Intermodal Prototype//DE',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `LOCATION:${escapeIcsText(startName)}`,
    `DESCRIPTION:${escapeIcsText(lines.join('\n'))}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT15M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(`Abfahrt in 15 Min.: ${summary}`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

export function downloadRouteIcs(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>,
  travelDateIso: string
) {
  const firstLeg = route.legs[0];
  const lastLeg = route.legs[route.legs.length - 1];
  const start =
    firstLeg?.fromLabelOverride || nodeMap.get(firstLeg?.fromNodeId || '')?.short_name || 'start';
  const end =
    lastLeg?.toLabelOverride || nodeMap.get(lastLeg?.toNodeId || '')?.short_name || 'ziel';
  const filename = `spurwechsel-${slugify(start)}-${slugify(end)}.ics`;
  triggerDownload(filename, buildIcsString(route, nodeMap, travelDateIso), 'text/calendar;charset=utf-8');
}

export interface BookingLink {
  label: string;
  provider: string;
  url: string;
  scope: string;
  /** True when start, destination, date & time are automatically pre-filled in the target booking app */
  prefilled?: boolean;
}

function isValidHHMM(value?: string): value is string {
  return Boolean(value && /^\d{2}:\d{2}$/.test(value));
}

function buildBahnDeDeepLink(
  fromName: string,
  fromDbId: string,
  toName: string,
  toDbId: string,
  travelDateIso: string,
  departureTime: string,
  includeBike: boolean
): string {
  const soid = `A=1@O=${fromName}@L=${fromDbId}@`;
  const zoid = `A=1@O=${toName}@L=${toDbId}@`;
  const hd = `${travelDateIso}T${departureTime}:00`;

  const params = new URLSearchParams({
    sts: 'true',
    so: fromName,
    zo: toName,
    soid,
    zoid,
    hd,
    hza: 'D',
    ar: 'false',
    s: 'true',
    d: 'false',
    fm: includeBike ? 'true' : 'false',
    bp: 'false',
  });

  return `https://www.bahn.de/buchung/fahrplan/suche#${params.toString().replace(/\+/g, '%20')}`;
}

/**
 * SBB.ch verified 2026 deep-link format:
 * https://www.sbb.ch/de?stops=<FromName>_I<FromId>~<ToName>_I<ToId>&day=YYYY-MM-DD&time=HH_MM&moment=dep
 */
function buildSbbDeepLink(
  fromName: string,
  fromSbbId: string | undefined,
  toName: string,
  toSbbId: string | undefined,
  travelDateIso: string,
  departureTime: string
): string {
  const stopPart = (name: string, id?: string) => (id ? `${name}_I${id}` : name);
  const sbbTime = departureTime.replace(':', '_');
  const params = new URLSearchParams({
    stops: `${stopPart(fromName, fromSbbId)}~${stopPart(toName, toSbbId)}`,
    day: travelDateIso,
    time: sbbTime,
    moment: 'dep',
  });
  return `https://www.sbb.ch/de?${params.toString()}`;
}

function buildSearchChDeepLink(
  fromLabel: string,
  toLabel: string,
  travelDateIso: string,
  departureTime: string
): string {
  const params = new URLSearchParams({
    time: departureTime,
    date: travelDateIso,
  });
  return `https://fahrplan.search.ch/${encodeURIComponent(fromLabel)}/${encodeURIComponent(toLabel)}?${params.toString()}`;
}

export function formatBookingCopyText(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>,
  travelDateIso: string,
  departureTime: string,
  includeBike: boolean,
  resolvedStations?: ResolvedRouteBookingStations | null
): string {
  const railOrBusLegs = route.legs.filter((l) => l.bookingProvider !== 'none');
  const railLegs = railOrBusLegs.filter((l) => l.bookingProvider !== 'flix');
  const activeSpan = railLegs.length > 0 ? railLegs : railOrBusLegs;
  const firstLeg = activeSpan[0] || route.legs[0];
  const lastLeg = activeSpan[activeSpan.length - 1] || route.legs[route.legs.length - 1];

  const fromName =
    resolvedStations?.from.name ||
    nodeMap.get(firstLeg?.fromNodeId || '')?.db_name ||
    nodeMap.get(firstLeg?.fromNodeId || '')?.name ||
    firstLeg?.fromLabelOverride ||
    'Start';
  const toName =
    resolvedStations?.to.name ||
    nodeMap.get(lastLeg?.toNodeId || '')?.db_name ||
    nodeMap.get(lastLeg?.toNodeId || '')?.name ||
    lastLeg?.toLabelOverride ||
    'Ziel';

  const effectiveTime = isValidHHMM(resolvedStations?.transitDepartTime)
    ? resolvedStations!.transitDepartTime!
    : isValidHHMM(firstLeg?.departTime)
      ? firstLeg!.departTime
      : departureTime;

  const [y, m, d] = travelDateIso.split('-');
  const dateDe = d && m && y ? `${d}.${m}.${y}` : travelDateIso;
  const bikeNote = includeBike ? ' · mit Fahrrad' : '';
  return `${fromName} → ${toName} · ${dateDe}, ${effectiveTime} Uhr${bikeNote}`;
}

export function getBookingLinks(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>,
  travelDateIso: string,
  departureTime: string,
  includeBike: boolean,
  resolvedStations?: ResolvedRouteBookingStations | null
): BookingLink[] {
  const links: BookingLink[] = [];
  const railOrBusLegs = route.legs.filter((l) => l.bookingProvider !== 'none');
  if (railOrBusLegs.length === 0) return links;

  const railLegs = railOrBusLegs.filter((l) => l.bookingProvider !== 'flix');
  const activeSpan = railLegs.length > 0 ? railLegs : railOrBusLegs;

  const firstLeg = activeSpan[0];
  const lastLeg = activeSpan[activeSpan.length - 1];
  const firstTransitFrom = nodeMap.get(firstLeg.fromNodeId);
  const lastTransitTo = nodeMap.get(lastLeg.toNodeId);

  const effectiveTime = isValidHHMM(resolvedStations?.transitDepartTime)
    ? resolvedStations!.transitDepartTime!
    : isValidHHMM(firstLeg.departTime)
      ? firstLeg.departTime
      : departureTime;

  const firstFromLabel =
    resolvedStations?.from.name ||
    firstTransitFrom?.db_name ||
    firstTransitFrom?.name ||
    firstLeg.fromLabelOverride ||
    '';
  const lastToLabel =
    resolvedStations?.to.name ||
    lastTransitTo?.db_name ||
    lastTransitTo?.name ||
    lastLeg.toLabelOverride ||
    '';
  const firstShort =
    firstTransitFrom?.short_name ||
    resolvedStations?.from.name ||
    firstLeg.fromLabelOverride ||
    firstFromLabel;
  const lastShort =
    lastTransitTo?.short_name ||
    resolvedStations?.to.name ||
    lastLeg.toLabelOverride ||
    lastToLabel;
  const scopeLabel =
    firstShort && lastShort ? `${firstShort} → ${lastShort}` : 'Verbindung prüfen';

  const dbFromId = resolvedStations?.from.dbId || firstTransitFrom?.db_ibnr;
  const dbToId = resolvedStations?.to.dbId || lastTransitTo?.db_ibnr;
  const sbbFromId =
    resolvedStations?.from.sbbId ||
    firstTransitFrom?.sbb_id ||
    resolvedStations?.from.dbId ||
    firstTransitFrom?.db_ibnr;
  const sbbToId =
    resolvedStations?.to.sbbId ||
    lastTransitTo?.sbb_id ||
    resolvedStations?.to.dbId ||
    lastTransitTo?.db_ibnr;

  const firstCoord =
    firstTransitFrom?.coordinates || firstLeg.geometry[0] || undefined;
  const lastCoord =
    lastTransitTo?.coordinates ||
    lastLeg.geometry[lastLeg.geometry.length - 1] ||
    undefined;

  const hasSbb =
    railOrBusLegs.some((l) => l.bookingProvider === 'sbb') ||
    route.countries.includes('CH');
  const hasDb =
    railOrBusLegs.some((l) => l.bookingProvider === 'db') ||
    route.countries.includes('DE');
  const hasSncf =
    railOrBusLegs.some((l) => l.bookingProvider === 'sncf') ||
    route.countries.includes('FR');
  const hasOebb =
    railOrBusLegs.some((l) => l.bookingProvider === 'oebb') ||
    route.countries.includes('AT');
  const hasIt =
    railOrBusLegs.some((l) => l.bookingProvider === 'trenitalia') ||
    route.countries.includes('IT');
  const hasFlix = railOrBusLegs.some((l) => l.bookingProvider === 'flix');

  const isInBadenWuerttemberg = [firstCoord, lastCoord].some(
    (c) => c && c[1] >= 47.5 && c[1] <= 49.8 && c[0] >= 7.5 && c[0] <= 10.5
  );

  if (hasDb) {
    if (firstFromLabel && lastToLabel && dbFromId && dbToId) {
      links.push({
        label: includeBike ? 'DB / bahn.de (mit Fahrrad)' : 'DB / bahn.de Fahrplan',
        provider: 'Deutsche Bahn',
        url: buildBahnDeDeepLink(
          firstFromLabel,
          dbFromId,
          lastToLabel,
          dbToId,
          travelDateIso,
          effectiveTime,
          includeBike
        ),
        scope: `${scopeLabel} · ${effectiveTime} Uhr${includeBike ? ' · inkl. Fahrrad-Haken' : ''}`,
        prefilled: true,
      });
    } else {
      links.push({
        label: includeBike ? 'DB / bahn.de (mit Fahrrad prüfen)' : 'DB / bahn.de Fahrplan',
        provider: 'Deutsche Bahn',
        url: 'https://www.bahn.de/',
        scope: `${scopeLabel} · Start/Ziel kopieren & auf bahn.de einfügen`,
        prefilled: false,
      });
    }
    if (isInBadenWuerttemberg) {
      links.push({
        label: 'bwegt Fahrplanauskunft',
        provider: 'bwegt BW',
        url: 'https://www.bwegt.de/fahrplanauskunft',
        scope: 'Radmitnahme & Landestarif Baden-Württemberg',
        prefilled: false,
      });
    }
  }

  if (hasSbb && firstFromLabel && lastToLabel) {
    const sbbPrefilled = Boolean(sbbFromId && sbbToId);
    links.push({
      label: 'SBB.ch (Bahn Schweiz)',
      provider: 'SBB CFF FFS',
      url: buildSbbDeepLink(
        firstFromLabel,
        sbbFromId,
        lastToLabel,
        sbbToId,
        travelDateIso,
        effectiveTime
      ),
      scope: sbbPrefilled
        ? `${scopeLabel} · ${effectiveTime} Uhr · SBB Billette & Velo`
        : `${scopeLabel} · SBB Billette & Velo`,
      prefilled: sbbPrefilled,
    });
    links.push({
      label: 'Schweizer Fahrplan (search.ch)',
      provider: 'ÖV Schweiz',
      url: buildSearchChDeepLink(firstFromLabel, lastToLabel, travelDateIso, effectiveTime),
      scope: `${scopeLabel} · ${effectiveTime} Uhr · SBB & Grenzverkehr`,
      prefilled: true,
    });
  }

  if (hasSncf) {
    links.push({
      label: 'SNCF Connect (TER / TGV / Intercités)',
      provider: 'SNCF Voyageurs (FR)',
      url: 'https://www.sncf-connect.com/',
      scope: `${scopeLabel} · TGV/Intercités: Vélo-Platz reservieren (meist 10 €), TER meist frei`,
      prefilled: false,
    });
    const touchesAlsace = [firstCoord, lastCoord].some(
      (c) => c && c[1] > 47.3 && c[0] > 6.8 && c[0] < 8.1
    );
    if (touchesAlsace) {
      links.push({
        label: 'Fluo Grand Est (TER Elsass)',
        provider: 'Région Grand Est',
        url: 'https://www.fluo.grandest.fr/',
        scope: 'TER Elsass & Grenzlinie Breisach–Colmar · Velo kostenlos',
        prefilled: false,
      });
    }
  }

  if (hasOebb) {
    links.push({
      label: 'ÖBB Scotty WebApp',
      provider: 'ÖBB (AT)',
      url: buildOebbScottyDeepLink(),
      scope: `${scopeLabel} · Moderne SCOTTY-App · Verbindung oben kopieren & einfügen (Radplatz reservierungspflichtig)`,
      prefilled: false,
    });
  }

  if (hasIt) {
    links.push({
      label: 'Trenitalia (Regionale / Frecce)',
      provider: 'Trenitalia (IT)',
      url: 'https://www.trenitalia.com/',
      scope: `${scopeLabel} · Regionale: Bici-Supplemento; Frecciarossa nur in Fahrradtasche / ausgewählte Züge`,
      prefilled: false,
    });
    links.push({
      label: 'Trenord (Lombardei)',
      provider: 'Regionalverkehr IT',
      url: 'https://www.trenord.it/',
      scope: 'Mailand · Como · Varese · Lugano-Korridor (TILO)',
      prefilled: false,
    });
    const touchesSouthTyrol = [firstCoord, lastCoord].some(
      (c) => c && c[1] > 46.15 && c[0] > 10.4
    );
    if (touchesSouthTyrol) {
      links.push({
        label: 'Südtirol-Mobil',
        provider: 'südtirolmobil (IT)',
        url: 'https://www.suedtirolmobil.info/',
        scope: 'Bozen · Meran · Brenner · Vinschgau · Radtageskarte prüfen',
        prefilled: false,
      });
    }
  }

  if (hasFlix || route.countries.length > 1 || route.totalDistanceKm > 35) {
    links.push({
      label: 'FlixBus / FlixTrain (Fernbus)',
      provider: 'Flix (kein öffentliches Buchungs-API)',
      url: 'https://www.flixbus.de/',
      scope:
        'Kein kostenfreies öffentliches FlixBus-Buchungs-API – Verbindungen ggf. via Transitous-GTFS sichtbar; Radplatz-Verfügbarkeit am Heckträger direkt prüfen (keine E-Cargo-Räder).',
      prefilled: false,
    });
  }

  return links;
}

/**
 * Modern ÖBB SCOTTY WebApp entry URL.
 * Note: The old `/bin/query.exe/dn` interface is legacy desktop HTML, while the modern
 * `/webapp/?language=de_DE#!P|TP!H|<id>` URL uses server-generated shortlink handles (`H|...`)
 * that cannot be synthesized client-side.
 */
function buildOebbScottyDeepLink(): string {
  return 'https://fahrplan.oebb.at/webapp/?language=de_DE#!P|TP!';
}

// ---------------------------------------------------------------------------
// Stage-aware GPX filtering, OsmAnd leg links & per-leg rail handoffs
// ---------------------------------------------------------------------------

export type GpxExportScope = 'all' | 'bike_only' | { legIndex: number };

function buildSingleLegGpxString(
  leg: RouteLeg,
  nodeMap: Map<string, KnowledgeNode>,
  title: string
): string {
  if (leg.mode === 'bike') {
    return buildBikeLegsGpxString([leg], nodeMap, title);
  }
  const validPts = (leg.geometry || []).filter(isValidGpxCoord);
  if (validPts.length < 2) {
    return '';
  }
  const fromName = leg.fromLabelOverride || nodeMap.get(leg.fromNodeId)?.name || leg.fromNodeId;
  const toName = leg.toLabelOverride || nodeMap.get(leg.toNodeId)?.name || leg.toNodeId;
  const firstPt = validPts[0];
  const lastPt = validPts[validPts.length - 1];
  const waypoints: string[] = [
    `  <wpt lat="${firstPt[1].toFixed(6)}" lon="${firstPt[0].toFixed(6)}">\n` +
      `    <name>${escapeXml(`Start: ${fromName}`)}</name>\n` +
      `  </wpt>`,
    `  <wpt lat="${lastPt[1].toFixed(6)}" lon="${lastPt[0].toFixed(6)}">\n` +
      `    <name>${escapeXml(`Ziel: ${toName}`)}</name>\n` +
      `  </wpt>`,
  ];
  const points = validPts
    .map((pt) => `      <trkpt lat="${pt[1].toFixed(6)}" lon="${pt[0].toFixed(6)}"></trkpt>`)
    .join('\n');

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<gpx version="1.1" creator="MODUM" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `  <metadata>\n` +
    `    <name>${escapeXml(title)}</name>\n` +
    `    <desc>${escapeXml(`${leg.lineName} · ${leg.departTime}–${leg.arriveTime} | ${leg.distanceKm} km`)}</desc>\n` +
    `    <time>${new Date().toISOString()}</time>\n` +
    `  </metadata>\n` +
    `${waypoints.join('\n')}\n` +
    `  <trk>\n` +
    `    <name>${escapeXml(`${leg.lineName}: ${fromName} → ${toName}`)}</name>\n` +
    `    <type>${escapeXml(leg.mode)}</type>\n` +
    `    <trkseg>\n${points}\n    </trkseg>\n` +
    `  </trk>\n` +
    `</gpx>\n`
  );
}

/**
 * Builds a GPX XML string filtered by scope: full route, bike-only legs, or a single leg index.
 * Returns null if the requested scope contains no valid track geometry (>= 2 valid points).
 */
export function buildFilteredGpxString(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>,
  scope: GpxExportScope
): string | null {
  if (scope === 'all') {
    if (!route.legs.some((l) => (l.geometry || []).filter(isValidGpxCoord).length >= 2)) return null;
    return buildGpxString(route, nodeMap);
  }

  if (scope === 'bike_only') {
    const bikeLegs = route.legs.filter(
      (l) => l.mode === 'bike' && (l.geometry || []).filter(isValidGpxCoord).length >= 2
    );
    if (bikeLegs.length === 0) return null;
    const first = bikeLegs[0];
    const last = bikeLegs[bikeLegs.length - 1];
    const start = first.fromLabelOverride || nodeMap.get(first.fromNodeId)?.short_name || 'Start';
    const end = last.toLabelOverride || nodeMap.get(last.toNodeId)?.short_name || 'Ziel';
    return buildBikeLegsGpxString(bikeLegs, nodeMap, `Radroute ${start} → ${end}`);
  }

  const leg = route.legs[scope.legIndex];
  if (!leg || (leg.geometry || []).filter(isValidGpxCoord).length < 2) return null;
  const start = leg.fromLabelOverride || nodeMap.get(leg.fromNodeId)?.short_name || 'Start';
  const end = leg.toLabelOverride || nodeMap.get(leg.toNodeId)?.short_name || 'Ziel';
  const title =
    leg.mode === 'bike'
      ? `Rad-Etappe ${scope.legIndex + 1}: ${start} → ${end}`
      : `Etappe ${scope.legIndex + 1}: ${leg.lineName} (${start} → ${end})`;
  const xml = buildSingleLegGpxString(leg, nodeMap, title);
  return xml || null;
}

export async function exportRouteGpx(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>,
  scope: GpxExportScope = 'all',
  mode: 'share' | 'download' = 'share'
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const xml = buildFilteredGpxString(route, nodeMap, scope);
  if (!xml) return 'cancelled';

  const firstLeg = route.legs[0];
  const lastLeg = route.legs[route.legs.length - 1];
  const start = firstLeg?.fromLabelOverride || nodeMap.get(firstLeg?.fromNodeId || '')?.short_name || 'start';
  const end = lastLeg?.toLabelOverride || nodeMap.get(lastLeg?.toNodeId || '')?.short_name || 'ziel';

  let filename = sanitizeGpxFilename(`modum-${start}-${end}`);
  let title = `${start} → ${end}`;
  if (scope === 'bike_only') {
    filename = sanitizeGpxFilename(`modum-rad-${start}-${end}`);
    title = `Radroute ${start} → ${end}`;
  } else if (typeof scope === 'object') {
    const leg = route.legs[scope.legIndex];
    const ls = leg?.fromLabelOverride || nodeMap.get(leg?.fromNodeId || '')?.short_name || 'start';
    const le = leg?.toLabelOverride || nodeMap.get(leg?.toNodeId || '')?.short_name || 'ziel';
    filename = sanitizeGpxFilename(`modum-etappe-${scope.legIndex + 1}-${ls}-${le}`);
    title = `Etappe ${scope.legIndex + 1}: ${ls} → ${le}`;
  }

  return shareOrDownloadGpx(filename, xml, title, mode);
}

export function getOsmAndLegDirectUrl(
  leg: RouteLeg,
  nodeMap: Map<string, KnowledgeNode>,
  target: 'start' | 'end' = 'end',
  mode: 'navigate' | 'show' = 'navigate'
): string | null {
  const validPts = (leg.geometry || []).filter(isValidGpxCoord);
  if (validPts.length === 0) return null;
  const pt = target === 'start' ? validPts[0] : validPts[validPts.length - 1];
  const label =
    target === 'start'
      ? leg.fromLabelOverride || nodeMap.get(leg.fromNodeId)?.name || 'Etappenstart'
      : leg.toLabelOverride || nodeMap.get(leg.toNodeId)?.name || 'Etappenziel';
  return getOsmAndDirectUrl(pt[1], pt[0], label, mode);
}

export interface LegBookingHandoff {
  legIndex: number;
  fromLabel: string;
  toLabel: string;
  departTime: string;
  arriveTime: string;
  lineName: string;
  provider: RouteLeg['bookingProvider'];
  links: BookingLink[];
  copyText: string;
  copyTargetLabel: string;
  preferCopyOverDeepLink: boolean;
}

export function formatLegCopyText(
  leg: RouteLeg,
  nodeMap: Map<string, KnowledgeNode>,
  travelDateIso: string,
  includeBike: boolean,
  operatorHint?: string
): string {
  const fromNode = nodeMap.get(leg.fromNodeId);
  const toNode = nodeMap.get(leg.toNodeId);
  const fromName = fromNode?.db_name || fromNode?.name || leg.fromLabelOverride || leg.fromNodeId;
  const toName = toNode?.db_name || toNode?.name || leg.toLabelOverride || leg.toNodeId;
  const [y, m, d] = travelDateIso.split('-');
  const dateDe = d && m && y ? `${d}.${m}.${y}` : travelDateIso;
  const dep = isValidHHMM(leg.departTime) ? `${leg.departTime} Uhr` : '';
  const op = (operatorHint || leg.bookingProvider || '').toLowerCase();
  const bikeNote = includeBike
    ? op.includes('sncf') || leg.bookingProvider === 'sncf'
      ? ' · Vélo'
      : op.includes('trenitalia') || leg.bookingProvider === 'trenitalia'
        ? ' · Bici'
        : ' · mit Fahrrad'
    : '';
  const tag = leg.lineName ? ` (${leg.lineName})` : '';
  return `${fromName} → ${toName}${tag} · ${dateDe}${dep ? `, ${dep}` : ''}${bikeNote}`;
}

export function getLegBookingLinks(
  leg: RouteLeg,
  nodeMap: Map<string, KnowledgeNode>,
  travelDateIso: string,
  includeBike: boolean,
  legStations?: {
    fromName?: string;
    fromDbId?: string;
    fromSbbId?: string;
    toName?: string;
    toDbId?: string;
    toSbbId?: string;
  }
): BookingLink[] {
  const links: BookingLink[] = [];
  if (leg.bookingProvider === 'none') return links;

  const fromNode = nodeMap.get(leg.fromNodeId);
  const toNode = nodeMap.get(leg.toNodeId);
  const fromName =
    legStations?.fromName || fromNode?.db_name || fromNode?.name || leg.fromLabelOverride || '';
  const toName =
    legStations?.toName || toNode?.db_name || toNode?.name || leg.toLabelOverride || '';
  const dep = isValidHHMM(leg.departTime) ? leg.departTime : '09:00';
  const dbFromId = legStations?.fromDbId || fromNode?.db_ibnr;
  const dbToId = legStations?.toDbId || toNode?.db_ibnr;
  const sbbFromId = legStations?.fromSbbId || fromNode?.sbb_id || dbFromId;
  const sbbToId = legStations?.toSbbId || toNode?.sbb_id || dbToId;
  const scope = `${fromNode?.short_name || fromName} → ${toNode?.short_name || toName}`;

  const touchesDe =
    leg.bookingProvider === 'db' || fromNode?.country === 'DE' || toNode?.country === 'DE';
  const touchesCh =
    leg.bookingProvider === 'sbb' || fromNode?.country === 'CH' || toNode?.country === 'CH';
  const touchesAt =
    leg.bookingProvider === 'oebb' || fromNode?.country === 'AT' || toNode?.country === 'AT';

  if (touchesDe && fromName && toName) {
    if (dbFromId && dbToId) {
      links.push({
        label: 'bahn.de',
        provider: 'Deutsche Bahn',
        url: buildBahnDeDeepLink(fromName, dbFromId, toName, dbToId, travelDateIso, dep, includeBike),
        scope: `${scope} · ${dep} Uhr`,
        prefilled: true,
      });
    } else {
      links.push({
        label: 'bahn.de',
        provider: 'Deutsche Bahn',
        url: 'https://www.bahn.de/',
        scope: `${scope} · Daten kopieren & einfügen`,
        prefilled: false,
      });
    }
  }

  if (touchesCh && fromName && toName) {
    const sbbPrefilled = Boolean(sbbFromId && sbbToId);
    links.push({
      label: 'sbb.ch',
      provider: 'SBB CFF FFS',
      url: buildSbbDeepLink(fromName, sbbFromId, toName, sbbToId, travelDateIso, dep),
      scope: `${scope} · ${dep} Uhr`,
      prefilled: sbbPrefilled,
    });
    links.push({
      label: 'search.ch',
      provider: 'ÖV Schweiz',
      url: buildSearchChDeepLink(fromName, toName, travelDateIso, dep),
      scope: `${scope} · ${dep} Uhr`,
      prefilled: true,
    });
  }

  if (touchesAt) {
    links.push({
      label: 'ÖBB',
      provider: 'ÖBB (AT)',
      url: buildOebbScottyDeepLink(),
      scope: `${scope} · SCOTTY`,
      prefilled: false,
    });
  }

  return links;
}

export function getPerLegBookingHandoffs(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>,
  travelDateIso: string,
  includeBike: boolean,
  resolvedStations?: ResolvedRouteBookingStations | null
): LegBookingHandoff[] {
  const transitIndices = route.legs
    .map((leg, idx) => ({ leg, idx }))
    .filter(({ leg }) => leg.bookingProvider !== 'none');
  if (transitIndices.length === 0) return [];

  const firstIdx = transitIndices[0].idx;
  const lastIdx = transitIndices[transitIndices.length - 1].idx;

  return transitIndices.map(({ leg, idx }) => {
    const fromNode = nodeMap.get(leg.fromNodeId);
    const toNode = nodeMap.get(leg.toNodeId);
    const fromLabel = leg.fromLabelOverride || fromNode?.short_name || leg.fromNodeId;
    const toLabel = leg.toLabelOverride || toNode?.short_name || leg.toNodeId;

    const legStations = {
      fromName: idx === firstIdx ? resolvedStations?.from.name : undefined,
      fromDbId: idx === firstIdx ? resolvedStations?.from.dbId : undefined,
      fromSbbId: idx === firstIdx ? resolvedStations?.from.sbbId : undefined,
      toName: idx === lastIdx ? resolvedStations?.to.name : undefined,
      toDbId: idx === lastIdx ? resolvedStations?.to.dbId : undefined,
      toSbbId: idx === lastIdx ? resolvedStations?.to.sbbId : undefined,
    };

    const links = getLegBookingLinks(leg, nodeMap, travelDateIso, includeBike, legStations);
    const opLower = `${leg.operator} ${leg.lineName}`.toLowerCase();
    const isBwegt =
      opLower.includes('bwegt') ||
      opLower.includes('sweg') ||
      opLower.includes('arverio') ||
      (leg.bookingProvider === 'db' &&
        (fromNode?.coordinates?.[1] ?? 0) >= 47.5 &&
        (fromNode?.coordinates?.[1] ?? 0) <= 49.8 &&
        (fromNode?.coordinates?.[0] ?? 0) >= 7.5 &&
        (fromNode?.coordinates?.[0] ?? 0) <= 10.5);

    let copyTargetLabel = 'Etappe kopieren';
    let preferCopyOverDeepLink = false;
    if (leg.bookingProvider === 'sncf') {
      copyTargetLabel = 'SNCF kopieren';
      preferCopyOverDeepLink = true;
    } else if (leg.bookingProvider === 'trenitalia') {
      copyTargetLabel = 'Trenitalia kopieren';
      preferCopyOverDeepLink = true;
    } else if (leg.bookingProvider === 'oebb') {
      copyTargetLabel = 'ÖBB kopieren';
      preferCopyOverDeepLink = true;
    } else if (leg.bookingProvider === 'flix') {
      copyTargetLabel = 'Flix kopieren';
      preferCopyOverDeepLink = true;
    } else if (isBwegt) {
      copyTargetLabel = 'bwegt kopieren';
      preferCopyOverDeepLink = !links.some((l) => l.prefilled);
    }

    return {
      legIndex: idx,
      fromLabel,
      toLabel,
      departTime: leg.departTime,
      arriveTime: leg.arriveTime,
      lineName: leg.lineName,
      provider: leg.bookingProvider,
      links,
      copyText: formatLegCopyText(
        leg,
        nodeMap,
        travelDateIso,
        includeBike,
        isBwegt ? 'bwegt' : leg.bookingProvider
      ),
      copyTargetLabel,
      preferCopyOverDeepLink,
    };
  });
}

// ---------------------------------------------------------------------------
// Compact exchange format: modum-trip.json + shareable group hash link
// ---------------------------------------------------------------------------

export const MODUM_TRIP_HASH_PREFIX = '#modum-trip=v1.';

export interface ModumTripLegJson {
  edgeId: string;
  fromNodeId: string;
  toNodeId: string;
  fromLabel?: string;
  toLabel?: string;
  mode: RouteLeg['mode'];
  lineName: string;
  operator: string;
  durationMin: number;
  distanceKm: number;
  elevationGainM: number;
  departTime: string;
  arriveTime: string;
  bikeCarriage: RouteLeg['bikeCarriage'];
  accessibility: string;
  bookingProvider: RouteLeg['bookingProvider'];
  geometry: [number, number][];
  osmEnriched?: boolean;
  transferBefore?: RouteLeg['transferBefore'];
}

export interface ModumTripJson {
  schemaVersion: 1;
  format: 'modum-trip';
  exportedAt: string;
  id: string;
  label: string;
  travelDate: string;
  departTime: string;
  arriveTime: string;
  countries: ComputedRoute['countries'];
  bikePolicy: {
    vehicleType?: import('../types/graph').VehicleType;
    score: ComputedRoute['bikeFriendlyScore'];
    summary: string;
  };
  bufferMin: number;
  gpxRef: {
    filename: string;
    scope: 'all' | 'bike_only';
    trackCount: number;
    pointCount: number;
  };
  legs: ModumTripLegJson[];
  warnings?: string[];
}

function downsampleTripGeom(
  coords: [number, number][],
  maxPoints: number,
  decimals: number
): [number, number][] {
  if (coords.length === 0) return [];
  const roundPt = (p: [number, number]): [number, number] => [
    Number(p[0].toFixed(decimals)),
    Number(p[1].toFixed(decimals)),
  ];
  if (coords.length <= maxPoints) return coords.map(roundPt);
  const out: [number, number][] = [roundPt(coords[0])];
  const step = (coords.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i += 1) {
    out.push(roundPt(coords[Math.round(i * step)]));
  }
  out.push(roundPt(coords[coords.length - 1]));
  return out;
}

export function buildModumTripJson(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>,
  travelDateIso: string,
  personalProfile?: import('../types/graph').PersonalProfile
): ModumTripJson {
  const firstLeg = route.legs[0];
  const lastLeg = route.legs[route.legs.length - 1];
  const start = firstLeg?.fromLabelOverride || nodeMap.get(firstLeg?.fromNodeId || '')?.short_name || 'start';
  const end = lastLeg?.toLabelOverride || nodeMap.get(lastLeg?.toNodeId || '')?.short_name || 'ziel';

  const bikeLegCount = route.legs.filter((l) => l.mode === 'bike').length;
  const pointCount = route.legs.reduce((sum, l) => sum + l.geometry.length, 0);
  const minTransferBuffer = route.legs.reduce<number>(
    (min, l) =>
      l.transferBefore ? Math.min(min, l.transferBefore.bufferMin) : min,
    Infinity
  );

  const legs: ModumTripLegJson[] = route.legs.map((leg) => ({
    edgeId: leg.edgeId,
    fromNodeId: leg.fromNodeId,
    toNodeId: leg.toNodeId,
    fromLabel: leg.fromLabelOverride || nodeMap.get(leg.fromNodeId)?.name,
    toLabel: leg.toLabelOverride || nodeMap.get(leg.toNodeId)?.name,
    mode: leg.mode,
    lineName: leg.lineName,
    operator: leg.operator,
    durationMin: leg.durationMin,
    distanceKm: leg.distanceKm,
    elevationGainM: leg.elevationGainM,
    departTime: leg.departTime,
    arriveTime: leg.arriveTime,
    bikeCarriage: leg.bikeCarriage,
    accessibility: leg.accessibility,
    bookingProvider: leg.bookingProvider,
    geometry: downsampleTripGeom(leg.geometry, 80, 5),
    osmEnriched: leg.osmEnriched,
    transferBefore: leg.transferBefore,
  }));

  const bikeSummary = route.legs.some((l) => l.bookingProvider !== 'none' && !l.bikeCarriage.allowed)
    ? 'Radmitnahme auf mindestens einer Etappe eingeschränkt – vor Abfahrt prüfen.'
    : bikeLegCount > 0
      ? `Intermodal mit ${bikeLegCount} Rad-Etappe(n) (${route.bikeDistanceKm} km).`
      : 'Reine ÖV-/Fuß-Verbindung.';

  return {
    schemaVersion: 1,
    format: 'modum-trip',
    exportedAt: new Date().toISOString(),
    id: route.id,
    label: route.label,
    travelDate: travelDateIso,
    departTime: route.departTime,
    arriveTime: route.arriveTime,
    countries: [...route.countries],
    bikePolicy: {
      vehicleType: personalProfile?.vehicleType,
      score: route.bikeFriendlyScore,
      summary: bikeSummary,
    },
    bufferMin: Number.isFinite(minTransferBuffer) ? minTransferBuffer : 0,
    gpxRef: {
      filename: bikeLegCount > 0
        ? `modum-rad-${slugify(start)}-${slugify(end)}.gpx`
        : `modum-${slugify(start)}-${slugify(end)}.gpx`,
      scope: bikeLegCount > 0 ? 'bike_only' : 'all',
      trackCount: bikeLegCount > 0 ? bikeLegCount : route.legs.length,
      pointCount,
    },
    legs,
    warnings: route.warnings.length > 0 ? [...route.warnings] : undefined,
  };
}

export function modumTripToComputedRoute(trip: ModumTripJson): ComputedRoute {
  const legs: RouteLeg[] = trip.legs.map((l) => ({
    edgeId: l.edgeId,
    fromNodeId: l.fromNodeId,
    toNodeId: l.toNodeId,
    fromLabelOverride: l.fromLabel,
    toLabelOverride: l.toLabel,
    mode: l.mode,
    lineName: l.lineName,
    operator: l.operator,
    durationMin: l.durationMin,
    distanceKm: l.distanceKm,
    elevationGainM: l.elevationGainM,
    departTime: l.departTime,
    arriveTime: l.arriveTime,
    bikeCarriage: l.bikeCarriage,
    accessibility: l.accessibility,
    bookingProvider: l.bookingProvider,
    geometry: l.geometry,
    osmEnriched: l.osmEnriched,
    transferBefore: l.transferBefore,
  }));

  const bikeDistanceKm = Number(
    legs.filter((l) => l.mode === 'bike').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
  );
  const railDistanceKm = Number(
    legs
      .filter((l) => l.mode === 'rail' || l.mode === 'sbahn')
      .reduce((s, l) => s + l.distanceKm, 0)
      .toFixed(1)
  );
  const busDistanceKm = Number(
    legs.filter((l) => l.mode === 'bus').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
  );
  const walkDistanceKm = Number(
    legs.filter((l) => l.mode === 'walk').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
  );
  const totalDistanceKm = Number(
    (bikeDistanceKm + railDistanceKm + busDistanceKm + walkDistanceKm).toFixed(1)
  );
  const totalElevationGainM = legs.reduce((s, l) => s + (l.elevationGainM || 0), 0);
  const transferCount = legs.filter((l) => Boolean(l.transferBefore)).length;
  const totalDurationMin = legs.reduce(
    (s, l) => s + l.durationMin + (l.transferBefore?.bufferMin || 0),
    0
  );
  const co2CarKg = Number(((totalDistanceKm * 165) / 1000).toFixed(2));
  const co2TripKg = Number((((railDistanceKm * 32 + busDistanceKm * 70) / 1000)).toFixed(2));
  const co2SavedKg = Number(Math.max(0, co2CarKg - co2TripKg).toFixed(2));

  return {
    id: trip.id,
    label: trip.label,
    subtitle: `${totalDistanceKm} km · ${transferCount} Umst. · aus modum-trip.json`,
    legs,
    totalDurationMin,
    totalDistanceKm,
    totalElevationGainM,
    transferCount,
    bikeDistanceKm,
    railDistanceKm,
    busDistanceKm,
    walkDistanceKm,
    departTime: trip.departTime,
    arriveTime: trip.arriveTime,
    co2TripKg,
    co2CarKg,
    co2SavedKg,
    crossBorder: trip.countries.length > 1,
    countries: trip.countries,
    bikeFriendlyScore: trip.bikePolicy.score,
    warnings: trip.warnings || [],
  };
}

const VALID_MODES = new Set<RouteLeg['mode']>(['rail', 'sbahn', 'bus', 'bike', 'walk']);
const VALID_PROVIDERS = new Set<RouteLeg['bookingProvider']>([
  'db',
  'sbb',
  'sncf',
  'oebb',
  'trenitalia',
  'flix',
  'none',
]);
const VALID_COUNTRIES = new Set<ComputedRoute['countries'][number]>(['DE', 'FR', 'CH', 'AT', 'IT']);

export function parseModumTripJson(
  rawText: string
):
  | { ok: true; trip: ModumTripJson; route: ComputedRoute; travelDate: string }
  | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Ungültiges JSON in modum-trip.json.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'modum-trip.json muss ein JSON-Objekt sein.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== 1 || obj.format !== 'modum-trip') {
    return {
      ok: false,
      error: 'Nicht unterstütztes Trip-Format (erwartet schemaVersion: 1, format: "modum-trip").',
    };
  }
  if (!Array.isArray(obj.legs) || obj.legs.length === 0) {
    return { ok: false, error: 'modum-trip.json enthält keine Etappen (legs[] leer).' };
  }

  const legs: ModumTripLegJson[] = [];
  for (const rawLeg of obj.legs) {
    if (!rawLeg || typeof rawLeg !== 'object') {
      return { ok: false, error: 'Ungültiger Etappen-Eintrag in legs[].' };
    }
    const l = rawLeg as Record<string, unknown>;
    const mode = typeof l.mode === 'string' && VALID_MODES.has(l.mode as RouteLeg['mode'])
      ? (l.mode as RouteLeg['mode'])
      : null;
    if (!mode || typeof l.fromNodeId !== 'string' || typeof l.toNodeId !== 'string') {
      return { ok: false, error: 'Etappe fehlt Pflichtfeld (mode, fromNodeId, toNodeId).' };
    }
    const geomRaw = Array.isArray(l.geometry) ? l.geometry : [];
    const geometry = geomRaw
      .filter(
        (p): p is [number, number] =>
          Array.isArray(p) &&
          p.length === 2 &&
          typeof p[0] === 'number' &&
          typeof p[1] === 'number' &&
          Number.isFinite(p[0]) &&
          Number.isFinite(p[1])
      )
      .map((p) => [p[0], p[1]] as [number, number]);

    const bcRaw = (l.bikeCarriage && typeof l.bikeCarriage === 'object'
      ? l.bikeCarriage
      : {}) as Record<string, unknown>;
    const ratingVal = bcRaw.rating;
    const bikeRating: RouteLeg['bikeCarriage']['rating'] =
      ratingVal === 'excellent' || ratingVal === 'good' || ratingVal === 'caution' || ratingVal === 'restricted'
        ? ratingVal
        : 'good';

    legs.push({
      edgeId: typeof l.edgeId === 'string' ? l.edgeId : `imported-${legs.length}`,
      fromNodeId: l.fromNodeId,
      toNodeId: l.toNodeId,
      fromLabel: typeof l.fromLabel === 'string' ? l.fromLabel : undefined,
      toLabel: typeof l.toLabel === 'string' ? l.toLabel : undefined,
      mode,
      lineName: typeof l.lineName === 'string' ? l.lineName : mode,
      operator: typeof l.operator === 'string' ? l.operator : 'MODUM Import',
      durationMin: typeof l.durationMin === 'number' && Number.isFinite(l.durationMin) ? l.durationMin : 15,
      distanceKm: typeof l.distanceKm === 'number' && Number.isFinite(l.distanceKm) ? l.distanceKm : 0,
      elevationGainM:
        typeof l.elevationGainM === 'number' && Number.isFinite(l.elevationGainM) ? l.elevationGainM : 0,
      departTime: typeof l.departTime === 'string' ? l.departTime : '09:00',
      arriveTime: typeof l.arriveTime === 'string' ? l.arriveTime : '09:30',
      bikeCarriage: {
        allowed: typeof bcRaw.allowed === 'boolean' ? bcRaw.allowed : true,
        rating: bikeRating,
        cost: typeof bcRaw.cost === 'string' ? bcRaw.cost : 'Prüfen',
        notes: typeof bcRaw.notes === 'string' ? bcRaw.notes : '',
      },
      accessibility: typeof l.accessibility === 'string' ? l.accessibility : '',
      bookingProvider:
        typeof l.bookingProvider === 'string' && VALID_PROVIDERS.has(l.bookingProvider as RouteLeg['bookingProvider'])
          ? (l.bookingProvider as RouteLeg['bookingProvider'])
          : 'none',
      geometry,
      osmEnriched: typeof l.osmEnriched === 'boolean' ? l.osmEnriched : undefined,
      transferBefore:
        l.transferBefore && typeof l.transferBefore === 'object'
          ? (l.transferBefore as RouteLeg['transferBefore'])
          : undefined,
    });
  }

  const bpRaw = (obj.bikePolicy && typeof obj.bikePolicy === 'object'
    ? obj.bikePolicy
    : {}) as Record<string, unknown>;
  const scoreVal = bpRaw.score;
  const score: ComputedRoute['bikeFriendlyScore'] =
    scoreVal === 'hoch' || scoreVal === 'mittel' || scoreVal === 'eingeschränkt' ? scoreVal : 'mittel';

  const gpxRaw = (obj.gpxRef && typeof obj.gpxRef === 'object'
    ? obj.gpxRef
    : {}) as Record<string, unknown>;

  const countries = Array.isArray(obj.countries)
    ? obj.countries.filter((c): c is ComputedRoute['countries'][number] =>
        typeof c === 'string' && VALID_COUNTRIES.has(c as ComputedRoute['countries'][number])
      )
    : ['DE' as const];

  const travelDate =
    typeof obj.travelDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.travelDate)
      ? obj.travelDate
      : new Date().toISOString().slice(0, 10);

  const trip: ModumTripJson = {
    schemaVersion: 1,
    format: 'modum-trip',
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id : `trip-${Date.now()}`,
    label: typeof obj.label === 'string' && obj.label.trim() ? obj.label : 'Geteilte MODUM-Tour',
    travelDate,
    departTime: typeof obj.departTime === 'string' ? obj.departTime : legs[0].departTime,
    arriveTime: typeof obj.arriveTime === 'string' ? obj.arriveTime : legs[legs.length - 1].arriveTime,
    countries: countries.length > 0 ? countries : ['DE'],
    bikePolicy: {
      vehicleType: typeof bpRaw.vehicleType === 'string'
        ? (bpRaw.vehicleType as import('../types/graph').VehicleType)
        : undefined,
      score,
      summary: typeof bpRaw.summary === 'string' ? bpRaw.summary : '',
    },
    bufferMin: typeof obj.bufferMin === 'number' && Number.isFinite(obj.bufferMin) ? obj.bufferMin : 0,
    gpxRef: {
      filename: typeof gpxRaw.filename === 'string' ? gpxRaw.filename : 'modum-trip.gpx',
      scope: gpxRaw.scope === 'bike_only' ? 'bike_only' : 'all',
      trackCount: typeof gpxRaw.trackCount === 'number' ? gpxRaw.trackCount : legs.length,
      pointCount: typeof gpxRaw.pointCount === 'number' ? gpxRaw.pointCount : 0,
    },
    legs,
    warnings: Array.isArray(obj.warnings)
      ? obj.warnings.filter((w): w is string => typeof w === 'string')
      : undefined,
  };

  return { ok: true, trip, route: modumTripToComputedRoute(trip), travelDate };
}

export function downloadModumTripJson(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>,
  travelDateIso: string,
  personalProfile?: import('../types/graph').PersonalProfile
): ModumTripJson {
  const trip = buildModumTripJson(route, nodeMap, travelDateIso, personalProfile);
  triggerDownload('modum-trip.json', JSON.stringify(trip, null, 2), 'application/json;charset=utf-8');
  return trip;
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64Url(bytes: Uint8Array): string {
  if (typeof globalThis.btoa === 'function') {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return globalThis.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64_CHARS[b0 >> 2];
    out += B64_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length ? B64_CHARS[((b1 & 15) << 2) | (b2 >> 6)] : '';
    out += i + 2 < bytes.length ? B64_CHARS[b2 & 63] : '';
  }
  return out.replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const full = padded + '='.repeat(padLen);
  if (typeof globalThis.atob === 'function') {
    const binary = globalThis.atob(full);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  }
  const clean = full.replace(/=+$/g, '');
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = B64_CHARS.indexOf(clean[i]);
    const c1 = B64_CHARS.indexOf(clean[i + 1]);
    const c2 = i + 2 < clean.length ? B64_CHARS.indexOf(clean[i + 2]) : -1;
    const c3 = i + 3 < clean.length ? B64_CHARS.indexOf(clean[i + 3]) : -1;
    out.push((c0 << 2) | (c1 >> 4));
    if (c2 >= 0) out.push(((c1 & 15) << 4) | (c2 >> 2));
    if (c3 >= 0) out.push(((c2 & 3) << 6) | c3);
  }
  return new Uint8Array(out);
}

/**
 * Encodes a ModumTripJson into a compact UTF-8-safe Base64url fragment hash for group sharing.
 * Compacts leg geometries to max. 10 waypoints per leg (4 decimal places).
 */
export function encodeTripToHash(trip: ModumTripJson): string {
  const compact: ModumTripJson = {
    ...trip,
    legs: trip.legs.map((l) => ({
      ...l,
      geometry: downsampleTripGeom(l.geometry, 10, 4),
    })),
  };
  const json = JSON.stringify(compact);
  const bytes = new TextEncoder().encode(json);
  return `${MODUM_TRIP_HASH_PREFIX}${bytesToBase64Url(bytes)}`;
}

export function buildShareableTripUrl(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>,
  travelDateIso: string,
  personalProfile?: import('../types/graph').PersonalProfile,
  baseUrl?: string
): string {
  const trip = buildModumTripJson(route, nodeMap, travelDateIso, personalProfile);
  const hash = encodeTripToHash(trip);
  const cleanBase =
    baseUrl ||
    (typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://modum.local/');
  return `${cleanBase.split('#')[0]}${hash}`;
}

export function decodeTripFromHash(
  hash: string
):
  | { ok: true; trip: ModumTripJson; route: ComputedRoute; travelDate: string }
  | { ok: false; error: string }
  | null {
  if (!hash || !hash.startsWith(MODUM_TRIP_HASH_PREFIX)) return null;
  const payload = hash.slice(MODUM_TRIP_HASH_PREFIX.length).trim();
  if (!payload) {
    return { ok: false, error: 'Geteilter Gruppen-Link ist leer.' };
  }
  try {
    const bytes = base64UrlToBytes(payload);
    const json = new TextDecoder().decode(bytes);
    return parseModumTripJson(json);
  } catch {
    return { ok: false, error: 'Geteilter Gruppen-Link konnte nicht dekodiert werden.' };
  }
}

export {
  parseGpxImport,
  parseIcsImport,
  type ImportedGpxTrack,
  type ImportedIcsEvent,
} from './tripImporters';

