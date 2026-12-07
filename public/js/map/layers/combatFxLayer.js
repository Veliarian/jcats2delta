/**
 * Combat FX layer: animated direct-fire tracers (SD/ID), ballistic artillery arcs (SA),
 * artillery HE/DUD impact bursts (IA), and expanding kill/damage/suppression rings (ED/EA).
 */

import { lonToWorldX, latToWorldY } from '../projection.js';

export function drawCombatEffects(map) {
  if (!map.showCombatFx || !map.activeEffects.length) return;
  const ctx = map.ctx;
  ctx.save();

  for (const ev of map.activeEffects) {
    const fade = Math.max(0, 1 - ev.ageRatio);
    const hasFrom = Number.isFinite(ev.fromLat) && Number.isFinite(ev.fromLon);
    const hasTo = Number.isFinite(ev.toLat) && Number.isFinite(ev.toLon);

    if (ev.kind === 'arty_fire') {
      if (!hasFrom || !hasTo) continue;
      const p1 = map.worldToScreen(lonToWorldX(ev.fromLon), latToWorldY(ev.fromLat));
      const p2 = map.worldToScreen(lonToWorldX(ev.toLon), latToWorldY(ev.toLat));
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const lift = Math.min(90, Math.max(18, dist * 0.22));
      const cx = (p1.x + p2.x) / 2;
      const cy = (p1.y + p2.y) / 2 - lift;
      const isHostile = ev.firerIdentity === '6' || ev.firerIdentity === '5';

      ctx.strokeStyle = isHostile
        ? `rgba(251, 146, 60, ${(fade * 0.65).toFixed(2)})`
        : `rgba(56, 189, 248, ${(fade * 0.65).toFixed(2)})`;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.quadraticCurveTo(cx, cy, p2.x, p2.y);
      ctx.stroke();

      // Animated shell along quadratic Bezier
      const u = Math.min(1, ev.ageRatio * 1.15);
      const inv = 1 - u;
      const sx = inv * inv * p1.x + 2 * inv * u * cx + u * u * p2.x;
      const sy = inv * inv * p1.y + 2 * inv * u * cy + u * u * p2.y;
      ctx.setLineDash([]);
      ctx.fillStyle = isHostile ? `rgba(253, 186, 116, ${fade.toFixed(2)})` : `rgba(186, 230, 253, ${fade.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (ev.kind === 'arty_impact' && hasTo) {
      const p2 = map.worldToScreen(lonToWorldX(ev.toLon), latToWorldY(ev.toLat));
      const maxR = ev.dud ? 12 : 28;
      const r = 4 + ev.ageRatio * maxR;
      const col = ev.dud ? '148, 163, 184' : '249, 115, 22';

      ctx.setLineDash([]);
      ctx.strokeStyle = `rgba(${col}, ${(fade * 0.92).toFixed(2)})`;
      ctx.lineWidth = ev.dud ? 1.4 : 2.4;
      ctx.beginPath();
      ctx.arc(p2.x, p2.y, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = `rgba(${col}, ${(fade * (ev.dud ? 0.18 : 0.34)).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p2.x, p2.y, r * 0.58, 0, Math.PI * 2);
      ctx.fill();

      if (!ev.dud && ev.ageRatio < 0.4) {
        ctx.fillStyle = `rgba(255, 247, 205, ${((1 - ev.ageRatio / 0.4) * 0.9).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p2.x, p2.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (ev.kind === 'fire') {
      if (!hasTo) continue;
      const p2 = map.worldToScreen(lonToWorldX(ev.toLon), latToWorldY(ev.toLat));
      if (hasFrom) {
        const p1 = map.worldToScreen(lonToWorldX(ev.fromLon), latToWorldY(ev.fromLat));
        const isHostile = ev.firerIdentity === '6' || ev.firerIdentity === '5';

        ctx.strokeStyle = isHostile
          ? `rgba(251, 146, 60, ${(fade * 0.85).toFixed(2)})`
          : `rgba(56, 189, 248, ${(fade * 0.85).toFixed(2)})`;
        ctx.lineWidth = ev.hit ? 2.2 : 1.3;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();

        const prog = Math.min(1, ev.ageRatio * 2.2);
        const sx = p1.x + (p2.x - p1.x) * prog;
        const sy = p1.y + (p2.y - p1.y) * prog;
        ctx.setLineDash([]);
        ctx.fillStyle = `rgba(255, 250, 205, ${fade.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, ev.hit ? 3.2 : 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Incoming fire from unspotted enemy (Fog of War hides firer position): subtle amber spark at target
        const r = 3 + ev.ageRatio * 7;
        ctx.setLineDash([]);
        ctx.strokeStyle = `rgba(251, 146, 60, ${(fade * 0.75).toFixed(2)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(p2.x, p2.y, r, 0, Math.PI * 2);
        ctx.stroke();
        if (ev.ageRatio < 0.4) {
          ctx.fillStyle = `rgba(255, 247, 205, ${(fade * 0.85).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(p2.x, p2.y, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (ev.mine && hasTo) {
      const p2 = map.worldToScreen(lonToWorldX(ev.toLon), latToWorldY(ev.toLat));
      const maxR = ev.kind === 'kill' ? 38 : 28;
      const r = 8 + ev.ageRatio * maxR;

      ctx.setLineDash([]);
      ctx.strokeStyle = `rgba(249, 115, 22, ${(fade * 0.95).toFixed(2)})`;
      ctx.lineWidth = ev.kind === 'kill' ? 3 : 2.2;
      ctx.beginPath();
      ctx.arc(p2.x, p2.y, r, 0, Math.PI * 2);
      ctx.stroke();

      if (ev.kind === 'kill') {
        ctx.strokeStyle = `rgba(239, 68, 68, ${(fade * 0.85).toFixed(2)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p2.x, p2.y, r * 0.72, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 8-point starburst mine blast flash
      if (ev.ageRatio < 0.55) {
        const flashFade = (1 - ev.ageRatio / 0.55) * fade;
        const outerR = 13 + ev.ageRatio * 10;
        const innerR = 5;
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
          const rad = (i * Math.PI) / 8;
          const dist = i % 2 === 0 ? outerR : innerR;
          const bx = p2.x + Math.cos(rad) * dist;
          const by = p2.y + Math.sin(rad) * dist;
          if (i === 0) ctx.moveTo(bx, by);
          else ctx.lineTo(bx, by);
        }
        ctx.closePath();
        ctx.fillStyle = `rgba(253, 224, 71, ${(flashFade * 0.78).toFixed(2)})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(249, 115, 22, ${flashFade.toFixed(2)})`;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      if (ev.kind === 'kill') {
        const c = 8;
        ctx.strokeStyle = `rgba(255, 255, 255, ${fade.toFixed(2)})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(p2.x - c, p2.y - c);
        ctx.lineTo(p2.x + c, p2.y + c);
        ctx.moveTo(p2.x + c, p2.y - c);
        ctx.lineTo(p2.x - c, p2.y + c);
        ctx.stroke();
      }

      if (ev.ageRatio < 0.75) {
        const lblFade = Math.min(1, (0.75 - ev.ageRatio) / 0.3);
        const tag = ev.kind === 'kill' ? 'МІНА · KK' : ev.kind === 'damage' ? `МІНА · ${ev.code}` : 'МІНА';
        ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.lineWidth = 3;
        ctx.strokeStyle = `rgba(17, 18, 20, ${(lblFade * 0.92).toFixed(2)})`;
        ctx.strokeText(tag, p2.x, p2.y - r - 3);
        ctx.fillStyle = `rgba(251, 146, 60, ${lblFade.toFixed(2)})`;
        ctx.fillText(tag, p2.x, p2.y - r - 3);
      }
    } else if (hasTo) {
      const p2 = map.worldToScreen(lonToWorldX(ev.toLon), latToWorldY(ev.toLat));

      if (hasFrom && !ev.indirect) {
        const p1 = map.worldToScreen(lonToWorldX(ev.fromLon), latToWorldY(ev.fromLat));
        ctx.strokeStyle = ev.kind === 'kill'
          ? `rgba(239, 68, 68, ${(fade * 0.9).toFixed(2)})`
          : `rgba(245, 158, 11, ${(fade * 0.8).toFixed(2)})`;
        ctx.lineWidth = ev.kind === 'kill' ? 2.6 : 1.8;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }

      const maxR = ev.kind === 'kill' ? 32 : ev.kind === 'breach' ? 18 : 22;
      const r = 6 + ev.ageRatio * maxR;
      const col =
        ev.kind === 'kill'
          ? '239, 68, 68'
          : ev.kind === 'breach'
            ? '34, 197, 94'
            : ev.kind === 'damage'
              ? '245, 158, 11'
              : '168, 85, 247';
      ctx.setLineDash([]);
      ctx.strokeStyle = `rgba(${col}, ${(fade * 0.95).toFixed(2)})`;
      ctx.lineWidth = ev.kind === 'kill' ? 3 : 2;
      ctx.beginPath();
      ctx.arc(p2.x, p2.y, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = `rgba(${col}, ${(fade * 0.28).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p2.x, p2.y, r * 0.65, 0, Math.PI * 2);
      ctx.fill();

      if (ev.kind === 'kill') {
        const c = 8;
        ctx.strokeStyle = `rgba(255, 255, 255, ${fade.toFixed(2)})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(p2.x - c, p2.y - c);
        ctx.lineTo(p2.x + c, p2.y + c);
        ctx.moveTo(p2.x + c, p2.y - c);
        ctx.lineTo(p2.x - c, p2.y + c);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}
