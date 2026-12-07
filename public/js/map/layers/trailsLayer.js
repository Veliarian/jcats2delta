/**
 * Movement trails layer: renders time-windowed fading trajectories behind moving units
 * so trails stay crisp and never clutter the tactical map after movement ends.
 */

import { lonToWorldX, latToWorldY } from '../projection.js';

export function drawTrails(map) {
  if (!map.showTrails || !map.trails.length) return;
  const ctx = map.ctx;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);

  for (const tr of map.trails) {
    if (!tr.points || tr.points.length < 2) continue;
    const isSelected = tr.unitId === map.selectedId;
    const isHostile = tr.identity === '6' || tr.identity === '5';

    const screenPts = tr.points.map(([lat, lon, ratio]) => {
      const p = map.worldToScreen(lonToWorldX(lon), latToWorldY(lat));
      return [p.x, p.y, ratio ?? 1];
    });

    ctx.lineWidth = isSelected ? 2.6 : 1.7;

    for (let i = 1; i < screenPts.length; i++) {
      const [x0, y0] = screenPts[i - 1];
      const [x1, y1, ratio] = screenPts[i];
      const alpha = isSelected
        ? 0.25 + 0.75 * ratio
        : isHostile
          ? 0.05 + 0.65 * ratio
          : 0.05 + 0.68 * ratio;

      ctx.strokeStyle = isSelected
        ? `rgba(250, 204, 21, ${alpha.toFixed(2)})`
        : isHostile
          ? `rgba(248, 113, 113, ${alpha.toFixed(2)})`
          : `rgba(56, 189, 248, ${alpha.toFixed(2)})`;

      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }

    if (isSelected) {
      const [x0, y0, r0] = screenPts[0];
      ctx.fillStyle = `rgba(250, 204, 21, ${Math.max(0.35, r0).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(x0, y0, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
