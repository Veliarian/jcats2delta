/**
 * Persistent local JSON storage for:
 *  - UUID4 registry (per layer profile + JCATS entity ID -> RFC 4122 UUID v4)
 *  - Custom SIDC mappings (JCATS mappingKey -> 20-digit APP-6D template SIDC)
 *  - Saved filter presets & affiliation overrides
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { normalizeExerciseType } from '../symbology/exerciseProfile.js';

export class StateStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.uuidPath = path.join(this.dataDir, 'uuid-registry.json');
    this.mappingsPath = path.join(this.dataDir, 'custom-mappings.json');
    this.configPath = path.join(this.dataDir, 'config.json');

    this.uuids = this._readJson(this.uuidPath, { activeProfile: 'default', profiles: { default: {} } });
    this.customMappings = this._readJson(this.mappingsPath, {});
    this.config = this._readJson(this.configPath, {
      identityOverrides: {},
      friendlyObserverSides: [2, 3],
      simStartIso: '',
      reliabilityCredibility: 'B2',
      layerProfiles: ['default'],
    });
  }

  _readJson(filePath, fallback) {
    try {
      if (fs.existsSync(filePath)) {
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
      }
    } catch {
      // Ignore malformed file and return fallback
    }
    return structuredClone(fallback);
  }

  _writeJson(filePath, data) {
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  }

  listProfiles() {
    const names = new Set(Object.keys(this.uuids.profiles || {}));
    names.add('default');
    return [...names];
  }

  getActiveProfile() {
    return this.uuids.activeProfile || 'default';
  }

  setActiveProfile(profileName) {
    const clean = String(profileName || 'default').trim().slice(0, 64) || 'default';
    if (!this.uuids.profiles[clean]) this.uuids.profiles[clean] = {};
    this.uuids.activeProfile = clean;
    this._writeJson(this.uuidPath, this.uuids);
    return clean;
  }

  /**
   * Ensure every entityKey in `entityKeys` has a stable UUID v4 in the given profile.
   * Persists once if any new UUIDs were created.
   */
  resolveUuids(entityKeys, profileName = null, { fresh = false } = {}) {
    const profile = profileName || this.getActiveProfile();
    if (!this.uuids.profiles[profile]) this.uuids.profiles[profile] = {};
    const table = this.uuids.profiles[profile];

    const result = {};
    let dirty = false;
    for (const key of entityKeys) {
      if (fresh) {
        result[key] = crypto.randomUUID();
      } else {
        if (!table[key]) {
          table[key] = crypto.randomUUID();
          dirty = true;
        }
        result[key] = table[key];
      }
    }
    if (dirty && !fresh) {
      this._writeJson(this.uuidPath, this.uuids);
    }
    return result;
  }

  resetProfile(profileName = null) {
    const profile = profileName || this.getActiveProfile();
    this.uuids.profiles[profile] = {};
    this._writeJson(this.uuidPath, this.uuids);
    return profile;
  }

  getProfileStats() {
    const out = {};
    for (const [name, map] of Object.entries(this.uuids.profiles || {})) {
      out[name] = Object.keys(map).length;
    }
    return out;
  }

  getCustomMappings() {
    return { ...this.customMappings };
  }

  getExerciseType() {
    return normalizeExerciseType(this.config.exerciseType);
  }

  setMapping(mappingKey, entry) {
    if (!mappingKey) return;
    if (!entry) {
      delete this.customMappings[mappingKey];
    } else {
      this.customMappings[mappingKey] = {
        sidc: String(entry.sidc || '').trim(),
        label: String(entry.label || '').trim(),
        platformType: entry.platformType || '',
        updatedAt: new Date().toISOString(),
      };
    }
    this._writeJson(this.mappingsPath, this.customMappings);
  }

  setMappingsBulk(entries) {
    for (const [k, v] of Object.entries(entries || {})) {
      if (!v) delete this.customMappings[k];
      else {
        this.customMappings[k] = {
          sidc: String(v.sidc || '').trim(),
          label: String(v.label || '').trim(),
          platformType: v.platformType || '',
          updatedAt: new Date().toISOString(),
        };
      }
    }
    this._writeJson(this.mappingsPath, this.customMappings);
  }

  getConfig() {
    return { ...this.config };
  }

  updateConfig(patch) {
    this.config = { ...this.config, ...patch };
    this._writeJson(this.configPath, this.config);
    return this.getConfig();
  }
}
