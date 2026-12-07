/**
 * Unit tests for replay timeline builder and continuous 60 FPS replay interpolation engine.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseDatorg } from '../src/parsers/datorg.js';
import { parseAllDatspotSnapshots } from '../src/parsers/datspot.js';
import { parseDateventTimeline } from '../src/parsers/datevent/index.js';
import { createMappingResolver } from '../src/symbology/defaultMappings.js';
import { buildReplayTimeline } from '../src/timeline/timelineBuilder.js';
import { evaluateTimelineAt, formatSimClock } from '../public/js/replay/replayEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGS_DIR = path.resolve(__dirname, '..', '..', 'jcats-logs');

export async function runReplayTests() {
  const org = parseDatorg(fs.readFileSync(path.join(LOGS_DIR, 'test1_datorg0000.dat'), 'utf8'));
  const snaps = parseAllDatspotSnapshots(fs.readFileSync(path.join(LOGS_DIR, 'test1_datspot0000.dat'), 'utf8'), { datorg: org });
  const evTl = parseDateventTimeline(fs.readFileSync(path.join(LOGS_DIR, 'test1_datevent0000.dat'), 'utf8'), snaps[snaps.length - 1].coordTransform);

  const tl = buildReplayTimeline({
    snapshots: snaps,
    eventTimeline: evTl,
    resolveMapping: createMappingResolver(),
    options: { hideMountedPassengers: true, includeAggregated: false, friendlyObserverSides: [2, 3] },
  });

  assert.equal(tl.clocks.length, 26);
  assert.equal(tl.entityCount, 627);
  assert.ok(tl.movingCount >= 30);

  const fStart = evaluateTimelineAt(tl, 0, { fogOfWarMode: 'ground_truth', showTrails: true, showCombatFx: true });
  assert.equal(fStart.counts.destroyed, 0);
  assert.equal(fStart.trails.length, 0);

  const fEarlyKill = evaluateTimelineAt(tl, 0.12, { fogOfWarMode: 'ground_truth', showTrails: true, showCombatFx: true });
  assert.equal(fEarlyKill.counts.destroyed, 1);
  assert.ok(fEarlyKill.activeEffects.some((e) => e.kind === 'kill' && e.targetId === '45931'));
  assert.ok(fEarlyKill.activeEffects.some((e) => e.kind === 'fire'));

  const fMid = evaluateTimelineAt(tl, 12.5, { fogOfWarMode: 'ground_truth', showTrails: true, showCombatFx: true, trailWindowMin: 3 });
  assert.ok(fMid.trails.length > 15);
  // Sliding-window trails: killed unit at t=0.11 must have no stale trail left at t=12.5
  assert.equal(fMid.trails.some((tr) => tr.unitId === '45931'), false, 'Stale trails of long-destroyed units must fade away');
  for (const pt of fMid.trails[0].points) {
    assert.ok(pt.length === 3 && pt[2] >= 0 && pt[2] <= 1, 'Trail points must carry monotonic fade ratios in [0, 1]');
  }
  const movingEnt = tl.entities.find(
    (e) => e.moved && e.frames && e.frames[12] && e.frames[13] && Math.abs(e.frames[12][0] - e.frames[13][0]) > 0.0005
  );
  assert.ok(movingEnt);
  const midItem = fMid.items.find((i) => i.unitId === movingEnt.unitId);
  const expectedMidLat = (movingEnt.frames[12][0] + movingEnt.frames[13][0]) / 2;
  assert.ok(Math.abs(midItem.lat - expectedMidLat) < 1e-6);

  const fowT0 = evaluateTimelineAt(tl, 0, { fogOfWarMode: 'ever_spotted' });
  const fowT25 = evaluateTimelineAt(tl, 25, { fogOfWarMode: 'ever_spotted' });
  assert.equal(fowT0.counts.hostile, 0);
  assert.ok(fowT25.counts.hostile > 150);
  assert.equal(formatSimClock(12.5), 'T+12:30');

  console.log(`✓ [replay.test.js] 26 clocks, ${tl.movingCount} trajectories, midpoint interpolation, FX & dynamic FoW verified`);
}
