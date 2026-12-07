/**
 * Interactive Canvas Timeline Scrubber with combat event markers (Kills, Damage, Fire density)
 * and hover tooltips for AAR Replay.
 */

import { formatSimClock } from './replayEngine.js';

const PAD_X = 14;

export class TimelineScrubber {
  constructor(canvas, tooltipEl, { onSeek, onScrubStart, onScrubEnd } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.tooltipEl = tooltipEl;
    this.onSeek = onSeek || (() => {});
    this.onScrubStart = onScrubStart || (() => {});
    this.onScrubEnd = onScrubEnd || (() => {});

    this.minClock = 0;
    this.maxClock = 0;
    this.clocks = [];
    this.currentTime = 0;
    this.combatEvents = [];
    this.fireBins = [];
    this.dragging = false;

    this._bindEvents();
    this.resize();
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.resize());

    const xToTime = (clientX) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const trackW = Math.max(1, rect.width - PAD_X * 2);
      const ratio = Math.max(0, Math.min(1, (x - PAD_X) / trackW));
      return this.minClock + ratio * (this.maxClock - this.minClock);
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.maxClock <= this.minClock) return;
      this.dragging = true;
      this.canvas.setPointerCapture(e.pointerId);
      this.onScrubStart();
      const t = xToTime(e.clientX);
      this.currentTime = t;
      this.render();
      this.onSeek(t, true);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const t = xToTime(e.clientX);

      if (this.dragging) {
        this.currentTime = t;
        this.render();
        this.onSeek(t, true);
      }

      if (this.maxClock > this.minClock && mx >= 0 && mx <= rect.width) {
        this._showTooltip(mx, t);
      }
    });

    const endDrag = (e) => {
      if (!this.dragging) return;
      this.dragging = false;
      try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      this.onScrubEnd(this.currentTime);
    };

    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
    this.canvas.addEventListener('pointerleave', () => {
      if (this.tooltipEl) this.tooltipEl.style.display = 'none';
    });
  }

  _showTooltip(mx, t) {
    if (!this.tooltipEl) return;
    const span = Math.max(0.5, this.maxClock - this.minClock);
    const tol = Math.max(0.25, span * 0.015);
    const nearby = this.combatEvents.filter((ev) => ev.kind !== 'fire' && ev.kind !== 'arty_fire' && Math.abs(ev.t - t) <= tol);
    let html = `<b>${formatSimClock(t)}</b>`;
    if (nearby.length > 0) {
      const top = nearby.slice(0, 2).map((ev) => {
        const tag =
          ev.mine
            ? '[МІНА]'
            : ev.kind === 'kill'
              ? '[ЗНИЩ]'
              : ev.kind === 'breach'
                ? '[ПРОХІД]'
                : ev.kind === 'arty_impact'
                  ? '[АРТ]'
                  : ev.kind === 'damage'
                    ? `[${ev.code}]`
                    : '[ПОДАВ]';
        return `${tag} ${ev.targetName || ev.munition || ev.firerName}`;
      });
      html += `<br/><span style="color:#d1d5db;">${top.join('<br/>')}</span>`;
      if (nearby.length > 2) html += `<br/><span style="color:#9ca3af;">+ ще ${nearby.length - 2} подій</span>`;
    }
    this.tooltipEl.innerHTML = html;
    this.tooltipEl.style.left = `${Math.max(50, Math.min(this.width - 50, mx))}px`;
    this.tooltipEl.style.display = 'block';
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const dpr = window.devicePixelRatio || 1;
    this.width = parent.clientWidth || 400;
    this.height = parent.clientHeight || 50;
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.render();
  }

  setData({ clocks = [], combatEvents = [], currentTime = 0 }) {
    this.clocks = clocks;
    this.minClock = clocks.length ? clocks[0] : 0;
    this.maxClock = clocks.length ? clocks[clocks.length - 1] : 0;
    this.combatEvents = combatEvents || [];
    this.currentTime = currentTime;

    // Pre-bin direct fire density into 100 bins for fast rail rendering
    const BINS = 100;
    const bins = new Array(BINS).fill(0);
    const span = this.maxClock - this.minClock;
    if (span > 0) {
      for (const ev of this.combatEvents) {
        if (ev.kind !== 'fire' && ev.kind !== 'arty_fire') continue;
        const idx = Math.min(BINS - 1, Math.max(0, Math.floor(((ev.t - this.minClock) / span) * BINS)));
        bins[idx]++;
      }
    }
    const maxBin = Math.max(1, ...bins);
    this.fireBins = bins.map((v) => v / maxBin);
    this.render();
  }

  setCurrentTime(t) {
    this.currentTime = t;
    this.render();
  }

  _timeToX(t) {
    const trackW = Math.max(1, this.width - PAD_X * 2);
    const span = this.maxClock - this.minClock;
    if (span <= 0) return PAD_X;
    const r = Math.max(0, Math.min(1, (t - this.minClock) / span));
    return PAD_X + r * trackW;
  }

  render() {
    const ctx = this.ctx;
    if (!this.width || !this.height) return;

    ctx.clearRect(0, 0, this.width, this.height);
    const trackW = Math.max(1, this.width - PAD_X * 2);
    const railY = 27;
    const span = this.maxClock - this.minClock;

    // 1. Fire density histogram above rail
    if (span > 0 && this.fireBins.length) {
      const binW = trackW / this.fireBins.length;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.32)';
      for (let i = 0; i < this.fireBins.length; i++) {
        const h = this.fireBins[i] * 11;
        if (h < 0.8) continue;
        ctx.fillRect(PAD_X + i * binW, railY - 3 - h, Math.max(1.5, binW - 0.5), h);
      }
    }

    // 2. Base rail
    ctx.fillStyle = '#2b2e34';
    ctx.beginPath();
    ctx.roundRect(PAD_X, railY - 2, trackW, 4, 2);
    ctx.fill();

    // 3. Progress fill
    const px = this._timeToX(this.currentTime);
    if (px > PAD_X) {
      ctx.fillStyle = '#3b82f6';
      ctx.beginPath();
      ctx.roundRect(PAD_X, railY - 2, px - PAD_X, 4, 2);
      ctx.fill();
    }

    // 4. Keyframe clock ticks & labels
    if (span > 0) {
      const labelStep = span <= 10 ? 1 : span <= 30 ? 5 : span <= 90 ? 10 : 30;
      ctx.font = '10px Consolas, monospace';
      ctx.textAlign = 'center';
      for (const clk of this.clocks) {
        const x = this._timeToX(clk);
        const major = clk === this.minClock || clk === this.maxClock || clk % labelStep === 0;
        ctx.strokeStyle = major ? 'rgba(152,159,169,0.5)' : 'rgba(108,115,127,0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, railY + 3);
        ctx.lineTo(x, railY + (major ? 8 : 5));
        ctx.stroke();
        if (major) {
          ctx.fillStyle = '#6c737f';
          ctx.fillText(`${clk}м`, x, 43);
        }
      }
    }

    // 5. Combat markers (damage, arty_impact, suppress, kill) above rail
    if (span > 0) {
      for (const ev of this.combatEvents) {
        if (ev.kind === 'fire' || ev.kind === 'arty_fire') continue;
        const x = this._timeToX(ev.t);
        if (ev.mine) {
          ctx.strokeStyle = '#f97316';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(x, railY - 2);
          ctx.lineTo(x, 8);
          ctx.stroke();
          ctx.fillStyle = '#fb923c';
          ctx.beginPath();
          ctx.arc(x, 7.5, 2.2, 0, Math.PI * 2);
          ctx.fill();
        } else if (ev.kind === 'kill') {
          ctx.strokeStyle = '#dc2626';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(x, railY - 2);
          ctx.lineTo(x, 7);
          ctx.stroke();
          ctx.fillStyle = '#f87171';
          ctx.beginPath();
          ctx.arc(x, 6.5, 2.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (ev.kind === 'arty_impact') {
          ctx.strokeStyle = '#f97316';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(x, railY - 2);
          ctx.lineTo(x, 11);
          ctx.stroke();
        } else if (ev.kind === 'breach') {
          ctx.strokeStyle = '#22c55e';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(x, railY - 2);
          ctx.lineTo(x, 10);
          ctx.stroke();
        } else if (ev.kind === 'damage') {
          ctx.strokeStyle = '#d97706';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x, railY - 2);
          ctx.lineTo(x, 12);
          ctx.stroke();
        } else if (ev.kind === 'suppress') {
          ctx.strokeStyle = '#9333ea';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(x, railY - 2);
          ctx.lineTo(x, 15);
          ctx.stroke();
        }
      }
    }

    // 6. Playhead needle & clean circular thumb
    ctx.strokeStyle = 'rgba(236, 238, 242, 0.75)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px, 4);
    ctx.lineTo(px, railY + 9);
    ctx.stroke();

    ctx.fillStyle = '#eceef2';
    ctx.strokeStyle = '#17181b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, railY, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}
