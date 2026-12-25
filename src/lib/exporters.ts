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
  const waypoints = [
    `  <wpt lat="${tour.start_station.coordinates[1].toFixed(6)}" lon="${tour.start_station.coordinates[0].toFixed(6)}">\n` +
      `    <name>${escapeXml(`Start-Bahnhof: ${tour.start_station.name}`)}</name>\n` +
      `    <desc>${escapeXml(tour.rail_tip)}</desc>\n` +
      `  </wpt>`,
    ...tour.days.map(
      (day) =>
        `  <wpt lat="${day.waypoint[1].toFixed(6)}" lon="${day.waypoint[0].toFixed(6)}">\n` +
        `    <name>${escapeXml(`${day.day_label}: ${day.overnight?.name || day.stage_title}`)}</name>\n` +
        `    <desc>${escapeXml(`${day.stage_title} (~${day.bike_duration_h} Std., ${day.distance_km} km, +${day.elevation_gain_m} hm)`)}</desc>\n` +
        `  </wpt>`
    ),
  ];

  const points = tour.geometry
    .map((pt) => `      <trkpt lat="${pt[1].toFixed(6)}" lon="${pt[0].toFixed(6)}"></trkpt>`)
    .join('\n');

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<gpx version="1.1" creator="Spurwechsel Weekend Tour" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `  <metadata>\n` +
    `    <name>${escapeXml(`Wochenendtour: ${tour.title}`)}</name>\n` +
    `    <desc>${escapeXml(`${tour.summary} | ${tour.rail_tip}`)}</desc>\n` +
    `    <time>${new Date().toISOString()}</time>\n` +
    `  </metadata>\n` +
    `${waypoints.join('\n')}\n` +
    `  <trk>\n` +
    `    <name>${escapeXml(tour.title)}</name>\n` +
    `    <trkseg>\n${points}\n    </trkseg>\n` +
    `  </trk>\n` +
    `</gpx>\n`;

  triggerDownload(`spurwechsel-wochenende-${slugify(tour.id)}.gpx`, xml, 'application/gpx+xml;charset=utf-8');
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
  const summary = `Spurwechsel: ${startName} → ${endName} (${route.label})`;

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
    'PRODID:-//Spurwechsel//Intermodal Prototype//DE',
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
}

function buildBahnDeDeepLink(
  fromNode: KnowledgeNode,
  toNode: KnowledgeNode,
  travelDateIso: string,
  departureTime: string,
  includeBike: boolean
): string {
  const soName = fromNode.db_name || fromNode.name;
  const zoName = toNode.db_name || toNode.name;
  const soid = fromNode.db_ibnr ? `A=1@O=${soName}@L=${fromNode.db_ibnr}@` : `O=${soName}`;
  const zoid = toNode.db_ibnr ? `A=1@O=${zoName}@L=${toNode.db_ibnr}@` : `O=${zoName}`;
  const hd = `${travelDateIso}T${departureTime}:00`;

  const params = new URLSearchParams({
    sts: 'true',
    so: soName,
    zo: zoName,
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

function buildSbbDeepLink(
  fromNode: KnowledgeNode,
  toNode: KnowledgeNode,
  travelDateIso: string,
  departureTime: string
): string {
  const stops = [
    {
      value: fromNode.sbb_id || fromNode.db_name || fromNode.name,
      type: fromNode.sbb_id ? 'ID' : 'NAME',
      label: fromNode.db_name || fromNode.name,
    },
    {
      value: toNode.sbb_id || toNode.db_name || toNode.name,
      type: toNode.sbb_id ? 'ID' : 'NAME',
      label: toNode.db_name || toNode.name,
    },
  ];
  const params = new URLSearchParams({
    stops: JSON.stringify(stops),
    date: travelDateIso,
    time: departureTime,
    moment: 'DEPARTURE',
  });
  return `https://www.sbb.ch/de?${params.toString().replace(/\+/g, '%20')}`;
}

function buildSearchChDeepLink(
  fromNode: KnowledgeNode,
  toNode: KnowledgeNode,
  travelDateIso: string,
  departureTime: string
): string {
  const fromLabel = fromNode.db_name || fromNode.name;
  const toLabel = toNode.db_name || toNode.name;
  const params = new URLSearchParams({
    time: departureTime,
    date: travelDateIso,
  });
  return `https://fahrplan.search.ch/${encodeURIComponent(fromLabel)}/${encodeURIComponent(toLabel)}?${params.toString()}`;
}

export function getBookingLinks(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>,
  travelDateIso: string,
  departureTime: string,
  includeBike: boolean
): BookingLink[] {
  const links: BookingLink[] = [];
  const railOrBusLegs = route.legs.filter((l) => l.bookingProvider !== 'none');
  if (railOrBusLegs.length === 0) return links;

  const firstTransitFrom = nodeMap.get(railOrBusLegs[0].fromNodeId);
  const lastTransitTo = nodeMap.get(railOrBusLegs[railOrBusLegs.length - 1].toNodeId);

  const dbOrChLegs = railOrBusLegs.filter(
    (l) => l.bookingProvider === 'db' || l.bookingProvider === 'sbb'
  );
  const hasSbb =
    railOrBusLegs.some((l) => l.bookingProvider === 'sbb') ||
    route.countries.includes('CH');
  const hasDb =
    railOrBusLegs.some((l) => l.bookingProvider === 'db') ||
    route.countries.includes('DE');
  const hasSncf =
    railOrBusLegs.some((l) => l.bookingProvider === 'sncf') ||
    route.countries.includes('FR');

  if (hasDb && dbOrChLegs.length > 0) {
    const dbFrom = nodeMap.get(dbOrChLegs[0].fromNodeId);
    const dbTo = nodeMap.get(dbOrChLegs[dbOrChLegs.length - 1].toNodeId);
    if (dbFrom && dbTo && dbFrom.db_ibnr && dbTo.db_ibnr) {
      links.push({
        label: includeBike ? 'DB / bahn.de (mit Fahrrad)' : 'DB / bahn.de Fahrplan',
        provider: 'Deutsche Bahn',
        url: buildBahnDeDeepLink(dbFrom, dbTo, travelDateIso, departureTime, includeBike),
        scope: `${dbFrom.short_name} → ${dbTo.short_name} · ${departureTime} Uhr`,
      });
    }
    links.push({
      label: 'bwegt Fahrplanauskunft',
      provider: 'bwegt BW',
      url: 'https://www.bwegt.de/fahrplanauskunft',
      scope: 'Radmitnahme & Landestarif BW',
    });
  }

  if (hasSbb && firstTransitFrom && lastTransitTo) {
    links.push({
      label: 'SBB.ch (Bahn Schweiz)',
      provider: 'SBB CFF FFS',
      url: buildSbbDeepLink(firstTransitFrom, lastTransitTo, travelDateIso, departureTime),
      scope: `${firstTransitFrom.short_name} → ${lastTransitTo.short_name} · SBB Billette & Velo`,
    });
    links.push({
      label: 'Schweizer Fahrplan (search.ch)',
      provider: 'ÖV Schweiz',
      url: buildSearchChDeepLink(firstTransitFrom, lastTransitTo, travelDateIso, departureTime),
      scope: 'Direkt vorausgefüllt · SBB & Grenzverkehr',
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
