/**
 * Persistent storage & folder loader for Tactical Overlays (.cacx, .kml, .kmz, .geojson, .nvg).
 */

import fs from 'node:fs';
import path from 'node:path';
import { parseOverlayFile } from './index.js';

const OVERLAY_EXT_RE = /\.(cacx|cac|kml|kmz|geojson|nvg)$/i;

export class OverlayStore {
  constructor(dataDir, defaultOverlaysDirs = null) {
    this.dataDir = dataDir;
    this.defaultOverlaysDirs = Array.isArray(defaultOverlaysDirs)
      ? defaultOverlaysDirs.filter(Boolean)
      : defaultOverlaysDirs
        ? [defaultOverlaysDirs]
        : [];
    this.filePath = path.join(dataDir, 'overlays.json');
    fs.mkdirSync(dataDir, { recursive: true });
    this.overlays = this._load();
  }

  _load() {
    if (!fs.existsSync(this.filePath)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  _save() {
    fs.writeFileSync(this.filePath, JSON.stringify(this.overlays, null, 2), 'utf8');
  }

  list() {
    return this.overlays;
  }

  get(id) {
    return this.overlays.find((o) => o.id === id) || null;
  }

  add(filename, content) {
    const parsed = parseOverlayFile(filename, content);
    // Replace existing overlay with exact same filename to avoid duplicates on re-upload
    const existingIdx = this.overlays.findIndex((o) => o.filename === parsed.filename);
    if (existingIdx >= 0) {
      parsed.id = this.overlays[existingIdx].id;
      parsed.visible = this.overlays[existingIdx].visible;
      parsed.opacity = this.overlays[existingIdx].opacity;
      this.overlays[existingIdx] = parsed;
    } else {
      this.overlays.push(parsed);
    }
    this._save();
    return parsed;
  }

  update(id, patch = {}) {
    const ovl = this.get(id);
    if (!ovl) return null;
    if (typeof patch.visible === 'boolean') ovl.visible = patch.visible;
    if (typeof patch.opacity === 'number' && Number.isFinite(patch.opacity)) {
      ovl.opacity = Math.max(0.05, Math.min(1, patch.opacity));
    }
    if (typeof patch.name === 'string' && patch.name.trim()) {
      ovl.name = patch.name.trim().slice(0, 80);
    }
    this._save();
    return ovl;
  }

  remove(id) {
    const before = this.overlays.length;
    this.overlays = this.overlays.filter((o) => o.id !== id);
    if (this.overlays.length !== before) {
      this._save();
      return true;
    }
    return false;
  }

  hasDefaultDir() {
    return this.defaultOverlaysDirs.some((d) => fs.existsSync(d));
  }

  loadFromDefaultDir() {
    const existingDirs = this.defaultOverlaysDirs.filter((d) => fs.existsSync(d));
    if (existingDirs.length === 0) {
      throw Object.assign(new Error('Папок import/ або jcats-overlays/ не знайдено'), { statusCode: 404 });
    }
    const loaded = [];
    for (const dir of existingDirs) {
      const files = fs.readdirSync(dir).filter((f) => OVERLAY_EXT_RE.test(f));
      for (const file of files) {
        const fullPath = path.join(dir, file);
        const buf = fs.readFileSync(fullPath);
        loaded.push(this.add(file, buf));
      }
    }
    if (loaded.length === 0) {
      throw Object.assign(new Error('У папках import/ та jcats-overlays/ немає файлів (.cacx, .kml, .kmz, .geojson, .nvg)'), {
        statusCode: 404,
      });
    }
    return loaded;
  }
}
