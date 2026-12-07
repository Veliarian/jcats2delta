/**
 * Built-in APP-6D / MIL-STD-2525D SIDC Picker modal powered by local milstd + milsymbol.
 */

import { $, escapeHtml, showToast } from '../utils/dom.js';
import { ECHELON_VALUES, MOBILITY_VALUES, renderSymbolSvg, patchSidc } from '../utils/symbols.js';
import { state } from '../state.js';
import { apiJson } from '../api.js';

export function initSidcPickerData(milstd) {
  state.milstd = milstd;

  const flat = [];
  for (const [ss, group] of Object.entries(milstd || {})) {
    for (const icon of group.mainIcons || []) {
      flat.push({
        ss,
        ssName: group.name,
        code: icon.code,
        label: icon.label,
        search: `${ss} ${group.name} ${icon.code} ${icon.label}`.toLowerCase(),
      });
    }
  }
  state.milstdFlatIndex = flat;

  $('pickerSymbolSet').innerHTML = Object.entries(milstd || {})
    .map(([code, g]) => `<option value="${code}">${code} — ${escapeHtml(g.name)}</option>`)
    .join('');
}

function populateForSymbolSet(ss, currentParts = null) {
  const group = state.milstd?.[ss] || Object.values(state.milstd || {})[0];
  if (!group) return;

  const iconSel = $('pickerMainIcon');
  const icons = group.mainIcons || [];
  iconSel.innerHTML = icons
    .map((i) => `<option value="${i.code}">${i.code} — ${escapeHtml(i.label)}</option>`)
    .join('');

  const ampSel = $('pickerAmplifier');
  const amps = ss === '10' ? ECHELON_VALUES : ss === '15' ? MOBILITY_VALUES : [['00', '00 — Не вказано']];
  ampSel.innerHTML = amps.map(([v, t]) => `<option value="${v}">${escapeHtml(t)}</option>`).join('');

  const m1Sel = $('pickerMod1');
  const m1List = [{ code: '00', label: 'Unspecified' }, ...(group.mod1 || []).filter((m) => m.code !== '00')];
  m1Sel.innerHTML = m1List.map((m) => `<option value="${m.code}">${m.code} — ${escapeHtml(m.label)}</option>`).join('');

  const m2Sel = $('pickerMod2');
  const m2List = [{ code: '00', label: 'Unspecified' }, ...(group.mod2 || []).filter((m) => m.code !== '00')];
  m2Sel.innerHTML = m2List.map((m) => `<option value="${m.code}">${m.code} — ${escapeHtml(m.label)}</option>`).join('');

  if (currentParts) {
    if (icons.some((i) => i.code === currentParts.entity)) {
      iconSel.value = currentParts.entity;
    } else {
      const opt = document.createElement('option');
      opt.value = currentParts.entity;
      opt.textContent = `${currentParts.entity} — (Спеціальний / поточний код)`;
      iconSel.appendChild(opt);
      iconSel.value = currentParts.entity;
    }
    if ([...ampSel.options].some((o) => o.value === currentParts.amp)) ampSel.value = currentParts.amp;
    if ([...m1Sel.options].some((o) => o.value === currentParts.mod1)) m1Sel.value = currentParts.mod1;
    if ([...m2Sel.options].some((o) => o.value === currentParts.mod2)) m2Sel.value = currentParts.mod2;
    $('pickerHqTfd').value = currentParts.hq || '0';
  }
}

function readSidcFromControls() {
  const ss = $('pickerSymbolSet').value || '10';
  const hq = $('pickerHqTfd').value || '0';
  const amp = $('pickerAmplifier').value || '00';
  const ent = $('pickerMainIcon').value || '000000';
  const m1 = $('pickerMod1').value || '00';
  const m2 = $('pickerMod2').value || '00';
  return `1003${ss}0${hq}${amp}${ent}${m1}${m2}`;
}

function updatePreview(sidc) {
  const valid = /^\d{20}$/.test(sidc);
  const s = valid ? sidc : '10031000000000000000';
  $('prevFriend').innerHTML = renderSymbolSvg(patchSidc(s, { identity: '3', status: '0' }), 36);
  $('prevHostile').innerHTML = renderSymbolSvg(patchSidc(s, { identity: '6', status: '0' }), 36);
  $('prevDamaged').innerHTML = renderSymbolSvg(patchSidc(s, { identity: '3', status: '3' }), 30);
  $('prevDestroyed').innerHTML = renderSymbolSvg(patchSidc(s, { identity: '6', status: '4' }), 30);
  $('prevSidcText').textContent = s;
  $('prevSidcText').style.color = valid ? '#0f172a' : '#dc2626';
}

export function openSidcPicker(mappingKey) {
  const typeEntry = state.uniqueTypes.find((t) => t.mappingKey === mappingKey);
  if (!typeEntry) return;
  state.pickerContext = typeEntry;

  $('pickerTargetInfo').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
      <div>
        <b>${escapeHtml(typeEntry.unitType)}</b> <span class="pill">PLATCLASS ${typeEntry.platClass}</span>
        <div class="muted mono" style="font-size:11px;margin-top:2px;">SYMBOL: ${escapeHtml(typeEntry.symbol)} · У зрізі: ${typeEntry.count} шт.</div>
      </div>
      <div class="muted mono" style="font-size:11px;">${escapeHtml(typeEntry.mappingKey)}</div>
    </div>
  `;

  const s = typeEntry.sidc || '10031000000000000000';
  const ss = s.slice(4, 6);
  $('pickerSymbolSet').value = state.milstd?.[ss] ? ss : '10';
  populateForSymbolSet($('pickerSymbolSet').value, {
    hq: s.slice(7, 8),
    amp: s.slice(8, 10),
    entity: s.slice(10, 16),
    mod1: s.slice(16, 18),
    mod2: s.slice(18, 20),
  });
  $('pickerRawSidc').value = s;
  $('pickerLabel').value = typeEntry.label || typeEntry.unitType;
  $('pickerSearch').value = '';
  $('pickerSearchResults').style.display = 'none';
  $('btnPickerReset').style.display = typeEntry.isCustom ? '' : 'none';
  updatePreview(s);

  $('sidcModal').classList.add('open');
}

export function bindSidcPickerControls({ onSaved }) {
  $('pickerSymbolSet').addEventListener('change', () => {
    populateForSymbolSet($('pickerSymbolSet').value);
    const sidc = readSidcFromControls();
    $('pickerRawSidc').value = sidc;
    updatePreview(sidc);
  });

  ['pickerMainIcon', 'pickerAmplifier', 'pickerMod1', 'pickerMod2', 'pickerHqTfd'].forEach((id) => {
    $(id).addEventListener('change', () => {
      const sidc = readSidcFromControls();
      $('pickerRawSidc').value = sidc;
      updatePreview(sidc);
    });
  });

  $('pickerRawSidc').addEventListener('input', () => updatePreview($('pickerRawSidc').value.trim()));

  $('pickerSearch').addEventListener('input', () => {
    const q = $('pickerSearch').value.trim().toLowerCase();
    const box = $('pickerSearchResults');
    if (q.length < 2) {
      box.style.display = 'none';
      return;
    }
    const matches = state.milstdFlatIndex.filter((x) => x.search.includes(q)).slice(0, 35);
    if (!matches.length) {
      box.innerHTML = '<div class="muted" style="padding:8px;">Нічого не знайдено</div>';
      box.style.display = '';
      return;
    }
    box.innerHTML = matches
      .map((m) => {
        const previewSidc = `1003${m.ss}0000${m.code}0000`;
        return `
          <div class="search-result-item" data-ss="${m.ss}" data-code="${m.code}">
            <div style="width:32px;text-align:center;">${renderSymbolSvg(previewSidc, 20)}</div>
            <div>
              <div style="font-size:12px;">${escapeHtml(m.label)}</div>
              <div class="muted mono" style="font-size:10.5px;">SS ${m.ss} (${escapeHtml(m.ssName)}) · ${m.code}</div>
            </div>
          </div>
        `;
      })
      .join('');
    box.style.display = '';
    box.querySelectorAll('.search-result-item').forEach((el) => {
      el.addEventListener('click', () => {
        $('pickerSymbolSet').value = el.dataset.ss;
        populateForSymbolSet(el.dataset.ss, { hq: '0', amp: '00', entity: el.dataset.code, mod1: '00', mod2: '00' });
        const sidc = readSidcFromControls();
        $('pickerRawSidc').value = sidc;
        updatePreview(sidc);
        box.style.display = 'none';
      });
    });
  });

  $('btnPickerSave').addEventListener('click', async () => {
    if (!state.pickerContext) return;
    const sidc = $('pickerRawSidc').value.trim();
    if (!/^\d{20}$/.test(sidc)) {
      showToast('SIDC має складатися рівно з 20 цифр');
      return;
    }
    await apiJson('/api/mappings', {
      method: 'PUT',
      body: JSON.stringify({
        mappingKey: state.pickerContext.mappingKey,
        entry: { sidc, label: $('pickerLabel').value.trim() || state.pickerContext.unitType },
      }),
    });
    $('sidcModal').classList.remove('open');
    await onSaved?.();
    showToast(`Збережено SIDC для ${state.pickerContext.unitType}`);
  });

  $('btnPickerReset').addEventListener('click', async () => {
    if (!state.pickerContext) return;
    await apiJson('/api/mappings', {
      method: 'PUT',
      body: JSON.stringify({ mappingKey: state.pickerContext.mappingKey, entry: null }),
    });
    $('sidcModal').classList.remove('open');
    await onSaved?.();
    showToast('Скинуто до стандартного мапінгу');
  });
}
