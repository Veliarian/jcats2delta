/**
 * Units layer: NATO APP-6D symbols (cached milsymbol images), movement heading vectors,
 * Fog-of-War last-known rings, selection rings, and optional unit labels.
 */

import { lonToWorldX, latToWorldY } from '../projection.js';
import { getSymbolCanvasImage } from '../../utils/symbols.js';

export function drawUnits(map) {
  const ctx = map.ctx;

  for (const item of map.items) {
    if (!Number.isFinite(item.lat) || !Number.isFinite(item.lon)) continue;
    const p = map.worldToScreen(lonToWorldX(item.lon), latToWorldY(item.lat));
    if (p.x < -40 || p.x > map.width + 40 || p.y < -40 || p.y > map.height + 40) continue;

    if (map.showArrows && item.speed > 0 && item.statusBucket !== 'destroyed') {
      const rad = ((item.direction - 90) * Math.PI) / 180;
      const len = Math.min(42, 14 + item.speed * 0.35);
      const ex = p.x + Math.cos(rad) * len;
      const ey = p.y + Math.sin(rad) * len;
      ctx.save();
      ctx.strokeStyle = item.identity === '6' ? '#f87171' : '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      const head = 6;
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - head * Math.cos(rad - 0.5), ey - head * Math.sin(rad - 0.5));
      ctx.lineTo(ex - head * Math.cos(rad + 0.5), ey - head * Math.sin(rad + 0.5));
      ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();
      ctx.restore();
    }

    if (item.intel?.usedLastSpottedCoords) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (item.unitId === map.selectedId) {
      ctx.save();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 20, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const symImg = getSymbolCanvasImage(item.sidc, () => map.render());
    if (symImg && symImg.ready) {
      ctx.drawImage(symImg.img, p.x - symImg.anchorX, p.y - symImg.anchorY, symImg.w, symImg.h);
    } else {
      ctx.fillStyle = item.identity === '6' ? '#ef4444' : item.identity === '3' ? '#3b82f6' : '#22c55e';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (map.showLabels) {
      ctx.save();
      const rawSub = item.higherFormation || '';
      const showSub =
        rawSub &&
        rawSub.toLowerCase() !== (item.name || '').toLowerCase() &&
        (item.isAggregated || rawSub !== item.forceName);
      const sub = showSub ? (rawSub.length > 28 ? `${rawSub.slice(0, 27)}…` : rawSub) : '';

      ctx.font = '10.5px Segoe UI, sans-serif';
      const w1 = ctx.measureText(item.name).width;
      let w2 = 0;
      if (sub) {
        ctx.font = '9.5px Segoe UI, sans-serif';
        w2 = ctx.measureText(sub).width;
      }

      const boxW = Math.max(w1, w2) + 8;
      const boxH = sub ? 25 : 14;
      ctx.fillStyle = 'rgba(12,17,23,0.84)';
      ctx.fillRect(p.x - boxW / 2, p.y + 13, boxW, boxH);

      ctx.font = '10.5px Segoe UI, sans-serif';
      ctx.fillStyle = '#e6edf5';
      ctx.fillText(item.name, p.x - w1 / 2, p.y + 23);

      if (sub) {
        ctx.font = '9.5px Segoe UI, sans-serif';
        ctx.fillStyle = '#93c5fd';
        ctx.fillText(sub, p.x - w2 / 2, p.y + 34);
      }
      ctx.restore();
    }
  }
}
