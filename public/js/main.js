/**
 * Frontend Application Bootstrap: wires map, replay controller, timeline scrubber,
 * battle log, sidebar, tables, modals, and Delta export actions.
 */

import { $, showToast } from './utils/dom.js';
import { refreshIcons } from './utils/icons.js';
import { state, collectOptions, getNearestSnapshotClock } from './state.js';
import { apiJson, fetchExportBlob } from './api.js';
import { TacticalMap } from './map/TacticalMap.js';
import { showMapPopup } from './map/mapPopup.js';
import { TimelineScrubber } from './replay/timelineScrubber.js';
import { createReplayController } from './replay/replayController.js';
import { renderBattleLogList, bindBattleLogControls } from './replay/battleLog.js';
import { applySessionMeta, renderProfiles, bindSidebarControls } from './ui/sidebar.js';
import { renderStaticKpiMetadata, renderObjectsTable, bindObjectsTableControls } from './ui/objectsTable.js';
import { renderMappingsTable, bindMappingsControls } from './ui/mappingsTable.js';
import { initSidcPickerData, openSidcPicker, bindSidcPickerControls } from './ui/sidcPickerModal.js';
import { bindUploadModal } from './ui/uploadModal.js';
import { initOverlaysPanel } from './ui/overlaysPanel.js';
import { initLivePanel } from './ui/livePanel.js';
import { initClientsController } from './ui/clientsModal.js';

let mapInstance = null;
let scrubber = null;
let replay = null;
let previewTimer = null;
let liveCtrl = null;
let clientsCtrl = null;
let refreshInFlight = false;
let pendingRefresh = null;
let battleLogOpenedForSpot = null;
let wasPlayingBeforeScrub = false;

function schedulePreview(fitMap = false) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => refreshPreview({ fitMap }), 90);
}

function renderObjects() {
  renderObjectsTable({
    onExcludeChange: () => schedulePreview(),
    onEditSidc: openSidcPicker,
  });
}

function renderMappings() {
  renderMappingsTable({
    onToggleExclude: () => schedulePreview(),
    onEditSidc: openSidcPicker,
  });
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabName));
  document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.id === `pane-${tabName}`));
  if (tabName === 'map') {
    mapInstance?.resize();
    if (state.timeline) replay.renderAt(state.replayTime, { fitMap: false });
  } else if (tabName === 'objects') {
    renderObjects();
  }
}

async function refreshPreview({ fitMap = false } = {}) {
  if (!state.meta?.loaded) return;
  if (refreshInFlight) {
    pendingRefresh = { fitMap: Boolean(pendingRefresh?.fitMap || fitMap) };
    return;
  }
  refreshInFlight = true;
  try {
    const opts = collectOptions();
    const [prevRes, tlRes] = await Promise.all([
      apiJson('/api/preview', { method: 'POST', body: JSON.stringify({ clock: state.activeClock, options: opts }) }),
      apiJson('/api/timeline', { method: 'POST', body: JSON.stringify({ options: opts }) }),
    ]);

    state.stats = prevRes.stats;
    state.uniqueTypes = prevRes.uniqueTypes;
    state.timeline = tlRes;

    if (tlRes.clocks.length > 0) {
      state.replayTime = Math.max(tlRes.minClock, Math.min(tlRes.maxClock, state.replayTime));
    }

    scrubber?.resize();
    scrubber?.setData({
      clocks: tlRes.clocks,
      combatEvents: tlRes.combatEvents,
      currentTime: state.replayTime,
    });

    const spotName = state.meta?.files?.datspot?.name || '';
    if (
      battleLogOpenedForSpot !== spotName &&
      tlRes.combatEvents.some((e) => e.kind !== 'fire')
    ) {
      battleLogOpenedForSpot = spotName;
      $('battleLogDrawer').classList.remove('collapsed');
      mapInstance?.resize();
    }

    renderStaticKpiMetadata();
    renderMappings();
    renderBattleLogList({
      onJumpToEvent: (ev) => {
        if (state.isPlaying) replay.stop();
        replay.seek(ev.t, { focusEvent: ev });
      },
    });
    replay.renderAt(state.replayTime, { fitMap, updateTable: true });
    clientsCtrl?.reportState({
      scenario: state.meta?.files?.datspot?.name || '',
      clock: state.replayTime,
      isPlaying: state.isPlaying,
    });
    clientsCtrl?.notifyViewChange();
  } catch (err) {
    showToast(`Помилка оновлення: ${err.message}`);
  } finally {
    refreshInFlight = false;
    if (pendingRefresh) {
      const next = pendingRefresh;
      pendingRefresh = null;
      await refreshPreview(next);
    }
  }
}

async function triggerExport(format) {
  if (!state.meta?.loaded) return;
  try {
    const exportClock = getNearestSnapshotClock(state.replayTime);
    const { blob, filename, count } = await fetchExportBlob({
      format,
      clock: exportClock,
      profile: $('profileSelect').value || 'default',
      stableUuids: $('chkStableUuids').checked,
      includeAltitude: true,
      options: collectOptions(),
    });

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    renderProfiles(await apiJson('/api/state'));
    showToast(`Експортовано ${count} об'єктів (T+${exportClock} хв) у ${filename}`);
  } catch (err) {
    showToast(`Помилка експорту: ${err.message}`, 5000);
  }
}

async function init() {
  refreshIcons();
  const [milstd, meta] = await Promise.all([apiJson('/api/milstd'), apiJson('/api/state')]);
  initSidcPickerData(milstd);

  mapInstance = new TacticalMap($('tacticalMap'), {
    onSelect: (item) => showMapPopup(item, { onEditSidc: openSidcPicker }),
    onHoverCoords: (lat, lon) => {
      $('mapCoords').textContent = `Lat: ${lat.toFixed(5)}°N , Lon: ${lon.toFixed(5)}°E`;
    },
    onCameraChange: (cam) => clientsCtrl?.notifyCameraChange(cam),
  });

  scrubber = new TimelineScrubber($('timelineCanvas'), $('timelineTooltip'), {
    onScrubStart: () => {
      wasPlayingBeforeScrub = state.isPlaying;
      if (state.isPlaying) replay.pauseWithoutSync();
    },
    onSeek: (t, fromScrub) => replay.seek(t, { fromScrub }),
    onScrubEnd: (t) => {
      replay.seek(t, { fromScrub: false });
      if (wasPlayingBeforeScrub) replay.start();
    },
  });

  replay = createReplayController({
    mapInstance,
    scrubber,
    onSwitchTab: switchTab,
    onRenderTable: renderObjects,
    isLiveActive: () => Boolean(liveCtrl?.isActive?.()),
    onManualScrub: () => liveCtrl?.notifyManualScrub?.(),
    onPlaybackStateChange: (pb) => clientsCtrl?.notifyPlaybackChange(pb),
  });
  replay.bindControls();

  // Tabs & modal close buttons
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => $(btn.dataset.closeModal).classList.remove('open'));
  });

  // Collapsible sidebar toggle
  $('btnToggleSidebar').addEventListener('click', () => {
    $('workspace').classList.toggle('sidebar-collapsed');
    setTimeout(() => {
      mapInstance?.resize();
      scrubber?.resize();
    }, 180);
  });

  // Topbar & quick-folder actions
  async function loadFolder(dirId, label) {
    try {
      replay.stop();
      showToast(`Завантажую файли з ${label}...`);
      const newMeta = await apiJson('/api/load-default', {
        method: 'POST',
        body: JSON.stringify({ dir: dirId }),
      });
      applySessionMeta(newMeta, { resetSelections: true, onFilterChange: () => schedulePreview() });
      await refreshPreview({ fitMap: true });
      showToast(`Завантажено ${newMeta.files.datspot?.name} (${newMeta.availableClocks.length} зрізів)`);
    } catch (err) {
      showToast(`Помилка: ${err.message}`, 5000);
    }
  }

  $('btnQuickLoad').addEventListener('click', () => loadFolder('import', 'import/'));

  const quickDirBox = $('quickLogDirButtons');
  if (quickDirBox && Array.isArray(meta.availableLogDirs) && meta.availableLogDirs.length > 0) {
    quickDirBox.style.display = 'flex';
    quickDirBox.innerHTML = meta.availableLogDirs
      .map(
        (d) =>
          `<button class="sm" data-dir-id="${d.id}" style="flex:1;justify-content:center;">${d.id === 'battalion' ? 'Батальйон' : d.id === 'import' ? 'import/' : d.label}</button>`
      )
      .join('');
    quickDirBox.querySelectorAll('button').forEach((btn) => {
      const id = btn.dataset.dirId;
      const dir = meta.availableLogDirs.find((x) => x.id === id);
      btn.addEventListener('click', () => loadFolder(id, `${dir?.label || id}`));
    });
  }
  $('btnExportGeoJson').addEventListener('click', () => triggerExport('geojson'));
  $('btnExportNvg').addEventListener('click', () => triggerExport('nvg'));

  // Map toolbar controls
  $('btnMapFit').addEventListener('click', () => mapInstance.fitBounds());
  $('btnMapZoomIn').addEventListener('click', () => mapInstance.zoomBy(1));
  $('btnMapZoomOut').addEventListener('click', () => mapInstance.zoomBy(-1));
  $('chkMapLabels').addEventListener('change', (e) => { mapInstance.showLabels = e.target.checked; mapInstance.render(); clientsCtrl?.notifyViewChange(); });
  $('chkMapArrows').addEventListener('change', (e) => { mapInstance.showArrows = e.target.checked; mapInstance.render(); clientsCtrl?.notifyViewChange(); });
  $('chkMapTiles').addEventListener('change', (e) => { mapInstance.showTiles = e.target.checked; mapInstance.render(); clientsCtrl?.notifyViewChange(); });
  $('chkMapTrails').addEventListener('change', (e) => {
    mapInstance.showTrails = e.target.checked;
    if (state.timeline) replay.renderAt(state.replayTime, { updateTable: false });
    clientsCtrl?.notifyViewChange();
  });
  $('chkMapCombatFx').addEventListener('change', (e) => {
    mapInstance.showCombatFx = e.target.checked;
    if (state.timeline) replay.renderAt(state.replayTime, { updateTable: false });
    clientsCtrl?.notifyViewChange();
  });
  $('chkMapBarriers').addEventListener('change', (e) => {
    mapInstance.showBarriers = e.target.checked;
    if (state.timeline) replay.renderAt(state.replayTime, { updateTable: false });
    clientsCtrl?.notifyViewChange();
  });
  $('chkMapOverlays').addEventListener('change', (e) => {
    mapInstance.showOverlays = e.target.checked;
    mapInstance.render();
    clientsCtrl?.notifyViewChange();
  });

  // Wire modular panels
  bindBattleLogControls({
    mapInstance,
    onJumpToEvent: (ev) => {
      if (state.isPlaying) replay.stop();
      replay.seek(ev.t, { focusEvent: ev });
    },
  });
  bindSidebarControls({
    onFilterChange: () => schedulePreview(),
    onExerciseTypeChange: async (exerciseType) => {
      try {
        await apiJson('/api/config', { method: 'PUT', body: JSON.stringify({ exerciseType }) });
        const fresh = await apiJson('/api/state');
        applySessionMeta(fresh, { resetSelections: false, onFilterChange: () => schedulePreview() });
        await refreshPreview();
        showToast(`Тип розіграшу: ${exerciseType === 'army' ? 'Збройні сили' : exerciseType === 'border' ? 'ДПСУ' : 'Авто'}`);
      } catch (err) {
        showToast(`Помилка: ${err.message}`, 5000);
      }
    },
    onFplanUpload: async (file) => {
      try {
        showToast(`Завантажую ${file.name}...`);
        const res = await fetch('/api/upload-fplan', {
          method: 'POST',
          headers: { 'X-Filename': encodeURIComponent(file.name) },
          body: file,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        applySessionMeta(data, { resetSelections: false, onFilterChange: () => schedulePreview() });
        await refreshPreview();
        const fp = data.files?.fplan;
        showToast(`Файл сил ${fp?.name || file.name}: ${fp?.linkedCount || 0} зв'язків`);
      } catch (err) {
        showToast(`Помилка .fplan: ${err.message}`, 5000);
      }
    },
    onFplanClear: async () => {
      try {
        const data = await apiJson('/api/fplan', { method: 'DELETE' });
        applySessionMeta(data, { resetSelections: false, onFilterChange: () => schedulePreview() });
        await refreshPreview();
        showToast('Файл сил .fplan прибрано');
      } catch (err) {
        showToast(`Помилка: ${err.message}`, 5000);
      }
    },
    onInstantFrameRefresh: () => state.timeline && replay.renderAt(state.replayTime, { updateTable: true }),
    onClockSelect: (clk) => {
      liveCtrl?.notifyManualScrub();
      replay.stop();
      state.activeClock = clk;
      replay.seek(clk);
    },
  });
  bindObjectsTableControls({
    onQuickFilterChange: () => state.timeline && replay.renderAt(state.replayTime, { updateTable: true }),
    onExcludeChange: () => schedulePreview(),
  });
  bindMappingsControls({
    onSearchOrFilter: renderMappings,
    onMappingsImported: () => refreshPreview(),
  });
  bindSidcPickerControls({ onSaved: () => refreshPreview() });
  bindUploadModal({
    onUploaded: async (newMeta, reset) => {
      replay.stop();
      applySessionMeta(newMeta, { resetSelections: reset, onFilterChange: () => schedulePreview() });
      await refreshPreview({ fitMap: reset });
    },
  });

  await initOverlaysPanel({ mapInstance });

  liveCtrl = await initLivePanel({
    onLiveUpdate: async (payload, { autoFollow }) => {
      const hadData = Boolean(state.meta?.loaded);
      const prevSpot = state.meta?.files?.datspot?.name || null;
      const nextSpot = payload.meta?.files?.datspot?.name || null;
      const isNewScenario = !hadData || Boolean(prevSpot && nextSpot && prevSpot !== nextSpot);
      const prevMaxClock = state.timeline?.maxClock ?? null;
      const wasAtEdge = isNewScenario || prevMaxClock === null || state.replayTime >= prevMaxClock - 0.02;

      applySessionMeta(payload.meta, { resetSelections: isNewScenario, onFilterChange: () => schedulePreview() });
      await refreshPreview({ fitMap: isNewScenario });

      if (!state.isPlaying && autoFollow && wasAtEdge && payload.meta?.availableClocks?.length) {
        const latestClk = payload.meta.availableClocks[payload.meta.availableClocks.length - 1].clock;
        replay.seek(latestClk);
      }
    },
    onJumpLatest: () => {
      const clocks = state.meta?.availableClocks || [];
      if (clocks.length) {
        replay.seek(clocks[clocks.length - 1].clock);
      }
    },
  });

  clientsCtrl = initClientsController({
    getViewSnapshot: ({ includeCamera } = {}) => {
      const fowRadio = document.querySelector('input[name="fowMode"]:checked');
      return {
        selectedSides: [...state.selectedSides],
        selectedForces: [...state.selectedForces],
        selectedPlatClasses: [...state.selectedPlatClasses],
        aggEchelonMode: state.aggEchelonMode,
        aggAllowedEchelons: [...state.aggAllowedEchelons],
        aggOnlyMode: state.aggOnlyMode,
        fowMode: fowRadio ? fowRadio.value : 'ground_truth',
        friendlyObserverSides: [...state.friendlyObserverSides],
        includeAggregated: Boolean($('chkIncludeAggregated')?.checked),
        synthesizeDisaggregated830: $('chkSynthAgg830') ? $('chkSynthAgg830').checked : true,
        hideMounted: Boolean($('chkHideMounted')?.checked),
        includeDismounts: Boolean($('chkIncludeDismounts')?.checked),
        includeDestroyed: Boolean($('chkIncludeDestroyed')?.checked),
        onlyMoving: Boolean($('chkOnlyMoving')?.checked),
        stripIdSuffix: Boolean($('chkStripIdSuffix')?.checked),
        lastSpottedCoords: Boolean($('chkLastSpottedCoords')?.checked),
        replayTime: state.replayTime,
        replaySpeed: state.replaySpeed,
        isPlaying: state.isPlaying,
        mapToggles: {
          labels: Boolean($('chkMapLabels')?.checked),
          arrows: Boolean($('chkMapArrows')?.checked),
          tiles: Boolean($('chkMapTiles')?.checked),
          trails: Boolean($('chkMapTrails')?.checked),
          combatFx: Boolean($('chkMapCombatFx')?.checked),
          barriers: Boolean($('chkMapBarriers')?.checked),
          overlays: Boolean($('chkMapOverlays')?.checked),
        },
        camera:
          includeCamera && mapInstance
            ? { centerX: mapInstance.centerX, centerY: mapInstance.centerY, zoom: mapInstance.zoom }
            : null,
      };
    },
    applyViewSnapshot: async (snap) => {
      if (!snap || typeof snap !== 'object') return;
      if (Array.isArray(snap.selectedSides)) state.selectedSides = new Set(snap.selectedSides.map(Number));
      if (Array.isArray(snap.selectedForces)) state.selectedForces = new Set(snap.selectedForces);
      if (Array.isArray(snap.selectedPlatClasses)) state.selectedPlatClasses = new Set(snap.selectedPlatClasses.map(Number));
      if (typeof snap.aggEchelonMode === 'string') {
        state.aggEchelonMode = snap.aggEchelonMode;
        if ($('selAggEchelonMode')) $('selAggEchelonMode').value = snap.aggEchelonMode;
      }
      if (Array.isArray(snap.aggAllowedEchelons)) state.aggAllowedEchelons = new Set(snap.aggAllowedEchelons);
      if (typeof snap.aggOnlyMode === 'boolean') {
        state.aggOnlyMode = snap.aggOnlyMode;
        if ($('btnAggOnlyMode')) $('btnAggOnlyMode').classList.toggle('primary', snap.aggOnlyMode);
      }
      if (Array.isArray(snap.friendlyObserverSides)) {
        state.friendlyObserverSides = new Set(snap.friendlyObserverSides.map(Number));
      }

      if (typeof snap.fowMode === 'string') {
        const radio = document.querySelector(`input[name="fowMode"][value="${CSS.escape(snap.fowMode)}"]`);
        if (radio) radio.checked = true;
        if ($('fowOptionsWrap')) $('fowOptionsWrap').style.display = snap.fowMode === 'ground_truth' ? 'none' : '';
      }

      const checkboxBindings = [
        ['includeAggregated', 'chkIncludeAggregated'],
        ['synthesizeDisaggregated830', 'chkSynthAgg830'],
        ['hideMounted', 'chkHideMounted'],
        ['includeDismounts', 'chkIncludeDismounts'],
        ['includeDestroyed', 'chkIncludeDestroyed'],
        ['onlyMoving', 'chkOnlyMoving'],
        ['stripIdSuffix', 'chkStripIdSuffix'],
        ['lastSpottedCoords', 'chkLastSpottedCoords'],
      ];
      for (const [key, domId] of checkboxBindings) {
        if (typeof snap[key] === 'boolean' && $(domId)) {
          $(domId).checked = snap[key];
        }
      }
      if ($('aggEchelonPanel') && typeof snap.includeAggregated === 'boolean') {
        $('aggEchelonPanel').style.display = snap.includeAggregated ? '' : 'none';
      }

      if (snap.mapToggles && typeof snap.mapToggles === 'object') {
        const mapToggleBindings = [
          ['labels', 'chkMapLabels', 'showLabels'],
          ['arrows', 'chkMapArrows', 'showArrows'],
          ['tiles', 'chkMapTiles', 'showTiles'],
          ['trails', 'chkMapTrails', 'showTrails'],
          ['combatFx', 'chkMapCombatFx', 'showCombatFx'],
          ['barriers', 'chkMapBarriers', 'showBarriers'],
          ['overlays', 'chkMapOverlays', 'showOverlays'],
        ];
        for (const [key, domId, prop] of mapToggleBindings) {
          if (typeof snap.mapToggles[key] === 'boolean') {
            if ($(domId)) $(domId).checked = snap.mapToggles[key];
            if (mapInstance) mapInstance[prop] = snap.mapToggles[key];
          }
        }
      }

      if (state.meta) {
        applySessionMeta(state.meta, { resetSelections: false, onFilterChange: () => schedulePreview() });
        await refreshPreview({ fitMap: false });
      }

      if (Number.isFinite(Number(snap.replaySpeed))) {
        state.replaySpeed = Number(snap.replaySpeed);
        if ($('selReplaySpeed')) $('selReplaySpeed').value = String(snap.replaySpeed);
      }
      if (Number.isFinite(snap.replayTime)) {
        replay.seek(snap.replayTime);
      }
      if (typeof snap.isPlaying === 'boolean') {
        if (snap.isPlaying && !state.isPlaying) replay.start();
        else if (!snap.isPlaying && state.isPlaying) replay.stop();
      }
      if (snap.camera && mapInstance) {
        if (Number.isFinite(snap.camera.centerX)) mapInstance.centerX = snap.camera.centerX;
        if (Number.isFinite(snap.camera.centerY)) mapInstance.centerY = snap.camera.centerY;
        if (Number.isFinite(snap.camera.zoom)) mapInstance.zoom = snap.camera.zoom;
        mapInstance.render();
      }
      clientsCtrl?.reportState({
        scenario: state.meta?.files?.datspot?.name || '',
        clock: state.replayTime,
        isPlaying: state.isPlaying,
      });
    },
    onPlaybackCommand: (cmd) => {
      if (!cmd || typeof cmd !== 'object') return;
      if (Number.isFinite(Number(cmd?.speed))) {
        state.replaySpeed = Number(cmd.speed);
        if ($('selReplaySpeed')) $('selReplaySpeed').value = String(cmd.speed);
      }
      if (cmd.action === 'play') {
        if (Number.isFinite(cmd.time)) replay.seek(cmd.time);
        if (!state.isPlaying) replay.start();
      } else if (cmd.action === 'pause') {
        if (state.isPlaying) replay.stop();
        if (Number.isFinite(cmd.time)) replay.seek(cmd.time);
      } else if (cmd.action === 'seek' && Number.isFinite(cmd.time)) {
        replay.seek(cmd.time);
      } else if (cmd.action === 'speed') {
        // replaySpeed already applied above
      }
      clientsCtrl?.reportState({
        scenario: state.meta?.files?.datspot?.name || '',
        clock: state.replayTime,
        isPlaying: state.isPlaying,
      });
    },
    onCameraCommand: (cam) => {
      if (cam && mapInstance) {
        if (Number.isFinite(cam.centerX)) mapInstance.centerX = cam.centerX;
        if (Number.isFinite(cam.centerY)) mapInstance.centerY = cam.centerY;
        if (Number.isFinite(cam.zoom)) mapInstance.zoom = cam.zoom;
        mapInstance.render();
      }
    },
  });

  applySessionMeta(meta, { resetSelections: true, onFilterChange: () => schedulePreview() });
  if (meta.loaded) await refreshPreview({ fitMap: true });
}

init().catch((err) => {
  console.error(err);
  showToast(`Помилка ініціалізації: ${err.message}`, 6000);
});
