/**
 * Routes for Live Mode (SMB/local folder polling & SSE stream).
 */

import { sendJson, readJsonBody } from '../httpUtils.js';

export async function handleLiveRoutes(req, res, pathname, { liveWatcher }) {
  if (req.method === 'GET' && pathname === '/api/live/status') {
    sendJson(res, 200, liveWatcher.getStatus());
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/live/scenarios') {
    const body = await readJsonBody(req);
    const result = liveWatcher.listScenarios(body.watchDir || liveWatcher.watchDir);
    sendJson(res, 200, result);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/live/start') {
    const body = await readJsonBody(req);
    const status = await liveWatcher.start({
      watchDir: body.watchDir,
      pollIntervalMs: body.pollIntervalMs,
      scenarioPrefix: body.scenarioPrefix,
    });
    sendJson(res, 200, status);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/live/stop') {
    const status = liveWatcher.stop();
    sendJson(res, 200, status);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/live/poll') {
    const updated = await liveWatcher.pollOnce();
    sendJson(res, 200, { updated, status: liveWatcher.getStatus() });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/live/stream') {
    liveWatcher.addSseClient(res);
    return true;
  }

  return false;
}
