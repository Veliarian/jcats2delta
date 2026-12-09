/**
 * Route for exporting filtered JCATS snapshot to DELTA GeoJSON or NVG XML with UUID4 persistence.
 */

import { sendJson, readJsonBody, makeTimestampSlug } from '../httpUtils.js';
import { createMappingResolver } from '../../symbology/defaultMappings.js';
import { runPipeline } from '../../pipeline/filterAndTransform.js';
import { exportDeltaGeoJson } from '../../exporters/geojsonExporter.js';
import { exportDeltaNvg } from '../../exporters/nvgExporter.js';

export async function handleExportRoutes(req, res, pathname, { session, store }) {
  if (req.method !== 'POST' || pathname !== '/api/export') return false;

  const body = await readJsonBody(req);
  const format = (body.format || 'geojson').toLowerCase();
  const profile = body.profile || store.getActiveProfile();
  const stableUuids = body.stableUuids !== false;
  const includeAltitude = body.includeAltitude !== false;

  const snap = session.getSnapshot(body.clock ?? null);
  if (!snap) {
    sendJson(res, 400, { error: 'Файли JCATS ще не завантажені' });
    return true;
  }

  const ev = await session.getEventData(snap.clock);
  const resolveMapping = createMappingResolver(store.getCustomMappings(), { exerciseType: store.getExerciseType() });
  const { items, stats } = runPipeline({
    snapshot: snap,
    eventData: ev,
    resolveMapping,
    options: body.options || {},
    fplan: session.fplan,
  });

  const uuids = store.resolveUuids(
    items.map((i) => i.entityKey),
    profile,
    { fresh: !stableUuids }
  );

  let exported;
  let mime;
  let ext;
  if (format === 'nvg') {
    exported = exportDeltaNvg(items, uuids);
    mime = 'application/xml; charset=utf-8';
    ext = 'nvg';
  } else {
    exported = exportDeltaGeoJson(items, uuids, { includeAltitude, includeUuids: true });
    mime = 'application/geo+json; charset=utf-8';
    ext = 'geojson';
  }

  const fowSlug = (body.options?.fogOfWarMode || 'ground_truth') === 'ground_truth' ? 'all' : 'fow';
  const safeProfile = String(profile).replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `delta_${safeProfile}_T${snap.clock}m_${fowSlug}_${makeTimestampSlug()}.${ext}`;
  const allWarnings = [...(stats.warnings || []), ...(exported.warnings || [])];

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Content-Length': exported.byteSize,
    'X-Export-Filename': filename,
    'X-Export-Count': String(exported.featureCount),
    'X-Export-Warnings': encodeURIComponent(JSON.stringify(allWarnings)),
  });
  res.end(exported.content);
  return true;
}
