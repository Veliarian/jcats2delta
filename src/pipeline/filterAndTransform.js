/**
 * Filtering, Fog-of-War resolution, SIDC synthesis, and Delta attribute preparation pipeline.
 */

import { applyDynamicSidc, isValidSidc20 } from '../symbology/sidcHelper.js';
import { evaluateEntityIntel } from '../parsers/datevent/index.js';
import {
  getEchelonTier,
  matchesEchelonFilter,
  synthesizeAggregatedCoords,
  inferHigherFormations,
} from '../parsers/echelonHelper.js';

/**
 * Format Date as Delta-compatible yyyy-MM-ddThh:mm:ss (local or UTC ISO without fractional ms).
 */
export function formatDeltaDatetime(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  );
}

/**
 * Compute observation timestamp from optional exercise start ISO + simulation clock (minutes).
 */
function computeObservationDatetime(simStartIso, clockMinutes) {
  if (simStartIso) {
    const base = new Date(simStartIso);
    if (!Number.isNaN(base.getTime())) {
      const ms = base.getTime() + Math.round((Number(clockMinutes) || 0) * 60 * 1000);
      return formatDeltaDatetime(new Date(ms));
    }
  }
  return formatDeltaDatetime(new Date());
}

/**
 * Resolve effective APP-6D identity ('1'..'6') for an entity considering overrides.
 */
export function resolveEntityIdentity(entity, identityOverrides = {}) {
  const forceKey = `force:${entity.sideId}:${entity.forceId}`;
  const sideKey = `side:${entity.sideId}`;
  if (identityOverrides[forceKey]) return String(identityOverrides[forceKey]);
  if (identityOverrides[sideKey]) return String(identityOverrides[sideKey]);
  return entity.defaultIdentity || '1';
}

/**
 * Infer friendly observer side IDs dynamically from entity identities (Friend '3' or Assumed Friend '2'),
 * so scenarios where friendly forces are Side 1 (or any other side number) work out of the box.
 */
export function inferFriendlyObserverSides(entities = [], identityOverrides = {}) {
  const obs = new Set();
  for (const e of entities) {
    const id = resolveEntityIdentity(e, identityOverrides);
    if (id === '3' || id === '2') obs.add(e.sideId);
  }
  return obs.size > 0 ? [...obs] : [2, 3];
}

/**
 * Clean display name for Delta: removes redundant "_<unitId>" suffix if desired, or preserves short callsign.
 */
function formatDisplayName(entity, { stripIdSuffix = false } = {}) {
  let name = entity.unitName || entity.unitType || `ID-${entity.unitId}`;
  if (stripIdSuffix && name.endsWith(`_${entity.unitId}`)) {
    name = name.slice(0, -(entity.unitId.length + 1));
  }
  return name.slice(0, 80);
}

/**
 * Build concise Delta comments (max 2048 chars) with rich JCATS tactical context.
 */
function buildComments(entity, intel, { clock, synthesizedCoords = false }) {
  const parts = [];
  parts.push(`JCATS ID: ${entity.unitId}`);
  parts.push(`Клас: ${entity.unitType}`);
  parts.push(`Сторона/Сили: ${entity.sideName} / ${entity.forceName}`);
  if (entity.isAggregated) {
    parts.push(`Склад: живих ${entity.alive}, втрат ${entity.losses}`);
    if (synthesizedCoords) parts.push('(центр підрозділу)');
  }
  if (entity.passengerCount > 0) {
    parts.push(`Десант на борту: ${entity.passengerAliveCount}/${entity.passengerCount}`);
  }
  if (entity.elevM) {
    parts.push(`Висота: ${entity.elevM} м`);
  }
  if (entity.fuel !== null && entity.fuel > 0) {
    parts.push(`Паливо: ${Math.round(entity.fuel)}`);
  }
  parts.push(`Час симуляції: T+${clock} хв`);
  if (intel?.everSpotted) {
    const trackState = intel.currentlyAcquired
      ? `активний контакт (${intel.activeObserverCount} спостер.)`
      : `останній контакт T+${intel.lastClock} хв`;
    parts.push(`Розвідка: ${intel.maxLevelLabel || 'Виявлено'}, ${trackState}`);
  }
  if (intel?.damage && intel.damage.worstCode !== 'KK') {
    parts.push(`Стан: ${intel.damage.label} (T+${intel.damage.lastClock} хв)`);
  }
  return parts.join(' | ').slice(0, 2048);
}

/**
 * Run full filtering & transformation pipeline.
 */
export function runPipeline({
  snapshot,
  eventData = null,
  resolveMapping,
  options = {},
  fplan = null,
}) {
  const {
    sides = null, // null = all
    forces = null, // null = all
    platClasses = null, // null = all (controlled by includeAggregated / includeDismounts)
    includeAggregated = false,
    hideEmptyAggregated = true,
    aggMinEchelon = null,
    aggAllowedEchelons = null,
    synthesizeDisaggregated830 = false,
    hideMountedPassengers = true,
    includeDismounts = true,
    includeDestroyed = true,
    fogOfWarMode = 'ground_truth', // 'ground_truth' | 'ever_spotted' | 'currently_tracked'
    friendlyObserverSides = null,
    useLastSpottedCoords = true,
    identityOverrides = {},
    sidcContext = '0',
    searchQuery = '',
    excludedMappingKeys = [],
    excludedUnitIds = [],
    simStartIso = '',
    stripIdSuffix = false,
    friendlyReliability = 'A1',
    hostileReliability = 'B2',
    onlyMoving = false,
  } = options;

  const sideSet = Array.isArray(sides) ? new Set(sides.map(Number)) : null;
  const forceSet = Array.isArray(forces) ? new Set(forces) : null;
  const platSet = Array.isArray(platClasses) ? new Set(platClasses.map(Number)) : null;
  const excludedKeysSet = new Set(excludedMappingKeys || []);
  const excludedIdsSet = new Set((excludedUnitIds || []).map(String));
  const query = (searchQuery || '').trim().toLowerCase();
  const effectiveObserverSides =
    Array.isArray(friendlyObserverSides) && friendlyObserverSides.length > 0
      ? friendlyObserverSides.map(Number)
      : inferFriendlyObserverSides(snapshot.entities, identityOverrides);
  const synthCoords =
    includeAggregated && synthesizeDisaggregated830
      ? synthesizeAggregatedCoords(snapshot.entities, resolveMapping, { fplan })
      : null;
  const inferredHigher = inferHigherFormations(snapshot.entities, resolveMapping, { fplan });

  const items = [];
  const stats = {
    totalInSnapshot: snapshot.entities.length,
    exportedCount: 0,
    skippedNoCoords: 0,
    skippedAggregated: 0,
    skippedMounted: 0,
    skippedDismounts: 0,
    skippedDestroyed: 0,
    skippedFogOfWar: 0,
    skippedFilter: 0,
    byIdentity: {},
    byPlatClass: {},
    byStatus: { intact: 0, damaged: 0, destroyed: 0 },
    unmappedKeys: new Set(),
    warnings: [],
  };

  for (const entity of snapshot.entities) {
    const synth = entity.isAggregated && !entity.hasCoords && synthCoords ? synthCoords.get(entity.unitId) : null;

    // 1. Coordinates check (empty 830 units have no coords unless synthesized)
    if (!entity.hasCoords && !synth) {
      if (hideEmptyAggregated || !entity.isAggregated) {
        stats.skippedNoCoords++;
        continue;
      }
    }

    // 2. Aggregated units (830) toggle
    if (entity.isAggregated && !includeAggregated) {
      stats.skippedAggregated++;
      continue;
    }

    // 3. Mounted passengers inside vehicles (310/500)
    if (entity.isMounted && hideMountedPassengers) {
      stats.skippedMounted++;
      continue;
    }

    // 4. Dismounted infantry quick toggle
    if (entity.platClass === 400 && !includeDismounts) {
      stats.skippedDismounts++;
      continue;
    }

    // 5. Side / Force / PlatClass / Manual exclusion filters
    if (sideSet && !sideSet.has(entity.sideId)) {
      stats.skippedFilter++;
      continue;
    }
    if (forceSet && !forceSet.has(`${entity.sideId}:${entity.forceId}`)) {
      stats.skippedFilter++;
      continue;
    }
    if (platSet && !platSet.has(entity.platClass)) {
      stats.skippedFilter++;
      continue;
    }
    if (excludedKeysSet.has(entity.mappingKey) || excludedIdsSet.has(String(entity.unitId))) {
      stats.skippedFilter++;
      continue;
    }
    if (onlyMoving && !(entity.speed > 0)) {
      stats.skippedFilter++;
      continue;
    }
    if (query) {
      const hay = `${entity.unitName} ${entity.unitType} ${entity.symbol} ${entity.forceName} ${entity.sideName} ${entity.unitId}`.toLowerCase();
      if (!hay.includes(query)) {
        stats.skippedFilter++;
        continue;
      }
    }

    // 6. Resolve SIDC mapping & echelon filter for 830 aggregated units
    const resolved = resolveMapping(entity);
    if (entity.isAggregated && !matchesEchelonFilter(resolved.sidc, { aggMinEchelon, aggAllowedEchelons })) {
      stats.skippedFilter++;
      continue;
    }
    if (resolved.source === 'fallback') {
      stats.unmappedKeys.add(entity.mappingKey);
    }

    // 7. Identity & Fog-of-War / Damage evaluation
    const identity = resolveEntityIdentity(entity, identityOverrides);
    const isHostileLike = identity === '6' || identity === '5' || identity === '1';
    const intel = eventData
      ? evaluateEntityIntel(entity, eventData, effectiveObserverSides, snapshot.coordTransform)
      : null;

    let lat = synth ? synth.lat : entity.lat;
    let lon = synth ? synth.lon : entity.lon;
    let elevM = synth ? synth.elevM : entity.elevM;
    let obsClock = snapshot.clock;
    let usedLastSpottedCoords = false;

    if (fogOfWarMode !== 'ground_truth' && isHostileLike && eventData) {
      // For aggregated 830 enemy units, check if unit itself was spotted; if not, skip in strict FoW
      const spotted = intel?.everSpotted || false;
      const active = intel?.currentlyAcquired || false;

      if (fogOfWarMode === 'currently_tracked' && !active) {
        stats.skippedFogOfWar++;
        continue;
      }
      if (fogOfWarMode === 'ever_spotted' && !spotted) {
        stats.skippedFogOfWar++;
        continue;
      }

      // Realistic FoW: if contact was broken, pin enemy to last-spotted position & timestamp!
      if (!active && useLastSpottedCoords && intel?.lastSpottedCoords) {
        lat = intel.lastSpottedCoords.lat;
        lon = intel.lastSpottedCoords.lon;
        elevM = intel.lastSpottedCoords.elevM ?? elevM;
        obsClock = intel.lastClock ?? obsClock;
        usedLastSpottedCoords = true;
      }
    }

    // 8. Operational status & final SIDC
    const effAlive = synth ? synth.alive : entity.alive;
    let statusCode = '0';
    let statusBucket = 'intact';
    let damageDetails = '';

    if (entity.isDestroyed || intel?.damage?.worstCode === 'KK') {
      statusCode = '4';
      statusBucket = 'destroyed';
      damageDetails = intel?.damage?.label || 'Знищено (JCATS LOSSES=1)';
    } else if (intel?.damage && ['MFP', 'MOB', 'FP'].includes(intel.damage.worstCode)) {
      statusCode = '3';
      statusBucket = 'damaged';
      damageDetails = intel.damage.label;
    }

    if (statusBucket === 'destroyed' && !includeDestroyed) {
      stats.skippedDestroyed++;
      continue;
    }

    const finalSidc = applyDynamicSidc(resolved.sidc, {
      identity,
      status: statusCode,
      context: sidcContext,
    });

    // 9. Assemble Delta properties respecting Delta length constraints
    const quantity = entity.isAggregated && effAlive > 1
      ? effAlive
      : entity.passengerAliveCount > 0
        ? undefined
        : undefined;

    const additionalInfo = entity.isAggregated
      ? `A:${effAlive} L:${entity.losses}`.slice(0, 20)
      : entity.passengerAliveCount > 0
        ? `Десант:${entity.passengerAliveCount}`.slice(0, 20)
        : (entity.platClass === 700 && entity.elevM ? `H:${entity.elevM}m`.slice(0, 20) : '');

    const staffComments = (entity.forceName && !entity.forceName.startsWith('.') ? entity.forceName : '').slice(0, 20);
    const higherFormation = (inferredHigher.get(entity.unitId) || entity.higherFormation || '').slice(0, 60);

    const item = {
      entityKey: `${entity.sideId}:${entity.unitId}`,
      unitId: entity.unitId,
      sideId: entity.sideId,
      sideName: entity.sideName,
      forceId: entity.forceId,
      forceName: entity.forceName,
      platClass: entity.platClass,
      unitType: entity.unitType,
      symbol: entity.symbol,
      mappingKey: entity.mappingKey,
      mappingSource: resolved.source,
      mappingLabel: resolved.label,
      templateSidc: resolved.sidc,
      sidc: finalSidc,
      sidcValid: isValidSidc20(finalSidc),
      identity,
      statusCode,
      statusBucket,
      name: formatDisplayName(entity, { stripIdSuffix }),
      lat,
      lon,
      elevM,
      speed: usedLastSpottedCoords ? 0 : Math.round(entity.speed || 0),
      direction: Math.round(entity.direction || 0),
      quantity,
      higherFormation,
      staffComments,
      additionalInfo,
      platformType: resolved.platformType || '',
      damageDetails: damageDetails.slice(0, 255),
      observationDatetime: computeObservationDatetime(simStartIso, obsClock),
      reliabilityCredibility: isHostileLike ? hostileReliability : friendlyReliability,
      comments: buildComments(
        synth ? { ...entity, alive: effAlive } : entity,
        intel,
        { clock: obsClock, synthesizedCoords: Boolean(synth) }
      ),
      isAggregated: entity.isAggregated,
      echelonTier: entity.isAggregated ? getEchelonTier(finalSidc) : null,
      synthesizedCoords: Boolean(synth),
      isMounted: entity.isMounted,
      passengerCount: entity.passengerCount,
      alive: effAlive,
      losses: entity.losses,
      intel: intel
        ? {
            everSpotted: intel.everSpotted,
            currentlyAcquired: intel.currentlyAcquired,
            activeObserverCount: intel.activeObserverCount,
            lastClock: intel.lastClock,
            maxLevelLabel: intel.maxLevelLabel,
            usedLastSpottedCoords,
            damageCode: intel.damage?.worstCode || null,
          }
        : null,
    };

    items.push(item);
    stats.exportedCount++;
    stats.byIdentity[identity] = (stats.byIdentity[identity] || 0) + 1;
    stats.byPlatClass[entity.platClass] = (stats.byPlatClass[entity.platClass] || 0) + 1;
    stats.byStatus[statusBucket]++;
  }

  if (items.length > 6500) {
    stats.warnings.push(`Кількість об'єктів (${items.length}) перевищує ліміт Delta для одного файлу (6 500). Скористайтеся фільтрами або розділіть по сторонах.`);
  }
  if (fogOfWarMode !== 'ground_truth' && !eventData) {
    stats.warnings.push('Обрано режим «Туман війни», але файл datevent0000.dat не завантажено — показуються всі об\'єкти.');
  }

  return {
    items,
    stats: {
      ...stats,
      unmappedKeys: [...stats.unmappedKeys],
    },
  };
}
