/**
 * Objects tab table renderer, static KPI warnings metadata, and quick filters.
 */

import { $, escapeHtml } from '../utils/dom.js';
import { icon, refreshIcons } from '../utils/icons.js';
import { renderSymbolSvg } from '../utils/symbols.js';
import { state } from '../state.js';

export function renderStaticKpiMetadata() {
  const s = state.stats;
  if (!s) return;

  $('kpiUnmapped').textContent = s.unmappedKeys.length;
  $('kpiUnmappedCard').style.color = s.unmappedKeys.length > 0 ? '#fbbf24' : '';
  $('tabMappingsCount').textContent = state.uniqueTypes.length;

  const skippedParts = [];
  if (s.skippedMounted) skippedParts.push(`десант у машинах: ${s.skippedMounted}`);
  if (s.skippedAggregated) skippedParts.push(`агрегати 830: ${s.skippedAggregated}`);
  if (s.skippedNoCoords) skippedParts.push(`порожніх: ${s.skippedNoCoords}`);
  $('kpiSkippedSummary').textContent = skippedParts.length ? `Сховано: ${skippedParts.join(', ')}` : '';

  const banner = $('warningsBanner');
  if (s.warnings && s.warnings.length > 0) {
    banner.innerHTML = s.warnings.map((w) => `<div style="display:flex;align-items:center;gap:6px;">${icon('alert-triangle', 'ic-sm')}<span>${escapeHtml(w)}</span></div>`).join('');
    refreshIcons(banner);
    banner.classList.add('visible');
  } else {
    banner.classList.remove('visible');
  }

  const exclCnt = state.excludedUnitIds.size;
  $('btnClearManualExclusions').style.display = exclCnt > 0 ? '' : 'none';
  $('manualExclCount').textContent = exclCnt;
}

export function renderObjectsTable({ onExcludeChange, onEditSidc } = {}) {
  const tbody = $('objectsTableBody');
  const list = state.items || [];
  if (!list.length) {
    tbody.innerHTML =
      '<tr><td colspan="10" class="muted" style="text-align:center;padding:30px;">Немає об\'єктів за поточними фільтрами.</td></tr>';
    return;
  }

  const limit = 500;
  const slice = list.slice(0, limit);
  const rowsHtml = slice
    .map((item) => {
      const idBadgeClass = item.identity === '6' ? 'hostile' : item.identity === '3' ? 'friend' : 'neutral';
      let statusHtml = '<span class="pill ok">OK</span>';
      if (item.statusBucket === 'destroyed') {
        statusHtml = '<span class="pill danger">Знищено</span>';
      } else if (item.statusBucket === 'damaged') {
        statusHtml = `<span class="pill warn" title="${escapeHtml(item.damageDetails)}">Пошкодж. (${escapeHtml(item.intel?.damageCode || '')})</span>`;
      }

      if (item.intel?.everSpotted && (item.identity === '6' || item.identity === '5')) {
        statusHtml += item.intel.currentlyAcquired
          ? ' <span class="pill info" title="Активно спостерігається">AQ</span>'
          : ` <span class="pill warn" title="Останній контакт T+${item.intel.lastClock} хв">T+${item.intel.lastClock}</span>`;
      }

      const moveHtml =
        item.speed > 0
          ? `<span class="mono">${item.speed} км/г · ${item.direction}°</span>`
          : `<span class="muted mono">${item.direction}°</span>`;

      const extraInfo =
        item.passengerCount > 0
          ? `<div class="muted" style="font-size:10.5px;">Десант: ${item.passengerCount}</div>`
          : item.isAggregated
            ? `<div class="muted" style="font-size:10.5px;">Живих: ${item.alive}, Втрат: ${item.losses}</div>`
            : '';

      return `
        <tr>
          <td><input type="checkbox" class="row-excl-chk" data-id="${escapeHtml(item.unitId)}" checked title="Зняти галочку, щоб виключити цей об'єкт з експорту" /></td>
          <td class="sym-cell">${renderSymbolSvg(item.sidc, 22)}</td>
          <td>
            <div style="font-weight:600;">${escapeHtml(item.name)}</div>
            <div class="muted mono" style="font-size:10.5px;">#${escapeHtml(item.unitId)}${item.higherFormation ? ' · ' + escapeHtml(item.higherFormation) : ''}</div>
          </td>
          <td>
            <div>${escapeHtml(item.unitType)}</div>
            ${extraInfo}
          </td>
          <td>
            <span class="pill ${idBadgeClass}">${escapeHtml(item.sideName)}</span>
            <div class="muted" style="font-size:11px;margin-top:2px;">${escapeHtml(item.forceName)}</div>
          </td>
          <td>${statusHtml}</td>
          <td class="mono">${item.lat.toFixed(5)}, ${item.lon.toFixed(5)}${item.elevM ? `<div class="muted" style="font-size:10.5px;">${item.elevM} м</div>` : ''}</td>
          <td>${moveHtml}</td>
          <td class="mono" style="font-size:11px;">${escapeHtml(item.sidc)}</td>
          <td><button class="ghost icon-btn btn-edit-map" data-key="${escapeHtml(item.mappingKey)}" title="Змінити SIDC">${icon('pencil', 'ic-sm')}</button></td>
        </tr>
      `;
    })
    .join('');

  const overflowRow =
    list.length > limit
      ? `<tr><td colspan="10" class="muted" style="text-align:center;padding:10px;">Показано перші ${limit} з ${list.length} об'єктів. При експорті будуть збережені всі ${list.length}.</td></tr>`
      : '';

  tbody.innerHTML = rowsHtml + overflowRow;
  refreshIcons(tbody);

  tbody.querySelectorAll('.row-excl-chk').forEach((chk) => {
    chk.addEventListener('change', () => {
      if (!chk.checked) {
        state.excludedUnitIds.add(chk.dataset.id);
        onExcludeChange?.();
      }
    });
  });

  tbody.querySelectorAll('.btn-edit-map').forEach((btn) => {
    btn.addEventListener('click', () => onEditSidc?.(btn.dataset.key));
  });
}

export function bindObjectsTableControls({ onQuickFilterChange, onExcludeChange }) {
  $('searchObjects').addEventListener('input', () => onQuickFilterChange?.());

  document.querySelectorAll('.chip[data-quick]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.chip[data-quick]').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      state.quickFilter = chip.dataset.quick;
      onQuickFilterChange?.();
    });
  });

  $('btnClearManualExclusions').addEventListener('click', () => {
    state.excludedUnitIds.clear();
    onExcludeChange?.();
  });
}
