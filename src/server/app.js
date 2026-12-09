/**
 * HTTP Server factory & route dispatcher (zero external dependencies).
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { StateStore } from '../storage/stateStore.js';
import { OverlayStore } from '../overlays/overlayStore.js';
import { loadMilstdCatalog } from '../symbology/catalogLoader.js';
import { SessionManager } from './sessionManager.js';
import { MIME_TYPES, sendJson, serveStatic } from './httpUtils.js';

import { handleFilesRoutes } from './routes/filesRoutes.js';
import { handlePreviewRoutes } from './routes/previewRoutes.js';
import { handleExportRoutes } from './routes/exportRoutes.js';
import { handleMappingRoutes } from './routes/mappingRoutes.js';
import { handleProfileRoutes } from './routes/profileRoutes.js';
import { handleOverlayRoutes } from './routes/overlayRoutes.js';
import { handleLiveRoutes } from './routes/liveRoutes.js';
import { handleClientRoutes } from './routes/clientRoutes.js';
import { LiveWatcher } from '../live/liveWatcher.js';
import { ClientHub } from './clientHub.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

const ROUTE_HANDLERS = [
  handleFilesRoutes,
  handlePreviewRoutes,
  handleExportRoutes,
  handleMappingRoutes,
  handleProfileRoutes,
  handleOverlayRoutes,
  handleLiveRoutes,
  handleClientRoutes,
];

export function createServer({
  dataDir = path.join(PROJECT_ROOT, 'data'),
  publicDir = path.join(PROJECT_ROOT, 'public'),
  importDir = path.join(PROJECT_ROOT, 'import'),
  defaultLogsDir = path.resolve(PROJECT_ROOT, '..', 'jcats-logs'),
  defaultOverlaysDir = path.resolve(PROJECT_ROOT, '..', 'jcats-overlays'),
  adminPin = process.env.JCATS_ADMIN_PIN || '',
} = {}) {
  const milsymbolPath = path.join(PROJECT_ROOT, 'node_modules', 'milsymbol', 'dist', 'milsymbol.js');
  const lucidePath = path.join(PROJECT_ROOT, 'node_modules', 'lucide', 'dist', 'umd', 'lucide.min.js');
  const milstdJsonDir = path.join(PROJECT_ROOT, 'node_modules', 'milstd', 'JSON');

  fs.mkdirSync(importDir, { recursive: true });
  const store = new StateStore(dataDir);
  const overlayStore = new OverlayStore(dataDir, [importDir, defaultOverlaysDir]);
  const session = new SessionManager({ store, importDir, defaultLogsDir });
  const milstdCatalog = loadMilstdCatalog(milstdJsonDir);
  const liveWatcher = new LiveWatcher({ session, store });
  const clientHub = new ClientHub({ adminPin });
  const ctx = { store, overlayStore, session, milstdCatalog, liveWatcher, clientHub };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const pathname = url.pathname;

      // API route dispatch
      for (const handler of ROUTE_HANDLERS) {
        if (await handler(req, res, pathname, ctx)) return;
      }

      // Static & vendor assets
      if (req.method === 'GET') {
        if (pathname === '/' || pathname === '/index.html') {
          return serveStatic(res, path.join(publicDir, 'index.html'), MIME_TYPES['.html']);
        }
        if (pathname === '/vendor/milsymbol.js') {
          return serveStatic(res, milsymbolPath, MIME_TYPES['.js']);
        }
        if (pathname === '/vendor/lucide.min.js') {
          return serveStatic(res, lucidePath, MIME_TYPES['.js']);
        }

        const safeRel = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
        const candidate = path.join(publicDir, safeRel);
        if (candidate.startsWith(publicDir) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          const ext = path.extname(candidate).toLowerCase();
          return serveStatic(res, candidate, MIME_TYPES[ext] || 'application/octet-stream');
        }
      }

      sendJson(res, 404, { error: `Unknown route: ${req.method} ${pathname}` });
    } catch (err) {
      const status = err.statusCode || 500;
      if (status >= 500) console.error('Server error:', err);
      sendJson(res, status, { error: err.message || 'Internal server error' });
    }
  });

  server.on('close', () => {
    liveWatcher.close();
    clientHub.close();
  });

  return server;
}
