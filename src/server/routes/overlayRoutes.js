/**
 * REST routes for managing, uploading, toggling, and exporting Tactical Overlays.
 */

import { sendJson, readJsonBody } from '../httpUtils.js';
import { exportOverlayToGeoJson } from '../../overlays/index.js';

export async function handleOverlayRoutes(req, res, pathname, { overlayStore }) {
  if (req.method === 'GET' && pathname === '/api/overlays') {
    sendJson(res, 200, {
      overlays: overlayStore.list(),
      hasDefaultOverlaysDir: overlayStore.hasDefaultDir(),
    });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/overlays/load-default') {
    const loaded = overlayStore.loadFromDefaultDir();
    sendJson(res, 200, {
      loadedCount: loaded.length,
      overlays: overlayStore.list(),
    });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/overlays/upload') {
    const body = await readJsonBody(req);
    const items = Array.isArray(body.files) ? body.files : body.filename ? [body] : [];
    if (items.length === 0) {
      sendJson(res, 400, { error: 'Не передано файлів оверлеїв' });
      return true;
    }

    const created = [];
    for (const item of items) {
      if (!item.filename || item.content == null) continue;
      const buf =
        item.encoding === 'base64'
          ? Buffer.from(item.content, 'base64')
          : Buffer.from(String(item.content), 'utf8');
      created.push(overlayStore.add(item.filename, buf));
    }

    sendJson(res, 200, {
      created,
      overlays: overlayStore.list(),
    });
    return true;
  }

  const patchMatch = pathname.match(/^\/api\/overlays\/([^/]+)$/);
  if (patchMatch) {
    const id = decodeURIComponent(patchMatch[1]);
    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      const updated = overlayStore.update(id, body);
      if (!updated) {
        sendJson(res, 404, { error: 'Оверлей не знайдено' });
        return true;
      }
      sendJson(res, 200, { overlay: updated, overlays: overlayStore.list() });
      return true;
    }
    if (req.method === 'DELETE') {
      const ok = overlayStore.remove(id);
      if (!ok) {
        sendJson(res, 404, { error: 'Оверлей не знайдено' });
        return true;
      }
      sendJson(res, 200, { deleted: id, overlays: overlayStore.list() });
      return true;
    }
  }

  const expMatch = pathname.match(/^\/api\/overlays\/([^/]+)\/export-geojson$/);
  if (req.method === 'GET' && expMatch) {
    const id = decodeURIComponent(expMatch[1]);
    const ovl = overlayStore.get(id);
    if (!ovl) {
      sendJson(res, 404, { error: 'Оверлей не знайдено' });
      return true;
    }
    const geojson = exportOverlayToGeoJson(ovl);
    const body = JSON.stringify(geojson, null, 2);
    const slug = (ovl.name || 'overlay').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const filename = `${slug}_delta.geojson`;
    res.writeHead(200, {
      'Content-Type': 'application/geo+json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    });
    res.end(body);
    return true;
  }

  return false;
}
