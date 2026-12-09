/**
 * Routes for Remote Session / Screen Control (SSE client hub & commands).
 */

import { sendJson, readJsonBody } from '../httpUtils.js';

export async function handleClientRoutes(req, res, pathname, { clientHub }, urlObj) {
  if (req.method === 'GET' && pathname === '/api/clients/stream') {
    const url = urlObj || new URL(req.url, 'http://localhost');
    const id = url.searchParams.get('id') || '';
    const name = url.searchParams.get('name') || '';
    const ip = req.socket?.remoteAddress || '';
    clientHub.addSseClient({ id, name, ip, res });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/clients') {
    sendJson(res, 200, {
      clients: clientHub.listClients(),
      pinRequired: Boolean(clientHub.adminPin),
    });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/clients/state') {
    const body = await readJsonBody(req);
    clientHub.updateClient(body.id, body);
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/clients/command') {
    const body = await readJsonBody(req);
    if (!clientHub.checkPin(body.pin)) {
      sendJson(res, 403, { error: 'Невірний PIN-код адміністратора' });
      return true;
    }
    const result = clientHub.sendCommand(body);
    sendJson(res, 200, result);
    return true;
  }

  return false;
}
