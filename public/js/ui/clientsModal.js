/**
 * Remote Session / Screen Control Modal & SSE Controller.
 * Connects browser clients to /api/clients/stream, reports local state,
 * and allows an operator to push view snapshots or playback commands.
 */

import { $, escapeHtml, showToast } from '../utils/dom.js';
import { icon, refreshIcons } from '../utils/icons.js';
import { apiJson } from '../api.js';

const STORAGE_CLIENT_ID = 'jcats_client_id';
const STORAGE_SCREEN_NAME = 'jcats_screen_name';
const STORAGE_ADMIN_PIN = 'jcats_admin_pin';

function getOrCreateClientId() {
  let id = sessionStorage.getItem(STORAGE_CLIENT_ID);
  if (!id) {
    id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `cli_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    sessionStorage.setItem(STORAGE_CLIENT_ID, id);
  }
  return id;
}

export function initClientsController({ getViewSnapshot, applyViewSnapshot, onPlaybackCommand, onCameraCommand } = {}) {
  const clientId = getOrCreateClientId();
  let screenName = localStorage.getItem(STORAGE_SCREEN_NAME) || 'Екран';
  let lastSummary = {};
  let es = null;
  let presenterMode = false;
  let applyingRemote = false;
  let viewTimer = null;
  let camTimer = null;
  let pbTimer = null;

  const btnOpen = $('btnOpenClients');
  const modal = $('clientsModal');
  const countBadge = $('clientsCountBadge');
  const nameInput = $('myScreenNameInput');
  const btnSaveName = $('btnSaveScreenName');
  const chkFollowLeader = $('chkFollowLeader');
  const chkPresenter = $('chkPresenterMode');
  const adminPinWrap = $('adminPinWrap');
  const adminPinInput = $('adminPinInput');
  const chkSyncCamera = $('chkSyncCamera');
  const btnPushAll = $('btnPushViewAll');
  const btnPushFollowers = $('btnPushViewFollowers');
  const clientsList = $('clientsList');

  if (nameInput) nameInput.value = screenName;
  if (adminPinInput) adminPinInput.value = sessionStorage.getItem(STORAGE_ADMIN_PIN) || '';

  async function reportState(summary) {
    if (summary && typeof summary === 'object' && !Array.isArray(summary)) {
      lastSummary = { ...lastSummary, ...summary };
    }
    try {
      await apiJson('/api/clients/state', {
        method: 'POST',
        body: JSON.stringify({
          id: clientId,
          name: screenName,
          followLeader: Boolean(chkFollowLeader?.checked),
          state: lastSummary,
        }),
      });
    } catch {
      // Ignore transient disconnect/network errors while reporting screen state
    }
  }

  async function sendCommand(targetId, command, payload) {
    const pin = adminPinInput ? adminPinInput.value : sessionStorage.getItem(STORAGE_ADMIN_PIN) || '';
    try {
      return await apiJson('/api/clients/command', {
        method: 'POST',
        body: JSON.stringify({
          targetId,
          command,
          payload,
          senderId: clientId,
          pin,
        }),
      });
    } catch (err) {
      showToast(`Помилка команди: ${err.message}`, 4500);
      return null;
    }
  }

  function renderClients(clients) {
    if (countBadge) countBadge.textContent = String(clients.length);
    if (!clientsList) return;

    if (!clients.length) {
      clientsList.innerHTML =
        '<div class="muted" style="font-size:12px;text-align:center;padding:12px;">Немає підключених екранів</div>';
      return;
    }

    clientsList.innerHTML = clients
      .map((c) => {
        const isSelf = c.id === clientId;
        const isPlaying = Boolean(c.state?.isPlaying);
        const clockText =
          c.state?.clock != null && Number.isFinite(Number(c.state.clock))
            ? `T+${Number(c.state.clock).toFixed(1)} хв`
            : '';
        const scenarioText = c.state?.scenario ? escapeHtml(c.state.scenario) : '';
        const metaParts = [c.ip ? escapeHtml(c.ip) : '', scenarioText, clockText].filter(Boolean);

        const selfBadge = isSelf
          ? '<span class="pill info" style="padding:1px 6px;font-size:10px;">(це ви)</span>'
          : '';
        const followBadge = c.followLeader
          ? '<span class="pill ok" style="padding:1px 6px;font-size:10px;">Слідкує</span>'
          : '';
        const playBadge = isPlaying
          ? `<span class="pill warn" style="padding:1px 6px;font-size:10px;">${icon('play', 'ic-sm')} Відтв.</span>`
          : '';

        const actionsHtml = isSelf
          ? ''
          : `
            <div class="ovl-actions" style="gap:4px;">
              <button class="sm client-push-view" data-client-id="${escapeHtml(c.id)}" title="Передати мій вигляд на цей екран">
                ${icon('send', 'ic-sm')}
                <span>Мій вигляд</span>
              </button>
              <button class="sm icon-btn client-playback" data-client-id="${escapeHtml(c.id)}" data-play-action="${isPlaying ? 'pause' : 'play'}" title="${isPlaying ? 'Пауза' : 'Відтворити'}">
                ${icon(isPlaying ? 'pause' : 'play', 'ic-sm')}
              </button>
            </div>
          `;

        return `
          <div class="ovl-card">
            <div class="ovl-top" style="margin-bottom:4px;">
              <span class="ovl-name" style="flex:1;">${escapeHtml(c.name || 'Екран')}</span>
              ${selfBadge}
              ${followBadge}
              ${playBadge}
            </div>
            <div class="ovl-controls" style="justify-content:space-between;">
              <span class="muted mono" style="font-size:10.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${metaParts.join(' · ') || '—'}</span>
              ${actionsHtml}
            </div>
          </div>
        `;
      })
      .join('');

    clientsList.querySelectorAll('.client-push-view').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const targetId = btn.dataset.clientId;
        const snap = getViewSnapshot?.({ includeCamera: Boolean(chkSyncCamera?.checked) });
        if (!snap) return;
        const res = await sendCommand(targetId, 'apply_view', snap);
        if (res) {
          const target = clients.find((x) => x.id === targetId);
          showToast(`Вигляд передано на «${target?.name || 'Екран'}»`);
        }
      });
    });

    clientsList.querySelectorAll('.client-playback').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const targetId = btn.dataset.clientId;
        const action = btn.dataset.playAction || 'play';
        const res = await sendCommand(targetId, 'playback', { action });
        if (res) {
          showToast(action === 'play' ? 'Команду відтворення надіслано' : 'Команду паузи надіслано');
        }
      });
    });

    refreshIcons(clientsList);
  }

  function connectSse() {
    if (typeof EventSource === 'undefined') return;
    if (es) {
      es.close();
      es = null;
    }

    const url = `/api/clients/stream?id=${encodeURIComponent(clientId)}&name=${encodeURIComponent(screenName)}`;
    es = new EventSource(url);

    es.addEventListener('open', () => {
      if (Object.keys(lastSummary).length > 0 || chkFollowLeader?.checked) {
        reportState(lastSummary);
      }
    });

    es.addEventListener('clients', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        const list = Array.isArray(data) ? data : data.clients || [];
        const pinRequired = Boolean(!Array.isArray(data) && data?.pinRequired);
        if (adminPinWrap) adminPinWrap.style.display = pinRequired ? '' : 'none';
        renderClients(list);
      } catch {
        // ignore malformed SSE frame
      }
    });

    es.addEventListener('command', async (ev) => {
      try {
        const data = JSON.parse(ev.data);
        const cmdName = data.command || data.type;
        const payload = data.payload;
        applyingRemote = true;
        try {
          if (cmdName === 'apply_view') {
            await applyViewSnapshot?.(payload);
            showToast('Вигляд синхронізовано оператором');
          } else if (cmdName === 'playback') {
            onPlaybackCommand?.(payload);
          } else if (cmdName === 'camera') {
            onCameraCommand?.(payload);
          }
        } finally {
          applyingRemote = false;
        }
      } catch (err) {
        console.error('Client command error:', err);
      }
    });
  }

  function saveScreenName() {
    const next = (nameInput?.value || '').trim() || 'Екран';
    screenName = next;
    if (nameInput) nameInput.value = next;
    localStorage.setItem(STORAGE_SCREEN_NAME, next);
    reportState(lastSummary);
    showToast(`Назву екрана збережено: ${next}`);
  }

  btnOpen?.addEventListener('click', () => {
    modal?.classList.add('open');
  });

  btnSaveName?.addEventListener('click', saveScreenName);
  nameInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveScreenName();
    }
  });

  chkFollowLeader?.addEventListener('change', () => {
    if (chkFollowLeader.checked && presenterMode) {
      if (chkPresenter) chkPresenter.checked = false;
      presenterMode = false;
      btnOpen?.classList.remove('primary');
    }
    reportState(lastSummary);
  });

  chkPresenter?.addEventListener('change', () => {
    if (chkPresenter.checked) {
      presenterMode = true;
      if (chkFollowLeader?.checked) {
        chkFollowLeader.checked = false;
        reportState(lastSummary);
      }
      btnOpen?.classList.add('primary');
      showToast('Режим ведучого увімкнено');
    } else {
      presenterMode = false;
      btnOpen?.classList.remove('primary');
      showToast('Режим ведучого вимкнено');
    }
  });

  adminPinInput?.addEventListener('input', () => {
    sessionStorage.setItem(STORAGE_ADMIN_PIN, adminPinInput.value);
  });

  btnPushAll?.addEventListener('click', async () => {
    const snap = getViewSnapshot?.({ includeCamera: Boolean(chkSyncCamera?.checked) });
    if (!snap) return;
    const res = await sendCommand('all', 'apply_view', snap);
    if (res) showToast(`Вигляд передано екранам (${res.delivered ?? 0})`);
  });

  btnPushFollowers?.addEventListener('click', async () => {
    const snap = getViewSnapshot?.({ includeCamera: Boolean(chkSyncCamera?.checked) });
    if (!snap) return;
    const res = await sendCommand('followers', 'apply_view', snap);
    if (res) showToast(`Вигляд передано підписникам (${res.delivered ?? 0})`);
  });

  connectSse();

  return {
    reportState,
    isPresenter: () => presenterMode,
    notifyViewChange() {
      if (!presenterMode || applyingRemote) return;
      clearTimeout(viewTimer);
      viewTimer = setTimeout(() => {
        if (!presenterMode || applyingRemote) return;
        const snap = getViewSnapshot?.({ includeCamera: Boolean(chkSyncCamera?.checked) });
        if (snap) sendCommand('followers', 'apply_view', snap);
      }, 200);
    },
    notifyCameraChange(camera) {
      if (!presenterMode || applyingRemote || !chkSyncCamera?.checked) return;
      clearTimeout(camTimer);
      camTimer = setTimeout(() => {
        if (!presenterMode || applyingRemote || !chkSyncCamera?.checked) return;
        sendCommand('followers', 'camera', camera);
      }, 250);
    },
    notifyPlaybackChange(pb) {
      if (!presenterMode || applyingRemote) return;
      clearTimeout(pbTimer);
      pbTimer = setTimeout(() => {
        if (!presenterMode || applyingRemote) return;
        sendCommand('followers', 'playback', pb);
      }, 100);
    },
    close() {
      clearTimeout(viewTimer);
      clearTimeout(camTimer);
      clearTimeout(pbTimer);
      if (es) {
        es.close();
        es = null;
      }
    },
  };
}
