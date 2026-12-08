/**
 * Live Mode UI Panel: manages SMB/local folder polling, SSE stream, and auto-follow.
 */

import { $, showToast } from '../utils/dom.js';
import { refreshIcons } from '../utils/icons.js';
import { apiJson } from '../api.js';

function formatTimeShort(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('uk-UA', { hour12: false });
  } catch {
    return '';
  }
}

export async function initLivePanel({ onLiveUpdate, onJumpLatest }) {
  const dirInput = $('liveWatchDirInput');
  const btnScan = $('btnLiveScan');
  const scenarioSelect = $('liveScenarioSelect');
  const pollSelect = $('livePollSelect');
  const btnToggle = $('btnLiveToggle');
  const btnPollNow = $('btnLivePollNow');
  const chkAutoFollow = $('chkLiveAutoFollow');
  const metaText = $('liveMetaText');
  const statusPill = $('liveStatusPill');
  const statusText = $('liveStatusText');

  if (!dirInput || !btnToggle) return null;

  let currentStatus = { active: false };
  let eventSource = null;

  function renderStatus(st) {
    currentStatus = st || { active: false };
    const active = Boolean(currentStatus.active);

    if (currentStatus.watchDir && document.activeElement !== dirInput) {
      dirInput.value = currentStatus.watchDir;
    }
    if (scenarioSelect && currentStatus.scenarioPrefix !== undefined) {
      const targetVal = currentStatus.scenarioPrefix === null ? '__auto__' : currentStatus.scenarioPrefix;
      if ([...scenarioSelect.options].some((o) => o.value === targetVal)) {
        scenarioSelect.value = targetVal;
      }
    }
    if (currentStatus.pollIntervalMs && pollSelect) {
      const val = String(currentStatus.pollIntervalMs);
      if ([...pollSelect.options].some((o) => o.value === val)) {
        pollSelect.value = val;
      }
    }

    if (active) {
      btnToggle.classList.remove('primary');
      btnToggle.classList.add('danger');
      btnToggle.innerHTML = '<i data-lucide="square" class="ic-sm"></i><span>Стоп Live</span>';
      statusPill.style.display = 'inline-flex';
      if (currentStatus.lastError) {
        statusPill.classList.add('error');
        statusText.textContent = 'LIVE (помилка)';
      } else {
        statusPill.classList.remove('error');
        statusText.textContent =
          currentStatus.latestClock !== null && currentStatus.latestClock !== undefined
            ? `LIVE · ${Number(currentStatus.latestClock).toFixed(1)} хв`
            : 'LIVE';
      }
    } else {
      btnToggle.classList.add('primary');
      btnToggle.classList.remove('danger');
      btnToggle.innerHTML = '<i data-lucide="play" class="ic-sm"></i><span>Старт Live</span>';
      statusPill.style.display = 'none';
    }

    if (currentStatus.lastError) {
      metaText.textContent = `Помилка: ${currentStatus.lastError}`;
    } else if (active) {
      const upd = currentStatus.lastUpdateAt ? `оновлено ${formatTimeShort(currentStatus.lastUpdateAt)}` : 'очікування змін';
      const clk =
        currentStatus.latestClock !== null && currentStatus.latestClock !== undefined
          ? `зріз ${Number(currentStatus.latestClock).toFixed(1)} хв`
          : 'без зрізів';
      const scn = currentStatus.activeScenario ? `${currentStatus.activeScenario} · ` : '';
      const evInfo = `подій ${currentStatus.combatEventCount ?? 0} · `;
      metaText.textContent = `Активний · ${scn}${clk} · ${evInfo}${upd}`;
    } else {
      metaText.textContent = 'Вимкнено';
    }

    refreshIcons();
  }

  function connectSse() {
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
    if (typeof EventSource === 'undefined') return;

    eventSource = new EventSource('/api/live/stream');
    eventSource.addEventListener('status', (ev) => {
      try {
        renderStatus(JSON.parse(ev.data));
      } catch {
        // ignore
      }
    });
    eventSource.addEventListener('update', async (ev) => {
      try {
        const payload = JSON.parse(ev.data);
        renderStatus(payload);
        if (onLiveUpdate && payload.meta) {
          await onLiveUpdate(payload, { autoFollow: Boolean(chkAutoFollow?.checked) });
        }
      } catch (err) {
        console.error('Live update handler error:', err);
      }
    });
  }

  async function scanScenarios(watchDir, { silent = false } = {}) {
    if (!scenarioSelect) return;
    const dir = String(watchDir || '').trim();
    if (!dir) {
      if (!silent) showToast('Вкажіть шлях до папки логів', 3500);
      return;
    }
    try {
      const prevVal = scenarioSelect.value;
      const res = await apiJson('/api/live/scenarios', {
        method: 'POST',
        body: JSON.stringify({ watchDir: dir }),
      });
      const list = Array.isArray(res.scenarios) ? res.scenarios : [];
      scenarioSelect.innerHTML = '';

      const autoOpt = document.createElement('option');
      autoOpt.value = '__auto__';
      autoOpt.textContent = 'Авто (найновіший)';
      scenarioSelect.appendChild(autoOpt);

      for (const s of list) {
        const opt = document.createElement('option');
        opt.value = s.prefix;
        opt.textContent = `${s.label} (${s.datspotCount} spot, ${s.dateventCount} ev)`;
        scenarioSelect.appendChild(opt);
      }

      const desired =
        currentStatus.scenarioPrefix !== undefined && currentStatus.scenarioPrefix !== null
          ? currentStatus.scenarioPrefix
          : prevVal;
      if ([...scenarioSelect.options].some((o) => o.value === desired)) {
        scenarioSelect.value = desired;
      }
      if (!silent) {
        showToast(list.length ? `Знайдено сценаріїв: ${list.length}` : 'Сценаріїв у папці не знайдено');
      }
    } catch (err) {
      if (!silent) showToast(`Пошук сценаріїв: ${err.message}`, 5000);
    }
  }

  function getSelectedScenarioPrefix() {
    if (!scenarioSelect || scenarioSelect.value === '__auto__') return null;
    return scenarioSelect.value;
  }

  btnScan?.addEventListener('click', () => scanScenarios(dirInput.value));
  dirInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      scanScenarios(dirInput.value);
    }
  });

  scenarioSelect?.addEventListener('change', async () => {
    if (!currentStatus.active) return;
    try {
      const st = await apiJson('/api/live/start', {
        method: 'POST',
        body: JSON.stringify({
          watchDir: dirInput.value.trim(),
          pollIntervalMs: Number(pollSelect.value) || 2000,
          scenarioPrefix: getSelectedScenarioPrefix(),
        }),
      });
      renderStatus(st);
      showToast(`Сценарій перемкнуто: ${st.activeScenario || 'Авто'}`);
    } catch (err) {
      showToast(`Live: ${err.message}`, 5000);
    }
  });

  btnToggle.addEventListener('click', async () => {
    try {
      if (currentStatus.active) {
        const st = await apiJson('/api/live/stop', { method: 'POST' });
        renderStatus(st);
        showToast('Live-режим зупинено');
      } else {
        const watchDir = dirInput.value.trim();
        const pollIntervalMs = Number(pollSelect.value) || 2000;
        if (scenarioSelect && scenarioSelect.options.length <= 1 && watchDir) {
          await scanScenarios(watchDir, { silent: true });
        }
        const st = await apiJson('/api/live/start', {
          method: 'POST',
          body: JSON.stringify({
            watchDir,
            pollIntervalMs,
            scenarioPrefix: getSelectedScenarioPrefix(),
          }),
        });
        renderStatus(st);
        showToast(`Live-режим запущено (${pollIntervalMs / 1000} с)`);
      }
    } catch (err) {
      showToast(`Live: ${err.message}`, 5000);
    }
  });

  btnPollNow?.addEventListener('click', async () => {
    try {
      if (!currentStatus.active && dirInput.value.trim()) {
        await apiJson('/api/live/start', {
          method: 'POST',
          body: JSON.stringify({
            watchDir: dirInput.value.trim(),
            pollIntervalMs: Number(pollSelect.value) || 2000,
            scenarioPrefix: getSelectedScenarioPrefix(),
          }),
        });
      }
      const res = await apiJson('/api/live/poll', { method: 'POST' });
      renderStatus(res.status);
      showToast(res.updated ? 'Виявлено нові дані JCATS' : 'Нових записів немає');
    } catch (err) {
      showToast(`Live: ${err.message}`, 5000);
    }
  });

  chkAutoFollow?.addEventListener('change', () => {
    if (chkAutoFollow.checked && currentStatus.active && onJumpLatest) {
      onJumpLatest();
    }
  });

  try {
    const initial = await apiJson('/api/live/status');
    renderStatus(initial);
    if (initial.watchDir) {
      await scanScenarios(initial.watchDir, { silent: true });
      renderStatus(initial);
    }
  } catch {
    // ignore
  }
  connectSse();

  return {
    isActive() {
      return Boolean(currentStatus.active);
    },
    notifyManualScrub() {
      if (currentStatus.active && chkAutoFollow?.checked) {
        chkAutoFollow.checked = false;
      }
    },
    close() {
      eventSource?.close();
    },
  };
}
