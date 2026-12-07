/**
 * Unified Tactical Overlay loader, bounding-box/metrics calculator,
 * and cross-exporter (JCATS .cacx / KML -> DELTA GeoJSON).
 */

import path from 'node:path';
import crypto from 'node:crypto';
import { parseCacxOverlay } from './cacxParser.js';
import { parseKmlOverlay } from './kmlParser.js';
import { parseGeoJsonOverlay, parseNvgOverlay } from './vectorOverlayParsers.js';

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function computeFeatureMetrics(f) {
  if (f.kind === 'line' && f.points?.length >= 2) {
    let total = 0;
    for (let i = 1; i < f.points.length; i++) {
      total += haversineMeters(f.points[i - 1][0], f.points[i - 1][1], f.points[i][0], f.points[i][1]);
    }
    f.lengthM = Math.round(total);
  } else if (f.kind === 'circle' && Number.isFinite(f.radiusM)) {
    f.areaSqKm = Number(((Math.PI * f.radiusM * f.radiusM) / 1e6).toFixed(3));
  } else if (f.kind === 'polygon' && f.points?.length >= 3) {
    // Approximate planar area in sq km
    const lat0 = f.points[0][0];
    const cosLat = Math.cos((lat0 * Math.PI) / 180);
    let area2 = 0;
    for (let i = 0; i < f.points.length; i++) {
      const [y1, x1] = f.points[i];
      const [y2, x2] = f.points[(i + 1) % f.points.length];
      area2 += x1 * cosLat * 111.32 * (y2 * 111.32) - x2 * cosLat * 111.32 * (y1 * 111.32);
    }
    f.areaSqKm = Number((Math.abs(area2) / 2).toFixed(3));
  }
}

function computeBbox(features) {
  let minLat = 90;
  let maxLat = -90;
  let minLon = 180;
  let maxLon = -180;
  let found = false;

  const push = (lat, lon) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    found = true;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  };

  for (const f of features) {
    if (f.points) {
      for (const [lat, lon] of f.points) push(lat, lon);
    }
    if (f.center) {
      const [lat, lon] = f.center;
      if (f.radiusM) {
        const dLat = f.radiusM / 111320;
        const dLon = f.radiusM / (111320 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
        push(lat - dLat, lon - dLon);
        push(lat + dLat, lon + dLon);
      } else {
        push(lat, lon);
      }
    }
  }
  return found ? { minLat, maxLat, minLon, maxLon } : null;
}

export function parseOverlayFile(filename, content) {
  const ext = path.extname(filename || '').toLowerCase();
  const baseName = path.basename(filename || 'overlay', ext);
  const text = Buffer.isBuffer(content) ? content.toString('utf8') : String(content || '');

  let parsed;
  if (ext === '.kmz') {
    parsed = parseKmlOverlay(content, baseName, true);
  } else if (ext === '.kml' || (ext === '.xml' && /<kml\b/i.test(text))) {
    parsed = parseKmlOverlay(text, baseName, false);
  } else if (ext === '.cacx' || ext === '.cac' || /<JcatsCacFile\b|<CacOverlay\b/i.test(text)) {
    parsed = parseCacxOverlay(text, baseName);
  } else if (ext === '.nvg' || /<(?:[a-z0-9]+:)?nvg\b/i.test(text)) {
    parsed = parseNvgOverlay(text, baseName);
  } else if (ext === '.geojson' || ext === '.json' || text.trim().startsWith('{')) {
    parsed = parseGeoJsonOverlay(text, baseName);
  } else {
    throw new Error(`Непідтримуваний формат оверлея: ${ext || 'невідомий'}`);
  }

  for (const f of parsed.features) {
    computeFeatureMetrics(f);
  }

  return {
    id: `ovl_${crypto.randomBytes(6).toString('hex')}`,
    name: parsed.name || baseName,
    description: parsed.description || '',
    filename: path.basename(filename || `${baseName}${ext}`),
    format: parsed.format,
    visible: true,
    opacity: 0.9,
    featureCount: parsed.features.length,
    bbox: computeBbox(parsed.features),
    features: parsed.features,
  };
}

function circleToGeoJsonRing([lat, lon], radiusM, segments = 64) {
  const dLat = radiusM / 111320;
  const dLon = radiusM / (111320 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
  const ring = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    ring.push([Number((lon + Math.cos(a) * dLon).toFixed(6)), Number((lat + Math.sin(a) * dLat).toFixed(6))]);
  }
  return ring;
}

export function exportOverlayToGeoJson(overlay) {
  const features = [];
  for (const f of overlay.features || []) {
    const props = {
      name: f.name || '',
      stroke: f.color || '#3b82f6',
      'stroke-width': f.width || 2,
      ...(f.fillColor ? { fill: f.fillColor, 'fill-opacity': 0.16 } : {}),
      ...(f.sidc ? { sidc: f.sidc } : {}),
      ...(f.lengthM ? { lengthMeters: f.lengthM } : {}),
      ...(f.areaSqKm ? { areaSqKm: f.areaSqKm } : {}),
      sourceOverlay: overlay.name,
    };

    let geometry = null;
    if (f.kind === 'line' && f.points?.length >= 2) {
      geometry = { type: 'LineString', coordinates: f.points.map(([lat, lon]) => [lon, lat]) };
    } else if (f.kind === 'polygon' && f.points?.length >= 3) {
      const ring = f.points.map(([lat, lon]) => [lon, lat]);
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) ring.push([...first]);
      geometry = { type: 'Polygon', coordinates: [ring] };
    } else if (f.kind === 'circle' && f.center && f.radiusM) {
      geometry = { type: 'Polygon', coordinates: [circleToGeoJsonRing(f.center, f.radiusM)] };
      props.radiusMeters = Math.round(f.radiusM);
    } else if ((f.kind === 'point' || f.kind === 'text') && f.center) {
      geometry = { type: 'Point', coordinates: [f.center[1], f.center[0]] };
    }

    if (geometry) {
      features.push({ type: 'Feature', id: crypto.randomUUID(), geometry, properties: props });
    }
  }
  return { type: 'FeatureCollection', name: overlay.name, features };
}
