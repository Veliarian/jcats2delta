/**
 * HTTP integration tests for modular server routes & static frontend tree.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createServer } from '../src/server/app.js';

const STATIC_ROUTES = [
  '/',
  '/css/tokens.css',
  '/css/layout.css',
  '/css/components.css',
  '/css/map.css',
  '/css/timeline.css',
  '/vendor/milsymbol.js',
  '/vendor/lucide.min.js',
  '/js/main.js',
  '/js/state.js',
  '/js/api.js',
  '/js/utils/dom.js',
  '/js/utils/icons.js',
  '/js/utils/symbols.js',
  '/js/map/projection.js',
  '/js/map/TacticalMap.js',
  '/js/map/mapPopup.js',
  '/js/map/layers/gridAndTiles.js',
  '/js/map/layers/overlaysLayer.js',
  '/js/map/layers/barriersLayer.js',
  '/js/map/layers/trailsLayer.js',
  '/js/map/layers/unitsLayer.js',
  '/js/map/layers/combatFxLayer.js',
  '/js/replay/replayEngine.js',
  '/js/replay/replayController.js',
  '/js/replay/timelineScrubber.js',
  '/js/replay/battleLog.js',
  '/js/ui/sidebar.js',
  '/js/ui/overlaysPanel.js',
  '/js/ui/objectsTable.js',
  '/js/ui/mappingsTable.js',
  '/js/ui/sidcPickerModal.js',
  '/js/ui/uploadModal.js',
  '/js/ui/livePanel.js',
  '/js/ui/clientsModal.js',
];

export async function runServerTests() {
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'jcats2delta-srv-'));
  const tmpImport = fs.mkdtempSync(path.join(os.tmpdir(), 'jcats2delta-imp-'));
  const server = createServer({ dataDir: tmpData, importDir: tmpImport });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 0. Empty import/ directory returns clean 404 hint
    const emptyImp = await fetch(`${base}/api/load-default`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dir: 'import' }),
    });
    assert.equal(emptyImp.status, 404);
    // 1. All modular CSS, JS & vendor routes
    for (const route of STATIC_ROUTES) {
      const r = await fetch(`${base}${route}`);
      assert.equal(r.status, 200, `GET ${route} expected 200`);
      const text = await r.text();
      assert.ok(text.length > 50, `GET ${route} should be non-empty`);
    }

    // 2. APP-6D catalog includes SS=25 Control Measures + DELTA custom extensions
    const catalog = await (await fetch(`${base}/api/milstd`)).json();
    assert.ok(catalog['10'] && catalog['15'] && catalog['25'] && catalog['27']);
    assert.ok(catalog['10'].mainIcons.some((i) => i.code === '129800'));

    // 3. Load default jcats-logs, preview, timeline, and exports
    const meta = await (await fetch(`${base}/api/load-default`, { method: 'POST' })).json();
    assert.equal(meta.loaded, true);
    assert.equal(meta.availableClocks.length, 26);

    const prev = await (await fetch(`${base}/api/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clock: 25, options: { hideMountedPassengers: true, includeAggregated: false } }),
    })).json();
    assert.equal(prev.items.length, 627);
    assert.equal(prev.stats.unmappedKeys.length, 0);

    const tl = await (await fetch(`${base}/api/timeline`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ options: { hideMountedPassengers: true, includeAggregated: false } }),
    })).json();
    assert.equal(tl.clocks.length, 26);
    assert.equal(tl.entityCount, 627);

    const geoRes = await fetch(`${base}/api/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'geojson', clock: 25, profile: 'srv_test', options: { hideMountedPassengers: true, includeAggregated: false } }),
    });
    assert.equal(geoRes.status, 200);
    assert.equal(Number(geoRes.headers.get('X-Export-Count')), 627);

    const nvgRes = await fetch(`${base}/api/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'nvg', clock: 25, profile: 'srv_test', options: { hideMountedPassengers: true, includeAggregated: false, fogOfWarMode: 'ever_spotted' } }),
    });
    assert.equal(nvgRes.status, 200);
    assert.equal(Number(nvgRes.headers.get('X-Export-Count')), 589);

    // 4. Overlays REST API (upload, patch, export-geojson, delete)
    const ovlUp = await (await fetch(`${base}/api/overlays/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: 'test.cacx',
        content: '<JcatsCacFile><CacOverlay Name="TestOvl"><Primitives><Circle Color="blue" Radius="500" Lat="49.27" Lon="27.23"/></Primitives></CacOverlay></JcatsCacFile>',
      }),
    })).json();
    assert.equal(ovlUp.created.length, 1);
    const ovlId = ovlUp.created[0].id;

    const ovlPatch = await (await fetch(`${base}/api/overlays/${ovlId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ opacity: 0.5, visible: false }),
    })).json();
    assert.equal(ovlPatch.overlay.opacity, 0.5);
    assert.equal(ovlPatch.overlay.visible, false);

    const ovlGeo = await (await fetch(`${base}/api/overlays/${ovlId}/export-geojson`)).json();
    assert.equal(ovlGeo.type, 'FeatureCollection');
    assert.equal(ovlGeo.features.length, 1);

    const ovlDel = await (await fetch(`${base}/api/overlays/${ovlId}`, { method: 'DELETE' })).json();
    assert.equal(ovlDel.overlays.length, 0);

    // 5. Live Mode REST API
    const cfgRes = await (await fetch(`${base}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exerciseType: 'border' }),
    })).json();
    assert.equal(cfgRes.exerciseType, 'border');
    const stateAfter = await (await fetch(`${base}/api/state`)).json();
    assert.equal(stateAfter.config.exerciseType, 'border');
    await fetch(`${base}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exerciseType: 'auto' }),
    });
    const liveStatus0 = await (await fetch(`${base}/api/live/status`)).json();
    assert.equal(liveStatus0.active, false);

    const liveBadStart = await fetch(`${base}/api/live/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ watchDir: path.join(tmpData, 'nonexistent_live_dir'), pollIntervalMs: 1000 }),
    });
    assert.equal(liveBadStart.status, 404);

    const logsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../jcats-logs');
    const liveScenarios = await (await fetch(`${base}/api/live/scenarios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ watchDir: logsDir }),
    })).json();
    assert.ok(Array.isArray(liveScenarios.scenarios) && liveScenarios.scenarios.length >= 1);
    const firstPrefix = liveScenarios.scenarios[0].prefix;

    const liveStart = await (await fetch(`${base}/api/live/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ watchDir: logsDir, pollIntervalMs: 2000, scenarioPrefix: firstPrefix }),
    })).json();
    assert.equal(liveStart.active, true);
    assert.equal(liveStart.scenarioPrefix, firstPrefix);
    assert.equal(liveStart.latestClock, 25);

    const livePoll = await (await fetch(`${base}/api/live/poll`, { method: 'POST' })).json();
    assert.equal(livePoll.updated, false);
    assert.equal(livePoll.status.active, true);

    const liveStop = await (await fetch(`${base}/api/live/stop`, { method: 'POST' })).json();
    assert.equal(liveStop.active, false);

    // 6. Optional .fplan upload & clear
    const realFplanPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scenario/DPSU_16-20.11.2026.fplan');
    if (fs.existsSync(realFplanPath)) {
      const fpBuf = fs.readFileSync(realFplanPath);
      const fpUp = await (await fetch(`${base}/api/upload-fplan`, {
        method: 'POST',
        headers: { 'X-Filename': encodeURIComponent('DPSU_16-20.11.2026.fplan') },
        body: fpBuf,
      })).json();
      assert.equal(fpUp.files.fplan.unitCount, 1010);

      const fpDel = await (await fetch(`${base}/api/fplan`, { method: 'DELETE' })).json();
      assert.equal(fpDel.files.fplan, null);
    }

    // 7. Remote clients REST API (open mode + PIN-protected mode)
    const clientsList0 = await (await fetch(`${base}/api/clients`)).json();
    assert.deepEqual(clientsList0.clients, []);
    assert.equal(clientsList0.pinRequired, false);

    const statePost = await fetch(`${base}/api/clients/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'nonexistent', state: { clock: 1 } }),
    });
    assert.equal(statePost.status, 200);
    assert.equal((await statePost.json()).ok, true);

    const openCmdRes = await fetch(`${base}/api/clients/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetId: 'all', command: 'pause', payload: {} }),
    });
    assert.equal(openCmdRes.status, 200);
    assert.equal((await openCmdRes.json()).delivered, 0);

    const pinServer = createServer({ dataDir: tmpData, importDir: tmpImport, adminPin: '4321' });
    await new Promise((resolve) => pinServer.listen(0, '127.0.0.1', resolve));
    try {
      const pinBase = `http://127.0.0.1:${pinServer.address().port}`;
      const pinList = await (await fetch(`${pinBase}/api/clients`)).json();
      assert.equal(pinList.pinRequired, true);

      const badPinRes = await fetch(`${pinBase}/api/clients/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetId: 'all', command: 'play', pin: '0000' }),
      });
      assert.equal(badPinRes.status, 403);

      const goodPinRes = await fetch(`${pinBase}/api/clients/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetId: 'all', command: 'play', pin: '4321' }),
      });
      assert.equal(goodPinRes.status, 200);
      assert.equal((await goodPinRes.json()).delivered, 0);
    } finally {
      pinServer.close();
    }

    console.log(`✓ [server.test.js] All ${STATIC_ROUTES.length} static modules + REST API routes verified`);
  } finally {
    server.close();
    fs.rmSync(tmpData, { recursive: true, force: true });
    fs.rmSync(tmpImport, { recursive: true, force: true });
  }
}
