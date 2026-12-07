/**
 * APP-6D Echelon extraction, hierarchical tier filtering, and centroid synthesis
 * for JCATS PLATCLASS 830 aggregated command units.
 */

export function getEchelonTier(sidc) {
  const code = parseInt((sidc || '').slice(8, 10), 10);
  if (Number.isNaN(code) || code <= 0) return '00';
  if (code >= 16) return '16';
  if (code === 15) return '15';
  if (code === 14) return '14';
  if (code >= 11 && code <= 13) return '12';
  return '00';
}

export function getEchelonRank(sidc) {
  const code = parseInt((sidc || '').slice(8, 10), 10);
  if (Number.isNaN(code) || code <= 0) return 0;
  return code;
}

export function matchesEchelonFilter(sidc, { aggMinEchelon = null, aggAllowedEchelons = null } = {}) {
  if (Array.isArray(aggAllowedEchelons) && aggAllowedEchelons.length > 0) {
    return aggAllowedEchelons.includes(getEchelonTier(sidc));
  }
  if (
    aggMinEchelon !== null &&
    aggMinEchelon !== '' &&
    !Number.isNaN(Number(aggMinEchelon)) &&
    Number(aggMinEchelon) > 0
  ) {
    return getEchelonRank(sidc) >= Number(aggMinEchelon);
  }
  return true;
}

/**
 * Synthesize map coordinates for disaggregated 830 units (which have lat="" / lon="" in JCATS)
 * from the mean centroid of their live subordinate entities in pre-order unitId hierarchy.
 *
 * Returns Map<unitId, { lat, lon, elevM, alive, synthesized: true }> without mutating input entities.
 */
export function synthesizeAggregatedCoords(entities = [], resolveMapping) {
  const bySideForce = new Map();
  for (const e of entities) {
    const key = `${e.sideId}:${e.forceId}`;
    let arr = bySideForce.get(key);
    if (!arr) {
      arr = [];
      bySideForce.set(key, arr);
    }
    arr.push(e);
  }

  const result = new Map();

  for (const list of bySideForce.values()) {
    const sorted = list.slice().sort((a, b) => Number(a.unitId) - Number(b.unitId));
    const stack = [];
    const kidsByAgg = new Map();
    const emptyAggs = [];

    for (const e of sorted) {
      if (e.isAggregated) {
        const sidc = resolveMapping ? resolveMapping(e).sidc : '';
        const rank = getEchelonRank(sidc);
        while (stack.length && stack[stack.length - 1].rank <= rank) {
          stack.pop();
        }
        stack.push({ id: e.unitId, rank });
        kidsByAgg.set(e.unitId, []);
        if (!e.hasCoords) emptyAggs.push(e);
      } else if (e.hasCoords && e.alive > 0 && stack.length > 0) {
        for (const s of stack) {
          kidsByAgg.get(s.id).push(e);
        }
      }
    }

    for (const agg of emptyAggs) {
      const kids = kidsByAgg.get(agg.unitId);
      if (!kids || kids.length === 0) continue;
      let sumLat = 0;
      let sumLon = 0;
      let sumElev = 0;
      for (const k of kids) {
        sumLat += k.lat;
        sumLon += k.lon;
        sumElev += k.elevM || 0;
      }
      const n = kids.length;
      result.set(agg.unitId, {
        lat: Number((sumLat / n).toFixed(6)),
        lon: Number((sumLon / n).toFixed(6)),
        elevM: Math.round(sumElev / n),
        alive: n,
        synthesized: true,
      });
    }
  }

  return result;
}
