/**
 * Routes for APP-6D symbology catalog and custom JCATS -> SIDC mappings.
 */

import { sendJson, readJsonBody } from '../httpUtils.js';
import { EXACT_MAPPINGS } from '../../symbology/defaultMappings.js';

export async function handleMappingRoutes(req, res, pathname, { store, milstdCatalog }) {
  if (req.method === 'GET' && pathname === '/api/milstd') {
    sendJson(res, 200, milstdCatalog);
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/mappings') {
    sendJson(res, 200, {
      custom: store.getCustomMappings(),
      defaults: EXACT_MAPPINGS,
    });
    return true;
  }

  if (req.method === 'PUT' && pathname === '/api/mappings') {
    const body = await readJsonBody(req);
    if (body.bulk && typeof body.bulk === 'object') {
      store.setMappingsBulk(body.bulk);
    } else if (body.mappingKey) {
      store.setMapping(body.mappingKey, body.entry ?? null);
    }
    sendJson(res, 200, { ok: true, customMappings: store.getCustomMappings() });
    return true;
  }

  return false;
}
