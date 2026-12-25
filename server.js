import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');
const graphFile = path.join(__dirname, 'data', 'knowledge-graph.json');

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const ALLOWED_BROUTER_PROFILES = new Set(['trekking', 'fastbike-lowtraffic', 'shortest', 'safety']);

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}

function isInPilotBounds(lng, lat) {
  return (
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    lng >= 6.7 &&
    lng <= 8.7 &&
    lat >= 47.3 &&
    lat <= 48.8
  );
}

async function handleBikeRouteProxy(reqUrl, res) {
  const fromLng = Number(reqUrl.searchParams.get('fromLng'));
  const fromLat = Number(reqUrl.searchParams.get('fromLat'));
  const toLng = Number(reqUrl.searchParams.get('toLng'));
  const toLat = Number(reqUrl.searchParams.get('toLat'));
  const requestedProfile = reqUrl.searchParams.get('profile') || 'trekking';
  const profile = ALLOWED_BROUTER_PROFILES.has(requestedProfile) ? requestedProfile : 'trekking';

  if (!isInPilotBounds(fromLng, fromLat) || !isInPilotBounds(toLng, toLat)) {
    return sendJson(res, 400, {
      error: 'Koordinaten liegen außerhalb der Pilotregion Südbaden / Schwarzwald / Vogesen.',
    });
  }

  const brouterUrl = new URL('https://brouter.de/brouter');
  brouterUrl.searchParams.set('lonlats', `${fromLng},${fromLat}|${toLng},${toLat}`);
  brouterUrl.searchParams.set('profile', profile);
  brouterUrl.searchParams.set('alternativeidx', '0');
  brouterUrl.searchParams.set('format', 'geojson');

  try {
    const upstream = await fetch(brouterUrl.toString(), {
      headers: {
        'User-Agent': 'Spurwechsel-Pilot-Prototype/0.1 (Intermodal Mobility)',
      },
      signal: AbortSignal.timeout(5500),
    });

    if (!upstream.ok) {
      return sendJson(res, 502, {
        fallback: true,
        error: `BRouter antwortete mit HTTP ${upstream.status}. Kuratierte Rad-Geometrie wird verwendet.`,
      });
    }

    const geojson = await upstream.json();
    const feature = geojson?.features?.[0];
    const rawCoords = feature?.geometry?.coordinates;
    const props = feature?.properties || {};

    if (!Array.isArray(rawCoords) || rawCoords.length < 2) {
      return sendJson(res, 502, {
        fallback: true,
        error: 'BRouter lieferte keine gültige Routengeometrie.',
      });
    }

    const distanceMeters = Number(props['track-length']) || 0;
    const ascendMeters = Number(props['filtered ascend']) || 0;
    const totalSeconds = Number(props['total-time']) || 0;

    return sendJson(res, 200, {
      source: 'brouter-osm',
      profile,
      distance_km: Number((distanceMeters / 1000).toFixed(1)),
      elevation_gain_m: Math.round(ascendMeters),
      duration_min: Math.max(5, Math.round(totalSeconds / 60)),
      coordinates: rawCoords.map((pt) => [Number(pt[0]), Number(pt[1]), Number(pt[2] ?? 0)]),
    });
  } catch (err) {
    return sendJson(res, 504, {
      fallback: true,
      error: `OSM-Radrouting (BRouter) aktuell nicht erreichbar (${err?.name || 'Timeout'}). Kuratierte Geometrie aktiv.`,
    });
  }
}

async function serveStatic(pathname, res) {
  let relativePath = pathname === '/' ? '/index.html' : pathname;
  try {
    relativePath = decodeURIComponent(relativePath);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  const normalized = path.normalize(relativePath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(distDir, normalized);

  if (!filePath.startsWith(distDir)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(filePath);
    if (stat.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }
  } catch {
    // SPA fallback for client-side routes
    filePath = path.join(distDir, 'index.html');
  }

  try {
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400',
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Build output not found. Run "npm run build" first.');
  }
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
  const { pathname } = reqUrl;

  if (req.method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, {
      status: 'ok',
      pilot_region: 'suedbaden-schwarzwald-vogesen',
    });
  }

  if (req.method === 'GET' && pathname === '/api/graph') {
    try {
      const raw = await fs.readFile(graphFile, 'utf-8');
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache',
      });
      return res.end(raw);
    } catch (err) {
      return sendJson(res, 500, { error: `Knowledge Graph konnte nicht geladen werden: ${err.message}` });
    }
  }

  if (req.method === 'GET' && pathname === '/api/bike-route') {
    return handleBikeRouteProxy(reqUrl, res);
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    return serveStatic(pathname, res);
  }

  res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Method Not Allowed');
});

server.listen(PORT, HOST, () => {
  console.log(`Spurwechsel prototype listening on http://localhost:${PORT}`);
});
