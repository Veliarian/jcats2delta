/**
 * Replay playback controller: RAF loop, speed/loop/transport controls,
 * keyboard shortcuts, and 60 FPS frame rendering across map, scrubber, KPIs, and battle log.
 */

import { $, showToast } from '../utils/dom.js';
import { icon, refreshIcons } from '../utils/icons.js';
import { state, collectOptions, getNearestSnapshotClock } from '../state.js';
import { evaluateTimelineAt, formatSimClock, formatWallClock } from './replayEngine.js';
import { updateBattleLogHighlight } from './battleLog.js';

export function createReplayController({ mapInstance, scrubber, onSwitchTab, onRenderTable, isLiveActive, onManualScrub, onPlaybackStateChange }) {
  let rafId = null;
  let lastAnimTs = 0;

  function renderAt(t, { fitMap = false, updateTable = false } = {}) {
    if (!state.timeline) return;
    const opts = collectOptions();
    const speed = Math.max(0.25, Number(state.replaySpeed) || 1);
    const nearLiveEdge = Boolean(isLiveActive?.()) && state.timeline.maxClock - t <= 0.25;
    const baseFireWin = Math.min(1.5, Math.max(0.04, (2.5 * speed) / 60));
    const baseImpactWin = Math.min(3.0, Math.max(0.09, (5.5 * speed) / 60));

    const frame = evaluateTimelineAt(state.timeline, t, {
      fogOfWarMode: opts.fogOfWarMode,
      useLastSpottedCoords: opts.useLastSpottedCoords,
      includeDestroyed: opts.includeDestroyed,
      onlyMoving: opts.onlyMoving,
      quickFilter: state.quickFilter,
      searchQuery: $('searchObjects').value || '',
      showTrails: $('chkMapTrails').checked,
      showCombatFx: $('chkMapCombatFx').checked,
      showBarriers: $('chkMapBarriers') ? $('chkMapBarriers').checked : true,
      trailWindowMin: 3,
      fireFxWindowMin: nearLiveEdge ? Math.max(baseFireWin, 0.2) : baseFireWin,
      impactFxWindowMin: nearLiveEdge ? Math.max(baseImpactWin, 0.4) : baseImpactWin,
    });

    state.items = frame.items;

    const simStr = formatSimClock(t);
    const maxStr = formatSimClock(state.timeline.maxClock);
    const wallStr = formatWallClock(opts.simStartIso, t);
    $('replayClockMain').textContent = simStr;
    $('replayClockSub').textContent = wallStr ? `${wallStr} · до ${maxStr}` : `з ${maxStr}`;
    $('clockPill').textContent = state.isPlaying ? `Реплей: ${simStr}` : `Зріз: ${simStr}`;
    $('clockPill').className = state.isPlaying ? 'pill info' : 'pill ok';

    scrubber?.setCurrentTime(t);

    mapInstance?.setReplayFrame({
      items: frame.items,
      trails: frame.trails,
      activeEffects: frame.activeEffects,
      barriers: frame.activeBarriers,
      hudClockText: wallStr ? `${simStr} (${wallStr})` : simStr,
      fit: fitMap,
    });

    $('kpiTotal').textContent = frame.counts.total;
    $('kpiFriend').textContent = frame.counts.friend;
    $('kpiHostile').textContent = frame.counts.hostile;
    $('kpiDamaged').textContent = frame.counts.damaged;
    $('kpiDestroyed').textContent = frame.counts.destroyed;
    $('tabObjectsCount').textContent = frame.counts.total;
    $('kpiDeltaLimit').textContent = `Ліміт Delta: ${frame.counts.total} / 6500`;
    $('kpiDeltaLimit').style.color = frame.counts.total > 6500 ? '#f87171' : '';

    updateBattleLogHighlight(t);

    if (updateTable && state.activeTab === 'objects') {
      onRenderTable?.();
    }
  }

  function syncClockAfterStop() {
    const nearest = getNearestSnapshotClock(state.replayTime);
    if (nearest !== null && nearest !== undefined) {
      state.activeClock = nearest;
      if ($('clockSelect').options.length > 0) $('clockSelect').value = String(nearest);
    }
    if (state.timeline) renderAt(state.replayTime, { updateTable: true });
  }

  function setPlayButtonIcon(name) {
    const btn = $('btnTlPlay');
    btn.innerHTML = icon(name, 'ic');
    refreshIcons(btn);
  }

  function stop() {
    state.isPlaying = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    setPlayButtonIcon('play');
    syncClockAfterStop();
    onPlaybackStateChange?.({ action: 'pause', time: state.replayTime, speed: state.replaySpeed });
  }

  function pauseWithoutSync() {
    state.isPlaying = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function onFrame(now) {
    if (!state.isPlaying || !state.timeline) return;
    const dtSec = Math.min(0.1, (now - lastAnimTs) / 1000);
    lastAnimTs = now;

    state.replayTime += (dtSec * state.replaySpeed) / 60;
    if (state.replayTime >= state.timeline.maxClock) {
      if (state.replayLoop) {
        state.replayTime = state.timeline.minClock;
      } else if (isLiveActive?.()) {
        state.replayTime = state.timeline.maxClock;
        renderAt(state.replayTime, { updateTable: false });
        rafId = requestAnimationFrame(onFrame);
        return;
      } else {
        state.replayTime = state.timeline.maxClock;
        renderAt(state.replayTime, { updateTable: true });
        stop();
        return;
      }
    }

    renderAt(state.replayTime, { updateTable: false });
    rafId = requestAnimationFrame(onFrame);
  }

  function start() {
    if (!state.timeline || state.timeline.clocks.length < 2) {
      showToast('Для реплею потрібен багатоінтервальний файл (*datspot0000.dat із кількома зрізами часу).');
      return;
    }
    if (state.replayTime >= state.timeline.maxClock - 0.01) {
      state.replayTime = state.timeline.minClock;
    }
    state.isPlaying = true;
    lastAnimTs = performance.now();
    setPlayButtonIcon('pause');
    if (state.activeTab !== 'map') onSwitchTab?.('map');
    rafId = requestAnimationFrame(onFrame);
    onPlaybackStateChange?.({ action: 'play', time: state.replayTime, speed: state.replaySpeed });
  }

  function toggle() {
    if (state.isPlaying) stop();
    else start();
  }

  function seek(t, { fromScrub = false, focusEvent = null } = {}) {
    if (!state.timeline) return;
    const clamped = Math.max(state.timeline.minClock, Math.min(state.timeline.maxClock, t));
    state.replayTime = clamped;
    if (clamped < state.timeline.maxClock - 0.005) {
      onManualScrub?.();
    }
    renderAt(clamped, { updateTable: !fromScrub });
    if (!fromScrub) {
      const nearest = getNearestSnapshotClock(clamped);
      state.activeClock = nearest;
      if ($('clockSelect').options.length > 0) $('clockSelect').value = String(nearest);
    }
    if (focusEvent && mapInstance) {
      const lat = focusEvent.toLat ?? focusEvent.fromLat;
      const lon = focusEvent.toLon ?? focusEvent.fromLon;
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        mapInstance.focusPoint(lat, lon, 14.5);
      }
    }
    if (!fromScrub) {
      onPlaybackStateChange?.({ action: 'seek', time: clamped, speed: state.replaySpeed });
    }
  }

  function bindControls() {
    $('btnTlPlay').addEventListener('click', toggle);
    $('btnTlStart').addEventListener('click', () => {
      if (!state.timeline) return;
      stop();
      seek(state.timeline.minClock);
    });
    $('btnTlEnd').addEventListener('click', () => {
      if (!state.timeline) return;
      stop();
      seek(state.timeline.maxClock);
    });
    $('btnTlPrev').addEventListener('click', () => {
      if (!state.timeline) return;
      stop();
      seek(state.replayTime - 1);
    });
    $('btnTlNext').addEventListener('click', () => {
      if (!state.timeline) return;
      stop();
      seek(state.replayTime + 1);
    });
    $('selReplaySpeed').addEventListener('change', () => {
      state.replaySpeed = Number($('selReplaySpeed').value) || 1;
      onPlaybackStateChange?.({ action: 'speed', time: state.replayTime, speed: state.replaySpeed });
    });
    $('btnTlLoop').addEventListener('click', () => {
      state.replayLoop = !state.replayLoop;
      $('btnTlLoop').classList.toggle('primary', state.replayLoop);
    });

    window.addEventListener('keydown', (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (document.querySelector('.modal-backdrop.open')) return;
      if (!state.timeline || state.timeline.clocks.length < 2) return;

      if (e.code === 'Space') {
        e.preventDefault();
        toggle();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        stop();
        seek(state.replayTime - (e.shiftKey ? 1 : 0.25));
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        stop();
        seek(state.replayTime + (e.shiftKey ? 1 : 0.25));
      } else if (e.code === 'Home') {
        e.preventDefault();
        stop();
        seek(state.timeline.minClock);
      } else if (e.code === 'End') {
        e.preventDefault();
        stop();
        seek(state.timeline.maxClock);
      }
    });
  }

  return { start, stop, pauseWithoutSync, toggle, seek, renderAt, bindControls };
}
