/**
 * Tactical Overlays rendering layer (.cacx, .kml, .kmz, .geojson, .nvg).
 * Draws polygons, lines, geodesic circles/ellipses, APP-6D point symbols, and tactical labels.
 */

import { TILE_SIZE, lonToWorldX, latToWorldY } from '../projection.js';
import { getSymbolCanvasImage } from '../../utils/symbols.js';

function applyLineDash(ctx, style) {
  if (style === 'dashed' || style === 'dash') ctx.setLineDash([8, 5]);
  else if (style === 'dotted' || style === 'dot') ctx.setLineDash([2, 4]);
  else ctx.setLineDash([]);
}

function hexToRgba(hex, alpha) {
  const m = String(hex || '#3b82f6').match(/^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i);
  if (!m) return `rgba(59, 130, 246, ${alpha})`;
  return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${alpha})`;
}

function metersToPixels(map, lat, meters) {
  const scale = TILE_SIZE * Math.pow(2, map.zoom);
  const metersPerPixel = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / scale;
  return meters / Math.max(0.01, metersPerPixel);
}

function drawLabel(ctx, text, x, y, color, alpha) {
  if (!text) return;
  ctx.save();
  ctx.font = '500 10.5px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = `rgba(17, 18, 20, ${(alpha * 0.9).toFixed(2)})`;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = hexToRgba(color, alpha);
  ctx.fillText(text, x, y);
  ctx.restore();
}

export function drawOverlays(map) {
  if (!map.showOverlays || !map.overlays || !map.overlays.length) return;
  const ctx = map.ctx;
  const zoom = map.zoom;

  ctx.save();
  for (const ovl of map.overlays) {
    if (!ovl.visible || !ovl.features?.length) continue;
    const alpha = Math.max(0.05, Math.min(1, ovl.opacity ?? 0.9));

    for (const f of ovl.features) {
      const color = f.color || '#3b82f6';
      const lw = Math.max(1.2, Number(f.width) || 1.8);

      if ((f.kind === 'line' || f.kind === 'polygon') && f.points?.length >= 2) {
        const screenPts = f.points.map(([lat, lon]) => map.worldToScreen(lonToWorldX(lon), latToWorldY(lat)));
        ctx.beginPath();
        ctx.moveTo(screenPts[0].x, screenPts[0].y);
        for (let i = 1; i < screenPts.length; i++) {
          ctx.lineTo(screenPts[i].x, screenPts[i].y);
        }
        if (f.kind === 'polygon') {
          ctx.closePath();
          ctx.fillStyle = hexToRgba(f.fillColor || color, Number((alpha * 0.14).toFixed(2)));
          ctx.fill();
        }
        ctx.strokeStyle = hexToRgba(color, alpha);
        ctx.lineWidth = lw;
        applyLineDash(ctx, f.lineStyle);
        ctx.stroke();
        ctx.setLineDash([]);

        if (zoom >= 11.5 && f.name && !/^(Рубіж \/ Лінія|Район) #/.test(f.name)) {
          const mid = screenPts[Math.floor(screenPts.length / 2)];
          drawLabel(ctx, f.name, mid.x, mid.y - 8, color, alpha);
        }
      } else if (f.kind === 'circle' && f.center && f.radiusM) {
        const [lat, lon] = f.center;
        const p = map.worldToScreen(lonToWorldX(lon), latToWorldY(lat));
        const rPx = metersToPixels(map, lat, f.radiusM);
        if (rPx < 1) continue;

        ctx.beginPath();
        ctx.arc(p.x, p.y, rPx, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(f.fillColor || color, Number((alpha * 0.12).toFixed(2)));
        ctx.fill();
        ctx.strokeStyle = hexToRgba(color, alpha);
        ctx.lineWidth = lw;
        applyLineDash(ctx, f.lineStyle);
        ctx.stroke();
        ctx.setLineDash([]);

        if (zoom >= 11 && rPx >= 14) {
          drawLabel(ctx, f.name || `R=${Math.round(f.radiusM)} м`, p.x, p.y, color, alpha * 0.9);
        }
      } else if (f.kind === 'ellipse' && f.center && f.radiusX) {
        const [lat, lon] = f.center;
        const p = map.worldToScreen(lonToWorldX(lon), latToWorldY(lat));
        const rx = metersToPixels(map, lat, f.radiusX);
        const ry = metersToPixels(map, lat, f.radiusY || f.radiusX);
        if (rx < 1 && ry < 1) continue;

        ctx.beginPath();
        ctx.ellipse(p.x, p.y, rx, ry, ((f.angleDeg || 0) * Math.PI) / 180, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(f.fillColor || color, Number((alpha * 0.12).toFixed(2)));
        ctx.fill();
        ctx.strokeStyle = hexToRgba(color, alpha);
        ctx.lineWidth = lw;
        applyLineDash(ctx, f.lineStyle);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (f.kind === 'point' && f.center) {
        const [lat, lon] = f.center;
        const p = map.worldToScreen(lonToWorldX(lon), latToWorldY(lat));
        if (f.sidc) {
          const sym = getSymbolCanvasImage(f.sidc, () => map.render(), 22);
          if (sym?.ready) {
            ctx.globalAlpha = alpha;
            ctx.drawImage(sym.img, p.x - sym.anchorX, p.y - sym.anchorY);
            ctx.globalAlpha = 1;
          }
        } else {
          ctx.fillStyle = hexToRgba(color, alpha);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#111214';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        if (f.name && zoom >= 11) {
          drawLabel(ctx, f.name, p.x, p.y + 16, '#e5e7eb', alpha);
        }
      } else if (f.kind === 'text' && f.center && f.text) {
        const [lat, lon] = f.center;
        const p = map.worldToScreen(lonToWorldX(lon), latToWorldY(lat));
        drawLabel(ctx, f.text, p.x, p.y, color, alpha);
      }
    }
  }
  ctx.restore();
}
