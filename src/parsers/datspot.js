/**
 * Parser for JCATS datspot_temp.dat and multi-interval <prefix>datspot0000.dat.
 *
 * Verified JCATS v17.1 24-column CSV layout (plus legacy 26-column fallback).
 * Uses a single shared `enrichSnapshotEntities` pipeline for both single-clock
 * and multi-clock snapshot parsing.
 */

import { parseDms, fitCoordinateTransform } from './coords.js';

export const PLATCLASS_LABELS = {
  100: 'Амфібія',
  200: 'Стаціонарний',
  210: 'Авіаційне озброєння',
  300: 'Колісна техніка',
  310: 'Колісна техніка / БТР',
  400: 'Піхота / Розрахунки',
  500: 'Гусенична / Танки / САУ',
  600: 'Гусенична (не танк)',
  700: 'БПЛА / Вертольоти',
  800: 'Літаки',
  830: 'Агрегований підрозділ',
  900: 'Надводний корабель',
  910: 'Підводний човен',
};

function parseRow(line) {
  const cols = line.split(',');
  if (cols.length < 23) return null;

  const isLegacy26 =
    cols.length >= 26 &&
    /^\d+$/.test(cols[3].trim()) &&
    /^\d+$/.test(cols[4].trim()) &&
    /^\d+$/.test(cols[6].trim());

  let clock, sideId, forceId, tfId, unitId, unitName, unitType, platClass, alive, losses, parentOrCarrierId;
  let x, y, z, latStr, lonStr, speed, direction, fuel, suFuel, suAmmo, symbol;

  if (isLegacy26) {
    clock = Number(cols[0]);
    sideId = parseInt(cols[1], 10);
    forceId = parseInt(cols[2], 10);
    tfId = parseInt(cols[3], 10);
    unitId = cols[4].trim();
    unitName = cols[5].trim();
    unitType = cols[7].trim();
    platClass = parseInt(cols[8], 10);
    alive = parseInt(cols[9], 10) || 0;
    losses = parseInt(cols[10], 10) || 0;
    parentOrCarrierId = cols[11].trim();
    x = parseFloat(cols[12]);
    y = parseFloat(cols[13]);
    z = parseFloat(cols[14]);
    latStr = (cols[15] || '').trim();
    lonStr = (cols[16] || '').trim();
    speed = parseFloat(cols[19]) || 0;
    direction = parseFloat(cols[20]) || 0;
    fuel = cols[22] !== '' ? parseFloat(cols[22]) : null;
    suFuel = cols[23] !== '' ? parseFloat(cols[23]) : null;
    suAmmo = cols[24] !== '' ? parseFloat(cols[24]) : null;
    symbol = (cols[25] || '').trim();
  } else {
    clock = Number(cols[0]);
    sideId = parseInt(cols[1], 10);
    forceId = parseInt(cols[2], 10);
    tfId = null;
    unitId = cols[3].trim();

    // Detect if a comma appeared inside unitName/unitType by locating the DMS lat/lon pair
    let shift = 0;
    if (cols.length > 24) {
      const latRe = /^[NS]\d{6}$/i;
      const lonRe = /^[EW]\d{7}$/i;
      if (!latRe.test((cols[13] || '').trim())) {
        for (let idx = 14; idx < Math.min(cols.length - 9, 20); idx++) {
          if (latRe.test((cols[idx] || '').trim()) && lonRe.test((cols[idx + 1] || '').trim())) {
            shift = idx - 13;
            break;
          }
        }
      }
    }

    if (shift > 0) {
      // Rejoin shifted tokens into unitName while keeping unitType & numeric columns aligned
      unitName = cols.slice(4, 5 + shift).join(',').trim();
      unitType = cols[5 + shift].trim();
    } else {
      unitName = cols[4].trim();
      unitType = cols[5].trim();
    }
    platClass = parseInt(cols[6 + shift], 10);
    alive = parseInt(cols[7 + shift], 10) || 0;
    losses = parseInt(cols[8 + shift], 10) || 0;
    parentOrCarrierId = cols[9 + shift].trim();
    x = parseFloat(cols[10 + shift]);
    y = parseFloat(cols[11 + shift]);
    z = parseFloat(cols[12 + shift]);
    latStr = (cols[13 + shift] || '').trim();
    lonStr = (cols[14 + shift] || '').trim();
    speed = parseFloat(cols[17 + shift]) || 0;
    direction = parseFloat(cols[18 + shift]) || 0;
    fuel = cols[20 + shift] !== '' ? parseFloat(cols[20 + shift]) : null;
    suFuel = cols[21 + shift] !== '' ? parseFloat(cols[21 + shift]) : null;
    suAmmo = cols[22 + shift] !== '' ? parseFloat(cols[22 + shift]) : null;
    symbol = cols.slice(23 + shift).join(',').trim();
  }

  if (Number.isNaN(clock) || !unitId) return null;

  const latDms = parseDms(latStr);
  const lonDms = parseDms(lonStr);
  const hasCoords = latDms !== null && lonDms !== null;

  return {
    clock,
    sideId,
    forceId,
    tfId,
    unitId,
    unitName,
    unitType,
    platClass,
    alive,
    losses,
    parentOrCarrierId: parentOrCarrierId === '0' ? null : parentOrCarrierId,
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    z: Number.isFinite(z) ? z : 0,
    elevM: Number.isFinite(z) ? Math.round(z * 1000) : 0,
    latStr,
    lonStr,
    latDms,
    lonDms,
    lat: latDms,
    lon: lonDms,
    hasCoords,
    speed,
    direction,
    fuel,
    suFuel,
    suAmmo,
    symbol,
    mappingKey: `${platClass}|${unitType}|${symbol}`,
  };
}

function summarizeTransform(transform) {
  if (!transform) return null;
  return {
    mode: transform.mode,
    pointCount: transform.pointCount,
    latRmsSec: transform.latRmsSec,
    lonRmsSec: transform.lonRmsSec,
    latMaxErrSec: transform.latMaxErrSec,
    lonMaxErrSec: transform.lonMaxErrSec,
    project: transform.project,
  };
}

/**
 * Shared enrichment pass for a single snapshot's entity list:
 *  - Projects (x, y) -> sub-meter (lat, lon)
 *  - Attaches datorg side/force metadata and default APP-6D identity
 *  - Resolves parent aggregated units (830) vs mounted vehicle carriers (310/500)
 *  - Computes passenger counts, higherFormation, and initial destroyed state
 */
function enrichSnapshotEntities(entities, { datorg = null, coordTransform = null, useSubmeterCoords = true } = {}) {
  const byId = new Map(entities.map((e) => [e.unitId, e]));
  const passengersByCarrier = new Map();

  for (const e of entities) {
    if (useSubmeterCoords && e.hasCoords && coordTransform?.project) {
      const proj = coordTransform.project(e.x, e.y);
      if (proj) {
        e.lat = proj.lat;
        e.lon = proj.lon;
        e.coordPrecision = coordTransform.mode;
      }
    } else if (e.hasCoords) {
      e.lat = Number(e.latDms.toFixed(6));
      e.lon = Number(e.lonDms.toFixed(6));
      e.coordPrecision = 'dms';
    }

    const sideInfo = datorg?.sides?.[e.sideId];
    const forceInfo = datorg?.forces?.[`${e.sideId}:${e.forceId}`];
    e.sideName = sideInfo?.sideName || `Side ${e.sideId}`;
    e.sideColor = sideInfo?.color || 'gray';
    e.forceName = forceInfo?.forceName || `Force ${e.forceId}`;
    e.defaultIdentity =
      forceInfo?.defaultIdentity ||
      sideInfo?.defaultIdentity ||
      (e.sideId === 1 ? '6' : e.sideId === 2 ? '3' : '4');

    e.isAggregated = e.platClass === 830;
    e.isMounted = false;
    e.carrierId = null;
    e.carrierName = null;
    e.parentUnitId = null;
    e.parentUnitName = null;

    if (e.parentOrCarrierId) {
      const target = byId.get(e.parentOrCarrierId);
      if (target) {
        if (target.platClass === 830) {
          e.parentUnitId = target.unitId;
          e.parentUnitName = target.unitName;
        } else {
          e.isMounted = true;
          e.carrierId = target.unitId;
          e.carrierName = target.unitName;
          if (!passengersByCarrier.has(target.unitId)) passengersByCarrier.set(target.unitId, []);
          passengersByCarrier.get(target.unitId).push(e);
        }
      }
    }
  }

  for (const e of entities) {
    const passengers = passengersByCarrier.get(e.unitId) || [];
    e.passengerCount = passengers.length;
    e.passengerAliveCount = passengers.filter((p) => p.alive > 0).length;

    let higher = e.parentUnitName || '';
    if (!higher && e.carrierId) {
      const carrier = byId.get(e.carrierId);
      if (carrier?.parentUnitName) higher = carrier.parentUnitName;
    }
    if (!higher && e.forceName && !e.forceName.startsWith('.')) {
      higher = e.forceName;
    }
    e.higherFormation = higher;

    e.isDestroyed = e.hasCoords && e.alive === 0 && e.losses > 0;
    e.damageState = e.isDestroyed ? 'destroyed' : 'intact';
    e.damageDetails = '';
  }

  return entities;
}

/**
 * Scan available clock values in a datspot file.
 */
export function listDatspotClocks(text) {
  const clocks = new Map();
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    if (!line) continue;
    const comma = line.indexOf(',');
    if (comma <= 0) continue;
    const clk = Number(line.slice(0, comma));
    if (!Number.isNaN(clk)) {
      clocks.set(clk, (clocks.get(clk) || 0) + 1);
    }
  }
  return [...clocks.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([clock, count]) => ({ clock, count }));
}

/**
 * Parse a specific snapshot clock (default: latest clock in the file).
 */
export function parseDatspot(text, { datorg = null, targetClock = null, useSubmeterCoords = true } = {}) {
  const availableClocks = listDatspotClocks(text);
  if (availableClocks.length === 0) {
    return { clock: null, availableClocks: [], coordTransform: null, entities: [] };
  }

  const chosenClock =
    targetClock !== null && availableClocks.some((c) => c.clock === Number(targetClock))
      ? Number(targetClock)
      : availableClocks[availableClocks.length - 1].clock;

  const entities = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const comma = line.indexOf(',');
    if (comma <= 0) continue;
    if (Number(line.slice(0, comma)) !== chosenClock) continue;
    const row = parseRow(line);
    if (row) entities.push(row);
  }

  const coordTransform = fitCoordinateTransform(
    entities.filter((e) => e.hasCoords).map((e) => ({ x: e.x, y: e.y, lat: e.latDms, lon: e.lonDms }))
  );

  enrichSnapshotEntities(entities, { datorg, coordTransform, useSubmeterCoords });

  return {
    clock: chosenClock,
    availableClocks,
    coordTransform: summarizeTransform(coordTransform),
    entities,
  };
}

/**
 * Single-pass parser for ALL clocks in a multi-snapshot datspot0000.dat file.
 * Shares one coordinate projection across all clocks for jitter-free replay.
 */
export function parseAllDatspotSnapshots(text, { datorg = null, useSubmeterCoords = true } = {}) {
  const byClockLines = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const comma = line.indexOf(',');
    if (comma <= 0) continue;
    const clk = Number(line.slice(0, comma));
    if (Number.isNaN(clk)) continue;
    let bucket = byClockLines.get(clk);
    if (!bucket) {
      bucket = [];
      byClockLines.set(clk, bucket);
    }
    bucket.push(line);
  }

  const sortedClocks = [...byClockLines.keys()].sort((a, b) => a - b);
  if (sortedClocks.length === 0) return [];

  const availableClocks = sortedClocks.map((clock) => ({ clock, count: byClockLines.get(clock).length }));
  const rawByClock = new Map();

  for (const clk of sortedClocks) {
    const ents = [];
    for (const line of byClockLines.get(clk)) {
      const row = parseRow(line);
      if (row) ents.push(row);
    }
    rawByClock.set(clk, ents);
  }

  const lastEnts = rawByClock.get(sortedClocks[sortedClocks.length - 1]) || [];
  const controlPoints = lastEnts
    .filter((e) => e.hasCoords)
    .map((e) => ({ x: e.x, y: e.y, lat: e.latDms, lon: e.lonDms }));

  const sharedTransform = fitCoordinateTransform(controlPoints);
  const transformSummary = summarizeTransform(sharedTransform);

  return sortedClocks.map((clk) => {
    const entities = rawByClock.get(clk);
    enrichSnapshotEntities(entities, { datorg, coordTransform: sharedTransform, useSubmeterCoords });
    return {
      clock: clk,
      availableClocks,
      coordTransform: transformSummary,
      entities,
    };
  });
}

/**
 * Incremental streaming processor for Live Mode datspot logs (avoids 512MB V8 string limits
 * and bounds heap memory via progressive decimation of older snapshots).
 */
export function createDatspotProcessor({
  datorg = null,
  useSubmeterCoords = true,
  maxSnapshots = 180,
  recentFullCount = 40,
  maxTotalRows = 450_000,
  clockFilter = null,
} = {}) {
  const rawByClock = new Map();
  const snapshotMap = new Map();
  const dirtyClocks = new Set();
  let currentDatorg = datorg;
  let sharedTransform = null;
  let transformSummary = null;
  let lastFedClock = null;

  function getEffectiveMaxSnapshots() {
    if (!maxSnapshots) return 0;
    if (!maxTotalRows || rawByClock.size === 0) return maxSnapshots;
    const firstBucket = rawByClock.values().next().value;
    const perClock = firstBucket ? firstBucket.length : 0;
    if (perClock <= 0) return maxSnapshots;
    return Math.min(maxSnapshots, Math.max(12, Math.floor(maxTotalRows / perClock)));
  }

  function pruneOldClocks() {
    const cap = getEffectiveMaxSnapshots();
    if (!cap || rawByClock.size < cap) return;
    const keepTail = Math.min(recentFullCount, Math.floor(cap / 2));

    while (rawByClock.size >= cap) {
      const sorted = [...rawByClock.keys()].sort((a, b) => a - b);
      const middleEnd = Math.max(1, sorted.length - keepTail);
      const middle = sorted.slice(1, middleEnd);
      if (middle.length === 0) break;

      let dropped = 0;
      for (let i = 1; i < middle.length; i += 2) {
        const clk = middle[i];
        rawByClock.delete(clk);
        snapshotMap.delete(clk);
        dirtyClocks.delete(clk);
        dropped++;
      }
      if (dropped === 0) {
        const clk = middle[0];
        rawByClock.delete(clk);
        snapshotMap.delete(clk);
        dirtyClocks.delete(clk);
      }
    }
  }

  return {
    feed(line) {
      if (!line) return;
      if (clockFilter) {
        const comma = line.indexOf(',');
        if (comma <= 0 || !clockFilter.has(Number(line.slice(0, comma)))) return;
      }
      const row = parseRow(line);
      if (!row) return;

      if (row.clock !== lastFedClock) {
        lastFedClock = row.clock;
        const cap = getEffectiveMaxSnapshots();
        if (!rawByClock.has(row.clock) && cap > 0 && rawByClock.size >= cap) {
          pruneOldClocks();
        }
      }

      let bucket = rawByClock.get(row.clock);
      if (!bucket) {
        bucket = [];
        rawByClock.set(row.clock, bucket);
      }
      bucket.push(row);
      dirtyClocks.add(row.clock);
    },
    setDatorg(nextDatorg) {
      currentDatorg = nextDatorg;
      for (const clk of rawByClock.keys()) {
        dirtyClocks.add(clk);
      }
    },
    flush() {
      const sortedClocks = [...rawByClock.keys()].sort((a, b) => a - b);
      if (sortedClocks.length === 0) {
        return { availableClocks: [], snapshotMap, coordTransform: null };
      }

      const availableClocks = sortedClocks.map((clock) => ({
        clock,
        count: rawByClock.get(clock).length,
      }));

      const latestRows = rawByClock.get(sortedClocks[sortedClocks.length - 1]) || [];
      const controlPoints = latestRows
        .filter((e) => e.hasCoords)
        .map((e) => ({ x: e.x, y: e.y, lat: e.latDms, lon: e.lonDms }));

      if (
        !sharedTransform ||
        (sharedTransform.pointCount < 4 && controlPoints.length > sharedTransform.pointCount)
      ) {
        const nextTransform = fitCoordinateTransform(controlPoints);
        if (nextTransform) {
          sharedTransform = nextTransform;
          transformSummary = summarizeTransform(sharedTransform);
          for (const clk of sortedClocks) dirtyClocks.add(clk);
        }
      }

      for (const clk of dirtyClocks) {
        const entities = rawByClock.get(clk);
        if (!entities) continue;
        enrichSnapshotEntities(entities, {
          datorg: currentDatorg,
          coordTransform: sharedTransform,
          useSubmeterCoords,
        });
        snapshotMap.set(clk, {
          clock: clk,
          availableClocks,
          coordTransform: transformSummary,
          entities,
        });
      }

      for (const snap of snapshotMap.values()) {
        snap.availableClocks = availableClocks;
      }
      dirtyClocks.clear();

      return { availableClocks, snapshotMap, coordTransform: transformSummary };
    },
  };
}
