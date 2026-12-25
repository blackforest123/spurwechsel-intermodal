import type { ComputedRoute, KnowledgeNode } from '../types/graph';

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

export function buildGpxString(route: ComputedRoute, nodeMap: Map<string, KnowledgeNode>): string {
  const startNode = nodeMap.get(route.legs[0]?.fromNodeId || '');
  const endNode = nodeMap.get(route.legs[route.legs.length - 1]?.toNodeId || '');
  const routeTitle = `${startNode?.short_name || 'Start'} nach ${endNode?.short_name || 'Ziel'} (${route.label})`;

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
      const fromName = nodeMap.get(leg.fromNodeId)?.short_name || leg.fromNodeId;
      const toName = nodeMap.get(leg.toNodeId)?.short_name || leg.toNodeId;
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
    `<gpx version="1.1" creator="Spurwechsel Intermodal Prototype" xmlns="http://www.topografix.com/GPX/1/1">\n` +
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
  const start = nodeMap.get(route.legs[0]?.fromNodeId || '')?.short_name || 'start';
  const end = nodeMap.get(route.legs[route.legs.length - 1]?.toNodeId || '')?.short_name || 'ziel';
  const filename = `spurwechsel-${slugify(start)}-${slugify(end)}.gpx`;
  triggerDownload(filename, buildGpxString(route, nodeMap), 'application/gpx+xml;charset=utf-8');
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
  const startNode = nodeMap.get(route.legs[0]?.fromNodeId || '');
  const endNode = nodeMap.get(route.legs[route.legs.length - 1]?.toNodeId || '');
  const summary = `Spurwechsel: ${startNode?.short_name || 'Start'} → ${endNode?.short_name || 'Ziel'} (${route.label})`;

  const lines: string[] = [
    `Intermodale Reise (${route.totalDurationMin} Min., ${route.totalDistanceKm} km, ~${route.co2SavedKg} kg CO2 gespart)`,
    '',
  ];

  for (const leg of route.legs) {
    const fromName = nodeMap.get(leg.fromNodeId)?.short_name || leg.fromNodeId;
    const toName = nodeMap.get(leg.toNodeId)?.short_name || leg.toNodeId;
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
    'PRODID:-//Spurwechsel//Intermodal Prototype//DE',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `LOCATION:${escapeIcsText(startNode?.name || 'Südbaden')}`,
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
  const start = nodeMap.get(route.legs[0]?.fromNodeId || '')?.short_name || 'start';
  const end = nodeMap.get(route.legs[route.legs.length - 1]?.toNodeId || '')?.short_name || 'ziel';
  const filename = `spurwechsel-${slugify(start)}-${slugify(end)}.ics`;
  triggerDownload(filename, buildIcsString(route, nodeMap, travelDateIso), 'text/calendar;charset=utf-8');
}

export interface BookingLink {
  label: string;
  provider: string;
  url: string;
  scope: string;
}

export function getBookingLinks(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>
): BookingLink[] {
  const links: BookingLink[] = [];
  const railOrBusLegs = route.legs.filter((l) => l.bookingProvider !== 'none');
  if (railOrBusLegs.length === 0) return links;

  const hasDb = railOrBusLegs.some((l) => l.bookingProvider === 'db');
  const hasSncf = railOrBusLegs.some((l) => l.bookingProvider === 'sncf');

  if (hasDb) {
    const dbLegs = railOrBusLegs.filter((l) => l.bookingProvider === 'db');
    const fromName = nodeMap.get(dbLegs[0].fromNodeId)?.name || 'Freiburg (Breisgau) Hbf';
    const toName = nodeMap.get(dbLegs[dbLegs.length - 1].toNodeId)?.name || 'Titisee';
    links.push({
      label: 'DB / bahn.de öffnen',
      provider: 'Deutsche Bahn',
      url: `https://www.bahn.de/buchung/fahrplan/suche#sts=true&so=${encodeURIComponent(fromName)}&zo=${encodeURIComponent(toName)}`,
      scope: `${nodeMap.get(dbLegs[0].fromNodeId)?.short_name} → ${nodeMap.get(dbLegs[dbLegs.length - 1].toNodeId)?.short_name}`,
    });
    links.push({
      label: 'bwegt Fahrplanauskunft',
      provider: 'bwegt BW',
      url: 'https://www.bwegt.de/fahrplanauskunft',
      scope: 'Radmitnahme & Landestarif BW',
    });
  }

  if (hasSncf) {
    links.push({
      label: 'Fluo Grand Est / SNCF',
      provider: 'Elsass & Vogesen (FR)',
      url: 'https://www.fluo.grandest.fr/',
      scope: 'TER Elsass & Grenzlinie Breisach–Colmar',
    });
  }

  return links;
}
