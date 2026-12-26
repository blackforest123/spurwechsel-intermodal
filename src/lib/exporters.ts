import type { ComputedRoute, KnowledgeNode, RouteLeg } from '../types/graph';
import type { ResolvedRouteBookingStations } from './stationIdLookup';

function escapeXml(value: string): string {
  return value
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
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Builds an official OsmAnd iOS / Android URL scheme link to jump directly into
 * OsmAnd Maps at a destination coordinate (1-tap launch without file dialog).
 */
export function getOsmAndDirectUrl(
  lat: number,
  lng: number,
  title: string,
  mode: 'navigate' | 'show' = 'navigate'
): string {
  const path = mode === 'navigate' ? 'navigate' : '';
  return `osmandmaps://${path}?lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}&z=14&title=${encodeURIComponent(title)}`;
}

/**
 * Opens the native iOS / Android Share Sheet (e.g. "OsmAnd Maps") when supported,
 * and falls back smoothly to a standard .gpx file download on desktop browsers.
 *
 * iOS Safari notes:
 * 1. WebKit's navigator.canShare({ files }) rejects 'application/gpx+xml' on iOS,
 *    so we probe compatible XML/text MIME types while keeping the '.gpx' extension
 *    (which iOS uses to match OsmAnd's GPX document UTI).
 * 2. We intentionally pass ONLY `{ files: [file] }` (no `text`/`url` fields),
 *    because passing text alongside a file on iOS causes GPX-only apps like OsmAnd
 *    to be filtered out of the iOS Share Sheet.
 */
export async function shareOrDownloadGpx(
  filename: string,
  xml: string,
  _title: string,
  mode: 'share' | 'download' = 'share'
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (
    mode === 'share' &&
    typeof navigator !== 'undefined' &&
    typeof File !== 'undefined' &&
    typeof navigator.share === 'function'
  ) {
    const mimeCandidates = [
      'application/gpx+xml',
      'text/xml',
      'text/plain',
      'application/octet-stream',
    ];

    for (const mime of mimeCandidates) {
      const file = new File([xml], filename, { type: mime });
      const canShare =
        typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : true;
      if (!canShare) continue;

      try {
        await navigator.share({ files: [file] });
        return 'shared';
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'cancelled';
        }
        // Try next compatible MIME type or fall through to download
      }
    }
  }

  triggerDownload(filename, xml, 'application/gpx+xml;charset=utf-8');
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
    const fromName =
      leg.fromLabelOverride || nodeMap.get(leg.fromNodeId)?.name || leg.fromNodeId;
    const toName =
      leg.toLabelOverride || nodeMap.get(leg.toNodeId)?.name || leg.toNodeId;

    const firstPt = leg.geometry[0];
    const lastPt = leg.geometry[leg.geometry.length - 1];
    if (firstPt) {
      waypoints.push(
        `  <wpt lat="${firstPt[1].toFixed(6)}" lon="${firstPt[0].toFixed(6)}">\n` +
          `    <name>${escapeXml(`Start Rad: ${fromName}`)}</name>\n` +
          `    <sym>Flag, Green</sym>\n` +
          `  </wpt>`
      );
    }
    if (lastPt) {
      waypoints.push(
        `  <wpt lat="${lastPt[1].toFixed(6)}" lon="${lastPt[0].toFixed(6)}">\n` +
          `    <name>${escapeXml(`Ziel Rad: ${toName}`)}</name>\n` +
          `    <sym>Flag, Red</sym>\n` +
          `  </wpt>`
      );
    }

    const points = leg.geometry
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
    `<gpx version="1.1" creator="MODUM (OsmAnd Bike Export)" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `  <metadata>\n` +
    `    <name>${escapeXml(title)}</name>\n` +
    `    <desc>${escapeXml('Reiner Fahrrad-Track ohne Bahnabschnitte – optimiert für OsmAnd Plus / Komoot / Garmin.')}</desc>\n` +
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
  const bikeLegs = route.legs.filter((l) => l.mode === 'bike' && l.geometry.length >= 2);
  if (bikeLegs.length === 0) return 'cancelled' as const;

  const first = bikeLegs[0];
  const last = bikeLegs[bikeLegs.length - 1];
  const start =
    first.fromLabelOverride || nodeMap.get(first.fromNodeId)?.short_name || 'start';
  const end =
    last.toLabelOverride || nodeMap.get(last.toNodeId)?.short_name || 'ziel';
  const title = `Radroute ${start} → ${end}`;
  const xml = buildBikeLegsGpxString(bikeLegs, nodeMap, title);
  return shareOrDownloadGpx(`spurwechsel-rad-${slugify(start)}-${slugify(end)}.gpx`, xml, title, mode);
}

export async function exportSingleBikeLegGpx(
  leg: RouteLeg,
  nodeMap: Map<string, KnowledgeNode>,
  mode: 'share' | 'download' = 'share'
) {
  if (leg.geometry.length < 2) return 'cancelled' as const;
  const start = leg.fromLabelOverride || nodeMap.get(leg.fromNodeId)?.short_name || 'start';
  const end = leg.toLabelOverride || nodeMap.get(leg.toNodeId)?.short_name || 'ziel';
  const title = `Rad-Etappe ${start} → ${end}`;
  const xml = buildBikeLegsGpxString([leg], nodeMap, title);
  return shareOrDownloadGpx(`spurwechsel-rad-${slugify(start)}-${slugify(end)}.gpx`, xml, title, mode);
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
      if (!node) continue;
      const desc = `${node.accessibility_notes} | Rad-Umstiegsbewertung: ${node.bike_transfer_rating.toFixed(1)}/5`;
      waypoints.push(
        `  <wpt lat="${node.coordinates[1].toFixed(6)}" lon="${node.coordinates[0].toFixed(6)}">\n` +
          `    <ele>${node.elevation_m}</ele>\n` +
          `    <name>${escapeXml(node.name)}</name>\n` +
          `    <desc>${escapeXml(desc)}</desc>\n` +
          `  </wpt>`
      );
    }
  }

  const tracks = route.legs
    .map((leg, idx) => {
      const fromName =
        leg.fromLabelOverride || nodeMap.get(leg.fromNodeId)?.short_name || leg.fromNodeId;
      const toName = leg.toLabelOverride || nodeMap.get(leg.toNodeId)?.short_name || leg.toNodeId;
      const points = leg.geometry
        .map(
          (pt) =>
            `      <trkpt lat="${pt[1].toFixed(6)}" lon="${pt[0].toFixed(6)}"></trkpt>`
        )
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
    .join('\n');

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<gpx version="1.1" creator="MODUM Intermodal Prototype" xmlns="http://www.topografix.com/GPX/1/1">\n` +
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
  const filename = `spurwechsel-${slugify(start)}-${slugify(end)}.gpx`;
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
      if (seq.kind === 'overnight' && seq.location_coordinates) {
        waypoints.push(
          `  <wpt lat="${seq.location_coordinates[1].toFixed(6)}" lon="${seq.location_coordinates[0].toFixed(6)}">\n` +
            `    <name>${escapeXml(`${seq.order}. ${seq.day_label}: ${seq.location_name || seq.title}`)}</name>\n` +
            `    <desc>${escapeXml(`${seq.overnight_type || 'Übernachtung'} | ${seq.summary}${seq.notes ? ` | ${seq.notes}` : ''}`)}</desc>\n` +
            `  </wpt>`
        );
      } else if (seq.kind === 'transit' && seq.to_coordinates) {
        const pt = seq.order === 1 ? seq.to_coordinates : seq.from_coordinates || seq.to_coordinates;
        waypoints.push(
          `  <wpt lat="${pt[1].toFixed(6)}" lon="${pt[0].toFixed(6)}">\n` +
            `    <name>${escapeXml(`${seq.order}. ${seq.title}`)}</name>\n` +
            `    <desc>${escapeXml(`${seq.summary}${seq.bike_carriage_note ? ` | Rad: ${seq.bike_carriage_note}` : ''}`)}</desc>\n` +
            `  </wpt>`
        );
      } else if (seq.kind === 'bike_stage') {
        const pts =
          seq.geometry && seq.geometry.length >= 2
            ? seq.geometry
            : seq.from_coordinates && seq.to_coordinates
              ? [seq.from_coordinates, seq.to_coordinates]
              : [];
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
    waypoints.push(
      `  <wpt lat="${tour.start_station.coordinates[1].toFixed(6)}" lon="${tour.start_station.coordinates[0].toFixed(6)}">\n` +
        `    <name>${escapeXml(`Start-Bahnhof: ${tour.start_station.name}`)}</name>\n` +
        `    <desc>${escapeXml(tour.rail_tip)}</desc>\n` +
        `  </wpt>`
    );
    for (const day of tour.days) {
      waypoints.push(
        `  <wpt lat="${day.waypoint[1].toFixed(6)}" lon="${day.waypoint[0].toFixed(6)}">\n` +
          `    <name>${escapeXml(`${day.day_label}: ${day.overnight?.name || day.stage_title}`)}</name>\n` +
          `    <desc>${escapeXml(`${day.stage_title} (~${day.bike_duration_h} Std., ${day.distance_km} km, +${day.elevation_gain_m} hm)`)}</desc>\n` +
          `  </wpt>`
      );
    }
    const points = tour.geometry
      .map((pt) => `      <trkpt lat="${pt[1].toFixed(6)}" lon="${pt[0].toFixed(6)}"></trkpt>`)
      .join('\n');
    tracks.push(
      `  <trk>\n    <name>${escapeXml(tour.title)}</name>\n    <trkseg>\n${points}\n    </trkseg>\n  </trk>`
    );
  }

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<gpx version="1.1" creator="MODUM Weekend Tour" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `  <metadata>\n` +
    `    <name>${escapeXml(`Wochenendtour: ${tour.title}`)}</name>\n` +
    `    <desc>${escapeXml(`${tour.summary} | ${tour.rail_tip}`)}</desc>\n` +
    `    <time>${new Date().toISOString()}</time>\n` +
    `  </metadata>\n` +
    `${waypoints.join('\n')}\n` +
    `${tracks.join('\n')}\n` +
    `</gpx>\n`;

  return shareOrDownloadGpx(
    `spurwechsel-wochenende-${slugify(tour.id)}.gpx`,
    xml,
    `Wochenendtour: ${tour.title}`,
    'share'
  );
}

export function downloadSequenceGpx(
  tour: import('../types/graph').WeekendTour,
  seq: import('../types/graph').TourSequence
) {
  const pts =
    seq.geometry && seq.geometry.length >= 2
      ? seq.geometry
      : seq.from_coordinates && seq.to_coordinates
        ? [seq.from_coordinates, seq.to_coordinates]
        : seq.location_coordinates
          ? [seq.location_coordinates]
          : [];

  const waypoints: string[] = [];
  if (seq.from_coordinates) {
    waypoints.push(
      `  <wpt lat="${seq.from_coordinates[1].toFixed(6)}" lon="${seq.from_coordinates[0].toFixed(6)}">\n` +
        `    <name>${escapeXml(`Start: ${seq.from_name || 'Etappenstart'}`)}</name>\n` +
        `    <sym>Flag, Green</sym>\n` +
        `  </wpt>`
    );
  }
  if (seq.to_coordinates) {
    waypoints.push(
      `  <wpt lat="${seq.to_coordinates[1].toFixed(6)}" lon="${seq.to_coordinates[0].toFixed(6)}">\n` +
        `    <name>${escapeXml(`Ziel: ${seq.to_name || 'Etappenziel'}`)}</name>\n` +
        `    <sym>Flag, Red</sym>\n` +
        `  </wpt>`
    );
  }
  if (seq.location_coordinates) {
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
    `<gpx version="1.1" creator="MODUM Sequence Export" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `  <metadata>\n` +
    `    <name>${escapeXml(`${seq.day_label} · ${seq.title}`)}</name>\n` +
    `    <desc>${escapeXml(`${seq.summary}${seq.bailout_station ? ` | Ausstieg: ${seq.bailout_station}` : ''}`)}</desc>\n` +
    `    <time>${new Date().toISOString()}</time>\n` +
    `  </metadata>\n` +
    `${waypoints.join('\n')}\n` +
    trkXml +
    `</gpx>\n`;

  return shareOrDownloadGpx(
    `spurwechsel-${slugify(tour.id)}-seq-${seq.order}-${slugify(seq.day_label)}.gpx`,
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
      label: 'ÖBB Scotty Fahrplan',
      provider: 'ÖBB (AT)',
      url: buildOebbScottyDeepLink(firstFromLabel, lastToLabel, travelDateIso, effectiveTime),
      scope: `${scopeLabel} · ${effectiveTime} Uhr · Railjet/IC Radplatz reservierungspflichtig`,
      prefilled: true,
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
 * ÖBB Scotty (HAFAS) deep link with prefilled stations, date and time.
 */
function buildOebbScottyDeepLink(
  fromName: string,
  toName: string,
  travelDateIso: string,
  departureTime: string
): string {
  const [y, m, d] = travelDateIso.split('-');
  const params = new URLSearchParams({
    S: fromName,
    Z: toName,
    date: d && m && y ? `${d}.${m}.${y}` : '',
    time: departureTime,
    timesel: 'depart',
    start: '1',
  });
  return `https://fahrplan.oebb.at/bin/query.exe/dn?${params.toString()}`;
}
