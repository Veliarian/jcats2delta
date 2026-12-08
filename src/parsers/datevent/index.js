/**
 * Dispatcher & public entrypoints for JCATS <prefix>datevent0000.dat (258-char fixed-width).
 * Delegates record types cleanly to directFire.js, battlefieldEvents.js, and acquisitions.js.
 */

import fs from 'node:fs';
import readline from 'node:readline';

import {
  DAMAGE_RANK,
  DAMAGE_LABELS,
  createDamageSummaryAccumulator,
  createDirectFireTimelineAccumulator,
} from './directFire.js';
import {
  BARRIER_META,
  createBattlefieldEventsAccumulator,
} from './battlefieldEvents.js';
import {
  ACQ_LEVEL_LABELS,
  createAqSummaryAccumulator,
  createAqTimelineAccumulator,
  evaluateEntityIntel,
} from './acquisitions.js';

export { DAMAGE_RANK, DAMAGE_LABELS, ACQ_LEVEL_LABELS, BARRIER_META, evaluateEntityIntel };

function forEachLine(text, cb) {
  let start = 0;
  const len = text.length;
  while (start < len) {
    let end = text.indexOf('\n', start);
    if (end === -1) end = len;
    const lineEnd = end > start && text.charCodeAt(end - 1) === 13 ? end - 1 : end;
    if (lineEnd - start >= 190) {
      cb(text.slice(start, lineEnd));
    }
    start = end + 1;
  }
}

async function forEachLineInFiles(filePaths, cb) {
  for (const fp of filePaths) {
    const rl = readline.createInterface({
      input: fs.createReadStream(fp, { encoding: 'utf8', highWaterMark: 256 * 1024 }),
      crlfDelay: Infinity,
    });
    for await (const line of rl) {
      if (line.length >= 190) cb(line);
    }
  }
}

function parseEventHeader(line) {
  const ev = line.slice(0, 3).trim();
  const clock = parseFloat(line.slice(3, 12).trim());
  if (Number.isNaN(clock)) return null;

  const side1 = parseInt(line.slice(20, 22).trim(), 10);
  const id1 = line.slice(26, 32).trim();
  const side2 = parseInt(line.slice(106, 108).trim(), 10);
  const id2 = line.slice(112, 118).trim();
  if (!id1 || !id2 || Number.isNaN(side1) || Number.isNaN(side2)) return null;

  return {
    ev,
    clock,
    shotSeq: line.slice(12, 17).trim(),
    subtype: line.slice(17, 20).trim(),
    side1,
    id1,
    name1: line.slice(32, 44).trim(),
    side2,
    id2,
    name2: line.slice(118, 130).trim(),
    x: parseFloat(line.slice(168, 176).trim()),
    y: parseFloat(line.slice(176, 184).trim()),
    z: parseFloat(line.slice(184, 192).trim()),
  };
}

export function createSummaryProcessor(maxClock = null) {
  const aqAcc = createAqSummaryAccumulator();
  const dmgAcc = createDamageSummaryAccumulator();
  let totalLines = 0;
  let maxEventClock = 0;

  return {
    feed(line) {
      totalLines++;
      const ev = line.slice(0, 3).trim();
      if (ev !== 'AQ' && ev !== 'ED' && ev !== 'EA' && ev !== 'MK' && ev !== 'EM' && ev !== 'CON' && ev !== 'EW') {
        return;
      }

      if (ev === 'EM' || ev === 'CON' || ev === 'EW') {
        const clock = parseFloat(line.slice(3, 12));
        if (Number.isNaN(clock)) return;
        if (maxClock !== null && clock > maxClock + 0.0001) return;
        if (clock > maxEventClock) maxEventClock = clock;
        const subtype = line.slice(17, 20).trim() || (ev === 'EW' ? 'KK' : '');
        const id2 = line.slice(112, 118).trim();
        if (id2) dmgAcc.processEd(clock, subtype, id2);
        return;
      }

      const base = parseEventHeader(line);
      if (!base) return;
      if (maxClock !== null && base.clock > maxClock + 0.0001) return;
      if (base.clock > maxEventClock) maxEventClock = base.clock;

      if (ev === 'AQ') aqAcc.processAq(line, base);
      else if (ev === 'ED' || ev === 'EA') dmgAcc.processEd(base.clock, base.subtype, base.id2);
      else if (ev === 'MK') dmgAcc.processEd(base.clock, 'KK', base.id2);
    },
    finish() {
      const intelByTarget = aqAcc.toSerializable();
      const damageByTarget = dmgAcc.toSerializable();
      return {
        stats: {
          totalLines,
          aqCount: aqAcc.aqCount,
          edCount: dmgAcc.edCount,
          maxEventClock: Number(maxEventClock.toFixed(2)),
          trackedTargets: Object.keys(intelByTarget).length,
          damagedTargets: Object.keys(damageByTarget).length,
        },
        intelByTarget,
        damageByTarget,
      };
    },
  };
}

export function createTimelineProcessor(coordTransform = null) {
  const project = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !coordTransform?.project) return null;
    return coordTransform.project(x, y);
  };

  const dfAcc = createDirectFireTimelineAccumulator(project);
  const bfAcc = createBattlefieldEventsAccumulator(project, dfAcc.recordDamage);
  const aqAcc = createAqTimelineAccumulator(project);
  let maxEventClock = 0;

  return {
    feed(line) {
      const ev = line.slice(0, 3).trim();
      if (
        ev !== 'SD' &&
        ev !== 'ID' &&
        ev !== 'ED' &&
        ev !== 'SA' &&
        ev !== 'IA' &&
        ev !== 'EA' &&
        ev !== 'EM' &&
        ev !== 'CON' &&
        ev !== 'EW' &&
        ev !== 'MAS' &&
        ev !== 'MAE' &&
        ev !== 'MK' &&
        ev !== 'BC' &&
        ev !== 'AQ'
      ) {
        return;
      }

      if (
        ev === 'SA' ||
        ev === 'IA' ||
        ev === 'BC' ||
        ev === 'EM' ||
        ev === 'CON' ||
        ev === 'EW' ||
        ev === 'MAS' ||
        ev === 'MAE'
      ) {
        const clock = parseFloat(line.slice(3, 12));
        if (Number.isNaN(clock)) return;
        if (clock > maxEventClock) maxEventClock = clock;
        if (ev === 'SA') bfAcc.processSa(line, clock);
        else if (ev === 'IA') bfAcc.processIa(line, clock);
        else if (ev === 'BC') bfAcc.processBc(line, clock);
        else if (ev === 'MAS') bfAcc.processMas(line, clock);
        else if (ev === 'MAE') bfAcc.processMae(line, clock);
        else bfAcc.processTargetCasualty(ev, line, clock);
        return;
      }

      const base = parseEventHeader(line);
      if (!base) return;
      if (base.clock > maxEventClock) maxEventClock = base.clock;

      if (ev === 'SD') dfAcc.processSd(line, base);
      else if (ev === 'ID') dfAcc.processId(base);
      else if (ev === 'ED') dfAcc.processEd(line, base);
      else if (ev === 'EA') bfAcc.processEa(line, base);
      else if (ev === 'MK') bfAcc.processMk(base);
      else if (ev === 'AQ') aqAcc.processAq(line, base);
    },
    finish() {
      const { artyEvents, barriers } = bfAcc.finalize();
      const { combatEvents, damageByTarget } = dfAcc.finalize(artyEvents);
      return {
        stats: {
          maxEventClock: Number(maxEventClock.toFixed(2)),
          sdCount: dfAcc.sdCount,
          edNonNeCount: dfAcc.edNonNeCount,
          saCount: bfAcc.saCount,
          iaCount: bfAcc.iaCount,
          eaNonNeCount: bfAcc.eaNonNeCount,
          emCount: bfAcc.emCount,
          breachCount: bfAcc.breachCount,
          mkCount: bfAcc.mkCount,
          bcCount: bfAcc.bcCount,
          aqCount: aqAcc.aqCount,
          totalCombatEvents: combatEvents.length,
        },
        combatEvents,
        barriers,
        damageByTarget,
        aqEventsByTarget: aqAcc.getMap(),
      };
    },
  };
}

/**
 * Snapshot-time summary parse (in-memory string).
 */
export function parseDatevent(text, { maxClock = null } = {}) {
  if (!text) return null;
  const proc = createSummaryProcessor(maxClock);
  forEachLine(text, proc.feed);
  return proc.finish();
}

/**
 * Snapshot-time summary parse streamed directly from one or more files (no 512MB V8 string limit).
 */
export async function parseDateventFromFiles(filePaths, { maxClock = null } = {}) {
  if (!filePaths || filePaths.length === 0) return null;
  const proc = createSummaryProcessor(maxClock);
  await forEachLineInFiles(filePaths, proc.feed);
  return proc.finish();
}

/**
 * Full temporal parse for Replay Timeline (in-memory string).
 */
export function parseDateventTimeline(text, coordTransform = null) {
  if (!text) return null;
  const proc = createTimelineProcessor(coordTransform);
  forEachLine(text, proc.feed);
  return proc.finish();
}

/**
 * Full temporal parse streamed directly from one or more files (supports 0000/0001+ & >500MB logs).
 */
export async function parseDateventTimelineFromFiles(filePaths, coordTransform = null) {
  if (!filePaths || filePaths.length === 0) return null;
  const proc = createTimelineProcessor(coordTransform);
  await forEachLineInFiles(filePaths, proc.feed);
  return proc.finish();
}
