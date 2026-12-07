/**
 * Unit tests for JCATS parsers (datorg, datspot, coords, datevent).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseDatorg } from '../src/parsers/datorg.js';
import { parseDatspot, parseAllDatspotSnapshots } from '../src/parsers/datspot.js';
import { parseDatevent, parseDateventTimeline, evaluateEntityIntel } from '../src/parsers/datevent/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGS_DIR = path.resolve(__dirname, '..', '..', 'jcats-logs');

export async function runParserTests() {
  const orgText = fs.readFileSync(path.join(LOGS_DIR, 'test1_datorg0000.dat'), 'utf8');
  const spotText = fs.readFileSync(path.join(LOGS_DIR, 'test1_datspot0000.dat'), 'utf8');
  const evText = fs.readFileSync(path.join(LOGS_DIR, 'test1_datevent0000.dat'), 'utf8');

  const org = parseDatorg(orgText);
  assert.equal(org.sides[1].sideName, 'MOSKALI');
  assert.equal(org.sides[1].defaultIdentity, '6');
  assert.equal(org.sides[2].sideName, 'UKRAINE');
  assert.equal(org.sides[2].defaultIdentity, '3');
  assert.equal(org.forces['3:2'].forceName, 'BPLA BLUE');
  assert.equal(org.forces['3:2'].defaultIdentity, '3', 'Side 3 BPLA BLUE should infer Friend identity');

  const single = parseDatspot(spotText, { datorg: org, targetClock: 25 });
  assert.equal(single.clock, 25);
  assert.equal(single.availableClocks.length, 26);
  assert.equal(single.entities.length, 1055);
  assert.equal(single.coordTransform.mode, 'poly2');
  assert.ok(single.coordTransform.latRmsSec < 0.4);

  const allSnaps = parseAllDatspotSnapshots(spotText, { datorg: org });
  assert.equal(allSnaps.length, 26);
  assert.equal(allSnaps[0].clock, 0);
  assert.equal(allSnaps[25].clock, 25);
  assert.equal(allSnaps[25].entities.length, 1055);

  const evSummary = parseDatevent(evText, { maxClock: 25 });
  assert.ok(evSummary.stats.aqCount > 4000);
  assert.equal(evSummary.stats.edCount, 72);

  const evTimeline = parseDateventTimeline(evText, single.coordTransform);
  assert.equal(evTimeline.stats.sdCount, 985);
  assert.equal(evTimeline.stats.edNonNeCount, 28);
  assert.ok(evTimeline.combatEvents.length > 900);

  const sampleHostile = single.entities.find((e) => e.unitId === '47187');
  const intel = evaluateEntityIntel(sampleHostile, evSummary, [2, 3], single.coordTransform);
  assert.equal(intel.everSpotted, true);
  console.log('✓ [parsers.test.js] datorg, datspot (single & multi), poly2 coords, and datevent verified');
}
