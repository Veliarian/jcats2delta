/**
 * Unit tests for Tactical Overlays (.cacx, .kml, .geojson, .nvg) and full battalion
 * artillery / engineering barriers / kill-freeze / Fog-of-War replay features.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseOverlayFile, exportOverlayToGeoJson } from '../src/overlays/index.js';
import { parseDatorg } from '../src/parsers/datorg.js';
import { parseAllDatspotSnapshots } from '../src/parsers/datspot.js';
import { parseDateventTimeline } from '../src/parsers/datevent/index.js';
import { createMappingResolver } from '../src/symbology/defaultMappings.js';
import { buildReplayTimeline } from '../src/timeline/timelineBuilder.js';
import { evaluateTimelineAt } from '../public/js/replay/replayEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OVERLAYS_DIR = path.resolve(__dirname, '..', '..', 'jcats-overlays');
const BATTALION_DIR = path.resolve(__dirname, '..', '..', 'jcats-logs-battalion');

export async function runOverlayAndBattalionTests() {
  // 1. Real native JCATS .cacx overlay
  const cacxPath = path.join(OVERLAYS_DIR, 'blue_test.cacx');
  if (fs.existsSync(cacxPath)) {
    const ovl = parseOverlayFile('blue_test.cacx', fs.readFileSync(cacxPath));
    assert.equal(ovl.name, 'blue_test');
    assert.equal(ovl.format, 'cacx');
    assert.equal(ovl.featureCount, 12);
    assert.equal(ovl.features.filter((f) => f.kind === 'line').length, 7);
    assert.equal(ovl.features.filter((f) => f.kind === 'polygon').length, 3);
    assert.equal(ovl.features.filter((f) => f.kind === 'circle').length, 2);

    const gj = exportOverlayToGeoJson(ovl);
    assert.equal(gj.type, 'FeatureCollection');
    assert.equal(gj.features.length, 12);
  }

  // 2. KML, GeoJSON, NVG parsers
  const kmlSample = `<?xml version="1.0" encoding="UTF-8"?><kml><Document><name>TestKML</name>
    <Style id="s1"><LineStyle><color>ff0000ff</color><width>3</width></LineStyle></Style>
    <Placemark><name>PL Alpha</name><styleUrl>#s1</styleUrl><LineString><coordinates>27.2,49.2,0 27.3,49.3,0</coordinates></LineString></Placemark>
    <Placemark><name>CP 1</name><Point><coordinates>27.25,49.25,0</coordinates></Point></Placemark>
  </Document></kml>`;
  const kml = parseOverlayFile('plan.kml', kmlSample);
  assert.equal(kml.name, 'TestKML');
  assert.equal(kml.featureCount, 2);
  assert.equal(kml.features[0].color, '#ff0000');

  const gjSample = JSON.stringify({
    type: 'FeatureCollection',
    name: 'DeltaLayer',
    features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [27.2, 49.2] }, properties: { uniqueDesignation: 'ОП-1', sidc: '10031000141211020000' } },
      { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[27.1, 49.1], [27.2, 49.1], [27.2, 49.2], [27.1, 49.1]]] }, properties: { name: 'Зона', stroke: '#ef4444' } },
    ],
  });
  const gjOvl = parseOverlayFile('delta.geojson', gjSample);
  assert.equal(gjOvl.featureCount, 2);
  assert.equal(gjOvl.features[0].sidc, '10031000141211020000');

  const nvgSample = `<ns2:nvg xmlns:ns2="https://tide.act.nato.int/schemas/2012/10/nvg">
    <ns2:point x="27.25" y="49.25" label="КСП" symbol="app6d:10031002161211020000"/>
    <ns2:polyline points="27.2,49.2 27.3,49.3" label="Рубіж" style="stroke:#ef4444;stroke-width:2"/>
  </ns2:nvg>`;
  const nvgOvl = parseOverlayFile('op.nvg', nvgSample);
  assert.equal(nvgOvl.featureCount, 2);
  assert.equal(nvgOvl.features[0].sidc, '10031002161211020000');

  // 3. Full battalion log verification (if present): 0 fallbacks, artillery, barriers, kill-freeze, FoW
  const batSpot = path.join(BATTALION_DIR, 'kshn_blue_test_datspot0000.dat');
  const batOrg = path.join(BATTALION_DIR, 'kshn_blue_test_datorg0000.dat');
  const batEv = path.join(BATTALION_DIR, 'kshn_blue_test_datevent0000.dat');
  if (fs.existsSync(batSpot) && fs.existsSync(batEv)) {
    const datorg = fs.existsSync(batOrg) ? parseDatorg(fs.readFileSync(batOrg, 'utf8')) : null;
    const snaps = parseAllDatspotSnapshots(fs.readFileSync(batSpot, 'utf8'), { datorg });
    const resolve = createMappingResolver();

    // 0 fallback unit types across full battalion
    let fallbacks = 0;
    for (const e of snaps[0].entities) {
      if (resolve(e).source === 'fallback') fallbacks++;
    }
    assert.equal(fallbacks, 0, 'All 108 battalion unit types must have exact verified mappings');

    const evTl = parseDateventTimeline(fs.readFileSync(batEv, 'utf8'), snaps[snaps.length - 1].coordTransform);
    assert.ok(evTl.stats.saCount > 200, 'Expected SA indirect fire launches');
    assert.ok(evTl.stats.iaCount > 200, 'Expected IA indirect fire impacts');
    assert.ok(evTl.stats.bcCount > 1500, 'Expected BC barriers/minefields/fortifications');
    assert.ok(evTl.barriers.some((b) => b.type === 'AtStrip' && b.lat1 != null));
    assert.ok(evTl.barriers.some((b) => b.type === 'Crater' && b.t > 0));

    const bundle = buildReplayTimeline({ snapshots: snaps, eventTimeline: evTl, resolveMapping: resolve });
    assert.ok(bundle.barriers.length > 1500);

    // Dynamic craters appear over time (fewer at T=0 than at T=31)
    const f0 = evaluateTimelineAt(bundle, 0, { fogOfWarMode: 'ground_truth' });
    const f31 = evaluateTimelineAt(bundle, 31, { fogOfWarMode: 'ground_truth' });
    assert.ok(f31.activeBarriers.length > f0.activeBarriers.length, 'Craters must appear dynamically during battle');

    // Kill-freeze check: destroyed moving unit must stay frozen at exact kill coords
    const killedMover = bundle.entities.find(
      (e) => e.moved && e.damageTimeline.some((d) => d.status === '4' && d.lat != null)
    );
    assert.ok(killedMover, 'Expected at least one moving unit destroyed with exact kill coords');
    const killRec = killedMover.damageTimeline.find((d) => d.status === '4' && d.lat != null);
    const fAfter = evaluateTimelineAt(bundle, Math.min(bundle.maxClock, killRec.t + 0.5), { fogOfWarMode: 'ground_truth' });
    const frozenItem = fAfter.items.find((i) => i.unitId === killedMover.unitId);
    assert.ok(frozenItem);
    assert.equal(frozenItem.lat, killRec.lat, 'Destroyed unit must freeze at exact kill lat');
    assert.equal(frozenItem.lon, killRec.lon, 'Destroyed unit must freeze at exact kill lon');
    assert.equal(frozenItem.speed, 0);

    // FoW combat FX check: unspotted hostile artillery fire must not leak firer origin
    const fFow = evaluateTimelineAt(bundle, 3.09, { fogOfWarMode: 'currently_tracked' });
    const leakedArty = fFow.activeEffects.filter(
      (ev) => ev.kind === 'arty_fire' && (ev.firerIdentity === '6' || ev.firerIdentity === '5') && !fFow.items.some((i) => i.unitId === ev.firerId)
    );
    assert.equal(leakedArty.length, 0, 'Unspotted hostile artillery launches must be hidden under FoW');
  }

  console.log('✓ [overlays.test.js] Overlays (.cacx/.kml/.geojson/.nvg) & battalion combat/barriers/FoW passed');
}
