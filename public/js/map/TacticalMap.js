/**
 * Core Interactive TacticalMap canvas controller: camera state, pan/zoom/hitTest,
 * and ordered layer composition.
 */

import { TILE_SIZE, lonToWorldX, latToWorldY, worldXToLon, worldYToLat } from './projection.js';
import { drawTiles, drawGrid, drawScaleBar, drawHudClock } from './layers/gridAndTiles.js';
import { drawOverlays } from './layers/overlaysLayer.js';
import { drawBarriers } from './layers/barriersLayer.js';
import { drawTrails } from './layers/trailsLayer.js';
import { drawUnits } from './layers/unitsLayer.js';
import { drawCombatEffects } from './layers/combatFxLayer.js';

export class TacticalMap {
  constructor(canvas, { onSelect, onHoverCoords, onCameraChange } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onSelect = onSelect || (() => {});
    this.onHoverCoords = onHoverCoords || (() => {});
    this.onCameraChange = onCameraChange || (() => {});

    this.items = [];
    this.trails = [];
    this.activeEffects = [];
    this.barriers = [];
    this.overlays = [];
    this.hudClockText = '';
    this.selectedId = null;

    this.showLabels = true;
    this.showArrows = true;
    this.showTrails = true;
    this.showCombatFx = true;
    this.showBarriers = true;
    this.showOverlays = true;
    this.showTiles = true;

    this.centerX = lonToWorldX(27.3);
    this.centerY = latToWorldY(49.45);
    this.zoom = 11.5;

    this.tileCache = new Map();
    this.dragging = false;
    this.dragMoved = false;
    this.dragStart = { x: 0, y: 0, cx: 0, cy: 0 };

    this._bindEvents();
    this.resize();
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.resize());

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const before = this.screenToWorld(mx, my);
        this.zoom = Math.max(3, Math.min(18, this.zoom + (e.deltaY < 0 ? 0.5 : -0.5)));
        const after = this.screenToWorld(mx, my);
        this.centerX += before.wx - after.wx;
        this.centerY += before.wy - after.wy;
        this.render();
        this._emitCameraChange();
      },
      { passive: false }
    );

    this.canvas.addEventListener('mousedown', (e) => {
      this.dragging = true;
      this.dragMoved = false;
      this.dragStart = { x: e.clientX, y: e.clientY, cx: this.centerX, cy: this.centerY };
    });

    window.addEventListener('mousemove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      if (this.dragging) {
        const dx = e.clientX - this.dragStart.x;
        const dy = e.clientY - this.dragStart.y;
        if (Math.hypot(dx, dy) > 3) this.dragMoved = true;
        const scale = TILE_SIZE * Math.pow(2, this.zoom);
        this.centerX = this.dragStart.cx - dx / scale;
        this.centerY = this.dragStart.cy - dy / scale;
        this.render();
      } else if (mx >= 0 && my >= 0 && mx <= rect.width && my <= rect.height) {
        const w = this.screenToWorld(mx, my);
        this.onHoverCoords(worldYToLat(w.wy), worldXToLon(w.wx));
      }
    });

    window.addEventListener('mouseup', () => {
      if (this.dragging && this.dragMoved) {
        this._emitCameraChange();
      }
      this.dragging = false;
    });

    this.canvas.addEventListener('click', (e) => {
      if (this.dragMoved) return;
      const rect = this.canvas.getBoundingClientRect();
      const hit = this.hitTest(e.clientX - rect.left, e.clientY - rect.top);
      this.selectedId = hit ? hit.unitId : null;
      this.onSelect(hit || null);
      this.render();
    });
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const dpr = window.devicePixelRatio || 1;
    this.width = parent.clientWidth || 800;
    this.height = parent.clientHeight || 500;
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.render();
  }

  setReplayFrame({ items, trails = [], activeEffects = [], barriers = [], hudClockText = '', fit = false }) {
    this.items = items || [];
    this.trails = trails || [];
    this.activeEffects = activeEffects || [];
    this.barriers = barriers || [];
    this.hudClockText = hudClockText || '';
    if (fit) this.fitBounds();
    else this.render();
  }

  setOverlays(overlays) {
    this.overlays = overlays || [];
    this.render();
  }

  focusPoint(lat, lon, minZoom = 14) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    this.centerX = lonToWorldX(lon);
    this.centerY = latToWorldY(lat);
    if (this.zoom < minZoom) this.zoom = minZoom;
    this.render();
  }

  fitBbox(bbox) {
    if (!bbox) return;
    const minX = lonToWorldX(bbox.minLon);
    const maxX = lonToWorldX(bbox.maxLon);
    const minY = latToWorldY(bbox.maxLat);
    const maxY = latToWorldY(bbox.minLat);

    this.centerX = (minX + maxX) / 2;
    this.centerY = (minY + maxY) / 2;
    const spanX = Math.max(maxX - minX, 0.00005);
    const spanY = Math.max(maxY - minY, 0.00005);
    const zx = Math.log2(((this.width || 800) * 0.78) / (TILE_SIZE * spanX));
    const zy = Math.log2(((this.height || 500) * 0.78) / (TILE_SIZE * spanY));
    this.zoom = Math.max(4, Math.min(16, Math.min(zx, zy)));
    this.render();
  }

  fitBounds() {
    const valid = this.items.filter((i) => Number.isFinite(i.lat) && Number.isFinite(i.lon));
    if (valid.length === 0) return;

    const lats = valid.map((v) => v.lat).sort((a, b) => a - b);
    const lons = valid.map((v) => v.lon).sort((a, b) => a - b);
    const loIdx = valid.length > 25 ? Math.floor(valid.length * 0.01) : 0;
    const hiIdx = valid.length > 25 ? Math.ceil(valid.length * 0.99) - 1 : valid.length - 1;

    const minX = lonToWorldX(lons[loIdx]);
    const maxX = lonToWorldX(lons[hiIdx]);
    const minY = latToWorldY(lats[hiIdx]);
    const maxY = latToWorldY(lats[loIdx]);

    this.centerX = (minX + maxX) / 2;
    this.centerY = (minY + maxY) / 2;
    const spanX = Math.max(maxX - minX, 0.00005);
    const spanY = Math.max(maxY - minY, 0.00005);
    const zx = Math.log2(((this.width || 800) * 0.8) / (TILE_SIZE * spanX));
    const zy = Math.log2(((this.height || 500) * 0.8) / (TILE_SIZE * spanY));
    this.zoom = Math.max(4, Math.min(16, Math.min(zx, zy)));
    this.render();
    this._emitCameraChange();
  }

  zoomBy(delta) {
    this.zoom = Math.max(3, Math.min(18, this.zoom + delta));
    this.render();
    this._emitCameraChange();
  }

  _emitCameraChange() {
    this.onCameraChange({ centerX: this.centerX, centerY: this.centerY, zoom: this.zoom });
  }

  worldToScreen(wx, wy) {
    const scale = TILE_SIZE * Math.pow(2, this.zoom);
    return {
      x: this.width / 2 + (wx - this.centerX) * scale,
      y: this.height / 2 + (wy - this.centerY) * scale,
    };
  }

  screenToWorld(sx, sy) {
    const scale = TILE_SIZE * Math.pow(2, this.zoom);
    return {
      wx: this.centerX + (sx - this.width / 2) / scale,
      wy: this.centerY + (sy - this.height / 2) / scale,
    };
  }

  hitTest(mx, my) {
    let best = null;
    let bestDist = 18;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      if (!Number.isFinite(item.lat) || !Number.isFinite(item.lon)) continue;
      const p = this.worldToScreen(lonToWorldX(item.lon), latToWorldY(item.lat));
      const d = Math.hypot(p.x - mx, p.y - my);
      if (d < bestDist) {
        bestDist = d;
        best = item;
      }
    }
    return best;
  }

  render() {
    if (!this.width || !this.height) return;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.fillStyle = '#141619';
    ctx.fillRect(0, 0, this.width, this.height);

    if (this.showTiles) drawTiles(this, this.tileCache);
    drawGrid(this);
    drawOverlays(this);
    drawBarriers(this);
    drawTrails(this);
    drawUnits(this);
    drawCombatEffects(this);
    drawScaleBar(this);
    drawHudClock(this);
  }
}
