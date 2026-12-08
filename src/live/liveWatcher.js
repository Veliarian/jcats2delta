import fs from 'node:fs';
import path from 'node:path';
import { discoverScenarioFiles, listScenariosInDir } from '../server/sessionManager.js';
import { createDatspotProcessor } from '../parsers/datspot.js';
import { createSummaryProcessor, createTimelineProcessor } from '../parsers/datevent/index.js';

const MIN_POLL_MS = 500;
const MAX_POLL_MS = 60_000;
const DEFAULT_POLL_MS = 2000;
const DEFAULT_CHUNK_BYTES = 4 * 1024 * 1024;
const PROBE_CHUNK_BYTES = 64 * 1024;

/**
 * Streams newly appended complete lines from a file in fixed-size chunks starting at `fromOffset`.
 * Always attempts `fs.readSync` instead of trusting `fstatSync().size`, because Windows SMB2
 * caches `EndOfFile` metadata and can hide newly appended bytes from `stat` until reopened/flushed.
 * Truncates each chunk to the last `\n` (0x0A) so mid-write lines are never half-parsed.
 */
export function forEachAppendedLine(
  filePath,
  fromOffset = 0,
  onLine = () => {},
  { chunkSize = DEFAULT_CHUNK_BYTES } = {}
) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    let pos = fromOffset;
    let lineCount = 0;
    let totalBytesRead = 0;
    let lastChunkNl = -1;

    const hintBytes = Math.max(0, stat.size - pos);
    let buf = Buffer.allocUnsafe(Math.max(1, Math.min(chunkSize, Math.max(PROBE_CHUNK_BYTES, hintBytes))));

    while (true) {
      const n = fs.readSync(fd, buf, 0, buf.length, pos);
      if (n <= 0) break;
      totalBytesRead += n;

      const slice = n < buf.length ? buf.subarray(0, n) : buf;
      const lastNl = slice.lastIndexOf(0x0a);
      lastChunkNl = lastNl;
      if (lastNl === -1) break;

      const text = slice.subarray(0, lastNl + 1).toString('utf8');
      const parts = text.split(/\r?\n/);
      for (let i = 0; i < parts.length; i++) {
        if (parts[i]) {
          onLine(parts[i]);
          lineCount++;
        }
      }
      pos += lastNl + 1;

      if (n < buf.length) break;
      if (buf.length < chunkSize) {
        buf = Buffer.allocUnsafe(chunkSize);
      }
    }

    if (pos === fromOffset && stat.size < fromOffset) {
      return {
        lineCount: 0,
        nextOffset: 0,
        fileSize: stat.size,
        truncated: true,
        bytesRead: totalBytesRead,
        lastNl: lastChunkNl,
      };
    }

    return {
      lineCount,
      nextOffset: pos,
      fileSize: Math.max(stat.size, pos),
      truncated: false,
      bytesRead: totalBytesRead,
      lastNl: lastChunkNl,
    };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Reads newly appended complete lines from a file starting at `fromOffset`.
 */
export function readAppendedCompleteLines(filePath, fromOffset = 0) {
  const lines = [];
  const res = forEachAppendedLine(filePath, fromOffset, (line) => lines.push(line));
  return {
    lines,
    text: lines.length > 0 ? `${lines.join('\n')}\n` : '',
    nextOffset: res.nextOffset,
    fileSize: res.fileSize,
    truncated: res.truncated,
  };
}

export class LiveWatcher {
  constructor({ session, store }) {
    this.session = session;
    this.store = store;

    const cfg = store?.getConfig?.() || {};
    this.watchDir = typeof cfg.liveWatchDir === 'string' ? cfg.liveWatchDir : '';
    this.pollIntervalMs = this.#clampInterval(cfg.livePollIntervalMs);
    this.scenarioPrefix = typeof cfg.liveScenarioPrefix === 'string' ? cfg.liveScenarioPrefix : null;

    this.active = false;
    this.timer = null;
    this.polling = false;
    this.lastPollAt = null;
    this.lastUpdateAt = null;
    this.lastError = null;
    this.latestClock = null;
    this.activeScenario = null;
    this.combatEventCount = 0;
    this.dateventBytes = 0;

    this.sseClients = new Set();
    this.#resetTracking();
  }

  #clampInterval(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n)) return DEFAULT_POLL_MS;
    return Math.max(MIN_POLL_MS, Math.min(MAX_POLL_MS, Math.round(n)));
  }

  #resetTracking() {
    this.datorgState = null;
    this.datspotOffsets = new Map();
    this.datspotProc = null;
    this.dateventOffsets = new Map();
    this.summaryProc = null;
    this.timelineProc = null;
    this.timelineHasTransform = false;
    this.scenarioKey = null;
    this.combatEventCount = 0;
    this.dateventBytes = 0;
  }

  listScenarios(watchDir = this.watchDir) {
    const dir = String(watchDir || '').trim();
    if (!dir) {
      throw Object.assign(new Error('Вкажіть шлях до папки з логами JCATS'), { statusCode: 400 });
    }
    if (!fs.existsSync(dir)) {
      throw Object.assign(new Error(`Папку не знайдено: ${dir}`), { statusCode: 404 });
    }
    const st = fs.statSync(dir);
    if (!st.isDirectory()) {
      throw Object.assign(new Error(`Шлях не є папкою: ${dir}`), { statusCode: 400 });
    }
    return { watchDir: dir, scenarios: listScenariosInDir(dir) };
  }

  getStatus() {
    return {
      active: this.active,
      watchDir: this.watchDir,
      pollIntervalMs: this.pollIntervalMs,
      scenarioPrefix: this.scenarioPrefix,
      activeScenario: this.activeScenario,
      lastPollAt: this.lastPollAt,
      lastUpdateAt: this.lastUpdateAt,
      lastError: this.lastError,
      latestClock: this.latestClock,
      combatEventCount: this.combatEventCount,
      dateventBytes: this.dateventBytes,
      clientsCount: this.sseClients.size,
    };
  }

  async start({ watchDir, pollIntervalMs, scenarioPrefix } = {}) {
    if (watchDir !== undefined) {
      this.watchDir = String(watchDir).trim();
    }
    if (pollIntervalMs !== undefined) {
      this.pollIntervalMs = this.#clampInterval(pollIntervalMs);
    }
    if (scenarioPrefix !== undefined) {
      this.scenarioPrefix =
        scenarioPrefix === null || scenarioPrefix === '__auto__' ? null : String(scenarioPrefix);
    }

    if (!this.watchDir) {
      throw Object.assign(new Error('Вкажіть шлях до папки з логами JCATS'), { statusCode: 400 });
    }
    if (!fs.existsSync(this.watchDir)) {
      throw Object.assign(new Error(`Папку не знайдено: ${this.watchDir}`), { statusCode: 404 });
    }
    const st = fs.statSync(this.watchDir);
    if (!st.isDirectory()) {
      throw Object.assign(new Error(`Шлях не є папкою: ${this.watchDir}`), { statusCode: 400 });
    }

    this.store?.updateConfig?.({
      liveWatchDir: this.watchDir,
      livePollIntervalMs: this.pollIntervalMs,
      liveScenarioPrefix: this.scenarioPrefix,
    });

    this.stop({ silent: true });
    this.#resetTracking();
    this.active = true;
    this.lastError = null;

    await this.pollOnce();
    this.#scheduleNext();
    this.broadcast('status', this.getStatus());
    return this.getStatus();
  }

  stop({ silent = false } = {}) {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const wasActive = this.active;
    this.active = false;
    if (!silent && wasActive) {
      this.broadcast('status', this.getStatus());
    }
    return this.getStatus();
  }

  #scheduleNext() {
    if (!this.active) return;
    this.timer = setTimeout(async () => {
      if (!this.active) return;
      try {
        await this.pollOnce();
      } finally {
        if (this.active) this.#scheduleNext();
      }
    }, this.pollIntervalMs);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  async pollOnce() {
    if (this.polling || !this.watchDir) return false;
    this.polling = true;
    this.lastPollAt = new Date().toISOString();
    const hadError = Boolean(this.lastError);

    try {
      if (!fs.existsSync(this.watchDir)) {
        throw new Error(`Папка недоступна: ${this.watchDir}`);
      }

      const { datspotParts, datorgParts, dateventParts } = discoverScenarioFiles(this.watchDir, {
        prefix: this.scenarioPrefix,
      });
      const sampleName = datspotParts[0]?.name || dateventParts[0]?.name || '';
      const pfxMatch = sampleName.match(/^(.*?)(?:datspot\d{4}|datevent\d{4}|datspot_temp)\.dat$/i);
      this.activeScenario = pfxMatch ? pfxMatch[1].replace(/[_-]+$/, '') || '(без префікса)' : null;
      const nextScenarioKey = [
        datspotParts[0]?.name || '',
        datorgParts[0]?.name || '',
        dateventParts[0]?.name || '',
      ].join('|');

      if (this.scenarioKey !== null && nextScenarioKey !== this.scenarioKey && datspotParts.length > 0) {
        this.#resetTracking();
      }
      if (datspotParts.length > 0 || dateventParts.length > 0) {
        this.scenarioKey = nextScenarioKey;
      }

      let datorgUpdate = null;
      let datspotUpdate = null;
      let dateventUpdate = null;

      // 1. Check datorg (usually written once at start)
      if (datorgParts.length > 0) {
        const orgFile = datorgParts[0];
        const orgPath = path.join(this.watchDir, orgFile.name);
        const st = fs.statSync(orgPath);
        if (
          !this.datorgState ||
          this.datorgState.path !== orgPath ||
          this.datorgState.mtimeMs !== st.mtimeMs ||
          this.datorgState.size !== st.size
        ) {
          datorgUpdate = {
            name: orgFile.name,
            content: fs.readFileSync(orgPath, 'utf8'),
          };
          this.datorgState = { path: orgPath, mtimeMs: st.mtimeMs, size: st.size };
        }
      }

      // Apply datorg first so datspot/datevent enrichment uses latest organization metadata
      if (datorgUpdate) {
        this.session.applyLiveUpdate({ datorg: datorgUpdate });
        this.datspotProc?.setDatorg(this.session.datorg);
      }

      // 2. Stream datspot parts incrementally (avoids 512MB V8 string limits)
      let datspotChanged = false;
      let datspotTruncated = false;
      if (datspotParts.length > 0 && !this.datspotProc) {
        this.datspotProc = createDatspotProcessor({ datorg: this.session.datorg });
      }

      for (const part of datspotParts) {
        const pPath = path.join(this.watchDir, part.name);
        const prevOffset = this.datspotOffsets.get(pPath) ?? 0;
        const res = forEachAppendedLine(pPath, prevOffset, (line) => this.datspotProc.feed(line));
        if (res.truncated) {
          datspotTruncated = true;
          break;
        }
        if (res.lineCount > 0) {
          this.datspotOffsets.set(pPath, res.nextOffset);
          datspotChanged = true;
        }
      }

      if (datspotTruncated && datspotParts.length > 0) {
        this.datspotOffsets.clear();
        this.datspotProc = createDatspotProcessor({ datorg: this.session.datorg });
        for (const part of datspotParts) {
          const pPath = path.join(this.watchDir, part.name);
          const res = forEachAppendedLine(pPath, 0, (line) => this.datspotProc.feed(line));
          this.datspotOffsets.set(pPath, res.nextOffset);
          if (res.lineCount > 0) datspotChanged = true;
        }
      }

      if ((datspotChanged || (datorgUpdate && this.datspotProc)) && datspotParts.length > 0) {
        const spotName =
          datspotParts.length > 1
            ? `${datspotParts[0].name} (+${datspotParts.length - 1})`
            : datspotParts[0].name;
        const spotByteSize = datspotParts.reduce((s, p) => {
          const off = this.datspotOffsets.get(path.join(this.watchDir, p.name)) ?? 0;
          return s + Math.max(p.size, off);
        }, 0);
        const flushed = this.datspotProc.flush();
        datspotUpdate = {
          name: spotName,
          byteSize: spotByteSize,
          availableClocks: flushed.availableClocks,
          snapshotMap: flushed.snapshotMap,
        };
        this.session.applyLiveUpdate({ datspot: datspotUpdate });
      }

      const snap = this.session.getSnapshot();
      const coordTransform = snap?.coordTransform || null;

      // 3. Stream datevent parts incrementally
      if (dateventParts.length > 0) {
        if (!this.summaryProc || !this.timelineProc || (!this.timelineHasTransform && coordTransform)) {
          this.dateventOffsets.clear();
          this.summaryProc = createSummaryProcessor(null);
          this.timelineProc = createTimelineProcessor(coordTransform);
          this.timelineHasTransform = Boolean(coordTransform);
        }

        let dateventChanged = false;
        let dateventTruncated = false;
        let evRead = 0;
        let evLastNl = -1;
        for (const part of dateventParts) {
          const pPath = path.join(this.watchDir, part.name);
          const prevOffset = this.dateventOffsets.get(pPath) ?? 0;
          const res = forEachAppendedLine(pPath, prevOffset, (line) => {
            this.summaryProc.feed(line);
            this.timelineProc.feed(line);
          });
          evRead += res.bytesRead || 0;
          evLastNl = res.lastNl ?? -1;
          if (res.truncated) {
            dateventTruncated = true;
            break;
          }
          if (res.lineCount > 0) {
            this.dateventOffsets.set(pPath, res.nextOffset);
            dateventChanged = true;
          }
        }

        if (dateventTruncated) {
          this.dateventOffsets.clear();
          this.summaryProc = createSummaryProcessor(null);
          this.timelineProc = createTimelineProcessor(coordTransform);
          this.timelineHasTransform = Boolean(coordTransform);
          for (const part of dateventParts) {
            const pPath = path.join(this.watchDir, part.name);
            const res = forEachAppendedLine(pPath, 0, (line) => {
              this.summaryProc.feed(line);
              this.timelineProc.feed(line);
            });
            this.dateventOffsets.set(pPath, res.nextOffset);
            if (res.lineCount > 0) dateventChanged = true;
          }
        }

        if (dateventChanged) {
          const evPaths = dateventParts.map((p) => path.join(this.watchDir, p.name));
          const evByteSize = dateventParts.reduce((s, p) => {
            const off = this.dateventOffsets.get(path.join(this.watchDir, p.name)) ?? 0;
            return s + Math.max(p.size, off);
          }, 0);
          const evName =
            dateventParts.length > 1
              ? `${dateventParts[0].name} (+${dateventParts.length - 1})`
              : dateventParts[0].name;

          const timelineResult = this.timelineProc.finish();
          this.dateventBytes = evByteSize;
          this.combatEventCount = timelineResult?.combatEvents?.length ?? this.combatEventCount;

          dateventUpdate = {
            name: evName,
            paths: evPaths,
            byteSize: evByteSize,
            summaryResult: this.summaryProc.finish(),
            timelineResult,
          };
          this.session.applyLiveUpdate({ datevent: dateventUpdate });
        }
      }

      const changed = Boolean(datorgUpdate || datspotUpdate || dateventUpdate);
      this.lastError = null;

      if (changed) {
        const clocks = this.session.availableClocks || [];
        this.latestClock = clocks.length > 0 ? clocks[clocks.length - 1].clock : null;
        this.lastUpdateAt = new Date().toISOString();
        const evStatSize = dateventParts.reduce((s, p) => s + p.size, 0);
        const evOff = dateventParts.reduce(
          (s, p) => s + (this.dateventOffsets.get(path.join(this.watchDir, p.name)) ?? 0),
          0
        );
        const evReadInfo = typeof evRead === 'number' ? `evRead=${evRead}B evNl=${evLastNl}` : '';
        console.log(
          `[Live] ${this.activeScenario || 'auto'} | clocks=${clocks.length} (T+${this.latestClock ?? '?'}) | datevent=${this.dateventBytes}B evStat=${evStatSize}B evOff=${evOff}B ${evReadInfo} combat=${this.combatEventCount} (spot=${Boolean(datspotUpdate)}, ev=${Boolean(dateventUpdate)})`
        );
        this.broadcast('update', {
          ...this.getStatus(),
          meta: await this.session.getSessionMeta(),
          datspotChanged: Boolean(datspotUpdate),
          dateventChanged: Boolean(dateventUpdate),
        });
      } else if (hadError) {
        this.broadcast('status', this.getStatus());
      }

      return changed;
    } catch (err) {
      this.lastError = err.message || String(err);
      this.broadcast('status', this.getStatus());
      return false;
    } finally {
      this.polling = false;
    }
  }

  addSseClient(res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.write(`event: status\ndata: ${JSON.stringify(this.getStatus())}\n\n`);
    this.sseClients.add(res);

    const cleanup = () => {
      this.sseClients.delete(res);
    };
    res.on('close', cleanup);
    res.on('error', cleanup);
  }

  broadcast(eventName, payload) {
    if (this.sseClients.size === 0) return;
    const msg = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of this.sseClients) {
      try {
        res.write(msg);
      } catch {
        this.sseClients.delete(res);
      }
    }
  }

  close() {
    this.stop({ silent: true });
    for (const res of this.sseClients) {
      try {
        res.end();
      } catch {
        // ignore
      }
    }
    this.sseClients.clear();
  }
}
