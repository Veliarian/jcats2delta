/**
 * GeoJSON & NVG (NATO Vector Graphics / DELTA Monitor) tactical overlay parsers.
 */

import { resolveColor } from './cacxParser.js';

function swapLonLat(coords) {
  return coords
    .filter((c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]))
    .map((c) => [c[1], c[0]]);
}

export function parseGeoJsonOverlay(jsonText, fallbackName = 'GeoJSON Overlay') {
  const data = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
  const rawFeatures =
    data.type === 'FeatureCollection'
      ? data.features || []
      : data.type === 'Feature'
        ? [data]
        : [];

  const features = [];
  let idx = 0;

  for (const f of rawFeatures) {
    const geom = f?.geometry;
    if (!geom) continue;
    const p = f.properties || {};
    const name = p.uniqueDesignation || p.name || p.label || p.title || `Об'єкт #${idx + 1}`;
    const sidc = /^\d{20}$/.test(p.sidc || '') ? p.sidc : null;
    const defaultCol = sidc && sidc[3] === '6' ? '#ef4444' : sidc && sidc[3] === '4' ? '#22c55e' : '#3b82f6';
    const color = resolveColor(p.stroke || p.color || p['marker-color'], defaultCol);
    const fillColor = resolveColor(p.fill || p.fillColor, color);
    const width = Math.max(1, Math.min(8, Number(p['stroke-width'] || p.weight) || 2));

    if (geom.type === 'Point' && Array.isArray(geom.coordinates)) {
      const [lon, lat] = geom.coordinates;
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        features.push({ id: `gj_${++idx}`, kind: 'point', name, color, center: [lat, lon], sidc, props: p });
      }
    } else if (geom.type === 'LineString') {
      const pts = swapLonLat(geom.coordinates || []);
      if (pts.length >= 2) {
        features.push({ id: `gj_${++idx}`, kind: 'line', name, color, fillColor: null, lineStyle: 'solid', width, points: pts, props: p });
      }
    } else if (geom.type === 'MultiLineString') {
      for (const line of geom.coordinates || []) {
        const pts = swapLonLat(line);
        if (pts.length >= 2) {
          features.push({ id: `gj_${++idx}`, kind: 'line', name, color, fillColor: null, lineStyle: 'solid', width, points: pts, props: p });
        }
      }
    } else if (geom.type === 'Polygon') {
      const pts = swapLonLat(geom.coordinates?.[0] || []);
      if (pts.length >= 3) {
        features.push({ id: `gj_${++idx}`, kind: 'polygon', name, color, fillColor, lineStyle: 'solid', width, points: pts, props: p });
      }
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates || []) {
        const pts = swapLonLat(poly?.[0] || []);
        if (pts.length >= 3) {
          features.push({ id: `gj_${++idx}`, kind: 'polygon', name, color, fillColor, lineStyle: 'solid', width, points: pts, props: p });
        }
      }
    }
  }

  return { name: data.name || fallbackName, description: '', format: 'geojson', features };
}

function parseXmlAttrs(s) {
  const out = {};
  const re = /([A-Za-z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(s))) out[m[1]] = m[2];
  return out;
}

function parseStyleProp(styleStr, key) {
  const m = (styleStr || '').match(new RegExp(`${key}\\s*:\\s*([^;]+)`, 'i'));
  return m ? m[1].trim() : '';
}

function parseNvgPoints(ptsStr) {
  const pts = [];
  for (const pair of (ptsStr || '').trim().split(/\s+/)) {
    const [lonStr, latStr] = pair.split(',');
    const lon = parseFloat(lonStr);
    const lat = parseFloat(latStr);
    if (Number.isFinite(lat) && Number.isFinite(lon)) pts.push([lat, lon]);
  }
  return pts;
}

export function parseNvgOverlay(xmlText, fallbackName = 'NVG Overlay') {
  const features = [];
  let idx = 0;

  // <point> / <ns2:point>
  const ptRe = /<(?:[a-z0-9]+:)?point\b([^>]*)(?:\/>|>[\s\S]*?<\/(?:[a-z0-9]+:)?point>)/gi;
  let m;
  while ((m = ptRe.exec(xmlText))) {
    const a = parseXmlAttrs(m[1]);
    const lon = parseFloat(a.x);
    const lat = parseFloat(a.y);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const rawSym = (a.symbol || '').replace(/^app6[a-z]?:/i, '');
    const sidc = /^\d{20}$/.test(rawSym) ? rawSym : null;
    const col = resolveColor(parseStyleProp(a.style, 'stroke'), sidc?.[3] === '6' ? '#ef4444' : '#3b82f6');
    features.push({
      id: `nvg_${++idx}`,
      kind: 'point',
      name: a.label || `NVG #${idx}`,
      color: col,
      center: [lat, lon],
      sidc,
      props: { uri: a.uri || '' },
    });
  }

  // <polyline> and <polygon>
  const shapeRe = /<(?:[a-z0-9]+:)?(polyline|polygon|corridor)\b([^>]*)(?:\/>|>[\s\S]*?<\/(?:[a-z0-9]+:)?\1>)/gi;
  while ((m = shapeRe.exec(xmlText))) {
    const tag = m[1].toLowerCase();
    const a = parseXmlAttrs(m[2]);
    const pts = parseNvgPoints(a.points);
    if (pts.length < 2) continue;
    const isPoly = tag === 'polygon';
    const color = resolveColor(parseStyleProp(a.style, 'stroke'), '#3b82f6');
    const fill = resolveColor(parseStyleProp(a.style, 'fill'), color);
    features.push({
      id: `nvg_${++idx}`,
      kind: isPoly ? 'polygon' : 'line',
      name: a.label || `NVG ${tag} #${idx}`,
      color,
      fillColor: isPoly ? fill : null,
      lineStyle: 'solid',
      width: Math.max(1, Math.min(8, parseFloat(parseStyleProp(a.style, 'stroke-width')) || 2)),
      points: pts,
      props: { uri: a.uri || '' },
    });
  }

  // <circle>
  const circRe = /<(?:[a-z0-9]+:)?circle\b([^>]*)(?:\/>|>[\s\S]*?<\/(?:[a-z0-9]+:)?circle>)/gi;
  while ((m = circRe.exec(xmlText))) {
    const a = parseXmlAttrs(m[1]);
    const lon = parseFloat(a.cx ?? a.x);
    const lat = parseFloat(a.cy ?? a.y);
    const r = parseFloat(a.r ?? a.radius);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(r)) continue;
    const color = resolveColor(parseStyleProp(a.style, 'stroke'), '#3b82f6');
    features.push({
      id: `nvg_${++idx}`,
      kind: 'circle',
      name: a.label || `Зона (R=${Math.round(r)} м)`,
      color,
      fillColor: color,
      lineStyle: 'solid',
      width: 2,
      center: [lat, lon],
      radiusM: r,
      props: { uri: a.uri || '' },
    });
  }

  return { name: fallbackName, description: '', format: 'nvg', features };
}
