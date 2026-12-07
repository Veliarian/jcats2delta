/**
 * KML & KMZ Tactical Overlay parser (JCATS `Export as KML`, OrderExec KML, Google Earth, CPOF).
 * Handles KMZ extraction using Node.js built-in `node:zlib` with zero external dependencies.
 */

import zlib from 'node:zlib';

function extractKmlFromKmz(buffer) {
  // Minimal ZIP central/local file header scan to find first .kml entry
  let offset = 0;
  while (offset + 30 <= buffer.length) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) break;
    const compression = buffer.readUInt16LE(offset + 8);
    const compSize = buffer.readUInt32LE(offset + 18);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const fileName = buffer.slice(offset + 30, offset + 30 + nameLen).toString('utf8');
    const dataStart = offset + 30 + nameLen + extraLen;
    const dataEnd = dataStart + compSize;

    if (fileName.toLowerCase().endsWith('.kml') && compSize > 0 && dataEnd <= buffer.length) {
      const slice = buffer.subarray(dataStart, dataEnd);
      if (compression === 0) return slice.toString('utf8');
      if (compression === 8) return zlib.inflateRawSync(slice).toString('utf8');
    }
    if (compSize === 0) break;
    offset = dataEnd;
  }
  throw new Error('У KMZ-архіві не знайдено файл .kml');
}

function kmlColorToHex(kmlHex, fallback = '#3b82f6') {
  if (!kmlHex) return fallback;
  const clean = kmlHex.trim().replace(/^#/, '');
  if (clean.length === 8) {
    // KML format: aabbggrr
    const bb = clean.slice(2, 4);
    const gg = clean.slice(4, 6);
    const rr = clean.slice(6, 8);
    return `#${rr}${gg}${bb}`;
  }
  if (clean.length === 6) return `#${clean}`;
  return fallback;
}

function stripCdata(s) {
  return (s || '').replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1').trim();
}

function parseTag(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? stripCdata(m[1]) : '';
}

function parseCoordinates(coordText) {
  const pts = [];
  for (const token of (coordText || '').trim().split(/\s+/)) {
    const parts = token.split(',');
    if (parts.length < 2) continue;
    const lon = parseFloat(parts[0]);
    const lat = parseFloat(parts[1]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      pts.push([lat, lon]);
    }
  }
  return pts;
}

function parseStyles(xml) {
  const styles = new Map();
  const styleRe = /<Style\b[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/Style>/gi;
  let m;
  while ((m = styleRe.exec(xml))) {
    const id = `#${m[1]}`;
    const body = m[2];
    const lineBlock = parseTag(body, 'LineStyle');
    const polyBlock = parseTag(body, 'PolyStyle');
    const lineColor = kmlColorToHex(parseTag(lineBlock, 'color'), '');
    const lineWidth = parseFloat(parseTag(lineBlock, 'width')) || 2;
    const fillColor = kmlColorToHex(parseTag(polyBlock, 'color'), '');
    styles.set(id, { color: lineColor || fillColor || '#3b82f6', fillColor: fillColor || lineColor, width: lineWidth });
  }

  const mapRe = /<StyleMap\b[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/StyleMap>/gi;
  while ((m = mapRe.exec(xml))) {
    const id = `#${m[1]}`;
    const normalUrl = m[2].match(/<key>normal<\/key>[\s\S]*?<styleUrl>([^<]+)<\/styleUrl>/i);
    if (normalUrl && styles.has(normalUrl[1].trim())) {
      styles.set(id, styles.get(normalUrl[1].trim()));
    }
  }
  return styles;
}

export function parseKmlOverlay(input, fallbackName = 'KML Overlay', isKmz = false) {
  const xmlText = isKmz && Buffer.isBuffer(input) ? extractKmlFromKmz(input) : String(input || '');
  const docName = parseTag(xmlText, 'name') || fallbackName;
  const styles = parseStyles(xmlText);

  const features = [];
  let idx = 0;

  const pmRe = /<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/gi;
  let m;
  while ((m = pmRe.exec(xmlText))) {
    const pm = m[1];
    const name = parseTag(pm, 'name') || `Об'єкт #${idx + 1}`;
    const description = parseTag(pm, 'description').replace(/<[^>]+>/g, ' ').trim();
    const styleUrl = parseTag(pm, 'styleUrl').trim();

    // Inline <Style> takes priority over shared styleUrl
    const inlineLine = parseTag(parseTag(pm, 'LineStyle'), 'color');
    const inlinePoly = parseTag(parseTag(pm, 'PolyStyle'), 'color');
    const shared = styles.get(styleUrl) || styles.get(`#${styleUrl.replace(/^#/, '')}`) || {};
    const color = inlineLine ? kmlColorToHex(inlineLine) : shared.color || '#3b82f6';
    const fillColor = inlinePoly ? kmlColorToHex(inlinePoly) : shared.fillColor || color;
    const width = Math.max(1, Math.min(8, Number(shared.width) || 2));

    // Polygons
    const polyRe = /<Polygon\b[^>]*>([\s\S]*?)<\/Polygon>/gi;
    let gm;
    let matched = false;
    while ((gm = polyRe.exec(pm))) {
      const outer = parseTag(gm[1], 'outerBoundaryIs') || gm[1];
      const pts = parseCoordinates(parseTag(outer, 'coordinates'));
      if (pts.length >= 3) {
        matched = true;
        features.push({
          id: `kml_${++idx}`,
          kind: 'polygon',
          name,
          color,
          fillColor,
          lineStyle: 'solid',
          width,
          points: pts,
          props: { description },
        });
      }
    }

    // LineStrings
    const lineRe = /<LineString\b[^>]*>([\s\S]*?)<\/LineString>/gi;
    while ((gm = lineRe.exec(pm))) {
      const pts = parseCoordinates(parseTag(gm[1], 'coordinates'));
      if (pts.length >= 2) {
        matched = true;
        features.push({
          id: `kml_${++idx}`,
          kind: 'line',
          name,
          color,
          fillColor: null,
          lineStyle: 'solid',
          width,
          points: pts,
          props: { description },
        });
      }
    }

    // Points
    const ptRe = /<Point\b[^>]*>([\s\S]*?)<\/Point>/gi;
    while ((gm = ptRe.exec(pm))) {
      const pts = parseCoordinates(parseTag(gm[1], 'coordinates'));
      if (pts.length >= 1) {
        matched = true;
        features.push({
          id: `kml_${++idx}`,
          kind: 'point',
          name,
          color,
          center: pts[0],
          props: { description },
        });
      }
    }

    if (!matched) continue;
  }

  return { name: docName, description: '', format: isKmz ? 'kmz' : 'kml', features };
}
