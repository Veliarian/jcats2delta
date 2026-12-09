/**
 * Active JCATS log session & lazy snapshot/timeline cache manager.
 */

import fs from 'node:fs';
import path from 'node:path';

import { parseDatorg } from '../parsers/datorg.js';
import { parseFplan } from '../parsers/fplan.js';
import {
  parseDatspot,
  parseAllDatspotSnapshots,
  createDatspotProcessor,
  listDatspotClocks,
  PLATCLASS_LABELS,
} from '../parsers/datspot.js';
import { parseDatevent, parseDateventFromFiles, parseDateventTimeline, parseDateventTimelineFromFiles } from '../parsers/datevent/index.js';
import { getEchelonTier, synthesizeAggregatedCoords } from '../parsers/echelonHelper.js';
import { createMappingResolver, EXACT_MAPPINGS } from '../symbology/defaultMappings.js';
import { forEachAppendedLine } from '../utils/lineStream.js';

const STREAM_LOAD_THRESHOLD_BYTES = 128 * 1024 * 1024;
const STREAM_LOAD_MAX_SNAPSHOTS = 300;

export function listScenariosInDir(targetDir) {
  const groups = new Map();

  for (const name of fs.readdirSync(targetDir)) {
    if (!/\.dat$/i.test(name)) continue;

    let prefix = null;
    let kind = null;
    const m = name.match(/^(.*)(datspot|datorg|datevent)(\d{4})\.dat$/i);
    if (m) {
      prefix = m[1];
      kind = m[2].toLowerCase();
    } else if (/^datspot_temp\.dat$/i.test(name)) {
      prefix = '';
      kind = 'datspot';
    } else {
      continue;
    }

    let mtimeMs = 0;
    let size = 0;
    try {
      const st = fs.statSync(path.join(targetDir, name));
      mtimeMs = st.mtimeMs;
      size = st.size;
    } catch {
      // ignore
    }

    const key = prefix.toLowerCase();
    let entry = groups.get(key);
    if (!entry) {
      entry = {
        prefix,
        label: prefix.replace(/[_-]+$/, '') || '(без префікса)',
        datspotCount: 0,
        datorgCount: 0,
        dateventCount: 0,
        totalBytes: 0,
        latestMtimeMs: 0,
      };
      groups.set(key, entry);
    }

    if (kind === 'datspot') entry.datspotCount++;
    else if (kind === 'datorg') entry.datorgCount++;
    else if (kind === 'datevent') entry.dateventCount++;

    entry.totalBytes += size;
    if (mtimeMs > entry.latestMtimeMs) entry.latestMtimeMs = mtimeMs;
  }

  return [...groups.values()]
    .filter((g) => g.datspotCount > 0 || g.dateventCount > 0)
    .sort((a, b) => b.latestMtimeMs - a.latestMtimeMs);
}

export function discoverScenarioFiles(targetDir, { prefix = null } = {}) {
  const entries = fs
    .readdirSync(targetDir)
    .filter((f) => /\.dat$/i.test(f))
    .map((name) => {
      let mtimeMs = 0;
      let size = 0;
      try {
        const st = fs.statSync(path.join(targetDir, name));
        mtimeMs = st.mtimeMs;
        size = st.size;
      } catch {
        // ignore
      }
      return { name, mtimeMs, size };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  const hasExplicitPrefix = prefix !== null && prefix !== undefined;
  let activePrefix = hasExplicitPrefix ? String(prefix) : null;

  const numberedSpots = entries.filter((e) => /^(.*)datspot(\d{4})\.dat$/i.test(e.name));
  let datspotParts = [];

  if (hasExplicitPrefix) {
    datspotParts = numberedSpots
      .map((e) => {
        const m = e.name.match(/^(.*)datspot(\d{4})\.dat$/i);
        return m && m[1].toLowerCase() === activePrefix.toLowerCase() ? { ...e, part: Number(m[2]) } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.part - b.part);

    if (datspotParts.length === 0 && activePrefix === '') {
      const temp = entries.find((e) => /datspot_temp\.dat$/i.test(e.name));
      if (temp) datspotParts = [{ ...temp, part: 0 }];
    }
  } else if (numberedSpots.length > 0) {
    // Pick the prefix of the newest numbered datspot file and collect ALL sequential parts (0000, 0001, ...)
    const newestMatch = numberedSpots[0].name.match(/^(.*)datspot(\d{4})\.dat$/i);
    activePrefix = newestMatch[1];
    datspotParts = numberedSpots
      .map((e) => {
        const m = e.name.match(/^(.*)datspot(\d{4})\.dat$/i);
        return m && m[1].toLowerCase() === activePrefix.toLowerCase() ? { ...e, part: Number(m[2]) } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.part - b.part);
  } else {
    const temp = entries.find((e) => /datspot_temp\.dat$/i.test(e.name));
    if (temp) datspotParts = [{ ...temp, part: 0 }];
  }

  const matchWithPrefix = (re) => {
    const all = entries
      .map((e) => {
        const m = e.name.match(re);
        return m ? { ...e, pfx: m[1], part: Number(m[2]) } : null;
      })
      .filter(Boolean);
    if (activePrefix !== null) {
      const exact = all.filter((x) => x.pfx.toLowerCase() === activePrefix.toLowerCase()).sort((a, b) => a.part - b.part);
      if (exact.length > 0 || hasExplicitPrefix) return exact;
    }
    // Fallback when no prefixed match exists (e.g. unprefixed datorg0000.dat)
    if (all.length === 0) return [];
    const newestPfx = all[0].pfx.toLowerCase();
    return all.filter((x) => x.pfx.toLowerCase() === newestPfx).sort((a, b) => a.part - b.part);
  };

  const datorgParts = matchWithPrefix(/^(.*)datorg(\d{4})\.dat$/i);
  const dateventParts = matchWithPrefix(/^(.*)datevent(\d{4})\.dat$/i);

  const fplanFiles = fs
    .readdirSync(targetDir)
    .filter((f) => /\.fplan$/i.test(f))
    .map((name) => {
      let mtimeMs = 0;
      let size = 0;
      try {
        const st = fs.statSync(path.join(targetDir, name));
        mtimeMs = st.mtimeMs;
        size = st.size;
      } catch {
        // ignore
      }
      return { name, mtimeMs, size };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  return { datspotParts, datorgParts, dateventParts, fplanFile: fplanFiles[0] || null };
}

export class SessionManager {
  constructor({ store, importDir = null, defaultLogsDir }) {
    this.store = store;
    this.importDir = importDir;
    this.defaultLogsDir = defaultLogsDir;
    this.files = { datspot: null, datorg: null, datevent: null, fplan: null };
    this.datorg = null;
    this.fplan = null;
    this.availableClocks = [];
    this.snapshotCache = new Map();
    this.allSnapshotsLoaded = false;
    this.eventCache = new Map();
    this.eventTimeline = null;
    this.loadedSource = null;
    this.streamLoadThresholdBytes = STREAM_LOAD_THRESHOLD_BYTES;
    this.streamLoadMaxSnapshots = STREAM_LOAD_MAX_SNAPSHOTS;
  }

  loadFiles({ datspot, datorg, datevent }) {
    this.loadedSource = null;
    if (datspot !== undefined) {
      this.files.datspot = datspot
        ? { name: datspot.name, text: datspot.content, byteSize: Buffer.byteLength(datspot.content, 'utf8') }
        : null;
      this.availableClocks = datspot ? listDatspotClocks(datspot.content) : [];
      this.snapshotCache.clear();
      this.allSnapshotsLoaded = false;
      this.eventTimeline = null;
    }
    if (datorg !== undefined) {
      this.files.datorg = datorg
        ? { name: datorg.name, text: datorg.content, byteSize: Buffer.byteLength(datorg.content, 'utf8') }
        : null;
      this.datorg = datorg ? parseDatorg(datorg.content) : null;
      this.snapshotCache.clear();
      this.allSnapshotsLoaded = false;
    }
    if (datevent !== undefined) {
      if (!datevent) {
        this.files.datevent = null;
      } else if (Array.isArray(datevent.paths) && datevent.paths.length > 0) {
        this.files.datevent = {
          name: datevent.name,
          paths: datevent.paths,
          text: null,
          byteSize: datevent.byteSize ?? 0,
        };
      } else {
        this.files.datevent = {
          name: datevent.name,
          paths: null,
          text: datevent.content,
          byteSize: Buffer.byteLength(datevent.content, 'utf8'),
        };
      }
      this.eventCache.clear();
      this.eventTimeline = null;
    }
  }

  loadFplan({ name, buffer }) {
    const parsed = parseFplan(buffer);
    this.files.fplan = {
      name,
      byteSize: buffer.length,
      unitCount: parsed.unitCount,
      linkedCount: parsed.linkedCount,
    };
    this.fplan = parsed;
    return this.files.fplan;
  }

  clearFplan() {
    this.files.fplan = null;
    this.fplan = null;
  }

  /**
   * Incremental update used by LiveWatcher to avoid re-parsing entire datevent logs on every poll.
   */
  applyLiveUpdate({ datspot, datorg, datevent } = {}) {
    this.loadedSource = null;
    if (datorg) {
      this.files.datorg = {
        name: datorg.name,
        text: datorg.content,
        byteSize: Buffer.byteLength(datorg.content, 'utf8'),
      };
      this.datorg = parseDatorg(datorg.content);
      this.snapshotCache.clear();
      this.allSnapshotsLoaded = false;
    }

    if (datspot) {
      if (datspot.snapshotMap && datspot.availableClocks) {
        this.files.datspot = {
          name: datspot.name,
          text: null,
          byteSize: datspot.byteSize ?? 0,
        };
        this.availableClocks = datspot.availableClocks;
        this.snapshotCache = datspot.snapshotMap;
        this.allSnapshotsLoaded = true;
      } else {
        this.files.datspot = {
          name: datspot.name,
          text: datspot.content,
          byteSize: datspot.byteSize ?? Buffer.byteLength(datspot.content, 'utf8'),
        };
        this.availableClocks = listDatspotClocks(datspot.content);
        this.snapshotCache.clear();
        this.allSnapshotsLoaded = false;
      }
    }

    if (datevent) {
      this.files.datevent = {
        name: datevent.name,
        paths: datevent.paths || null,
        text: null,
        byteSize: datevent.byteSize ?? 0,
      };
      this.eventCache.clear();
      if (datevent.summaryResult) {
        this.eventCache.set('all', datevent.summaryResult);
      }
      if (datevent.timelineResult !== undefined) {
        this.eventTimeline = datevent.timelineResult;
      }
    }
  }

  listAvailableLogDirs() {
    const parent = path.dirname(this.defaultLogsDir);
    const dirs = [];
    if (this.importDir && fs.existsSync(this.importDir)) {
      dirs.push({ id: 'import', label: 'import/', path: this.importDir });
    }
    if (fs.existsSync(this.defaultLogsDir)) {
      dirs.push({ id: 'default', label: path.basename(this.defaultLogsDir), path: this.defaultLogsDir });
    }
    const batDir = path.join(parent, 'jcats-logs-battalion');
    if (batDir !== this.defaultLogsDir && fs.existsSync(batDir)) {
      dirs.push({ id: 'battalion', label: 'jcats-logs-battalion', path: batDir });
    }
    const mineDir = path.join(parent, 'mine_test');
    if (mineDir !== this.defaultLogsDir && fs.existsSync(mineDir)) {
      dirs.push({ id: 'mine_test', label: 'mine_test', path: mineDir });
    }
    return dirs;
  }

  loadFromDefaultDir(dirId = 'default', { force = false } = {}) {
    const dirs = this.listAvailableLogDirs();
    const chosen = dirs.find((d) => d.id === dirId) || (dirId === 'import' && this.importDir ? { id: 'import', label: 'import/', path: this.importDir } : dirs[0]);
    const targetDir = chosen ? chosen.path : this.defaultLogsDir;

    if (!fs.existsSync(targetDir)) {
      throw Object.assign(new Error(`Папку ${path.basename(targetDir)} не знайдено`), { statusCode: 404 });
    }
    const { datspotParts, datorgParts, dateventParts, fplanFile } = discoverScenarioFiles(targetDir);

    if (datspotParts.length === 0) {
      const hint =
        dirId === 'import'
          ? 'Папка import/ порожня — скопіюйте туди файли JCATS (*datspot0000.dat, *datorg0000.dat, *datevent0000.dat).'
          : `У папці ${path.basename(targetDir)} не знайдено файлів datspot*.dat`;
      throw Object.assign(new Error(hint), { statusCode: 404 });
    }

    const spotName =
      datspotParts.length > 1
        ? `${datspotParts[0].name} (+${datspotParts.length - 1})`
        : datspotParts[0].name;
    const spotBytes = datspotParts.reduce((s, p) => s + p.size, 0);

    if (
      !force &&
      this.loadedSource &&
      this.loadedSource.dirId === dirId &&
      this.loadedSource.spotName === spotName &&
      this.loadedSource.spotBytes === spotBytes &&
      this.files.datspot
    ) {
      return;
    }

    const orgFile = datorgParts[0] || null;
    const orgContent = orgFile ? fs.readFileSync(path.join(targetDir, orgFile.name), 'utf8') : null;
    const evPaths = dateventParts.map((p) => path.join(targetDir, p.name));
    const evByteSize = dateventParts.reduce((s, p) => s + p.size, 0);
    const evName =
      dateventParts.length > 1
        ? `${dateventParts[0].name} (+${dateventParts.length - 1})`
        : dateventParts[0]?.name || '';

    const datorgPayload = orgFile ? { name: orgFile.name, content: orgContent } : null;
    const dateventPayload = evPaths.length > 0 ? { name: evName, paths: evPaths, byteSize: evByteSize } : null;

    if (spotBytes > this.streamLoadThresholdBytes) {
      // Release previous snapshot memory before streaming another huge scenario
      this.snapshotCache.clear();
      this.files.datspot = null;
      this.eventTimeline = null;

      // Huge datspot (hundreds of MB / GB): never build one giant string (V8 limit ~512MB).
      // Pass 1 collects clock values + rows per clock; pass 2 streams only an adaptive subset of clocks.
      const spotPaths = datspotParts.map((p) => path.join(targetDir, p.name));
      const allClocks = new Set();
      let firstClock = null;
      let firstClockCount = 0;
      for (const sp of spotPaths) {
        forEachAppendedLine(sp, 0, (line) => {
          const comma = line.indexOf(',');
          if (comma <= 0) return;
          const clk = Number(line.slice(0, comma));
          if (Number.isNaN(clk)) return;
          allClocks.add(clk);
          if (firstClock === null) firstClock = clk;
          if (clk === firstClock) firstClockCount++;
        });
      }
      const sorted = [...allClocks].sort((a, b) => a - b);
      const selected = new Set();
      const maxSnaps = Math.min(
        this.streamLoadMaxSnapshots,
        Math.max(12, Math.floor(450_000 / Math.max(1, firstClockCount)))
      );
      if (sorted.length <= maxSnaps) {
        sorted.forEach((c) => selected.add(c));
      } else {
        for (let i = 0; i < maxSnaps; i++) {
          selected.add(sorted[Math.round((i * (sorted.length - 1)) / (maxSnaps - 1))]);
        }
      }

      const proc = createDatspotProcessor({
        datorg: orgContent ? parseDatorg(orgContent) : null,
        maxSnapshots: 0,
        maxTotalRows: 0,
        clockFilter: selected,
      });
      for (const sp of spotPaths) forEachAppendedLine(sp, 0, proc.feed);
      const flushed = proc.flush();

      this.loadFiles({ datorg: datorgPayload, datevent: dateventPayload });
      this.applyLiveUpdate({
        datspot: {
          name: spotName,
          byteSize: spotBytes,
          availableClocks: flushed.availableClocks,
          snapshotMap: flushed.snapshotMap,
        },
      });
      this.eventTimeline = null;
      if (fplanFile) {
        this.loadFplan({
          name: fplanFile.name,
          buffer: fs.readFileSync(path.join(targetDir, fplanFile.name)),
        });
      }
      this.loadedSource = { dirId, spotName, spotBytes };
      return;
    }

    const spotContent = datspotParts
      .map((p) => fs.readFileSync(path.join(targetDir, p.name), 'utf8'))
      .join('\n');

    this.loadFiles({
      datspot: { name: spotName, content: spotContent },
      datorg: datorgPayload,
      datevent: dateventPayload,
    });
    if (fplanFile) {
      this.loadFplan({
        name: fplanFile.name,
        buffer: fs.readFileSync(path.join(targetDir, fplanFile.name)),
      });
    }
    this.loadedSource = { dirId, spotName, spotBytes };
  }

  getSnapshot(targetClock = null) {
    if (!this.files.datspot) return null;
    const latest = this.availableClocks.length
      ? this.availableClocks[this.availableClocks.length - 1].clock
      : null;
    const clk =
      targetClock !== null && targetClock !== '' && !Number.isNaN(Number(targetClock))
        ? Number(targetClock)
        : latest;
    if (clk === null) return null;

    if (!this.snapshotCache.has(clk) && !this.files.datspot.text) {
      // Streamed/decimated datspot (no raw text kept): snap to the nearest retained clock.
      let best = null;
      for (const c of this.availableClocks) {
        if (best === null || Math.abs(c.clock - clk) < Math.abs(best - clk)) best = c.clock;
      }
      if (best === null) return null;
      return this.snapshotCache.get(best) || null;
    }

    if (!this.snapshotCache.has(clk)) {
      const parsed = parseDatspot(this.files.datspot.text, {
        datorg: this.datorg,
        targetClock: clk,
        useSubmeterCoords: true,
      });
      this.snapshotCache.set(clk, parsed);
    }
    return this.snapshotCache.get(clk);
  }

  getAllSnapshots() {
    if (!this.files.datspot) return [];
    if (!this.allSnapshotsLoaded) {
      const snaps = parseAllDatspotSnapshots(this.files.datspot.text, {
        datorg: this.datorg,
        useSubmeterCoords: true,
      });
      this.snapshotCache.clear();
      for (const s of snaps) this.snapshotCache.set(s.clock, s);
      this.allSnapshotsLoaded = true;
    }
    return this.availableClocks.map((c) => this.snapshotCache.get(c.clock)).filter(Boolean);
  }

  async getEventData(maxClock = null) {
    if (!this.files.datevent) return null;
    const key = maxClock === null ? 'all' : String(maxClock);
    if (!this.eventCache.has(key)) {
      const parsed = this.files.datevent.paths
        ? await parseDateventFromFiles(this.files.datevent.paths, { maxClock })
        : parseDatevent(this.files.datevent.text, { maxClock });
      this.eventCache.set(key, parsed);
    }
    return this.eventCache.get(key);
  }

  async getEventTimeline() {
    if (!this.files.datevent) return null;
    if (!this.eventTimeline) {
      const snaps = this.getAllSnapshots();
      const transform = snaps.length ? snaps[snaps.length - 1].coordTransform : null;
      this.eventTimeline = this.files.datevent.paths
        ? await parseDateventTimelineFromFiles(this.files.datevent.paths, transform)
        : parseDateventTimeline(this.files.datevent.text, transform);
    }
    return this.eventTimeline;
  }

  buildUniqueTypesTable(snapshot) {
    if (!snapshot) return [];
    const customMap = this.store.getCustomMappings();
    const resolve = createMappingResolver(customMap, { exerciseType: this.store.getExerciseType() });
    const map = new Map();

    for (const e of snapshot.entities) {
      let entry = map.get(e.mappingKey);
      if (!entry) {
        const resolved = resolve(e);
        const shortKey = `${e.platClass}|${e.unitType}`;
        entry = {
          mappingKey: e.mappingKey,
          shortKey,
          platClass: e.platClass,
          unitType: e.unitType,
          symbol: e.symbol,
          count: 0,
          activeCount: 0,
          sidc: resolved.sidc,
          label: resolved.label,
          platformType: resolved.platformType || '',
          source: resolved.source,
          hasDefault: Boolean(EXACT_MAPPINGS[e.mappingKey] || EXACT_MAPPINGS[shortKey]),
          isCustom: Boolean(customMap[e.mappingKey] || customMap[shortKey]),
        };
        map.set(e.mappingKey, entry);
      }
      entry.count++;
      if (e.hasCoords) entry.activeCount++;
    }

    return [...map.values()].sort((a, b) => a.platClass - b.platClass || a.unitType.localeCompare(b.unitType));
  }

  async getSessionMeta() {
    const latestSnap = this.getSnapshot();
    const latestEv = this.eventCache.has('all')
      ? this.eventCache.get('all')
      : latestSnap
        ? await this.getEventData(latestSnap.clock)
        : null;

    const sidesSummary = {};
    const platCounts = {};
    const aggEchelonCounts = { '16': 0, '15': 0, '14': 0, '12': 0, '00': 0 };

    if (latestSnap) {
      const resolve = createMappingResolver(this.store.getCustomMappings(), {
        exerciseType: this.store.getExerciseType(),
      });
      const synthCoords = synthesizeAggregatedCoords(latestSnap.entities, resolve, { fplan: this.fplan });

      for (const e of latestSnap.entities) {
        platCounts[e.platClass] = (platCounts[e.platClass] || 0) + 1;

        if (e.isAggregated && (e.hasCoords || synthCoords.has(e.unitId))) {
          const tier = getEchelonTier(resolve(e).sidc);
          aggEchelonCounts[tier] = (aggEchelonCounts[tier] || 0) + 1;
        }

        if (!sidesSummary[e.sideId]) {
          sidesSummary[e.sideId] = {
            sideId: e.sideId,
            sideName: e.sideName,
            color: e.sideColor,
            defaultIdentity: this.datorg?.sides?.[e.sideId]?.defaultIdentity || e.defaultIdentity,
            count: 0,
            forces: {},
          };
        }
        sidesSummary[e.sideId].count++;

        const fk = `${e.sideId}:${e.forceId}`;
        if (!sidesSummary[e.sideId].forces[fk]) {
          sidesSummary[e.sideId].forces[fk] = {
            key: fk,
            forceId: e.forceId,
            forceName: e.forceName,
            defaultIdentity: e.defaultIdentity,
            count: 0,
          };
        }
        sidesSummary[e.sideId].forces[fk].count++;
      }
    }

    return {
      loaded: Boolean(this.files.datspot),
      files: {
        datspot: this.files.datspot ? { name: this.files.datspot.name, byteSize: this.files.datspot.byteSize } : null,
        datorg: this.files.datorg ? { name: this.files.datorg.name, byteSize: this.files.datorg.byteSize } : null,
        datevent: this.files.datevent ? { name: this.files.datevent.name, byteSize: this.files.datevent.byteSize } : null,
        fplan: this.files.fplan ? { ...this.files.fplan } : null,
      },
      availableClocks: this.availableClocks,
      activeClock: latestSnap?.clock ?? null,
      coordTransform: latestSnap?.coordTransform
        ? {
            mode: latestSnap.coordTransform.mode,
            pointCount: latestSnap.coordTransform.pointCount,
            latRmsSec: latestSnap.coordTransform.latRmsSec,
            lonRmsSec: latestSnap.coordTransform.lonRmsSec,
          }
        : null,
      eventStats: latestEv?.stats || null,
      sidesSummary,
      platCounts,
      aggEchelonCounts,
      platClassLabels: PLATCLASS_LABELS,
      profiles: this.store.listProfiles(),
      activeProfile: this.store.getActiveProfile(),
      profileStats: this.store.getProfileStats(),
      config: this.store.getConfig(),
      customMappings: this.store.getCustomMappings(),
      hasDefaultLogsDir: Boolean((this.importDir && fs.existsSync(this.importDir)) || fs.existsSync(this.defaultLogsDir)),
      importDirPath: this.importDir || '',
      availableLogDirs: this.listAvailableLogDirs().map(({ id, label }) => ({ id, label })),
    };
  }
}
