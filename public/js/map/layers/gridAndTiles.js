/**
 * Base map layers: optional online OSM tiles, offline WGS-84 tactical grid,
 * metric scale bar, and top-right HUD simulation clock watermark.
 */

import { TILE_SIZE, lonToWorldX, latToWorldY, worldXToLon, worldYToLat } from '../projection.js';

export function drawTiles(map, tileCache) {
  const ctx = map.ctx;
  const z = Math.max(0, Math.min(17, Math.round(map.zoom)));
  const n = Math.pow(2, z);
  const scale = TILE_SIZE * Math.pow(2, map.zoom);
  const tileScreenSize = scale / n;

  const tl = map.screenToWorld(0, 0);
  const br = map.screenToWorld(map.width, map.height);
  const x0 = Math.max(0, Math.floor(tl.wx * n));
  const x1 = Math.min(n - 1, Math.floor(br.wx * n));
  const y0 = Math.max(0, Math.floor(tl.wy * n));
  const y1 = Math.min(n - 1, Math.floor(br.wy * n));

  ctx.save();
  ctx.globalAlpha = 0.52;
  for (let tx = x0; tx <= x1; tx++) {
    for (let ty = y0; ty <= y1; ty++) {
      const key = `${z}/${tx}/${ty}`;
      let t = tileCache.get(key);
      if (!t) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        t = { img, ready: false, failed: false };
        tileCache.set(key, t);
        img.onload = () => { t.ready = true; map.render(); };
        img.onerror = () => { t.failed = true; };
        img.src = `https://tile.openstreetmap.org/${z}/${tx}/${ty}.png`;
      }
      if (t.ready) {
        const pos = map.worldToScreen(tx / n, ty / n);
        ctx.drawImage(t.img, pos.x, pos.y, tileScreenSize + 0.5, tileScreenSize + 0.5);
      }
    }
  }
  ctx.restore();
}

export function drawGrid(map) {
  const ctx = map.ctx;
  const tl = map.screenToWorld(0, 0);
  const br = map.screenToWorld(map.width, map.height);
  const minLon = worldXToLon(tl.wx);
  const maxLon = worldXToLon(br.wx);
  const maxLat = worldYToLat(tl.wy);
  const minLat = worldYToLat(br.wy);

  const span = Math.max(maxLon - minLon, maxLat - minLat);
  const steps = [0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5];
  const step = steps.find((s) => span / s <= 10) || 1;

  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)';
  ctx.fillStyle = 'rgba(152, 159, 169, 0.65)';
  ctx.font = '10px Consolas, monospace';
  ctx.lineWidth = 1;

  const startLon = Math.ceil(minLon / step) * step;
  for (let lon = startLon; lon <= maxLon; lon += step) {
    const x = map.worldToScreen(lonToWorldX(lon), map.centerY).x;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, map.height);
    ctx.stroke();
    ctx.fillText(lon.toFixed(step < 0.01 ? 3 : 2) + '°E', x + 3, 12);
  }

  const startLat = Math.ceil(minLat / step) * step;
  for (let lat = startLat; lat <= maxLat; lat += step) {
    const y = map.worldToScreen(map.centerX, latToWorldY(lat)).y;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(map.width, y);
    ctx.stroke();
    ctx.fillText(lat.toFixed(step < 0.01 ? 3 : 2) + '°N', 4, y - 3);
  }
  ctx.restore();
}

export function drawScaleBar(map) {
  const ctx = map.ctx;
  const lat = worldYToLat(map.centerY);
  const metersPerWorldUnit = 40075016.686 * Math.cos((lat * Math.PI) / 180);
  const scale = TILE_SIZE * Math.pow(2, map.zoom);
  const metersPerPx = metersPerWorldUnit / scale;
  const niceMeters = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
  const targetM = niceMeters.find((m) => m / metersPerPx >= 70) || 10000;
  const barPx = targetM / metersPerPx;
  const label = targetM >= 1000 ? `${targetM / 1000} км` : `${targetM} м`;

  const x = map.width - barPx - 18;
  const y = map.height - 20;
  ctx.save();
  ctx.fillStyle = 'rgba(23, 24, 27, 0.88)';
  ctx.fillRect(x - 6, y - 16, barPx + 12, 24);
  ctx.strokeStyle = '#989fa9';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + barPx, y);
  ctx.moveTo(x, y - 5);
  ctx.lineTo(x, y + 2);
  ctx.moveTo(x + barPx, y - 5);
  ctx.lineTo(x + barPx, y + 2);
  ctx.stroke();
  ctx.fillStyle = '#eceef2';
  ctx.font = '11px Consolas, monospace';
  ctx.fillText(label, x + 2, y - 5);
  ctx.restore();
}

export function drawHudClock(map) {
  if (!map.hudClockText) return;
  const ctx = map.ctx;
  ctx.save();
  ctx.font = '600 13px Consolas, monospace';
  const tw = ctx.measureText(map.hudClockText).width;
  const x = map.width - tw - 28;
  const y = 10;
  ctx.fillStyle = 'rgba(23, 24, 27, 0.92)';
  ctx.strokeStyle = '#363a44';
  ctx.lineWidth = 1;
  ctx.fillRect(x, y, tw + 18, 26);
  ctx.strokeRect(x, y, tw + 18, 26);
  ctx.fillStyle = '#eceef2';
  ctx.fillText(map.hudClockText, x + 9, y + 17);
  ctx.restore();
}
