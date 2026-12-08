/**
 * Collapsible Battle Log drawer synced to the active replay playhead.
 */

import { $, escapeHtml } from '../utils/dom.js';
import { icon, refreshIcons } from '../utils/icons.js';
import { state } from '../state.js';
import { formatSimClock } from './replayEngine.js';

function getFilteredBattleEvents() {
  const all = state.timeline?.combatEvents || [];
  if (state.battleLogFilter === 'kill') return all.filter((e) => e.kind === 'kill');
  if (state.battleLogFilter === 'mine') return all.filter((e) => e.mine || e.kind === 'breach');
  if (state.battleLogFilter === 'arty') return all.filter((e) => e.kind === 'arty_impact' || (e.indirect && !e.mine && e.kind !== 'arty_fire'));
  if (state.battleLogFilter === 'key') return all.filter((e) => e.kind !== 'fire' && e.kind !== 'arty_fire');
  return all;
}

export function renderBattleLogList({ onJumpToEvent } = {}) {
  const listEl = $('battleLogList');
  const keyCount = (state.timeline?.combatEvents || []).filter((e) => e.kind !== 'fire' && e.kind !== 'arty_fire').length;
  $('battleLogCount').textContent = keyCount;

  const events = getFilteredBattleEvents();
  if (!events.length) {
    listEl.innerHTML = '<div class="muted" style="text-align:center;padding:24px;">Немає бойових подій за вибраним фільтром.</div>';
    return;
  }

  const limit = 300;
  const slice = events.length > limit ? events.slice(-limit) : events;
  listEl.innerHTML =
    slice
      .map((ev) => {
        const fCol = ev.firerIdentity === '6' ? '#f87171' : '#60a5fa';
        const tCol = ev.targetIdentity === '6' ? '#f87171' : '#60a5fa';
        const badgeHtml =
          ev.kind === 'kill'
            ? `${icon('flame', 'ic-sm')} ${ev.mine ? 'МІНА' : ev.indirect ? 'АРТ. ЗНИЩ.' : 'ЗНИЩ.'}`
            : ev.kind === 'damage'
              ? `${icon('alert-triangle', 'ic-sm')} ${ev.mine ? 'МІНА ' : ''}${escapeHtml(ev.code)}`
              : ev.kind === 'breach'
                ? `${icon('shield-check', 'ic-sm')} ПРОХІД`
                : ev.kind === 'arty_impact'
                  ? `${icon('bomb', 'ic-sm')} ${ev.dud ? 'DUD' : 'АРТ.'}`
                  : ev.kind === 'arty_fire'
                    ? `${icon('send', 'ic-sm')} ЗАЛП`
                    : ev.kind === 'suppress'
                      ? `${icon(ev.mine ? 'flame' : 'zap', 'ic-sm')} ${ev.mine ? 'МІНА' : 'ПОДАВ.'}`
                      : ev.hit
                        ? `${icon('target', 'ic-sm')} ВЛУЧ.`
                        : `${icon('crosshair', 'ic-sm')} ВОГОНЬ`;
        const wpn = [ev.weapon, ev.munition].filter(Boolean).join(' / ');
        const extraSuffix = ev.affectedCount > 1 ? ` (+${ev.affectedCount - 1})` : '';
        const targetHtml = ev.targetName
          ? `<span class="muted"> → </span><span style="color:${tCol};font-weight:600;">${escapeHtml(ev.targetName)}${extraSuffix}</span>`
          : `<span class="muted"> → ${escapeHtml(ev.label || 'координати')}</span>`;
        return `
          <div class="bl-item kind-${ev.kind}${ev.mine ? ' mine-ev' : ''}" data-ev-id="${ev.id}" data-ev-t="${ev.t}">
            <div class="bl-row-top">
              <span class="bl-time">${formatSimClock(ev.t)}</span>
              <span class="bl-badge ${ev.mine && ev.kind === 'suppress' ? 'kill' : ev.kind}">${badgeHtml}</span>
            </div>
            <div>
              <span style="color:${fCol};font-weight:600;">${escapeHtml(ev.firerName)}</span>
              ${targetHtml}
            </div>
            ${ev.mine && ev.label ? `<div class="muted" style="font-size:10.5px;margin-top:2px;">${escapeHtml(ev.label)}</div>` : ''}
            ${wpn ? `<div class="muted mono" style="font-size:10.5px;margin-top:2px;">${escapeHtml(wpn)}</div>` : ''}
          </div>
        `;
      })
      .join('') +
    (events.length > limit
      ? `<div class="muted" style="text-align:center;padding:8px;font-size:11px;">Показано останні ${limit} з ${events.length} подій.</div>`
      : '');

  listEl.querySelectorAll('.bl-item').forEach((el) => {
    el.addEventListener('click', () => {
      const evId = Number(el.dataset.evId);
      const ev = state.timeline?.combatEvents?.find((x) => x.id === evId);
      if (ev) onJumpToEvent?.(ev);
    });
  });

  refreshIcons(listEl);
  updateBattleLogHighlight(state.replayTime);
}

export function updateBattleLogHighlight(t) {
  const listEl = $('battleLogList');
  if (!listEl || $('battleLogDrawer').classList.contains('collapsed')) return;

  let latestPastEl = null;
  for (const node of listEl.querySelectorAll('.bl-item')) {
    const et = Number(node.dataset.evT);
    const isFuture = et > t + 0.005;
    node.classList.toggle('future', isFuture);
    node.classList.remove('current');
    if (!isFuture) latestPastEl = node;
  }

  if (latestPastEl) {
    latestPastEl.classList.add('current');
    const id = latestPastEl.dataset.evId;
    if (state.isPlaying && id !== state.lastHighlightedLogId) {
      state.lastHighlightedLogId = id;
      latestPastEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }
}

export function bindBattleLogControls({ mapInstance, onJumpToEvent } = {}) {
  $('btnToggleBattleLog').addEventListener('click', () => {
    $('battleLogDrawer').classList.toggle('collapsed');
    mapInstance?.resize();
    updateBattleLogHighlight(state.replayTime);
  });

  $('btnCloseBattleLog').addEventListener('click', () => {
    $('battleLogDrawer').classList.add('collapsed');
    mapInstance?.resize();
  });

  document.querySelectorAll('[data-bl-filter]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('[data-bl-filter]').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      state.battleLogFilter = chip.dataset.blFilter;
      renderBattleLogList({ onJumpToEvent });
    });
  });
}
