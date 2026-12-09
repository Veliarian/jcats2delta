/**
 * Compact Replay Timeline Builder for multi-snapshot JCATS datspot0000.dat + datevent0000.dat.
 *
 * Produces a lightweight, 60-FPS-ready client bundle containing:
 *  - All snapshot clocks [c_0, c_1, ..., c_{K-1}]
 *  - Filtered entities with compact staticFrame OR per-clock keyframe arrays
 *  - Chronological damage transitions (intact -> damaged -> destroyed)
 *  - Chronological Fog-of-War visibility transitions (spotted / active / lost-contact coords)
 *  - Combat events (kills, damage, suppression, direct-fire tracers) enriched with full unit names & identities
 */

import { resolveEntityIdentity, inferFriendlyObserverSides } from '../pipeline/filterAndTransform.js';
import { applyDynamicSidc } from '../symbology/sidcHelper.js';
import { ACQ_LEVEL_LABELS } from '../parsers/datevent/index.js';
import {
  getEchelonTier,
  matchesEchelonFilter,
  synthesizeAggregatedCoords,
  inferHigherFormations,
} from '../parsers/echelonHelper.js';

/**
 * Collapse raw AQ/BR/BUC event stream for one target into compact visibility state transitions
 * relative to `friendlyObserverSides`.
 */
function buildIntelTimeline(rawAqEvents, friendlyObserverSet) {
  if (!rawAqEvents || rawAqEvents.length === 0) return [];

  const activeObservers = new Set();
  let everSpotted = false;
  let maxLevel = 0;
  let lastLat = null;
  let lastLon = null;
  let lastT = null;

  const transitions = [];

  for (const ev of rawAqEvents) {
    if (!friendlyObserverSet.has(ev.obsSide)) continue;

    const prevActive = activeObservers.size > 0;
    const prevCount = activeObservers.size;
    const prevLevel = maxLevel;

    if (ev.subtype === 'AQ') {
      everSpotted = true;
      activeObservers.add(`${ev.obsSide}:${ev.obsId}`);
      if (ev.level > maxLevel) maxLevel = ev.level;
      if (ev.lat !== null && ev.lon !== null) {
        lastLat = ev.lat;
        lastLon = ev.lon;
      }
      lastT = ev.t;
    } else if (ev.subtype === 'BR' || ev.subtype === 'BUC') {
      activeObservers.delete(`${ev.obsSide}:${ev.obsId}`);
      if (everSpotted) {
        if (ev.lat !== null && ev.lon !== null) {
          lastLat = ev.lat;
          lastLon = ev.lon;
        }
        lastT = ev.t;
      }
    }

    if (!everSpotted) continue;

    const nowActive = activeObservers.size > 0;
    const stateChanged =
      transitions.length === 0 ||
      nowActive !== prevActive ||
      maxLevel !== prevLevel ||
      (!nowActive && prevActive) ||
      (activeObservers.size !== prevCount && ev.t - transitions[transitions.length - 1].t >= 0.25);

    if (stateChanged) {
      transitions.push({
        t: ev.t,
        active: nowActive,
        activeCount: activeObservers.size,
        level: maxLevel,
        levelLabel: ACQ_LEVEL_LABELS[maxLevel] || '',
        lat: lastLat,
        lon: lastLon,
        lastT,
      });
    } else if (!nowActive && transitions.length > 0) {
      // Keep last known position fresh on final break
      const tail = transitions[transitions.length - 1];
      if (lastLat !== null && lastLon !== null) {
        tail.lat = lastLat;
        tail.lon = lastLon;
        tail.lastT = lastT;
      }
    }
  }

  return transitions;
}

/**
 * Build compact multi-clock replay bundle.
 */
export function buildReplayTimeline({
  snapshots, // Array of parsed snapshots sorted by clock ascending
  eventTimeline = null, // from parseDateventTimeline
  resolveMapping,
  options = {},
  fplan = null,
}) {
  if (!snapshots || snapshots.length === 0) {
    return { clocks: [], minClock: 0, maxClock: 0, entities: [], combatEvents: [] };
  }

  const {
    sides = null,
    forces = null,
    platClasses = null,
    includeAggregated = false,
    hideEmptyAggregated = true,
    aggMinEchelon = null,
    aggAllowedEchelons = null,
    synthesizeDisaggregated830 = false,
    hideMountedPassengers = true,
    includeDismounts = true,
    identityOverrides = {},
    sidcContext = '0',
    excludedMappingKeys = [],
    excludedUnitIds = [],
    friendlyObserverSides = null,
    stripIdSuffix = false,
  } = options;

  const sideSet = Array.isArray(sides) ? new Set(sides.map(Number)) : null;
  const forceSet = Array.isArray(forces) ? new Set(forces) : null;
  const platSet = Array.isArray(platClasses) ? new Set(platClasses.map(Number)) : null;
  const excludedKeysSet = new Set(excludedMappingKeys || []);
  const excludedIdsSet = new Set((excludedUnitIds || []).map(String));
  const effectiveObservers =
    Array.isArray(friendlyObserverSides) && friendlyObserverSides.length > 0
      ? friendlyObserverSides.map(Number)
      : inferFriendlyObserverSides(snapshots[0]?.entities || [], identityOverrides);
  const observerSet = new Set(effectiveObservers);

  const clocks = snapshots.map((s) => s.clock);
  const K = clocks.length;

  // Use a single consistent coordinate projection (from last snapshot) across all keyframes to eliminate jitter
  const masterTransform = snapshots[K - 1].coordTransform || snapshots.find((s) => s.coordTransform)?.coordTransform || null;

  // Build entity lookup by unitId across all snapshots (also used to enrich combatEvents with full names)
  const metaByUnitId = new Map();
  const resolvedByUnitId = new Map();
  const framesByUnitId = new Map(); // unitId -> Array<frameTuple | null> length K
  const getResolved = (ent) => {
    let r = resolvedByUnitId.get(ent.unitId);
    if (!r) {
      r = resolveMapping(ent);
      resolvedByUnitId.set(ent.unitId, r);
    }
    return r;
  };

  const inferredHigher = inferHigherFormations(snapshots[K - 1]?.entities || [], getResolved, { fplan });

  for (let k = 0; k < K; k++) {
    const snap = snapshots[k];
    const synthCoords =
      includeAggregated && synthesizeDisaggregated830
        ? synthesizeAggregatedCoords(snap.entities, getResolved, { fplan })
        : null;

    for (const e of snap.entities) {
      // Always record basic identity/name lookup for Battle Log enrichment
      if (!metaByUnitId.has(e.unitId)) {
        const identity = resolveEntityIdentity(e, identityOverrides);
        let displayName = e.unitName || e.unitType || `ID-${e.unitId}`;
        if (stripIdSuffix && displayName.endsWith(`_${e.unitId}`)) {
          displayName = displayName.slice(0, -(e.unitId.length + 1));
        }
        metaByUnitId.set(e.unitId, {
          entity: e,
          identity,
          displayName: displayName.slice(0, 80),
        });
      }

      const synth = e.isAggregated && !e.hasCoords && synthCoords ? synthCoords.get(e.unitId) : null;

      // Check structural filters (exclude static non-matching classes/sides/mounted/echelons)
      if (!e.hasCoords && !synth && (hideEmptyAggregated || !e.isAggregated)) continue;
      if (e.isAggregated && !includeAggregated) continue;
      if (e.isMounted && hideMountedPassengers) continue;
      if (e.platClass === 400 && !includeDismounts) continue;
      if (sideSet && !sideSet.has(e.sideId)) continue;
      if (forceSet && !forceSet.has(`${e.sideId}:${e.forceId}`)) continue;
      if (platSet && !platSet.has(e.platClass)) continue;
      if (excludedKeysSet.has(e.mappingKey) || excludedIdsSet.has(String(e.unitId))) continue;

      if (e.isAggregated) {
        const resolved = getResolved(e);
        if (!matchesEchelonFilter(resolved.sidc, { aggMinEchelon, aggAllowedEchelons })) continue;
      }

      let lat = synth ? synth.lat : e.lat;
      let lon = synth ? synth.lon : e.lon;
      if (!synth && masterTransform?.project && e.hasCoords) {
        const proj = masterTransform.project(e.x, e.y);
        if (proj) {
          lat = proj.lat;
          lon = proj.lon;
        }
      }

      let arr = framesByUnitId.get(e.unitId);
      if (!arr) {
        arr = new Array(K).fill(null);
        framesByUnitId.set(e.unitId, arr);
      }
      // Compact 8-tuple: [lat, lon, elevM, speed, dir, alive, losses, passengers]
      arr[k] = [
        lat,
        lon,
        synth ? synth.elevM : e.elevM || 0,
        Math.round(e.speed || 0),
        Math.round(e.direction || 0),
        synth ? synth.alive : e.alive,
        e.losses,
        e.passengerAliveCount || 0,
      ];
    }
  }

  const entities = [];
  for (const [unitId, frames] of framesByUnitId.entries()) {
    const m = metaByUnitId.get(unitId);
    const e = m.entity;
    const resolved = getResolved(e);
    const baseSidc = applyDynamicSidc(resolved.sidc, {
      identity: m.identity,
      status: '0',
      context: sidcContext,
    });

    // Check if entity is completely static across all K frames (compress to single staticFrame)
    let firstValid = null;
    let isDynamic = false;
    let moved = false;
    let killedInSpotClock = null;

    const inferredHigher = inferHigherFormations(snapshots[K - 1]?.entities || [], getResolved);

  for (let k = 0; k < K; k++) {
      const f = frames[k];
      if (!f) {
        if (firstValid) isDynamic = true;
        continue;
      }
      if (!firstValid) {
        firstValid = f;
      } else {
        if (
          Math.abs(f[0] - firstValid[0]) > 0.000005 ||
          Math.abs(f[1] - firstValid[1]) > 0.000005
        ) {
          moved = true;
          isDynamic = true;
        } else if (
          f[2] !== firstValid[2] ||
          f[3] !== firstValid[3] ||
          f[4] !== firstValid[4] ||
          f[5] !== firstValid[5] ||
          f[6] !== firstValid[6] ||
          f[7] !== firstValid[7]
        ) {
          isDynamic = true;
        }
      }
      if (killedInSpotClock === null && f[5] === 0 && f[6] > 0) {
        killedInSpotClock = clocks[k];
      }
    }
    if (!firstValid) continue;

    // Damage timeline from ED/EA/MK events (with exact kill coordinates), falling back to datspot ALIVE=0/LOSSES>0
    const edDamage = eventTimeline?.damageByTarget?.get(unitId) || [];
    const damageTimeline = edDamage.map((d) => ({
      t: d.t,
      code: d.code,
      status: d.status,
      label: d.label,
      ...(d.lat != null && d.lon != null ? { lat: d.lat, lon: d.lon } : {}),
    }));
    if (killedInSpotClock !== null && !damageTimeline.some((d) => d.status === '4')) {
      damageTimeline.push({
        t: killedInSpotClock,
        code: 'KK',
        status: '4',
        label: 'Знищено (JCATS LOSSES=1)',
      });
      damageTimeline.sort((a, b) => a.t - b.t);
    }

    // Fog-of-War intel timeline (only needed for hostile/unknown/suspect units)
    const isHostileLike = m.identity === '6' || m.identity === '5' || m.identity === '1';
    const rawAq = isHostileLike ? eventTimeline?.aqEventsByTarget?.get(unitId) : null;
    const intelTimeline = rawAq ? buildIntelTimeline(rawAq, observerSet) : [];

    entities.push({
      unitId,
      entityKey: `${e.sideId}:${unitId}`,
      name: m.displayName,
      unitType: e.unitType,
      platClass: e.platClass,
      symbol: e.symbol,
      mappingKey: e.mappingKey,
      sideId: e.sideId,
      sideName: e.sideName,
      forceId: e.forceId,
      forceName: e.forceName,
      identity: m.identity,
      baseSidc,
      higherFormation: inferredHigher.get(unitId) || e.higherFormation || '',
      isAggregated: e.isAggregated,
      echelonTier: e.isAggregated ? getEchelonTier(baseSidc) : null,
      moved,
      staticFrame: isDynamic ? null : firstValid,
      frames: isDynamic ? frames : null,
      damageTimeline,
      intelTimeline,
    });
  }

  // Build side-level default identity lookup from loaded entities (avoids assuming Side 1 = Hostile)
  const sideIdentityMap = new Map();
  for (const m of metaByUnitId.values()) {
    if (!sideIdentityMap.has(m.entity.sideId)) {
      sideIdentityMap.set(m.entity.sideId, m.identity);
    }
  }

  // Enrich combat events with full unit names & resolved identities
  const combatEvents = (eventTimeline?.combatEvents || []).map((ev) => {
    const fm = ev.firerId ? metaByUnitId.get(ev.firerId) : null;
    const tm = ev.targetId ? metaByUnitId.get(ev.targetId) : null;
    const fallbackSideId = (s) => sideIdentityMap.get(s) || (s === 1 ? '6' : s === 2 ? '3' : '4');
    return {
      ...ev,
      firerName: fm?.displayName || ev.firerName || (ev.firerId ? `#${ev.firerId}` : 'Система'),
      firerIdentity: fm?.identity || (ev.firerSide ? fallbackSideId(ev.firerSide) : '4'),
      targetName: ev.targetId ? (tm?.displayName || ev.targetName || `#${ev.targetId}`) : (ev.targetName || ''),
      targetIdentity: ev.targetId ? (tm?.identity || fallbackSideId(ev.targetSide)) : '',
    };
  });

  const barriers = eventTimeline?.barriers || [];

  return {
    clocks,
    minClock: clocks[0],
    maxClock: clocks[K - 1],
    entityCount: entities.length,
    movingCount: entities.filter((e) => e.moved).length,
    combatEventCount: combatEvents.length,
    barrierCount: barriers.length,
    hasEvents: Boolean(eventTimeline),
    entities,
    combatEvents,
    barriers,
  };
}
