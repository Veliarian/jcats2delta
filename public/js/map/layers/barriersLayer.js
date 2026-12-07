/**
 * Engineering Barriers, Minefields, Fortifications, Craters, and Cleared Breach Lanes layer (JCATS `BC` / `MAS-MAE`).
 * Uses two-pass rendering so cleared minefield breaches always cut cleanly over mine strips with NATO APP-6D lane symbology.
 */

import { lonToWorldX, latToWorldY } from '../projection.js';

function isLineOffscreen(p1, p2, w, h, margin = 35) {
  return (
    (p1.x < -margin && p2.x < -margin) ||
    (p1.x > w + margin && p2.x > w + margin) ||
    (p1.y < -margin && p2.y < -margin) ||
    (p1.y > h + margin && p2.y > h + margin)
  );
}

function drawClearedLane(ctx, b, map, zoom, w, h) {
  let p1, p2;
  if (b.lat1 != null && b.lon1 != null && b.lat2 != null && b.lon2 != null) {
    p1 = map.worldToScreen(lonToWorldX(b.lon1), latToWorldY(b.lat1));
    p2 = map.worldToScreen(lonToWorldX(b.lon2), latToWorldY(b.lat2));
  } else {
    const pc = map.worldToScreen(lonToWorldX(b.lon), latToWorldY(b.lat));
    p1 = { x: pc.x - 8, y: pc.y };
    p2 = { x: pc.x + 8, y: pc.y };
  }

  if (isLineOffscreen(p1, p2, w, h, 40)) return;

  let dx = p2.x - p1.x;
  let dy = p2.y - p1.y;
  let len = Math.hypot(dx, dy);
  let ux = len > 0.5 ? dx / len : 1;
  let uy = len > 0.5 ? dy / len : 0;

  // Enforce >= 16 px screen corridor length so minefield breaches remain unmistakable at wide zooms
  if (len < 16) {
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    p1 = { x: mx - ux * 8, y: my - uy * 8 };
    p2 = { x: mx + ux * 8, y: my + uy * 8 };
    dx = p2.x - p1.x;
    dy = p2.y - p1.y;
    len = 16;
  }

  const nx = -uy;
  const ny = ux;
  const halfW = 3.5;

  ctx.setLineDash([]);
  ctx.lineCap = 'round';

  // 1. Dark gap cutout right over amber mine strip
  ctx.strokeStyle = '#141619';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();

  // 2. Translucent green cleared lane fill
  ctx.strokeStyle = b.clearing ? 'rgba(74, 222, 128, 0.42)' : 'rgba(34, 197, 94, 0.30)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();

  // 3. Parallel NATO lane rails + 45-degree flared funnel ticks at both ends
  ctx.strokeStyle = b.clearing ? '#86efac' : '#22c55e';
  ctx.lineWidth = 1.8;
  const tick = 5;
  const diag = tick * 0.707;

  ctx.beginPath();
  for (const side of [-1, 1]) {
    const ox = nx * halfW * side;
    const oy = ny * halfW * side;
    const ax = p1.x + ox;
    const ay = p1.y + oy;
    const bx = p2.x + ox;
    const by = p2.y + oy;
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    // Outward 45° funnel flares
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax - ux * diag + nx * side * diag, ay - uy * diag + ny * side * diag);
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + ux * diag + nx * side * diag, by + uy * diag + ny * side * diag);
  }
  ctx.stroke();

  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;

  if (zoom < 12.5) {
    // High-contrast beacon dot at battalion/company overview zooms
    ctx.fillStyle = '#22c55e';
    ctx.strokeStyle = '#111214';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(mx, my, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (zoom >= 13) {
    const label = b.lengthM > 1 ? `ПРОХІД ${Math.round(b.lengthM)}м` : 'ПРОХІД';
    ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#141619';
    ctx.strokeText(label, mx, my - 7);
    ctx.fillStyle = '#4ade80';
    ctx.fillText(label, mx, my - 7);
  }
}

export function drawBarriers(map) {
  if (!map.showBarriers || !map.barriers || !map.barriers.length) return;
  const ctx = map.ctx;
  const zoom = map.zoom;
  const w = map.width;
  const h = map.height;

  ctx.save();
  const breaches = [];

  // Pass 1: Minefields, obstacles, fortifications & craters
  for (const b of map.barriers) {
    if (b.category === 'breach' || b.type === 'ClearLane' || b.type === 'Breach') {
      breaches.push(b);
      continue;
    }

    if (b.type === 'Foxhole' && zoom < 13.5) continue;
    if ((b.type === 'VehicleHole' || b.type === 'Camouflage') && zoom < 12) continue;

    if (b.lat1 != null && b.lon1 != null && b.lat2 != null && b.lon2 != null) {
      const p1 = map.worldToScreen(lonToWorldX(b.lon1), latToWorldY(b.lat1));
      const p2 = map.worldToScreen(lonToWorldX(b.lon2), latToWorldY(b.lat2));
      if (isLineOffscreen(p1, p2, w, h, 30)) continue;

      if (b.type === 'AtStrip') {
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
        ctx.lineWidth = zoom >= 13 ? 4 : 2.5;
        ctx.setLineDash([5, 3]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();

        if (zoom >= 12) {
          const mx = (p1.x + p2.x) / 2;
          const my = (p1.y + p2.y) / 2;
          ctx.setLineDash([]);
          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.arc(mx, my, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (b.type === 'ApStrip') {
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
        ctx.lineWidth = zoom >= 13 ? 3 : 2;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      } else if (b.type === 'Wire') {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.8)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      } else if (b.type === 'Ditch') {
        ctx.strokeStyle = 'rgba(180, 130, 70, 0.72)';
        ctx.lineWidth = zoom >= 13 ? 3 : 1.8;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.65)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }
      continue;
    }

    const p = map.worldToScreen(lonToWorldX(b.lon), latToWorldY(b.lat));
    if (p.x < -15 || p.x > w + 15 || p.y < -15 || p.y > h + 15) continue;

    ctx.setLineDash([]);
    if (b.type === 'Crater') {
      const r = zoom >= 14 ? 3.5 : 2.2;
      ctx.fillStyle = 'rgba(113, 113, 122, 0.45)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(212, 212, 216, 0.4)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    } else if (b.type === 'VehicleHole') {
      ctx.strokeStyle = 'rgba(168, 162, 158, 0.7)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(p.x - 3, p.y - 3, 6, 6);
    } else if (b.type === 'Camouflage') {
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.55)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.strokeRect(p.x - 3.5, p.y - 3.5, 7, 7);
    } else if (b.type === 'Foxhole') {
      ctx.fillStyle = 'rgba(168, 162, 158, 0.6)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Pass 2: Cleared minefield breach lanes rendered cleanly ON TOP of mine strips
  for (const b of breaches) {
    drawClearedLane(ctx, b, map, zoom, w, h);
  }

  ctx.restore();
}
