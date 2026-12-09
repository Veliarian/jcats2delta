/**
 * Hardening & edge-case tests:
 *  - Auto-detection of FoW observer sides when Side 1 = Friend / Side 2 = Hostile
 *  - Prefix-matched multi-part log discovery & stitching (0000 + 0001) without cross-scenario bleed
 *  - Streaming datevent parser equivalence with in-memory parser
 *  - CSV comma resilience in datspot unit names
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseDatorg } from '../src/parsers/datorg.js';
import { parseDatspot, parseAllDatspotSnapshots, createDatspotProcessor } from '../src/parsers/datspot.js';
import {
  parseDatevent,
  parseDateventFromFiles,
  parseDateventTimeline,
  parseDateventTimelineFromFiles,
} from '../src/parsers/datevent/index.js';
import { createMappingResolver } from '../src/symbology/defaultMappings.js';
import { runPipeline, inferFriendlyObserverSides } from '../src/pipeline/filterAndTransform.js';
import { buildReplayTimeline } from '../src/timeline/timelineBuilder.js';
import { evaluateTimelineAt } from '../public/js/replay/replayEngine.js';
import { SessionManager } from '../src/server/sessionManager.js';
import { StateStore } from '../src/storage/stateStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGS_DIR = path.resolve(__dirname, '..', '..', 'jcats-logs');

export async function runHardeningTests() {
  // 1. Comma inside unitName in 24-col datspot
  const commaRow = '0,2,2,9001,BTR-80A, 1st Plt,BTR-80A,310,1,0,0,70.1234,35.5678,0.310,N491535,E0272327,0,,45,180,,100,1,1,VEHICLES\\BTR';
  const parsedComma = parseDatspot(commaRow);
  assert.equal(parsedComma.entities.length, 1);
  const ce = parsedComma.entities[0];
  assert.equal(ce.unitName, 'BTR-80A, 1st Plt');
  assert.equal(ce.unitType, 'BTR-80A');
  assert.equal(ce.platClass, 310);
  assert.equal(ce.speed, 45);
  assert.equal(ce.direction, 180);
  assert.equal(ce.hasCoords, true);
  assert.equal(ce.symbol, 'VEHICLES\\BTR');

  // 2. Reversed sides (Side 1 = UKRAINE blue, Side 2 = OPFOR red) -> auto-detect Side 1 as FoW observer
  const reversedOrg = parseDatorg(
    ' 1UKRAINE      1CO1          1TF1         blue        N\n' +
    ' 2OPFOR        1RED1         1TF1         red         N\n'
  );
  const reversedSpot =
    '0,1,1,1001,BTR_BLUE,BTR-80A,310,1,0,0,70.0,35.0,0.3,N491500,E0272000,0,,0,0,,100,1,1,VEHICLES\\BTR\n' +
    '0,2,1,2001,TANK_RED,T-80,500,1,0,0,71.0,35.0,0.3,N491510,E0272100,0,,0,0,,100,1,1,VEHICLES\\T80\n';
  const snapsRev = parseAllDatspotSnapshots(reversedSpot, { datorg: reversedOrg });
  const obsSides = inferFriendlyObserverSides(snapsRev[0].entities);
  assert.deepEqual(obsSides, [1], 'Must auto-detect Side 1 as friendly observer when Side 1 is blue');

  // Under FoW without AQ, Side 2 (OPFOR) should be hidden while Side 1 (UKRAINE) stays visible
  const revPipe = runPipeline({
    snapshot: snapsRev[0],
    eventData: { intelByTarget: {}, damageByTarget: {}, stats: {} },
    resolveMapping: createMappingResolver(),
    options: { fogOfWarMode: 'ever_spotted' },
  });
  assert.equal(revPipe.items.length, 1);
  assert.equal(revPipe.items[0].unitId, '1001');
  assert.equal(revPipe.items[0].identity, '3');

  const revTl = buildReplayTimeline({
    snapshots: snapsRev,
    eventTimeline: null,
    resolveMapping: createMappingResolver(),
  });
  assert.equal(revTl.entities.find((e) => e.unitId === '1001').identity, '3');
  assert.equal(revTl.entities.find((e) => e.unitId === '2001').identity, '6');

  // 3. Streaming datevent matches in-memory parse identically
  const evPath = path.join(LOGS_DIR, 'test1_datevent0000.dat');
  if (fs.existsSync(evPath)) {
    const evText = fs.readFileSync(evPath, 'utf8');
    const memSum = parseDatevent(evText, { maxClock: 25 });
    const strSum = await parseDateventFromFiles([evPath], { maxClock: 25 });
    assert.deepEqual(strSum.stats, memSum.stats);

    const memTl = parseDateventTimeline(evText);
    const strTl = await parseDateventTimelineFromFiles([evPath]);
    assert.deepEqual(strTl.stats, memTl.stats);
    assert.equal(strTl.combatEvents.length, memTl.combatEvents.length);
  }

  // 4. Multi-part prefix discovery (0000 + 0001) & isolation from older scenario in same dir
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jcats2delta-parts-'));
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'jcats2delta-st-'));
  try {
    // Older scenario file (should NOT be mixed with newer scenB)
    const oldOrg = path.join(tmpDir, 'scenA_datorg0000.dat');
    fs.writeFileSync(oldOrg, ' 1OLD_RED      1F1           1TF1         red         N\n');
    const oldTime = new Date(Date.now() - 60_000);
    fs.utimesSync(oldOrg, oldTime, oldTime);

    // Newer 2-part scenario scenB (0000 + 0001)
    fs.writeFileSync(path.join(tmpDir, 'scenB_datorg0000.dat'), ' 1UKRAINE      1CO1          1TF1         blue        N\n');
    fs.writeFileSync(
      path.join(tmpDir, 'scenB_datspot0000.dat'),
      '0,1,1,1001,U1,BTR-80A,310,1,0,0,70.0,35.0,0.3,N491500,E0272000,0,,0,0,,100,1,1,VEHICLES\\BTR\n'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'scenB_datspot0001.dat'),
      '1,1,1,1001,U1,BTR-80A,310,1,0,0,70.5,35.2,0.3,N491505,E0272020,0,,30,45,,99,1,1,VEHICLES\\BTR\n'
    );

    const session = new SessionManager({ store: new StateStore(tmpData), importDir: tmpDir, defaultLogsDir: tmpDir });
    session.loadFromDefaultDir('import');
    assert.equal(session.files.datorg.name, 'scenB_datorg0000.dat', 'Must match scenB prefix, not older scenA');
    assert.equal(session.availableClocks.length, 2, 'Must stitch 0000 and 0001 parts seamlessly');
    assert.deepEqual(session.availableClocks.map((c) => c.clock), [0, 1]);

    // 4b. Huge-datspot streaming load path (forced via threshold): no giant string, decimated clocks,
    //     nearest-clock snapshot lookup, and identical entities for retained clocks.
    const many = [];
    for (let c = 0; c < 20; c++) {
      many.push(`${c},1,1,1001,U1,BTR-80A,310,1,0,0,70.0,35.0,0.3,N491500,E0272000,0,,0,0,,100,1,1,VEHICLES\\BTR`);
    }
    fs.writeFileSync(path.join(tmpDir, 'scenC_datorg0000.dat'), ' 1UKRAINE      1CO1          1TF1         blue        N\n');
    fs.writeFileSync(path.join(tmpDir, 'scenC_datspot0000.dat'), many.join('\n') + '\n');
    const future = new Date(Date.now() + 10000);
    fs.utimesSync(path.join(tmpDir, 'scenC_datspot0000.dat'), future, future);

    const streamed = new SessionManager({ store: new StateStore(tmpData), importDir: tmpDir, defaultLogsDir: tmpDir });
    streamed.streamLoadThresholdBytes = 1;
    streamed.streamLoadMaxSnapshots = 5;
    streamed.loadFromDefaultDir('import');
    assert.equal(streamed.files.datspot.name, 'scenC_datspot0000.dat');
    assert.equal(streamed.files.datspot.text, null, 'Streamed load must not keep raw text');
    const kept = streamed.availableClocks.map((c) => c.clock);
    assert.equal(kept.length, 5);
    assert.equal(kept[0], 0);
    assert.equal(kept[kept.length - 1], 19);
    assert.equal(streamed.getSnapshot().clock, 19);
    const near = streamed.getSnapshot(10);
    assert.ok(near && kept.includes(near.clock), 'Missing clock must snap to nearest retained snapshot');
    assert.equal(near.entities.length, 1);
    assert.equal(streamed.getAllSnapshots().length, 5);

    // 4c. Calling loadFromDefaultDir twice on the same directory reuses cached snapshots
    const prevCacheRef = streamed.snapshotCache;
    streamed.loadFromDefaultDir('import');
    assert.equal(streamed.snapshotCache, prevCacheRef, 'Second loadFromDefaultDir on same folder must reuse snapshotCache');

    // 4d. createDatspotProcessor adaptive maxTotalRows cap
    const proc = createDatspotProcessor({ maxSnapshots: 180, recentFullCount: 4, maxTotalRows: 120 });
    for (let c = 0; c < 30; c++) {
      for (let u = 1; u <= 10; u++) {
        proc.feed(`${c},1,1,${1000 + u},U${u},BTR-80A,310,1,0,0,70.0,35.0,0.3,N491500,E0272000,0,,0,0,,100,1,1,VEHICLES\\BTR`);
      }
    }
    const capped = proc.flush();
    assert.ok(capped.availableClocks.length <= 12, `Expected <= 12 snapshots for 10 rows/clock with maxTotalRows=120, got ${capped.availableClocks.length}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(tmpData, { recursive: true, force: true });
  }

  // 5. JCATS Appendix A target-only casualty events (EM minefield, CON controller, EW wounds) + BC BREACH
  const padLine = (parts) => {
    const buf = new Array(258).fill(' ');
    for (const [start, text] of parts) {
      for (let i = 0; i < text.length && start + i < 258; i++) buf[start + i] = text[i];
    }
    return buf.join('');
  };
  const emLine = padLine([
    [0, 'EM '],
    [3, '    7.45'],
    [17, 'KK '],
    [82, 'MINEFIELD   '],
    [106, ' 1 2 1'],
    [112, ' 28001'],
    [118, 'T-80_28001  '],
    [168, '  64.031  38.687   0.333'],
    [246, '     4'],
  ]);
  const breachLine = padLine([
    [0, 'BC '],
    [3, '    9.10'],
    [82, 'BREACH      '],
    [168, '  64.031  38.687   0.333'],
    [222, '  20.000   6.000   1.570559999'],
  ]);
  const dummyProj = { project: (x, y) => ({ lat: 49 + y * 0.01, lon: 27 + x * 0.01 }) };
  const mineTl = parseDateventTimeline(`${emLine}\n${breachLine}\n`, dummyProj);
  assert.equal(mineTl.stats.emCount, 1, 'Must parse EM minefield detonation');
  assert.equal(mineTl.combatEvents.length, 1);
  assert.equal(mineTl.combatEvents[0].mine, true);
  assert.equal(mineTl.combatEvents[0].kind, 'kill');
  assert.equal(mineTl.combatEvents[0].targetId, '28001');
  assert.ok(mineTl.damageByTarget.get('28001')?.[0]?.lat != null, 'EM kill must store exact kill-freeze coords');
  assert.equal(mineTl.barriers.length, 1);
  assert.equal(mineTl.barriers[0].type, 'Breach');
  assert.equal(mineTl.barriers[0].category, 'breach');

  const mineSum = parseDatevent(`${emLine}\n`);
  assert.equal(mineSum.damageByTarget['28001']?.worstCode, 'KK', 'Snapshot summary must also record EM minefield kills');

  // 6. Real mine_test/ scenario verification (if present): EM AT/AP mines + ClearLane + MAS/MAE CL breaches
  const mineDir = path.resolve(__dirname, '..', '..', 'mine_test');
  const mineEv = path.join(mineDir, 'mine_test_datevent0000.dat');
  const mineSpot = path.join(mineDir, 'mine_test_datspot0000.dat');
  const mineOrg = path.join(mineDir, 'mine_test_datorg0000.dat');
  if (fs.existsSync(mineEv) && fs.existsSync(mineSpot)) {
    const mOrg = fs.existsSync(mineOrg) ? parseDatorg(fs.readFileSync(mineOrg, 'utf8')) : null;
    const mSnaps = parseAllDatspotSnapshots(fs.readFileSync(mineSpot, 'utf8'), { datorg: mOrg });
    const mTl = await parseDateventTimelineFromFiles([mineEv], mSnaps[mSnaps.length - 1].coordTransform);
    assert.equal(mTl.stats.emCount, 15, 'Real mine_test must parse all 15 EM events');
    assert.equal(mTl.stats.breachCount, 6, 'Real mine_test must parse all 6 MAS/MAE CL lane clearings');
    const mineEvs = mTl.combatEvents.filter((e) => e.mine);
    assert.ok(mineEvs.some((e) => e.munition === 'AT MINE' && e.kind === 'kill'));
    const apSup = mineEvs.find((e) => e.t === 0.79 && e.munition === 'AP MINE');
    assert.ok(apSup, 'AP MINE suppression detonation must appear in Battle Log / FX');
    assert.equal(apSup.affectedCount, 10, '10 EM AP MINE SUS rows with same shotSeq must aggregate cleanly into 1 event');
    const breachEvs = mTl.combatEvents.filter((e) => e.kind === 'breach');
    assert.equal(breachEvs.length, 6);
    const breachBarriers = mTl.barriers.filter((b) => b.category === 'breach');
    assert.ok(breachBarriers.length >= 6, 'Real mine_test must produce ClearLane breach corridors');

    // Progressive ClearLane rendering between MAS (3.44) and MAE (4.75) and persistence afterward
    const mBundle = buildReplayTimeline({ snapshots: mSnaps, eventTimeline: mTl, resolveMapping: createMappingResolver() });
    const fMineFow = evaluateTimelineAt(mBundle, 0.63, { fogOfWarMode: 'currently_tracked', impactFxWindowMin: 0.1 });
    assert.ok(
      fMineFow.activeEffects.some((e) => e.mine && e.targetId === '28838'),
      'Mine blast FX (UR-77 MTLB at T=0.61) must remain visible even under strict currently_tracked FoW'
    );
    const fBefore = evaluateTimelineAt(mBundle, 3.0, { fogOfWarMode: 'ground_truth' });
    assert.equal(fBefore.activeBarriers.some((b) => b.category === 'breach'), false);
    const fDuring = evaluateTimelineAt(mBundle, 4.0, { fogOfWarMode: 'ground_truth' });
    assert.ok(fDuring.activeBarriers.some((b) => b.category === 'breach' && b.clearing === true));
    const fAfter = evaluateTimelineAt(mBundle, 13.0, { fogOfWarMode: 'ground_truth' });
    const finishedBreaches = fAfter.activeBarriers.filter((b) => b.category === 'breach' && !b.stub && !b.clearing);
    assert.equal(finishedBreaches.length, 6, 'All 6 ClearLane breach corridors must persist after completion');
  }

  // 7. Aggregated (830) echelon filtering + disaggregated centroid synthesis on battalion logs
  const batDir = path.resolve(__dirname, '..', '..', 'jcats-logs-battalion');
  const batSpot = path.join(batDir, 'kshn_blue_test_datspot0000.dat');
  const batOrg = path.join(batDir, 'kshn_blue_test_datorg0000.dat');
  if (fs.existsSync(batSpot)) {
    const bOrg = fs.existsSync(batOrg) ? parseDatorg(fs.readFileSync(batOrg, 'utf8')) : null;
    const bSnaps = parseAllDatspotSnapshots(fs.readFileSync(batSpot, 'utf8'), { datorg: bOrg });
    const resolve = createMappingResolver();

    // 7a. Battalion + Company only (aggMinEchelon: 15) with centroid synthesis
    const bnCoRes = runPipeline({
      snapshot: bSnaps[0],
      resolveMapping: resolve,
      options: {
        platClasses: [830],
        includeAggregated: true,
        hideEmptyAggregated: true,
        aggMinEchelon: 15,
        synthesizeDisaggregated830: true,
      },
    });
    assert.ok(bnCoRes.items.length >= 18, `Expected >=18 BN+CO units, got ${bnCoRes.items.length}`);
    for (const item of bnCoRes.items) {
      assert.ok(item.echelonTier === '16' || item.echelonTier === '15', `Unexpected tier ${item.echelonTier} for ${item.name}`);
    }
    const synthCo = bnCoRes.items.find((i) => i.name.includes('1 MECH CO BLUE'));
    assert.ok(synthCo && synthCo.synthesizedCoords, 'Disaggregated 1 MECH CO BLUE must appear via subordinate centroid');
    assert.ok(synthCo.lat > 49.0 && synthCo.lon > 27.0, 'Synthesized company centroid must land in operational area');

    // 7b. Exact tier whitelist: Platoon ('14') only
    const pltRes = runPipeline({
      snapshot: bSnaps[0],
      resolveMapping: resolve,
      options: {
        platClasses: [830],
        includeAggregated: true,
        hideEmptyAggregated: true,
        aggAllowedEchelons: ['14'],
        synthesizeDisaggregated830: true,
      },
    });
    assert.ok(pltRes.items.length > 0);
    for (const item of pltRes.items) {
      assert.equal(item.echelonTier, '14', `Expected platoon tier 14 only, got ${item.echelonTier} for ${item.name}`);
    }

    // 7c. Replay timeline tracks movement trajectories of synthesized BN/CO units
    const aggTl = buildReplayTimeline({
      snapshots: bSnaps,
      resolveMapping: resolve,
      options: {
        platClasses: [830],
        includeAggregated: true,
        hideEmptyAggregated: true,
        aggMinEchelon: 15,
        synthesizeDisaggregated830: true,
      },
    });
    assert.ok(aggTl.entityCount >= 18);
    assert.ok(aggTl.movingCount > 0, 'Synthesized CO/BN units must move across replay clocks as their subordinates move');
  }

  console.log('✓ [hardening.test.js] Reversed sides, multi-part prefix stitching, streaming datevent, EM mines, ClearLane, 830 echelons & CSV commas verified');
}
