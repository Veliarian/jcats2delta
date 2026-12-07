/**
 * Floating unit inspection popup card on the Tactical Map.
 */

import { $, escapeHtml } from '../utils/dom.js';
import { icon, refreshIcons } from '../utils/icons.js';
import { renderSymbolSvg } from '../utils/symbols.js';

export function showMapPopup(item, { onEditSidc } = {}) {
  const popup = $('mapPopup');
  if (!item) {
    popup.classList.remove('visible');
    return;
  }

  popup.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
      <div>${renderSymbolSvg(item.sidc, 32)}</div>
      <div style="flex:1;min-width:0;">
        <div style="font-weight:600;">${escapeHtml(item.name)}</div>
        <div class="muted" style="font-size:11px;">${escapeHtml(item.unitType)} · #${escapeHtml(item.unitId)}</div>
      </div>
      <button class="ghost icon-btn" id="btnClosePopup" title="Закрити">${icon('x', 'ic-sm')}</button>
    </div>
    <div style="font-size:11.5px;display:grid;gap:4px;">
      <div><span class="secondary">Сторона / Сили:</span> ${escapeHtml(item.sideName)} / ${escapeHtml(item.forceName)}</div>
      <div><span class="secondary">Координати:</span> <span class="mono">${item.lat.toFixed(6)}, ${item.lon.toFixed(6)} (${item.elevM} м)</span></div>
      <div><span class="secondary">Рух:</span> <span class="mono">${item.speed} км/г · ${item.direction}°</span></div>
      <div><span class="secondary">SIDC:</span> <span class="mono">${escapeHtml(item.sidc)}</span></div>
      ${item.damageDetails ? `<div style="color:#fbbf24;"><span>Ушкодження:</span> ${escapeHtml(item.damageDetails)}</div>` : ''}
      ${item.intel?.everSpotted ? `<div style="color:#93c5fd;"><span>Розвідка:</span> ${item.intel.currentlyAcquired ? 'Активний контакт' : `Останній контакт T+${item.intel.lastClock} хв`}${item.intel.usedLastSpottedCoords ? ' (коорд. AQ)' : ''}</div>` : ''}
      <div class="muted" style="margin-top:4px;font-size:11px;">${escapeHtml(item.comments)}</div>
    </div>
    <div style="margin-top:10px;display:flex;gap:6px;">
      <button class="sm" id="btnPopupEditSidc">${icon('pencil', 'ic-sm')} Змінити SIDC</button>
    </div>
  `;

  refreshIcons(popup);
  popup.classList.add('visible');
  $('btnClosePopup').addEventListener('click', () => popup.classList.remove('visible'));
  $('btnPopupEditSidc').addEventListener('click', () => onEditSidc?.(item.mappingKey));
}
