/**
 * Left control sidebar: loaded files metadata, clock selector, Fog-of-War observers,
 * platform class filters, sides/forces tree with affiliation overrides, and UUID4 layer profiles.
 */

import { $, escapeHtml, formatBytes, showToast } from '../utils/dom.js';
import { icon, refreshIcons } from '../utils/icons.js';
import { IDENTITY_OPTIONS } from '../utils/symbols.js';
import { state } from '../state.js';
import { apiJson } from '../api.js';

export function renderProfiles(meta) {
  const sel = $('profileSelect');
  sel.innerHTML = (meta.profiles || ['default'])
    .map(
      (p) =>
        `<option value="${escapeHtml(p)}" ${p === meta.activeProfile ? 'selected' : ''}>${escapeHtml(p)} (${meta.profileStats?.[p] || 0} UUID)</option>`
    )
    .join('');
  $('profilePill').textContent = `Шар: ${meta.activeProfile}`;
  $('profileHint').textContent =
    `Зареєстровано UUID4 у профілі «${meta.activeProfile}»: ${meta.profileStats?.[meta.activeProfile] || 0}. Кожен окремий шар Delta має мати свій профіль!`;
}

function renderObserverSides(meta, onChange) {
  const box = $('observerSidesBox');
  const sides = Object.values(meta.sidesSummary || {});
  box.innerHTML = sides
    .map(
      (s) => `
      <label class="check-row">
        <input type="checkbox" class="obs-side-chk" value="${s.sideId}" ${state.friendlyObserverSides.has(s.sideId) ? 'checked' : ''} />
        <span>Side ${s.sideId}: ${escapeHtml(s.sideName)}</span>
      </label>
    `
    )
    .join('');

  box.querySelectorAll('.obs-side-chk').forEach((chk) => {
    chk.addEventListener('change', () => {
      const id = Number(chk.value);
      if (chk.checked) state.friendlyObserverSides.add(id);
      else state.friendlyObserverSides.delete(id);
      onChange?.();
    });
  });
}

const AGG_TIERS = [
  { tier: '16', label: 'Бат+' },
  { tier: '15', label: 'Рота' },
  { tier: '14', label: 'Взвод' },
  { tier: '12', label: 'Відд' },
  { tier: '00', label: 'Інші' },
];

function tiersForDepthMode(mode) {
  if (mode === '16') return ['16'];
  if (mode === '15') return ['16', '15'];
  if (mode === '14') return ['16', '15', '14'];
  if (mode === '12') return ['16', '15', '14', '12'];
  return ['16', '15', '14', '12', '00'];
}

function renderAggEchelonChips(meta, onChange) {
  const panel = $('aggEchelonPanel');
  const box = $('aggEchelonChips');
  if (!panel || !box) return;
  panel.style.display = $('chkIncludeAggregated')?.checked ? '' : 'none';

  const counts = meta?.aggEchelonCounts || {};
  box.innerHTML = AGG_TIERS.map(
    ({ tier, label }) => `
      <button type="button" class="agg-chip ${state.aggAllowedEchelons.has(tier) ? 'active' : ''}" data-tier="${tier}">
        <span>${label}</span>
        <span class="cnt">${counts[tier] || 0}</span>
      </button>
    `
  ).join('');

  box.querySelectorAll('.agg-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.tier;
      if (state.aggAllowedEchelons.has(t)) {
        if (state.aggAllowedEchelons.size > 1) state.aggAllowedEchelons.delete(t);
      } else {
        state.aggAllowedEchelons.add(t);
      }
      state.aggEchelonMode = 'custom';
      if ($('selAggEchelonMode')) $('selAggEchelonMode').value = 'custom';
      renderAggEchelonChips(state.meta, onChange);
      onChange?.();
    });
  });
}

function renderPlatClassFilters(meta, onChange) {
  const wrap = $('platClassFilters');
  const entries = Object.entries(meta.platCounts || {}).sort((a, b) => Number(a[0]) - Number(b[0]));
  if (!entries.length) {
    wrap.innerHTML = '<span class="muted">—</span>';
    return;
  }

  wrap.innerHTML = entries
    .map(([cls, cnt]) => {
      const n = Number(cls);
      const lbl = meta.platClassLabels?.[n] || `Клас ${n}`;
      return `
        <label class="check-row">
          <input type="checkbox" class="plat-chk" value="${n}" ${state.selectedPlatClasses.has(n) ? 'checked' : ''} />
          <span><b>${n}</b> ${escapeHtml(lbl)}</span>
          <span class="cnt">${cnt}</span>
        </label>
      `;
    })
    .join('');

  wrap.querySelectorAll('.plat-chk').forEach((chk) => {
    chk.addEventListener('change', () => {
      const v = Number(chk.value);
      if (chk.checked) state.selectedPlatClasses.add(v);
      else state.selectedPlatClasses.delete(v);
      if (v === 830) {
        $('chkIncludeAggregated').checked = chk.checked;
        if ($('aggEchelonPanel')) $('aggEchelonPanel').style.display = chk.checked ? '' : 'none';
      }
      if (v === 400) $('chkIncludeDismounts').checked = chk.checked;
      onChange?.();
    });
  });
}

function renderSidesForcesTree(meta, onChange) {
  const wrap = $('sidesForcesTree');
  const sides = Object.values(meta.sidesSummary || {});
  if (!sides.length) {
    wrap.innerHTML = 'Немає даних';
    return;
  }

  wrap.innerHTML = sides
    .map((s) => {
      const sideOverride = state.identityOverrides[`side:${s.sideId}`] || s.defaultIdentity;
      const sideOpts = IDENTITY_OPTIONS.map(
        (o) => `<option value="${o.value}" ${o.value === sideOverride ? 'selected' : ''}>${o.label}</option>`
      ).join('');

      const forcesHtml = Object.values(s.forces)
        .sort((a, b) => a.forceId - b.forceId)
        .map((f) => {
          const fOverride = state.identityOverrides[`force:${s.sideId}:${f.forceId}`] || f.defaultIdentity;
          const fOpts = IDENTITY_OPTIONS.map(
            (o) => `<option value="${o.value}" ${o.value === fOverride ? 'selected' : ''}>${o.value}</option>`
          ).join('');
          return `
            <div class="force-row">
              <input type="checkbox" class="force-chk" data-side="${s.sideId}" value="${f.key}" ${state.selectedForces.has(f.key) ? 'checked' : ''} />
              <span title="${escapeHtml(f.forceName)}">${escapeHtml(f.forceName)} <span class="muted">(${f.count})</span></span>
              <select class="force-id-sel" data-key="force:${s.sideId}:${f.forceId}" title="Приналежність SIDC для цієї сили">${fOpts}</select>
            </div>
          `;
        })
        .join('');

      return `
        <div class="side-group">
          <div class="side-header">
            <input type="checkbox" class="side-chk" value="${s.sideId}" ${state.selectedSides.has(s.sideId) ? 'checked' : ''} />
            <span>${escapeHtml(s.sideName)} <span class="muted">(${s.count})</span></span>
            <select class="side-id-sel" data-key="side:${s.sideId}" title="Приналежність SIDC для сторони">${sideOpts}</select>
          </div>
          <div class="force-list">${forcesHtml}</div>
        </div>
      `;
    })
    .join('');

  wrap.querySelectorAll('.side-chk').forEach((chk) => {
    chk.addEventListener('change', () => {
      const sid = Number(chk.value);
      if (chk.checked) state.selectedSides.add(sid);
      else state.selectedSides.delete(sid);
      wrap.querySelectorAll(`.force-chk[data-side="${sid}"]`).forEach((fchk) => {
        fchk.checked = chk.checked;
        if (chk.checked) state.selectedForces.add(fchk.value);
        else state.selectedForces.delete(fchk.value);
      });
      onChange?.();
    });
  });

  wrap.querySelectorAll('.force-chk').forEach((chk) => {
    chk.addEventListener('change', () => {
      if (chk.checked) state.selectedForces.add(chk.value);
      else state.selectedForces.delete(chk.value);
      onChange?.();
    });
  });

  wrap.querySelectorAll('.side-id-sel, .force-id-sel').forEach((sel) => {
    sel.addEventListener('change', () => {
      state.identityOverrides[sel.dataset.key] = sel.value;
      onChange?.();
    });
  });
}

export function applySessionMeta(meta, { resetSelections = false, onFilterChange } = {}) {
  state.meta = meta;
  const loaded = meta.loaded;

  $('btnExportGeoJson').disabled = !loaded;
  $('btnExportNvg').disabled = !loaded;
  $('btnQuickLoad').style.display = meta.hasDefaultLogsDir ? '' : 'none';

  const fileEntries = [];
  if (meta.files.datspot) {
    fileEntries.push(`<div class="file-status-row">${icon('check-circle-2', 'ic-sm')}<span><b>${escapeHtml(meta.files.datspot.name)}</b> <span class="muted">(${formatBytes(meta.files.datspot.byteSize)})</span></span></div>`);
  }
  if (meta.files.datorg) {
    fileEntries.push(`<div class="file-status-row">${icon('check-circle-2', 'ic-sm')}<span><b>${escapeHtml(meta.files.datorg.name)}</b> <span class="muted">(${formatBytes(meta.files.datorg.byteSize)})</span></span></div>`);
  }
  if (meta.files.datevent) {
    fileEntries.push(`<div class="file-status-row">${icon('check-circle-2', 'ic-sm')}<span><b>${escapeHtml(meta.files.datevent.name)}</b> <span class="muted">(${formatBytes(meta.files.datevent.byteSize)})</span></span></div>`);
  }
  $('fileCountBadge').textContent = `${fileEntries.length} файл(ів)`;
  $('loadedFilesList').innerHTML = fileEntries.length
    ? fileEntries.join('')
    : 'Скопіюйте логи в папку <b>import/</b> та натисніть «З директорії», або оберіть файли вручну.';
  refreshIcons($('loadedFilesList'));

  $('clockPill').textContent = loaded ? `Зріз: T+${meta.activeClock} хв` : 'Немає даних';
  $('clockPill').className = loaded ? 'pill ok' : 'pill';

  if (meta.coordTransform) {
    $('precisionPill').style.display = '';
    $('precisionPill').textContent = `Коорд.: ${meta.coordTransform.mode} (RMS ${meta.coordTransform.latRmsSec}")`;
    $('precisionPill').className = 'pill info';
  } else {
    $('precisionPill').style.display = 'none';
  }

  if (meta.eventStats) {
    $('eventPill').style.display = '';
    $('eventPill').textContent = `Події: ${meta.eventStats.aqCount} AQ / ${meta.eventStats.damagedTargets} ED`;
    $('eventPill').className = 'pill ok';
  } else {
    $('eventPill').style.display = 'none';
  }

  const clocks = meta.availableClocks || [];
  if (clocks.length > 1) {
    $('clockSelectWrap').style.display = '';
    $('clockSelect').innerHTML = clocks
      .map((c) => `<option value="${c.clock}" ${c.clock === meta.activeClock ? 'selected' : ''}>T+${c.clock} хв (${c.count} записів)</option>`)
      .join('');
    state.activeClock = meta.activeClock;
  } else {
    $('clockSelectWrap').style.display = 'none';
    state.activeClock = meta.activeClock;
  }

  $('timelineBar').classList.toggle('visible', loaded);
  if ($('selExerciseType')) $('selExerciseType').value = meta.config?.exerciseType || 'auto';
  if ($('fplanStatusText')) {
    const fp = meta.files?.fplan;
    if (fp) {
      $('fplanStatusText').textContent = `${fp.name} (${fp.linkedCount} зв'язків / ${fp.unitCount} підрозд.)`;
      if ($('btnClearFplan')) $('btnClearFplan').style.display = '';
    } else {
      $('fplanStatusText').textContent = 'Не завантажено (евристика)';
      if ($('btnClearFplan')) $('btnClearFplan').style.display = 'none';
    }
  }
  const canReplay = clocks.length > 1;
  ['btnTlStart', 'btnTlPrev', 'btnTlPlay', 'btnTlNext', 'btnTlEnd', 'selReplaySpeed', 'btnTlLoop'].forEach((id) => {
    $(id).disabled = !canReplay;
  });

  renderProfiles(meta);

  if (loaded && resetSelections) {
    state.selectedSides = new Set(Object.keys(meta.sidesSummary).map(Number));
    state.selectedForces = new Set();
    for (const s of Object.values(meta.sidesSummary)) {
      for (const fk of Object.keys(s.forces)) state.selectedForces.add(fk);
    }
    state.selectedPlatClasses = new Set(Object.keys(meta.platCounts).map(Number));
    if (!$('chkIncludeAggregated').checked) state.selectedPlatClasses.delete(830);
    if (!$('chkIncludeDismounts').checked) state.selectedPlatClasses.delete(400);
    state.excludedUnitIds.clear();
    state.excludedMappingKeys.clear();
    state.aggOnlyMode = false;
    state.prevNonAggPlatClasses = null;
    if ($('btnAggOnlyMode')) $('btnAggOnlyMode').classList.remove('primary');

    const obs = new Set();
    for (const s of Object.values(meta.sidesSummary)) {
      const hasBlueForce = Object.values(s.forces).some((f) => f.defaultIdentity === '3');
      if (s.defaultIdentity === '3' || hasBlueForce) obs.add(s.sideId);
    }
    if (obs.size > 0) state.friendlyObserverSides = obs;

    state.replayTime = clocks.length > 1 ? clocks[0].clock : (meta.activeClock ?? 0);
  }

  renderPlatClassFilters(meta, onFilterChange);
  renderAggEchelonChips(meta, onFilterChange);
  renderSidesForcesTree(meta, onFilterChange);
  renderObserverSides(meta, onFilterChange);
}

export function bindSidebarControls({ onFilterChange, onInstantFrameRefresh, onClockSelect, onExerciseTypeChange, onFplanUpload, onFplanClear }) {
  $('clockSelect').addEventListener('change', () => onClockSelect?.(Number($('clockSelect').value)));
  $('selExerciseType')?.addEventListener('change', () => onExerciseTypeChange?.($('selExerciseType').value));
  $('btnLoadFplan')?.addEventListener('click', () => $('fplanFileInput')?.click());
  $('fplanFileInput')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) onFplanUpload?.(file);
    e.target.value = '';
  });
  $('btnClearFplan')?.addEventListener('click', () => onFplanClear?.());

  document.querySelectorAll('input[name="fowMode"]').forEach((r) => {
    r.addEventListener('change', () => {
      $('fowOptionsWrap').style.display = r.value === 'ground_truth' ? 'none' : '';
      onInstantFrameRefresh?.();
      onFilterChange?.();
    });
  });

  ['chkLastSpottedCoords', 'chkIncludeDestroyed', 'chkOnlyMoving', 'simStartInput'].forEach((id) => {
    $(id).addEventListener('change', () => onInstantFrameRefresh?.());
  });

  [
    'chkHideMounted',
    'chkIncludeAggregated',
    'chkIncludeDismounts',
    'chkSynthAgg830',
    'chkStripIdSuffix',
    'selSidcContext',
    'selRelFriend',
    'selRelHostile',
  ].forEach((id) => {
    $(id)?.addEventListener('change', () => {
      if (id === 'chkIncludeAggregated') {
        const checked = $(id).checked;
        const chk830 = document.querySelector('.plat-chk[value="830"]');
        if (checked) state.selectedPlatClasses.add(830);
        else state.selectedPlatClasses.delete(830);
        if (chk830) chk830.checked = checked;
        if ($('aggEchelonPanel')) $('aggEchelonPanel').style.display = checked ? '' : 'none';
      }
      if (id === 'chkIncludeDismounts') {
        const chk400 = document.querySelector('.plat-chk[value="400"]');
        if (chk400) {
          chk400.checked = $(id).checked;
          if ($(id).checked) state.selectedPlatClasses.add(400);
          else state.selectedPlatClasses.delete(400);
        }
      }
      onFilterChange?.();
    });
  });

  $('selAggEchelonMode')?.addEventListener('change', () => {
    const mode = $('selAggEchelonMode').value;
    state.aggEchelonMode = mode;
    if (mode !== 'custom') {
      state.aggAllowedEchelons = new Set(tiersForDepthMode(mode));
    }
    renderAggEchelonChips(state.meta, onFilterChange);
    onFilterChange?.();
  });

  $('btnAggOnlyMode')?.addEventListener('click', () => {
    const btn = $('btnAggOnlyMode');
    if (!state.aggOnlyMode) {
      state.prevNonAggPlatClasses = new Set(state.selectedPlatClasses);
      state.selectedPlatClasses = new Set([830]);
      $('chkIncludeAggregated').checked = true;
      $('chkIncludeDismounts').checked = false;
      state.aggOnlyMode = true;
      btn.classList.add('primary');
    } else {
      state.selectedPlatClasses = state.prevNonAggPlatClasses
        ? new Set(state.prevNonAggPlatClasses)
        : new Set(Object.keys(state.meta?.platCounts || {}).map(Number));
      $('chkIncludeDismounts').checked = state.selectedPlatClasses.has(400);
      state.aggOnlyMode = false;
      btn.classList.remove('primary');
    }
    renderPlatClassFilters(state.meta, onFilterChange);
    renderAggEchelonChips(state.meta, onFilterChange);
    onFilterChange?.();
  });

  $('profileSelect').addEventListener('change', async () => {
    const res = await apiJson('/api/profiles', {
      method: 'POST',
      body: JSON.stringify({ name: $('profileSelect').value }),
    });
    renderProfiles({ ...state.meta, ...res });
  });

  $('btnNewProfile').addEventListener('click', async () => {
    const name = prompt('Введіть назву нового профілю шару Delta (напр. training_blue або exercise_2):');
    if (!name || !name.trim()) return;
    const res = await apiJson('/api/profiles', {
      method: 'POST',
      body: JSON.stringify({ name: name.trim() }),
    });
    renderProfiles({ ...state.meta, ...res });
    showToast(`Створено профіль шару «${res.activeProfile}»`);
  });

  $('btnResetUuids').addEventListener('click', async () => {
    const prof = $('profileSelect').value;
    if (!confirm(`Скинути всі збережені UUID4 для профілю «${prof}»? Наступний імпорт створить нові об'єкти в Delta.`)) return;
    const res = await apiJson('/api/profiles/reset', {
      method: 'POST',
      body: JSON.stringify({ name: prof }),
    });
    renderProfiles({ ...state.meta, profileStats: res.profileStats, activeProfile: prof });
    showToast(`UUID4 для профілю «${prof}» скинуто`);
  });
}
