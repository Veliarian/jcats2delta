/**
 * Unit tests for Delta GeoJSON & NVG exporters, SIDC coverage, and UUID4 persistence.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseDatorg } from '../src/parsers/datorg.js';
import { parseDatspot } from '../src/parsers/datspot.js';
import { parseDatevent } from '../src/parsers/datevent/index.js';
import { createMappingResolver } from '../src/symbology/defaultMappings.js';
import { runPipeline } from '../src/pipeline/filterAndTransform.js';
import { exportDeltaGeoJson } from '../src/exporters/geojsonExporter.js';
import { exportDeltaNvg } from '../src/exporters/nvgExporter.js';
import { StateStore } from '../src/storage/stateStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGS_DIR = path.resolve(__dirname, '..', '..', 'jcats-logs');
const UUID4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SIDC20_RE = /^\d{20}$/;
const DELTA_DT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

export async function runExporterTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jcats2delta-test-'));
  try {
    const store = new StateStore(tmpDir);
    const org = parseDatorg(fs.readFileSync(path.join(LOGS_DIR, 'test1_datorg0000.dat'), 'utf8'));
    const spotText = fs.readFileSync(path.join(LOGS_DIR, 'test1_datspot0000.dat'), 'utf8');
    const ev = parseDatevent(fs.readFileSync(path.join(LOGS_DIR, 'test1_datevent0000.dat'), 'utf8'), { maxClock: 25 });
    const resolve = createMappingResolver();

    const snap0 = parseDatspot(spotText, { datorg: org, targetClock: 0 });
    const snap25 = parseDatspot(spotText, { datorg: org, targetClock: 25 });

    const baseOpts = { hideMountedPassengers: true, includeAggregated: false, simStartIso: '2026-12-02T09:00:00' };
    const p0 = runPipeline({ snapshot: snap0, eventData: ev, resolveMapping: resolve, options: baseOpts });
    const p25 = runPipeline({ snapshot: snap25, eventData: ev, resolveMapping: resolve, options: baseOpts });
    assert.equal(p25.stats.unmappedKeys.length, 0);

    const uuids0 = store.resolveUuids(p0.items.map((i) => i.entityKey), 'unit_test');
    const uuids25 = store.resolveUuids(p25.items.map((i) => i.entityKey), 'unit_test');

    const geo0 = JSON.parse(exportDeltaGeoJson(p0.items, uuids0).content);
    const geo25 = JSON.parse(exportDeltaGeoJson(p25.items, uuids25).content);
    assert.equal(geo25.type, 'FeatureCollection');
    assert.equal(geo25.features.length, 627);

    const byName0 = new Map(geo0.features.map((f) => [f.properties.name, f]));
    let sameUuid = 0;
    let movedInPlace = 0;

    for (const f of geo25.features) {
      assert.match(f.id, UUID4_RE);
      assert.match(f.properties.sidc, SIDC20_RE);
      assert.match(f.properties.observation_datetime, DELTA_DT_RE);
      const [lon, lat] = f.geometry.coordinates;
      assert.ok(lon > 26 && lon < 29);
      assert.ok(lat > 48 && lat < 50.5);
      const prev = byName0.get(f.properties.name);
      if (prev && prev.id === f.id) {
        sameUuid++;
        if (Math.abs(prev.geometry.coordinates[0] - lon) > 0.0001 || Math.abs(prev.geometry.coordinates[1] - lat) > 0.0001) {
          movedInPlace++;
        }
      }
    }
    assert.equal(sameUuid, 627);
    assert.ok(movedInPlace > 30);

    // NVG FoW export
    const pFow = runPipeline({
      snapshot: snap25,
      eventData: ev,
      resolveMapping: resolve,
      options: { ...baseOpts, fogOfWarMode: 'ever_spotted', friendlyObserverSides: [2, 3], useLastSpottedCoords: true },
    });
    const nvgRes = exportDeltaNvg(pFow.items, uuids25);
    assert.ok(nvgRes.content.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'));
    assert.ok(nvgRes.content.includes('xmlns:ns2="https://tide.act.nato.int/schemas/2012/10/nvg"'));
    assert.ok(!nvgRes.content.includes('<ns2:nvg version='));
    assert.equal(nvgRes.featureCount, pFow.items.length);

    console.log(`✓ [exporters.test.js] GeoJSON (${geo25.features.length} features, ${movedInPlace} moved in-place) & NVG (${nvgRes.featureCount} pts) verified`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
