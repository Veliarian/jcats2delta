/**
 * Routes for Delta layer UUID4 profiles and persistent app configuration.
 */

import { sendJson, readJsonBody } from '../httpUtils.js';

export async function handleProfileRoutes(req, res, pathname, { store }) {
  if (req.method === 'POST' && pathname === '/api/profiles') {
    const body = await readJsonBody(req);
    const active = store.setActiveProfile(body.name || 'default');
    sendJson(res, 200, {
      activeProfile: active,
      profiles: store.listProfiles(),
      profileStats: store.getProfileStats(),
    });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/profiles/reset') {
    const body = await readJsonBody(req);
    const name = store.resetProfile(body.name || store.getActiveProfile());
    sendJson(res, 200, {
      reset: name,
      profileStats: store.getProfileStats(),
    });
    return true;
  }

  if (req.method === 'PUT' && pathname === '/api/config') {
    const body = await readJsonBody(req);
    sendJson(res, 200, store.updateConfig(body));
    return true;
  }

  return false;
}
