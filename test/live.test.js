/**
 * Unit and incremental-streaming tests for Live Mode (readAppendedCompleteLines & LiveWatcher).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAppendedCompleteLines, forEachAppendedLine, LiveWatcher } from '../src/live/liveWatcher.js';
import { SessionManager, discoverScenarioFiles, listScenariosInDir } from '../src/server/sessionManager.js';
import { StateStore } from '../src/storage/stateStore.js';
import { parseDateventTimeline } from '../src/parsers/datevent/index.js';
import { createDatspotProcessor } from '../src/parsers/datspot.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGS_DIR = path.resolve(__dirname, '../../jcats-logs');

export async function runLiveTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jcats-live-test-'));
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'jcats-live-data-'));

  try {
    // 1. Mid-write line safety in readAppendedCompleteLines
    const partialFile = path.join(tmpDir, 'partial.dat');
    fs.writeFileSync(partialFile, 'line1\nline2_half', 'utf8');

    const r1 = readAppendedCompleteLines(partialFile, 0);
    assert.deepEqual(r1.lines, ['line1']);
    assert.equal(r1.nextOffset, Buffer.byteLength('line1\n', 'utf8'));

    fs.appendFileSync(partialFile, '_rest\nline3\n', 'utf8');
    const r2 = readAppendedCompleteLines(partialFile, r1.nextOffset);
    assert.deepEqual(r2.lines, ['line2_half_rest', 'line3']);
    assert.equal(r2.nextOffset, fs.statSync(partialFile).size);

    // 1b. Chunked streaming (64-byte chunks) never splits lines or drops data
    const chunkedFile = path.join(tmpDir, 'chunked.dat');
    const expectedLines = Array.from({ length: 12 }, (_, i) => `record_${String(i).padStart(2, '0')}_abcdefghijklmnopqrstuvwxyz`);
    fs.writeFileSync(chunkedFile, expectedLines.join('\n') + '\ntrailing_incomplete', 'utf8');
    const streamed = [];
    const c1 = forEachAppendedLine(chunkedFile, 0, (l) => streamed.push(l), { chunkSize: 64 });
    assert.deepEqual(streamed, expectedLines);
    assert.equal(c1.nextOffset, Buffer.byteLength(expectedLines.join('\n') + '\n', 'utf8'));

    // 1c. Truncation detection when file is replaced with a smaller file
    fs.writeFileSync(chunkedFile, 'small\n', 'utf8');
    const cTrunc = forEachAppendedLine(chunkedFile, c1.nextOffset, () => {});
    assert.equal(cTrunc.truncated, true);
    assert.equal(cTrunc.nextOffset, 0);

    // 2. Incremental LiveWatcher polling with real JCATS logs
    const watchDir = path.join(tmpDir, 'watch');
    fs.mkdirSync(watchDir, { recursive: true });

    const { datspotParts, datorgParts, dateventParts } = discoverScenarioFiles(LOGS_DIR);
    const orgName = datorgParts[0].name;
    const spotName = datspotParts[0].name;
    const evName = dateventParts[0].name;

    const orgSrc = fs.readFileSync(path.join(LOGS_DIR, orgName), 'utf8');
    const spotSrc = fs.readFileSync(path.join(LOGS_DIR, spotName), 'utf8');
    const evSrc = fs.readFileSync(path.join(LOGS_DIR, evName), 'utf8');

    const spotLines = spotSrc.split(/\r?\n/);
    const evLines = evSrc.split(/\r?\n/);
    const spotSplit = Math.floor(spotLines.length * 0.4);
    const evSplit = Math.floor(evLines.length * 0.4);

    fs.writeFileSync(path.join(watchDir, orgName), orgSrc, 'utf8');
    fs.writeFileSync(path.join(watchDir, spotName), spotLines.slice(0, spotSplit).join('\n') + '\n', 'utf8');
    fs.writeFileSync(path.join(watchDir, evName), evLines.slice(0, evSplit).join('\n') + '\n', 'utf8');

    const store = new StateStore(tmpData);
    const session = new SessionManager({ store, defaultLogsDir: LOGS_DIR });
    const watcher = new LiveWatcher({ session, store });
    watcher.watchDir = watchDir;

    const changed1 = await watcher.pollOnce();
    assert.equal(changed1, true);
    const clocks1 = session.availableClocks.length;
    assert.ok(clocks1 > 0 && clocks1 < 26, `Expected partial clocks (got ${clocks1})`);
    const partialTl = await session.getEventTimeline();
    const partialCombatCount = partialTl.combatEvents.length;

    // Append remaining data
    fs.appendFileSync(path.join(watchDir, spotName), spotLines.slice(spotSplit).join('\n') + '\n', 'utf8');
    fs.appendFileSync(path.join(watchDir, evName), evLines.slice(evSplit).join('\n') + '\n', 'utf8');

    const changed2 = await watcher.pollOnce();
    assert.equal(changed2, true);
    assert.equal(session.availableClocks.length, 26);
    const afterTl = await session.getEventTimeline();
    assert.ok(afterTl.combatEvents.length > partialCombatCount, 'Expected combatEvents to grow after append');

    // No-op poll returns false
    const changed3 = await watcher.pollOnce();
    assert.equal(changed3, false);

    // Incremental timeline must match full parseDateventTimeline
    const liveTl = await session.getEventTimeline();
    const snaps = session.getAllSnapshots();
    const fullTl = parseDateventTimeline(evSrc, snaps[snaps.length - 1].coordTransform);
    assert.equal(liveTl.combatEvents.length, fullTl.combatEvents.length);
    assert.equal(liveTl.barriers.length, fullTl.barriers.length);

    // 3. Multi-scenario listing and explicit scenarioPrefix selection
    const multiDir = path.join(tmpDir, 'multi');
    fs.mkdirSync(multiDir, { recursive: true });
    fs.writeFileSync(path.join(multiDir, 'alpha_datorg0000.dat'), orgSrc, 'utf8');
    fs.writeFileSync(path.join(multiDir, 'alpha_datspot0000.dat'), spotLines.slice(0, spotSplit).join('\n') + '\n', 'utf8');
    fs.writeFileSync(path.join(multiDir, 'alpha_datevent0000.dat'), evLines.slice(0, evSplit).join('\n') + '\n', 'utf8');

    // Ensure beta_ has a strictly newer mtimeMs
    const betaSpot = path.join(multiDir, 'beta_datspot0000.dat');
    fs.writeFileSync(path.join(multiDir, 'beta_datorg0000.dat'), orgSrc, 'utf8');
    fs.writeFileSync(betaSpot, spotSrc, 'utf8');
    fs.writeFileSync(path.join(multiDir, 'beta_datevent0000.dat'), evSrc, 'utf8');
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(betaSpot, future, future);

    const scenarios = listScenariosInDir(multiDir);
    assert.equal(scenarios.length, 2);
    assert.equal(scenarios[0].prefix, 'beta_');
    assert.equal(scenarios[1].prefix, 'alpha_');

    const sessionMulti = new SessionManager({ store, defaultLogsDir: LOGS_DIR });
    const watcherMulti = new LiveWatcher({ session: sessionMulti, store });
    await watcherMulti.start({ watchDir: multiDir, pollIntervalMs: 5000, scenarioPrefix: 'alpha_' });
    assert.equal(watcherMulti.activeScenario, 'alpha');
    assert.ok(sessionMulti.files.datspot.name.startsWith('alpha_'));
    assert.ok(sessionMulti.availableClocks.length < 26);

    watcherMulti.close();
    watcher.close();

    // 4. Bounded memory decimation in createDatspotProcessor
    const proc = createDatspotProcessor({ maxSnapshots: 10, recentFullCount: 4 });
    const sampleRowParts = spotLines.find((l) => l.includes(',N') || l.includes(',S')).split(',');
    for (let c = 0; c < 30; c++) {
      const cols = [...sampleRowParts];
      cols[0] = String(c);
      proc.feed(cols.join(','));
    }
    const flushed = proc.flush();
    const kept = flushed.availableClocks.map((x) => x.clock);
    assert.ok(kept.length <= 10, `Expected <= 10 snapshots, got ${kept.length}`);
    assert.equal(kept[0], 0);
    for (const tailClk of [26, 27, 28, 29]) {
      assert.ok(kept.includes(tailClk), `Expected recent clock ${tailClk} to be preserved`);
    }

    console.log('✓ [live.test.js] Mid-write safety, incremental LiveWatcher, scenario selection & decimation verified');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
}
