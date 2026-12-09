/**
 * Routes for filtered snapshot preview and full multi-clock replay timeline.
 */

import { sendJson, readJsonBody } from '../httpUtils.js';
import { createMappingResolver } from '../../symbology/defaultMappings.js';
import { runPipeline } from '../../pipeline/filterAndTransform.js';
import { buildReplayTimeline } from '../../timeline/timelineBuilder.js';

export async function handlePreviewRoutes(req, res, pathname, { session, store }) {
  if (req.method === 'POST' && pathname === '/api/preview') {
    const body = await readJsonBody(req);
    const snap = session.getSnapshot(body.clock ?? null);
    if (!snap) {
      sendJson(res, 400, { error: 'Файли JCATS ще не завантажені' });
      return true;
    }

    const ev = await session.getEventData(snap.clock);
    const resolveMapping = createMappingResolver(store.getCustomMappings(), { exerciseType: store.getExerciseType() });
    const result = runPipeline({
      snapshot: snap,
      eventData: ev,
      resolveMapping,
      options: body.options || {},
      fplan: session.fplan,
    });

    sendJson(res, 200, {
      clock: snap.clock,
      items: result.items,
      stats: result.stats,
      uniqueTypes: session.buildUniqueTypesTable(snap),
      eventStats: ev?.stats || null,
    });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/timeline') {
    const body = await readJsonBody(req);
    if (!session.files.datspot) {
      sendJson(res, 400, { error: 'Файли JCATS ще не завантажені' });
      return true;
    }

    const snapshots = session.getAllSnapshots();
    const eventTimeline = await session.getEventTimeline();
    const resolveMapping = createMappingResolver(store.getCustomMappings(), { exerciseType: store.getExerciseType() });
    const bundle = buildReplayTimeline({
      snapshots,
      eventTimeline,
      resolveMapping,
      options: body.options || {},
      fplan: session.fplan,
    });

    sendJson(res, 200, bundle);
    return true;
  }

  return false;
}
