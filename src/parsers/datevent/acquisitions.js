/**
 * Acquisition (AQ / BR / BUC) tracking and Fog-of-War intelligence evaluation
 * for JCATS datevent0000.dat records.
 */

export const ACQ_LEVEL_LABELS = {
  1: 'Виявлено (Detected)',
  2: 'Розпізнано (Recognized)',
  3: 'Ідентифіковано (Identified)',
  4: 'Класифіковано (Classified)',
};

export function createAqSummaryAccumulator() {
  const acquisitions = new Map();
  let aqCount = 0;

  return {
    get aqCount() {
      return aqCount;
    },
    processAq(line, base) {
      aqCount++;
      const level = parseInt(line.slice(245).trim(), 10) || 0;
      let tgtMap = acquisitions.get(base.id2);
      if (!tgtMap) {
        tgtMap = new Map();
        acquisitions.set(base.id2, tgtMap);
      }
      let rec = tgtMap.get(base.side1);
      if (!rec) {
        rec = {
          observerSide: base.side1,
          activeObservers: new Set(),
          everSpotted: false,
          firstClock: base.clock,
          lastClock: base.clock,
          maxLevel: 0,
          lastX: null,
          lastY: null,
          lastZ: null,
          aqEvents: 0,
        };
        tgtMap.set(base.side1, rec);
      }

      if (base.subtype === 'AQ') {
        rec.everSpotted = true;
        rec.activeObservers.add(base.id1);
        rec.lastClock = base.clock;
        rec.aqEvents++;
        if (level > rec.maxLevel) rec.maxLevel = level;
        if (Number.isFinite(base.x) && Number.isFinite(base.y)) {
          rec.lastX = base.x;
          rec.lastY = base.y;
          rec.lastZ = Number.isFinite(base.z) ? base.z : null;
        }
      } else if (base.subtype === 'BR' || base.subtype === 'BUC') {
        rec.activeObservers.delete(base.id1);
        if (rec.everSpotted && Number.isFinite(base.x) && Number.isFinite(base.y)) {
          rec.lastClock = base.clock;
          rec.lastX = base.x;
          rec.lastY = base.y;
          rec.lastZ = Number.isFinite(base.z) ? base.z : null;
        }
      }
    },
    toSerializable() {
      const intelByTarget = {};
      for (const [tgtId, obsMap] of acquisitions.entries()) {
        const perSide = {};
        for (const [obsSide, rec] of obsMap.entries()) {
          perSide[obsSide] = {
            observerSide: obsSide,
            everSpotted: rec.everSpotted,
            currentlyAcquired: rec.activeObservers.size > 0,
            activeObserverCount: rec.activeObservers.size,
            firstClock: Number(rec.firstClock.toFixed(2)),
            lastClock: Number(rec.lastClock.toFixed(2)),
            maxLevel: rec.maxLevel,
            maxLevelLabel: ACQ_LEVEL_LABELS[rec.maxLevel] || '',
            lastX: rec.lastX,
            lastY: rec.lastY,
            lastZ: rec.lastZ,
            aqEvents: rec.aqEvents,
          };
        }
        intelByTarget[tgtId] = perSide;
      }
      return intelByTarget;
    },
  };
}

export function createAqTimelineAccumulator(project) {
  const aqEventsByTarget = new Map();
  let aqCount = 0;

  return {
    get aqCount() {
      return aqCount;
    },
    processAq(line, base) {
      aqCount++;
      if (base.subtype !== 'AQ' && base.subtype !== 'BR' && base.subtype !== 'BUC') return;
      const level = parseInt(line.slice(245).trim(), 10) || 0;
      const pt = project(base.x, base.y);
      let arr = aqEventsByTarget.get(base.id2);
      if (!arr) {
        arr = [];
        aqEventsByTarget.set(base.id2, arr);
      }
      arr.push({
        t: Number(base.clock.toFixed(2)),
        obsSide: base.side1,
        obsId: base.id1,
        subtype: base.subtype,
        level,
        lat: pt?.lat ?? null,
        lon: pt?.lon ?? null,
        elevM: Number.isFinite(base.z) ? Math.round(base.z * 1000) : null,
      });
    },
    getMap() {
      return aqEventsByTarget;
    },
  };
}

/**
 * Compute Fog-of-War intelligence for a single entity given friendly observer side IDs.
 */
export function evaluateEntityIntel(entity, eventData, friendlyObserverSides = [2, 3], coordTransform = null) {
  if (!eventData) return null;

  const tgtIntel = eventData.intelByTarget?.[entity.unitId];
  const dmg = eventData.damageByTarget?.[entity.unitId] || null;

  let everSpotted = false;
  let currentlyAcquired = false;
  let activeObserverCount = 0;
  let lastClock = null;
  let maxLevel = 0;
  let maxLevelLabel = '';
  let lastX = null;
  let lastY = null;
  let lastZ = null;

  if (tgtIntel) {
    for (const obsSide of friendlyObserverSides) {
      const rec = tgtIntel[obsSide];
      if (!rec || !rec.everSpotted) continue;
      everSpotted = true;
      if (rec.currentlyAcquired) {
        currentlyAcquired = true;
        activeObserverCount += rec.activeObserverCount;
      }
      if (rec.maxLevel > maxLevel) {
        maxLevel = rec.maxLevel;
        maxLevelLabel = rec.maxLevelLabel;
      }
      if (lastClock === null || rec.lastClock > lastClock) {
        lastClock = rec.lastClock;
        lastX = rec.lastX;
        lastY = rec.lastY;
        lastZ = rec.lastZ;
      }
    }
  }

  let lastSpottedCoords = null;
  if (lastX !== null && lastY !== null && coordTransform?.project) {
    const p = coordTransform.project(lastX, lastY);
    if (p) {
      lastSpottedCoords = {
        lat: p.lat,
        lon: p.lon,
        elevM: lastZ !== null ? Math.round(lastZ * 1000) : entity.elevM,
      };
    }
  }

  return {
    everSpotted,
    currentlyAcquired,
    activeObserverCount,
    lastClock,
    maxLevel,
    maxLevelLabel,
    lastSpottedCoords,
    damage: dmg,
  };
}
