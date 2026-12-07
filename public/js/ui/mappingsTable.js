/**
 * SIDC Mappings tab renderer and JSON import/export handlers.
 */

import { $, escapeHtml, showToast } from '../utils/dom.js';
import { icon, refreshIcons } from '../utils/icons.js';
import { renderSymbolSvg, patchSidc } from '../utils/symbols.js';
import { state } from '../state.js';
import { apiJson } from '../api.js';

export function renderMappingsTable({ onToggleExclude, onEditSidc } = {}) {
  const tbody = $('mappingsTableBody');
  const q = ($('searchMappings').value || '').trim().toLowerCase();
  const onlyUnmapped = $('chkOnlyUnmapped').checked;

  const list = state.uniqueTypes.filter((t) => {
    if (onlyUnmapped && t.source !== 'fallback') return false;
    if (q) {
      const hay = `${t.platClass} ${t.unitType} ${t.symbol} ${t.sidc} ${t.label}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="10" class="muted" style="text-align:center;padding:30px;">Нічого не знайдено.</td></tr>';
    return;
  }

  tbody.innerHTML = list
    .map((t) => {
      const fSidc = patchSidc(t.sidc, { identity: '3', status: '0' });
      const hSidc = patchSidc(t.sidc, { identity: '6', status: '0' });
      const srcBadge =
        t.source === 'custom'
          ? '<span class="pill info">Користувацький</span>'
          : t.source === 'default'
            ? '<span class="pill ok">DELTA базовий</span>'
            : '<span class="pill warn">Авто (перевірте)</span>';
      const isExcluded = state.excludedMappingKeys.has(t.mappingKey);

      return `
        <tr class="${isExcluded ? 'excluded-row' : ''}">
          <td><input type="checkbox" class="type-incl-chk" data-key="${escapeHtml(t.mappingKey)}" ${!isExcluded ? 'checked' : ''} title="Включити/виключити весь тип з експорту" /></td>
          <td class="mono"><b>${t.platClass}</b></td>
          <td>
            <div style="font-weight:600;">${escapeHtml(t.unitType)}</div>
            <div class="muted mono" style="font-size:10.5px;">${escapeHtml(t.symbol)}</div>
          </td>
          <td class="mono" style="text-align:center;">${t.count}</td>
          <td class="sym-cell">${renderSymbolSvg(fSidc, 22)}</td>
          <td class="sym-cell">${renderSymbolSvg(hSidc, 22)}</td>
          <td>${escapeHtml(t.label)}</td>
          <td class="mono">${escapeHtml(t.sidc)}</td>
          <td>${srcBadge}</td>
          <td><button class="sm btn-edit-type" data-key="${escapeHtml(t.mappingKey)}">${icon('pencil', 'ic-sm')} Змінити</button></td>
        </tr>
      `;
    })
    .join('');
  refreshIcons(tbody);

  tbody.querySelectorAll('.type-incl-chk').forEach((chk) => {
    chk.addEventListener('change', () => {
      if (chk.checked) state.excludedMappingKeys.delete(chk.dataset.key);
      else state.excludedMappingKeys.add(chk.dataset.key);
      onToggleExclude?.();
    });
  });

  tbody.querySelectorAll('.btn-edit-type').forEach((btn) => {
    btn.addEventListener('click', () => onEditSidc?.(btn.dataset.key));
  });
}

export function bindMappingsControls({ onSearchOrFilter, onMappingsImported }) {
  $('searchMappings').addEventListener('input', () => onSearchOrFilter?.());
  $('chkOnlyUnmapped').addEventListener('change', () => onSearchOrFilter?.());

  $('btnExportMappings').addEventListener('click', async () => {
    const data = await apiJson('/api/mappings');
    const blob = new Blob([JSON.stringify(data.custom, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'jcats2delta-custom-mappings.json';
    a.click();
    URL.revokeObjectURL(url);
  });

  $('btnImportMappings').addEventListener('click', () => $('inputImportMappings').click());
  $('inputImportMappings').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      await apiJson('/api/mappings', { method: 'PUT', body: JSON.stringify({ bulk: parsed }) });
      await onMappingsImported?.();
      showToast('Користувацький мапінг імпортовано');
    } catch (err) {
      showToast(`Помилка імпорту JSON: ${err.message}`, 4500);
    }
  });
}
