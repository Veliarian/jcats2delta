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
export function synthesizeAggregatedCoords(entities = [], resolveMapping, { fplan = null } = {}) {
  const bySide = new Map();
  for (const e of entities) {
    const key = String(e.sideId);
    let arr = bySide.get(key);
    if (!arr) {
      arr = [];
      bySide.set(key, arr);
    }
    arr.push(e);
  }

  const result = new Map();
  const hasFplan = Boolean(fplan?.parentByUnitId?.size);

  const collectFplanAncestors = (startUid) => {
    const out = [];
    const seen = new Set();
    let cur = startUid;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      out.push(cur);
      cur = fplan.parentByUnitId.get(cur) || null;
    }
    return out;
  };

  for (const list of bySide.values()) {
    const sorted = list.slice().sort((a, b) => Number(a.unitId) - Number(b.unitId));
    const stack = [];
    const kidsByAgg = new Map();
    const emptyAggs = [];

    for (const e of sorted) {
      if (e.isAggregated) {
        kidsByAgg.set(e.unitId, []);
        if (!e.hasCoords) emptyAggs.push(e);
      }
    }

    for (const e of sorted) {
      if (e.isAggregated) {
        const sidc = resolveMapping ? resolveMapping(e).sidc : '';
        const rank = getEchelonRank(sidc);
        while (stack.length && stack[stack.length - 1].rank <= rank) {
          stack.pop();
        }
        if (e.hasCoords && e.alive > 0) {
          const fplanAnc = hasFplan && fplan.unitsById?.has(e.unitId)
            ? collectFplanAncestors(fplan.parentByUnitId.get(e.unitId))
            : null;
          if (fplanAnc && fplanAnc.length > 0) {
            for (const ancId of fplanAnc) {
              const arr = kidsByAgg.get(ancId);
              if (arr) arr.push(e);
            }
          } else {
            for (const s of stack) {
              kidsByAgg.get(s.id).push(e);
            }
          }
        }
        stack.push({ id: e.unitId, rank });
      } else if (e.hasCoords && e.alive > 0) {
        const parentAgg = e.parentUnitId && kidsByAgg.has(e.parentUnitId)
          ? e.parentUnitId
          : stack.length > 0
            ? stack[stack.length - 1].id
            : null;
        const fplanAnc = hasFplan && parentAgg && fplan.unitsById?.has(parentAgg)
          ? collectFplanAncestors(parentAgg)
          : null;
        if (fplanAnc && fplanAnc.length > 0) {
          for (const ancId of fplanAnc) {
            const arr = kidsByAgg.get(ancId);
            if (arr) arr.push(e);
          }
        } else if (stack.length > 0) {
          for (const s of stack) {
            kidsByAgg.get(s.id).push(e);
          }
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

/**
 * Infers each unit's parent formation chain (e.g. "1 PL · 105 PRYKZ") from the JCATS
 * pre-order `unitId` hierarchy per side, so subordinate units (e.g. "1 PL", "1 SEC")
 * clearly display which brigade / regiment / company they belong to.
 *
 * Returns Map<unitId, string>.
 */
export function inferHigherFormations(entities = [], resolveMapping, { fplan = null } = {}) {
  const bySide = new Map();
  for (const e of entities) {
    const key = String(e.sideId);
    let arr = bySide.get(key);
    if (!arr) {
      arr = [];
      bySide.set(key, arr);
    }
    arr.push(e);
  }

  const result = new Map();
  const hasFplan = Boolean(fplan?.higherFormationByUnitId);

  for (const list of bySide.values()) {
    const sorted = list.slice().sort((a, b) => Number(a.unitId) - Number(b.unitId));
    const stack = [];

    for (const e of sorted) {
      const cleanName = String(e.unitName || e.unitType || '').replace(/_\d+$/, '').trim();
      const nameKey = cleanName.toLowerCase();

      if (hasFplan) {
        const exact = fplan.higherFormationByUnitId.get(e.unitId);
        if (exact) {
          result.set(e.unitId, exact);
          continue;
        }
        if (!e.isAggregated && e.parentUnitId && fplan.unitsById?.has(e.parentUnitId)) {
          const parName = fplan.unitsById.get(e.parentUnitId).name;
          const parHigher = fplan.higherFormationByUnitId.get(e.parentUnitId);
          const top = parHigher ? parHigher.split(' · ').pop() : '';
          result.set(e.unitId, top && top !== parName ? `${parName} · ${top}` : parName);
          continue;
        }
      }

      let rank = 0;
      if (e.isAggregated) {
        const sidc = resolveMapping ? resolveMapping(e).sidc : '';
        rank = getEchelonRank(sidc);
        while (stack.length && stack[stack.length - 1].rank <= rank) {
          stack.pop();
        }
        // Prevent duplicate sibling names (e.g. second "1 PL") from falsely attaching to previous parent
        while (stack.length && nameKey && stack[stack.length - 1].seenChildren.has(nameKey)) {
          stack.pop();
        }
      }

      const validAncestors = [];
      const eNum = Number(e.unitId);
      for (const a of stack) {
        if (a.hasCoords && e.parentUnitId !== a.id && Math.abs(eNum - Number(a.id)) > 500) {
          continue;
        }
        if (a.name && a.name.toLowerCase() !== nameKey) {
          validAncestors.push(a.name);
        }
      }

      if (validAncestors.length === 1) {
        result.set(e.unitId, validAncestors[0]);
      } else if (validAncestors.length >= 2) {
        const top = validAncestors[0];
        const immediate = validAncestors[validAncestors.length - 1];
        result.set(e.unitId, top === immediate ? top : `${immediate} · ${top}`);
      }

      if (e.isAggregated) {
        if (nameKey && stack.length > 0) {
          stack[stack.length - 1].seenChildren.add(nameKey);
        }
        stack.push({
          id: e.unitId,
          rank,
          name: cleanName,
          hasCoords: Boolean(e.hasCoords),
          seenChildren: new Set(),
        });
      }
    }
  }

  return result;
}
