/**
 * Routes for session status and loading/uploading JCATS log files.
 */

import { sendJson, readJsonBody, readRawBody } from '../httpUtils.js';

export async function handleFilesRoutes(req, res, pathname, { session }) {
  if (req.method === 'GET' && pathname === '/api/state') {
    sendJson(res, 200, await session.getSessionMeta());
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/load-default') {
    let dirId = 'default';
    try {
      const body = await readJsonBody(req);
      if (body?.dir) dirId = String(body.dir);
    } catch {
      // empty body -> default
    }
    session.loadFromDefaultDir(dirId);
    sendJson(res, 200, await session.getSessionMeta());
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/upload') {
    const body = await readJsonBody(req);
    if (!body.datspot?.content && !session.files.datspot) {
      sendJson(res, 400, { error: 'Потрібен хоча б один файл datspot_temp.dat або datspot0000.dat' });
      return true;
    }
    session.loadFiles({
      datspot: body.datspot !== undefined ? body.datspot : undefined,
      datorg: body.datorg !== undefined ? body.datorg : undefined,
      datevent: body.datevent !== undefined ? body.datevent : undefined,
    });
    sendJson(res, 200, await session.getSessionMeta());
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/upload-fplan') {
    const rawName = req.headers['x-filename'] ? String(req.headers['x-filename']) : 'scenario.fplan';
    let filename = rawName;
    try {
      filename = decodeURIComponent(rawName);
    } catch {
      // keep raw
    }
    const buffer = await readRawBody(req);
    if (!buffer || buffer.length === 0) {
      sendJson(res, 400, { error: 'Порожній файл .fplan' });
      return true;
    }
    session.loadFplan({ name: filename, buffer });
    sendJson(res, 200, await session.getSessionMeta());
    return true;
  }

  if (req.method === 'DELETE' && pathname === '/api/fplan') {
    session.clearFplan();
    sendJson(res, 200, await session.getSessionMeta());
    return true;
  }

  return false;
}
