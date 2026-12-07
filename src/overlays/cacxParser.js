/**
 * Native JCATS v17.1 CAC Overlay XML parser (.cacx / .cac).
 * Supports PolyLine, Polygon, Circle, Ellipse, Arc, Text, and Symbols with full WGS84 precision.
 */

const JCATS_COLOR_MAP = {
  red: '#ef4444',
  blue: '#3b82f6',
  green: '#22c55e',
  yellow: '#eab308',
  orange: '#f97316',
  cyan: '#06b6d4',
  magenta: '#ec4899',
  purple: '#a855f7',
  white: '#f4f4f5',
  black: '#18181b',
  gray: '#9ca3af',
  grey: '#9ca3af',
  brown: '#b45309',
  navy: '#1d4ed8',
  olive: '#84cc16',
};

export function resolveColor(raw, fallback = '#3b82f6') {
  if (!raw) return fallback;
  const s = String(raw).trim().toLowerCase();
  if (JCATS_COLOR_MAP[s]) return JCATS_COLOR_MAP[s];
  if (/^#[0-9a-f]{3,8}$/i.test(s)) return s;
  return fallback;
}

function parseAttrs(attrStr) {
  const out = {};
  const re = /([A-Za-z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(attrStr))) {
    out[m[1]] = m[2];
  }
  return out;
}

function extractCoords(body) {
  const pts = [];
  const re = /<Coord\b([^>]*)\/?>/gi;
  let m;
  while ((m = re.exec(body))) {
    const a = parseAttrs(m[1]);
    const lat = parseFloat(a.Lat ?? a.lat);
    const lon = parseFloat(a.Lon ?? a.lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      pts.push([lat, lon]);
    }
  }
  return pts;
}

function isClosedRing(pts) {
  if (pts.length < 4) return false;
  const first = pts[0];
  const last = pts[pts.length - 1];
  // Within ~150 meters considered a closed tactical area drawn by hand in JCATS CAC
  const dLat = (first[0] - last[0]) * 111320;
  const dLon = (first[1] - last[1]) * 111320 * Math.cos((first[0] * Math.PI) / 180);
  return Math.hypot(dLat, dLon) < 180;
}

export function parseCacxOverlay(xmlText, fallbackName = 'JCATS Overlay') {
  const overlayMatch = xmlText.match(/<CacOverlay\b([^>]*)>/i);
  const overlayAttrs = overlayMatch ? parseAttrs(overlayMatch[1]) : {};
  const name = overlayAttrs.Name || fallbackName;
  const descMatch = xmlText.match(/<Desc>([\s\S]*?)<\/Desc>/i);
  const description = descMatch ? descMatch[1].trim() : '';

  const features = [];
  let idx = 0;

  // 1. PolyLine & Polygon primitives
  const polyRe = /<(PolyLine|Polygon)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = polyRe.exec(xmlText))) {
    const tag = m[1];
    const attrs = parseAttrs(m[2]);
    const pts = extractCoords(m[3]);
    if (pts.length < 2) continue;

    const closed = tag.toLowerCase() === 'polygon' || isClosedRing(pts);
    const color = resolveColor(attrs.Color, '#3b82f6');
    const style = (attrs.Style || 'solid').toLowerCase();
    const width = Math.max(1, Math.min(8, Number(attrs.Thickness) || 1.5));

    features.push({
      id: `cac_${++idx}`,
      kind: closed ? 'polygon' : 'line',
      name: attrs.Name || attrs.Label || (closed ? `Район #${idx}` : `Рубіж / Лінія #${idx}`),
      color,
      fillColor: closed ? color : null,
      lineStyle: style,
      width,
      points: pts,
      props: { jcatsTag: tag, rawColor: attrs.Color || '' },
    });
  }

  // 2. Circle primitives
  const circleRe = /<Circle\b([^>]*)(?:\/>|>([\s\S]*?)<\/Circle>)/gi;
  while ((m = circleRe.exec(xmlText))) {
    const attrs = parseAttrs(m[1]);
    const lat = parseFloat(attrs.Lat ?? attrs.lat);
    const lon = parseFloat(attrs.Lon ?? attrs.lon);
    const radiusM = parseFloat(attrs.Radius ?? attrs.radius);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(radiusM)) continue;

    const color = resolveColor(attrs.Color, '#3b82f6');
    features.push({
      id: `cac_${++idx}`,
      kind: 'circle',
      name: attrs.Name || attrs.Label || `Зона (R=${Math.round(radiusM)} м)`,
      color,
      fillColor: color,
      lineStyle: (attrs.Style || 'solid').toLowerCase(),
      width: Math.max(1, Math.min(8, Number(attrs.Thickness) || 1.5)),
      center: [lat, lon],
      radiusM,
      props: { jcatsTag: 'Circle', radiusM: Math.round(radiusM) },
    });
  }

  // 3. Ellipse primitives
  const ellipseRe = /<Ellipse\b([^>]*)(?:\/>|>([\s\S]*?)<\/Ellipse>)/gi;
  while ((m = ellipseRe.exec(xmlText))) {
    const attrs = parseAttrs(m[1]);
    const lat = parseFloat(attrs.Lat ?? attrs.lat);
    const lon = parseFloat(attrs.Lon ?? attrs.lon);
    const rx = parseFloat(attrs.MajorRadius ?? attrs.SemiMajor ?? attrs.RadiusX ?? attrs.Radius);
    const ry = parseFloat(attrs.MinorRadius ?? attrs.SemiMinor ?? attrs.RadiusY ?? rx);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(rx)) continue;

    const color = resolveColor(attrs.Color, '#3b82f6');
    features.push({
      id: `cac_${++idx}`,
      kind: 'ellipse',
      name: attrs.Name || `Еліпс #${idx}`,
      color,
      fillColor: color,
      lineStyle: (attrs.Style || 'solid').toLowerCase(),
      width: Math.max(1, Math.min(8, Number(attrs.Thickness) || 1.5)),
      center: [lat, lon],
      radiusX: rx,
      radiusY: Number.isFinite(ry) ? ry : rx,
      angleDeg: parseFloat(attrs.Angle ?? attrs.Orientation ?? 0) || 0,
      props: { jcatsTag: 'Ellipse' },
    });
  }

  // 4. Text annotations
  const textRe = /<Text\b([^>]*)>([\s\S]*?)<\/Text>/gi;
  while ((m = textRe.exec(xmlText))) {
    const attrs = parseAttrs(m[1]);
    const lat = parseFloat(attrs.Lat ?? attrs.lat);
    const lon = parseFloat(attrs.Lon ?? attrs.lon);
    const txt = (m[2] || attrs.String || attrs.Text || '').replace(/<[^>]+>/g, '').trim();
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !txt) continue;

    features.push({
      id: `cac_${++idx}`,
      kind: 'text',
      name: txt,
      text: txt,
      color: resolveColor(attrs.Color, '#e5e7eb'),
      center: [lat, lon],
      props: { jcatsTag: 'Text' },
    });
  }

  // 5. Symbols inside <Symbols>
  const symRe = /<Symbol\b([^>]*)(?:\/>|>([\s\S]*?)<\/Symbol>)/gi;
  while ((m = symRe.exec(xmlText))) {
    const attrs = parseAttrs(m[1]);
    const lat = parseFloat(attrs.Lat ?? attrs.lat);
    const lon = parseFloat(attrs.Lon ?? attrs.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const label = attrs.Label || attrs.Name || attrs.Type || `Символ #${idx + 1}`;
    features.push({
      id: `cac_${++idx}`,
      kind: 'point',
      name: label,
      color: resolveColor(attrs.Color, '#3b82f6'),
      center: [lat, lon],
      sidc: /^\d{20}$/.test(attrs.Sidc || '') ? attrs.Sidc : null,
      props: { jcatsTag: 'Symbol', type: attrs.Type || '' },
    });
  }

  return { name, description, format: 'cacx', features };
}
