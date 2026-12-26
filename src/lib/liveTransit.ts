import type { KnowledgeNode, LiveDepartureConnection } from '../types/graph';

export type LiveTransitSource = 'auto' | 'sbb-opendata' | 'db-transitous';

export interface LiveTransitResult {
  connections: LiveDepartureConnection[];
  sourceUsed: 'sbb-opendata' | 'db-transitous';
  sourceLabel: string;
  fromStation: string;
  toStation: string;
  error?: string;
}

const BERLIN_TIME_FMT = new Intl.DateTimeFormat('de-DE', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Europe/Berlin',
});

function formatIsoToCetHHMM(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '--:--';
  return BERLIN_TIME_FMT.format(date);
}

function parseSbbDurationToMin(durationStr: string | undefined): number {
  if (!durationStr) return 0;
  // Format: "00d01:05:00"
  const match = durationStr.match(/(\d+)d(\d+):(\d+):(\d+)/);
  if (!match) return 0;
  const days = Number(match[1]) || 0;
  const hours = Number(match[2]) || 0;
  const mins = Number(match[3]) || 0;
  return days * 1440 + hours * 60 + mins;
}

function clampFutureTimestampMs(dateIso: string, hhmm: string): number {
  const [y, m, d] = dateIso.split('-').map(Number);
  const [h, min] = hhmm.split(':').map(Number);
  const minAllowed = Date.now() - 60_000;
  if (!y || !m || !d) return Date.now();
  const isSummer = m > 3 && m < 10;
  const offset = isSummer ? '+02:00' : '+01:00';
  const hh = String(Number.isFinite(h) ? h : 9).padStart(2, '0');
  const mm = String(Number.isFinite(min) ? min : 0).padStart(2, '0');
  const parsed = new Date(`${dateIso}T${hh}:${mm}:00${offset}`).getTime();
  return Number.isFinite(parsed) ? Math.max(parsed, minAllowed) : Date.now();
}

function toBerlinIsoTimestamp(dateIso: string, hhmm: string): string {
  return new Date(clampFutureTimestampMs(dateIso, hhmm)).toISOString();
}

function formatBerlinDateAndTime(ms: number): { date: string; time: string } {
  const d = new Date(ms);
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Europe/Berlin',
  }).format(d);
  return { date: dateParts, time: BERLIN_TIME_FMT.format(d) };
}

async function querySbbOpenData(
  fromNode: KnowledgeNode,
  toNode: KnowledgeNode,
  travelDateIso: string,
  departureTime: string
): Promise<LiveTransitResult> {
  const fromQuery = fromNode.sbb_id || fromNode.db_name || fromNode.name;
  const toQuery = toNode.sbb_id || toNode.db_name || toNode.name;
  const effectiveMs = clampFutureTimestampMs(travelDateIso, departureTime);
  const { date: effDate, time: effTime } = formatBerlinDateAndTime(effectiveMs);
  const minAllowedMs = Date.now() - 60_000;

  const url = new URL('https://transport.opendata.ch/v1/connections');
  url.searchParams.set('from', fromQuery);
  url.searchParams.set('to', toQuery);
  url.searchParams.set('date', effDate);
  url.searchParams.set('time', effTime);
  url.searchParams.set('limit', '6');

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(7000) });
  if (!res.ok) {
    throw new Error(`SBB OpenData API antwortete mit HTTP ${res.status}`);
  }

  const data = await res.json();
  const rawConnections = Array.isArray(data?.connections) ? data.connections : [];

  const connections: LiveDepartureConnection[] = rawConnections
    .filter((conn: Record<string, any>) => {
      if (!conn || !conn.from || !conn.to) return false;
      const depMs = conn.from?.departure ? new Date(conn.from.departure).getTime() : NaN;
      return !Number.isFinite(depMs) || depMs >= minAllowedMs;
    })
    .slice(0, 4)
    .map((conn: Record<string, any>, idx: number) => ({
      id: `sbb-${idx}-${conn.from?.departureTimestamp || idx}`,
      provider: 'sbb-opendata' as const,
      providerLabel: 'SBB / ÖV Schweiz Live',
      fromName: conn.from?.station?.name || fromNode.short_name,
      toName: conn.to?.station?.name || toNode.short_name,
      departTime: formatIsoToCetHHMM(conn.from?.departure),
      arriveTime: formatIsoToCetHHMM(conn.to?.arrival),
      durationMin: parseSbbDurationToMin(conn.duration),
      transfers: Number(conn.transfers) || 0,
      platform: conn.from?.platform || undefined,
      delayMin: typeof conn.from?.delay === 'number' ? conn.from.delay : null,
      products: Array.isArray(conn.products) ? conn.products.filter(Boolean) : [],
      realTime: typeof conn.from?.delay === 'number',
    }));

  return {
    connections,
    sourceUsed: 'sbb-opendata',
    sourceLabel: 'SBB / ÖV Schweiz (transport.opendata.ch)',
    fromStation: connections[0]?.fromName || fromNode.short_name,
    toStation: connections[0]?.toName || toNode.short_name,
  };
}

async function queryDbTransitous(
  fromNode: KnowledgeNode,
  toNode: KnowledgeNode,
  travelDateIso: string,
  departureTime: string
): Promise<LiveTransitResult> {
  const minAllowedMs = Date.now() - 60_000;
  const url = new URL('https://api.transitous.org/api/v1/plan');
  url.searchParams.set('fromPlace', `${fromNode.coordinates[1]},${fromNode.coordinates[0]}`);
  url.searchParams.set('toPlace', `${toNode.coordinates[1]},${toNode.coordinates[0]}`);
  url.searchParams.set('time', toBerlinIsoTimestamp(travelDateIso, departureTime));
  url.searchParams.set('numItineraries', '6');
  url.searchParams.set(
    'transitModes',
    'RAIL,REGIONAL_RAIL,REGIONAL_FAST_RAIL,LONG_DISTANCE,HIGHSPEED_RAIL,SUBWAY,METRO,TRAM,BUS,COACH'
  );

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(7500) });
  if (!res.ok) {
    throw new Error(`Europa-ÖV Fahrplan-API (Transitous) antwortete mit HTTP ${res.status}`);
  }

  const data = await res.json();
  const rawItineraries = Array.isArray(data?.itineraries) ? data.itineraries : [];

  const railConnections: LiveDepartureConnection[] = [];
  const coachConnections: LiveDepartureConnection[] = [];

  for (let i = 0; i < rawItineraries.length; i++) {
    const itin = rawItineraries[i];
    const transitLegs = (Array.isArray(itin?.legs) ? itin.legs : []).filter(
      (leg: Record<string, any>) => leg.mode && leg.mode !== 'WALK' && leg.mode !== 'BIKE'
    );
    if (transitLegs.length === 0) continue;

    const isCoachOnly = transitLegs.every(
      (leg: Record<string, any>) =>
        String(leg.mode || '').toUpperCase() === 'COACH' ||
        String(leg.agencyName || '').toLowerCase().includes('flix')
    );

    const firstLeg = transitLegs[0];
    const lastLeg = transitLegs[transitLegs.length - 1];
    const depIso = firstLeg.startTime || itin.startTime;
    const arrIso = lastLeg.endTime || itin.endTime;
    const depMs = depIso ? new Date(depIso).getTime() : NaN;
    if (Number.isFinite(depMs) && depMs < minAllowedMs) continue;
    const durationMin = Math.max(
      1,
      Math.round((new Date(arrIso).getTime() - new Date(depIso).getTime()) / 60000)
    );

    const scheduledStart = firstLeg.scheduledStartTime
      ? new Date(firstLeg.scheduledStartTime).getTime()
      : null;
    const actualStart = depIso ? new Date(depIso).getTime() : null;
    const delayMin =
      firstLeg.realTime && scheduledStart && actualStart
        ? Math.round((actualStart - scheduledStart) / 60000)
        : null;

    const products = transitLegs
      .map((l: Record<string, any>) => {
        const agency = String(l.agencyName || '').toLowerCase();
        if (agency.includes('flixbus')) return 'FlixBus';
        if (agency.includes('flixtrain')) return 'FlixTrain';
        return l.routeShortName || l.mode;
      })
      .filter(Boolean);

    const entry: LiveDepartureConnection = {
      id: `db-${i}-${depIso}`,
      provider: 'db-transitous',
      providerLabel: isCoachOnly ? 'Fernbus (Flix / Coach via Transitous)' : 'Europa-ÖV Live (Transitous)',
      fromName: firstLeg.from?.name || fromNode.short_name,
      toName: lastLeg.to?.name || toNode.short_name,
      departTime: formatIsoToCetHHMM(depIso),
      arriveTime: formatIsoToCetHHMM(arrIso),
      durationMin,
      transfers: Math.max(0, transitLegs.length - 1),
      platform: firstLeg.from?.track || undefined,
      delayMin,
      products,
      realTime: Boolean(firstLeg.realTime),
    };

    if (isCoachOnly) {
      coachConnections.push(entry);
    } else {
      railConnections.push(entry);
    }
  }

  const connections = [...railConnections, ...coachConnections].slice(0, 4);

  return {
    connections,
    sourceUsed: 'db-transitous',
    sourceLabel: 'Europa-Bahn & Fernbus (DB · SBB · SNCF · ÖBB · Trenitalia · Flix)',
    fromStation: connections[0]?.fromName || fromNode.short_name,
    toStation: connections[0]?.toName || toNode.short_name,
  };
}

export async function fetchLiveRailDepartures(
  fromNode: KnowledgeNode,
  toNode: KnowledgeNode,
  travelDateIso: string,
  departureTime: string,
  preferredSource: LiveTransitSource = 'auto'
): Promise<LiveTransitResult> {
  const bothHaveSbbId = Boolean(fromNode.sbb_id && toNode.sbb_id);
  const touchesSwitzerland = fromNode.country === 'CH' || toNode.country === 'CH';

  // Pick optimal default provider:
  // - SBB OpenData for Swiss & border-crossing CH corridors with verified SBB Didok IDs
  // - Transitous MOTIS for DE, FR, AT, IT and pan-European routes (incl. Flix GTFS)
  const primary: 'sbb-opendata' | 'db-transitous' =
    preferredSource === 'sbb-opendata'
      ? 'sbb-opendata'
      : preferredSource === 'db-transitous'
        ? 'db-transitous'
        : touchesSwitzerland && bothHaveSbbId
          ? 'sbb-opendata'
          : 'db-transitous';

  const fallback: 'sbb-opendata' | 'db-transitous' =
    primary === 'sbb-opendata' ? 'db-transitous' : 'sbb-opendata';

  try {
    const res =
      primary === 'sbb-opendata'
        ? await querySbbOpenData(fromNode, toNode, travelDateIso, departureTime)
        : await queryDbTransitous(fromNode, toNode, travelDateIso, departureTime);

    if (res.connections.length > 0) {
      return res;
    }

    // Automatic cross-fallback if primary returned 0 connections
    if (preferredSource === 'auto') {
      const fb =
        fallback === 'sbb-opendata'
          ? await querySbbOpenData(fromNode, toNode, travelDateIso, departureTime)
          : await queryDbTransitous(fromNode, toNode, travelDateIso, departureTime);
      if (fb.connections.length > 0) return fb;
    }

    return res;
  } catch (primaryErr) {
    if (preferredSource === 'auto') {
      try {
        const fb =
          fallback === 'sbb-opendata'
            ? await querySbbOpenData(fromNode, toNode, travelDateIso, departureTime)
            : await queryDbTransitous(fromNode, toNode, travelDateIso, departureTime);
        if (fb.connections.length > 0) return fb;
      } catch {
        // Return primary error below
      }
    }

    return {
      connections: [],
      sourceUsed: primary,
      sourceLabel:
        primary === 'sbb-opendata'
          ? 'SBB / ÖV Schweiz (transport.opendata.ch)'
          : 'DB / DELFI & TER (Transitous MOTIS)',
      fromStation: fromNode.short_name,
      toStation: toNode.short_name,
      error:
        primaryErr instanceof Error
          ? primaryErr.message
          : 'Live-Fahrplan konnte aktuell nicht abgerufen werden.',
    };
  }
}
