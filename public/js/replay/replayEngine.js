/**
 * Client-side 60 FPS AAR Replay Engine.
 * Interpolates entity positions, headings, movement trails, dynamic combat damage,
 * Fog-of-War visibility transitions, and combat FX at any continuous clock `t` (in sim minutes).
 */

export function formatSimClock(tMin) {
  const safe = Math.max(0, Number(tMin) || 0);
  const totalSec = Math.round(safe * 60);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const p = (n) => String(n).padStart(2, '0');
  return hrs > 0 ? `T+${p(hrs)}:${p(mins)}:${p(secs)}` : `T+${p(mins)}:${p(secs)}`;
}

export function formatWallClock(simStartIso, tMin) {
  if (!simStartIso) return '';
  const base = new Date(simStartIso);
  if (Number.isNaN(base.getTime())) return '';
  const d = new Date(base.getTime() + Math.round((Number(tMin) || 0) * 60 * 1000));
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function lerpAngle(a, b, alpha) {
  const diff = ((((b - a) % 360) + 540) % 360) - 180;
  return (a + diff * alpha + 360) % 360;
}

function patchStatusOnSidc(baseSidc, statusCode) {
  if (!baseSidc || baseSidc.length !== 20) return baseSidc;
  return baseSidc.slice(0, 6) + statusCode + baseSidc.slice(7);
}

/**
 * Find the latest record in a sorted timeline array whose `.t <= t`.
 */
function findLatestAt(arr, t) {
  if (!arr || arr.length === 0) return null;
  if (t < arr[0].t) return null;
  let lo = 0;
  let hi = arr.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (arr[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return arr[lo];
}

/**
 * Linearly interpolate `[lat, lon]` from entity keyframes at any continuous time `targetT`.
 */
function interpolateFramePos(frames, clocks, targetT) {
  const K = clocks.length;
  if (!K) return null;
  if (K === 1 || targetT <= clocks[0]) {
    const f = frames[0];
    return f ? [f[0], f[1]] : null;
  }
  if (targetT >= clocks[K - 1]) {
    const f = frames[K - 1];
    return f ? [f[0], f[1]] : null;
  }

  let lo = 0;
  let hi = K - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (clocks[mid] <= targetT) lo = mid;
    else hi = mid - 1;
  }
  const j0 = lo;
  const j1 = Math.min(K - 1, j0 + 1);
  const f0 = frames[j0];
  const f1 = frames[j1];
  if (f0 && f1 && j0 !== j1) {
    const span = clocks[j1] - clocks[j0];
    const a = span > 0 ? Math.max(0, Math.min(1, (targetT - clocks[j0]) / span)) : 0;
    return [f0[0] + (f1[0] - f0[0]) * a, f0[1] + (f1[1] - f0[1]) * a];
  }
  const f = f0 || f1;
  return f ? [f[0], f[1]] : null;
}

/**
 * Evaluate the complete battlefield state at continuous replay time `t` (minutes).
 */
export function evaluateTimelineAt(bundle, t, options = {}) {
  if (!bundle || !bundle.clocks || bundle.clocks.length === 0) {
    return {
      items: [],
      trails: [],
      activeEffects: [],
      activeBarriers: [],
      counts: { total: 0, friend: 0, hostile: 0, intact: 0, damaged: 0, destroyed: 0, moving: 0, hiddenFow: 0 },
    };
  }

  const {
    fogOfWarMode = 'ground_truth',
    useLastSpottedCoords = true,
    includeDestroyed = true,
    onlyMoving = false,
    quickFilter = 'all',
    searchQuery = '',
    showTrails = true,
    showCombatFx = true,
    showBarriers = true,
    trailWindowMin = 3,
    fireFxWindowMin = 0.4,
    impactFxWindowMin = 1.4,
  } = options;

  const clocks = bundle.clocks;
  const K = clocks.length;
  const clampedT = Math.max(clocks[0], Math.min(clocks[K - 1], Number(t) || 0));

  // Find bracketing keyframe indices k0 <= t <= k1
  let k0 = 0;
  let k1 = 0;
  let alpha = 0;
  if (K > 1) {
    let lo = 0;
    let hi = K - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (clocks[mid] <= clampedT) lo = mid;
      else hi = mid - 1;
    }
    k0 = lo;
    k1 = Math.min(K - 1, k0 + 1);
    const span = clocks[k1] - clocks[k0];
    alpha = span > 0 ? Math.max(0, Math.min(1, (clampedT - clocks[k0]) / span)) : 0;
  }

  const query = (searchQuery || '').trim().toLowerCase();
  const items = [];
  const trails = [];
  const visibleUnitIds = new Set();
  const counts = {
    total: 0,
    friend: 0,
    hostile: 0,
    intact: 0,
    damaged: 0,
    destroyed: 0,
    moving: 0,
    hiddenFow: 0,
  };

  for (const ent of bundle.entities) {
    // 1. Interpolate kinematic frame [lat, lon, elevM, speed, dir, alive, losses, passengers]
    let lat, lon, elevM, speed, direction, alive, losses, passengers;
    if (ent.staticFrame) {
      [lat, lon, elevM, speed, direction, alive, losses, passengers] = ent.staticFrame;
    } else {
      const f0 = ent.frames[k0];
      const f1 = ent.frames[k1];
      if (!f0 && !f1) continue;
      if (f0 && f1 && k0 !== k1) {
        lat = f0[0] + (f1[0] - f0[0]) * alpha;
        lon = f0[1] + (f1[1] - f0[1]) * alpha;
        elevM = Math.round(f0[2] + (f1[2] - f0[2]) * alpha);
        speed = Math.round(f0[3] + (f1[3] - f0[3]) * alpha);
        direction = Math.round(lerpAngle(f0[4], f1[4], alpha));
        // If actual position changed across this interval, infer motion even if instantaneous speed was 0 at boundary
        if (speed === 0 && (Math.abs(f1[0] - f0[0]) > 0.00008 || Math.abs(f1[1] - f0[1]) > 0.00008)) {
          const dtH = (clocks[k1] - clocks[k0]) / 60;
          if (dtH > 0) {
            const dKm = Math.hypot((f1[0] - f0[0]) * 111.32, (f1[1] - f0[1]) * 111.32 * Math.cos((lat * Math.PI) / 180));
            speed = Math.round(dKm / dtH);
          }
        }
        alive = alpha >= 0.99 ? f1[5] : f0[5];
        losses = alpha >= 0.99 ? f1[6] : f0[6];
        passengers = f0[7];
      } else {
        const f = f0 || f1;
        [lat, lon, elevM, speed, direction, alive, losses, passengers] = f;
      }
    }

    // 2. Resolve exact damage status at continuous time `t` + freeze killed unit at exact kill coords
    let statusCode = '0';
    let statusBucket = 'intact';
    let damageDetails = '';
    let damageCode = null;
    let killClock = null;
    const dmgRec = findLatestAt(ent.damageTimeline, clampedT);
    if (dmgRec) {
      statusCode = dmgRec.status;
      damageCode = dmgRec.code;
      damageDetails = dmgRec.label;
      if (statusCode === '4') {
        statusBucket = 'destroyed';
        killClock = dmgRec.t;
        if (Number.isFinite(dmgRec.lat) && Number.isFinite(dmgRec.lon)) {
          lat = dmgRec.lat;
          lon = dmgRec.lon;
        }
      } else if (statusCode === '3') {
        statusBucket = 'damaged';
      }
    } else if (alive === 0 && losses > 0) {
      statusCode = '4';
      statusBucket = 'destroyed';
      damageDetails = 'Знищено (JCATS LOSSES=1)';
    }

    if (statusBucket === 'destroyed' && !includeDestroyed) continue;
    if (statusBucket === 'destroyed') speed = 0;

    // 3. Fog of War resolution at continuous time `t`
    const isHostileLike = ent.identity === '6' || ent.identity === '5' || ent.identity === '1';
    let intel = null;
    let usedLastSpottedCoords = false;

    if (bundle.hasEvents && isHostileLike) {
      const rec = findLatestAt(ent.intelTimeline, clampedT);
      if (rec) {
        intel = {
          everSpotted: true,
          currentlyAcquired: rec.active,
          activeObserverCount: rec.activeCount,
          lastClock: rec.lastT,
          maxLevelLabel: rec.levelLabel,
          usedLastSpottedCoords: false,
          damageCode,
        };
      }
      if (fogOfWarMode !== 'ground_truth') {
        if (!rec) {
          counts.hiddenFow++;
          continue;
        }
        if (fogOfWarMode === 'currently_tracked' && !rec.active) {
          counts.hiddenFow++;
          continue;
        }
        if (!rec.active && useLastSpottedCoords && rec.lat !== null && rec.lon !== null) {
          lat = rec.lat;
          lon = rec.lon;
          speed = 0;
          usedLastSpottedCoords = true;
          intel.usedLastSpottedCoords = true;
        }
      }
    } else if (damageCode) {
      intel = {
        everSpotted: false,
        currentlyAcquired: false,
        activeObserverCount: 0,
        lastClock: null,
        maxLevelLabel: '',
        usedLastSpottedCoords: false,
        damageCode,
      };
    }

    // Mark unit as visible to friendly side (used for strict Fog-of-War filtering on combat FX)
    visibleUnitIds.add(ent.unitId);

    // 4. Quick filters & search (keep recently killed units briefly visible even when onlyMoving is on)
    const recentlyKilled = killClock !== null && clampedT - killClock <= impactFxWindowMin;
    if (onlyMoving && !(speed > 0) && !recentlyKilled) continue;
    if (quickFilter === 'friend' && ent.identity !== '3' && ent.identity !== '2') continue;
    if (quickFilter === 'hostile' && ent.identity !== '6' && ent.identity !== '5') continue;
    if (quickFilter === 'losses' && statusBucket === 'intact') continue;
    if (quickFilter === 'moving' && !(speed > 0)) continue;

    if (query) {
      const hay = `${ent.name} ${ent.unitId} ${ent.unitType} ${ent.forceName} ${ent.sideName} ${ent.baseSidc}`.toLowerCase();
      if (!hay.includes(query)) continue;
    }

    const sidc = patchStatusOnSidc(ent.baseSidc, statusCode);

    // Sliding-window fading trail over [tailT, endT]; auto-clears once unit stops or is destroyed
    if (showTrails && ent.moved && ent.frames && !usedLastSpottedCoords) {
      const win = Math.max(0.25, Number(trailWindowMin) || 3);
      const tailT = Math.max(clocks[0], clampedT - win);
      const endT = killClock !== null ? Math.min(clampedT, killClock) : clampedT;

      if (endT > tailT + 0.001) {
        const pts = [];
        const pushPt = (pLat, pLon, ratio) => {
          const r = Math.max(0, Math.min(1, ratio));
          if (
            pts.length === 0 ||
            Math.abs(pts[pts.length - 1][0] - pLat) > 0.00001 ||
            Math.abs(pts[pts.length - 1][1] - pLon) > 0.00001
          ) {
            pts.push([pLat, pLon, r]);
          } else {
            pts[pts.length - 1][2] = r;
          }
        };

        const tailPos = interpolateFramePos(ent.frames, clocks, tailT);
        if (tailPos) pushPt(tailPos[0], tailPos[1], 0);

        for (let i = 0; i < K; i++) {
          const clk = clocks[i];
          if (clk <= tailT + 0.001) continue;
          if (clk >= endT - 0.001) break;
          const f = ent.frames[i];
          if (f) pushPt(f[0], f[1], (clk - tailT) / win);
        }

        const headPos = endT < clampedT - 0.001 ? [lat, lon] : [lat, lon];
        pushPt(headPos[0], headPos[1], (endT - tailT) / win);

        if (pts.length >= 2) {
          let maxDisp = 0;
          const [lat0, lon0] = pts[0];
          for (let i = 1; i < pts.length; i++) {
            const d = Math.hypot(pts[i][0] - lat0, pts[i][1] - lon0);
            if (d > maxDisp) maxDisp = d;
          }
          if (maxDisp > 0.00003) {
            trails.push({
              unitId: ent.unitId,
              identity: ent.identity,
              points: pts,
            });
          }
        }
      }
    }

    const item = {
      entityKey: ent.entityKey,
      unitId: ent.unitId,
      sideId: ent.sideId,
      sideName: ent.sideName,
      forceId: ent.forceId,
      forceName: ent.forceName,
      platClass: ent.platClass,
      unitType: ent.unitType,
      symbol: ent.symbol,
      mappingKey: ent.mappingKey,
      sidc,
      identity: ent.identity,
      statusCode,
      statusBucket,
      name: ent.name,
      lat,
      lon,
      elevM,
      speed,
      direction,
      higherFormation: ent.higherFormation,
      isAggregated: ent.isAggregated,
      passengerCount: passengers,
      alive,
      losses,
      damageDetails,
      intel,
      comments: `JCATS ID: ${ent.unitId} | ${ent.unitType} | ${ent.sideName} / ${ent.forceName} | ${formatSimClock(clampedT)}`,
    };

    items.push(item);
    counts.total++;
    if (ent.identity === '3' || ent.identity === '2') counts.friend++;
    if (ent.identity === '6' || ent.identity === '5') counts.hostile++;
    counts[statusBucket]++;
    if (speed > 0) counts.moving++;
  }

  // 5. Collect active combat FX around current playhead `clampedT` (with strict FoW filtering)
  const activeEffects = [];
  const enforceFow = bundle.hasEvents && fogOfWarMode !== 'ground_truth';
  if (showCombatFx && bundle.combatEvents && bundle.combatEvents.length > 0) {
    const maxWin = Math.max(fireFxWindowMin, impactFxWindowMin, 1.8);
    const evs = bundle.combatEvents;
    let lo = 0;
    let hi = evs.length;
    const minT = clampedT - maxWin;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (evs[mid].t < minT) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < evs.length; i++) {
      const ev = evs[i];
      if (ev.t > clampedT + 0.001) break;
      const age = clampedT - ev.t;
      const win =
        ev.kind === 'arty_fire'
          ? Math.max(0.35, Math.min(1.8, (ev.impactT != null ? ev.impactT - ev.t : 0.6) + 0.15))
          : ev.kind === 'fire'
            ? fireFxWindowMin
            : impactFxWindowMin;
      if (age < 0 || age > win) continue;

      let hideOrigin = false;
      if (enforceFow && !ev.mine) {
        const firerHostile = ev.firerIdentity === '6' || ev.firerIdentity === '5' || ev.firerIdentity === '1';
        const targetHostile = ev.targetIdentity === '6' || ev.targetIdentity === '5' || ev.targetIdentity === '1';
        const firerVisible = !firerHostile || visibleUnitIds.has(ev.firerId);
        const targetVisible = !ev.targetId || !targetHostile || visibleUnitIds.has(ev.targetId);

        if (ev.kind === 'arty_fire' && !firerVisible) continue;
        if (ev.kind === 'fire' && !firerVisible && !targetVisible) continue;
        if ((ev.kind === 'kill' || ev.kind === 'damage' || ev.kind === 'suppress') && !targetVisible) continue;
        if (!firerVisible) hideOrigin = true;
      }

      activeEffects.push({
        ...ev,
        ...(hideOrigin ? { fromLat: null, fromLon: null } : {}),
        ageRatio: Math.max(0, Math.min(1, age / win)),
      });
    }
  }

  // 6. Active engineering barriers, craters & progressive minefield breach lanes created up to `clampedT`
  let activeBarriers = [];
  if (showBarriers && bundle.barriers && bundle.barriers.length > 0) {
    const hasFullBreach = bundle.barriers.some(
      (b) => b.category === 'breach' && !b.stub && b.t <= clampedT + 0.001
    );
    for (const b of bundle.barriers) {
      if (b.t > clampedT + 0.001) continue;
      if (b.stub && hasFullBreach) continue;
      if (b.tDone != null && clampedT < b.tDone && b.lat1 != null && b.lat2 != null) {
        const p = Math.max(0.05, Math.min(1, (clampedT - b.t) / Math.max(0.01, b.tDone - b.t)));
        activeBarriers.push({
          ...b,
          lat2: b.lat1 + (b.lat2 - b.lat1) * p,
          lon2: b.lon1 + (b.lon2 - b.lon1) * p,
          clearing: true,
        });
      } else {
        activeBarriers.push(b);
      }
    }
  }

  return { items, trails, activeEffects, activeBarriers, counts };
}
