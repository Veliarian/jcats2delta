/**
 * Sidebar Tactical Overlays Manager (.cacx, .kml, .kmz, .geojson, .nvg).
 * Handles upload, quick-load from jcats-overlays/, visibility/opacity controls,
 * fit-to-bounds, and DELTA GeoJSON export.
 */

import { $, escapeHtml, showToast } from '../utils/dom.js';
import { icon, refreshIcons } from '../utils/icons.js';
import { apiJson } from '../api.js';

let overlaysList = [];
let mapRef = null;

function readFilePayload(file) {
  return new Promise((resolve, reject) => {
    const isBinary = /\.kmz$/i.test(file.name);
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Не вдалося прочитати ${file.name}`));
    if (isBinary) {
      reader.onload = () => {
        const b64 = String(reader.result || '').split(',')[1] || '';
        resolve({ filename: file.name, content: b64, encoding: 'base64' });
      };
      reader.readAsDataURL(file);
    } else {
      reader.onload = () => resolve({ filename: file.name, content: String(reader.result || ''), encoding: 'utf8' });
      reader.readAsText(file, 'utf8');
    }
  });
}

function syncMap() {
  mapRef?.setOverlays(overlaysList);
}

function renderList() {
  const badge = $('overlayCountBadge');
  if (badge) badge.textContent = `${overlaysList.length}`;

  const box = $('overlaysList');
  if (!box) return;

  if (!overlaysList.length) {
    box.innerHTML = '<div class="muted" style="font-size:11.5px;">Немає завантажених оверлеїв (.cacx, .kml, .kmz, .geojson, .nvg).</div>';
    return;
  }

  box.innerHTML = overlaysList
    .map(
      (o) => `
      <div class="ovl-card" data-ovl-id="${escapeHtml(o.id)}">
        <div class="ovl-top">
          <label class="ovl-check">
            <input type="checkbox" class="ovl-vis" ${o.visible ? 'checked' : ''} />
            <span class="ovl-name" title="${escapeHtml(o.filename)}">${escapeHtml(o.name)}</span>
          </label>
          <span class="ovl-fmt">${escapeHtml((o.format || '').toUpperCase())}</span>
        </div>
        <div class="ovl-controls">
          <span class="muted mono" style="font-size:10.5px;">${o.featureCount} ел.</span>
          <input type="range" class="ovl-opacity" min="15" max="100" value="${Math.round((o.opacity ?? 0.9) * 100)}" title="Прозорість" />
          <div class="ovl-actions">
            <button class="ghost icon-btn ovl-fit" title="Перейти до оверлея">${icon('focus', 'ic-sm')}</button>
            <button class="ghost icon-btn ovl-exp" title="Експорт у GeoJSON для Delta">${icon('download', 'ic-sm')}</button>
            <button class="ghost icon-btn ovl-del" title="Видалити оверлей">${icon('trash-2', 'ic-sm')}</button>
          </div>
        </div>
      </div>
    `
    )
    .join('');

  box.querySelectorAll('.ovl-card').forEach((card) => {
    const id = card.dataset.ovlId;
    const ovl = overlaysList.find((x) => x.id === id);
    if (!ovl) return;

    card.querySelector('.ovl-vis').addEventListener('change', async (e) => {
      ovl.visible = e.target.checked;
      syncMap();
      await apiJson(`/api/overlays/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ visible: ovl.visible }),
      }).catch(() => {});
    });

    card.querySelector('.ovl-opacity').addEventListener('input', (e) => {
      ovl.opacity = Number(e.target.value) / 100;
      syncMap();
    });
    card.querySelector('.ovl-opacity').addEventListener('change', async (e) => {
      ovl.opacity = Number(e.target.value) / 100;
      await apiJson(`/api/overlays/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ opacity: ovl.opacity }),
      }).catch(() => {});
    });

    card.querySelector('.ovl-fit').addEventListener('click', () => {
      if (ovl.bbox) mapRef?.fitBbox(ovl.bbox);
    });

    card.querySelector('.ovl-exp').addEventListener('click', () => {
      window.location.href = `/api/overlays/${encodeURIComponent(id)}/export-geojson`;
    });

    card.querySelector('.ovl-del').addEventListener('click', async () => {
      try {
        const res = await apiJson(`/api/overlays/${encodeURIComponent(id)}`, { method: 'DELETE' });
        overlaysList = res.overlays || [];
        syncMap();
        renderList();
      } catch (err) {
        showToast(`Помилка видалення: ${err.message}`);
      }
    });
  });

  refreshIcons(box);
}

export async function initOverlaysPanel({ mapInstance }) {
  mapRef = mapInstance;

  const fileInput = $('overlayFileInput');
  $('btnUploadOverlay')?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', async () => {
    if (!fileInput.files?.length) return;
    try {
      const files = await Promise.all([...fileInput.files].map(readFilePayload));
      const res = await apiJson('/api/overlays/upload', {
        method: 'POST',
        body: JSON.stringify({ files }),
      });
      overlaysList = res.overlays || [];
      syncMap();
      renderList();
      const first = res.created?.[0];
      if (first?.bbox) mapRef?.fitBbox(first.bbox);
      showToast(`Імпортовано оверлеїв: ${res.created?.length || 0}`);
    } catch (err) {
      showToast(`Помилка імпорту оверлея: ${err.message}`, 5000);
    } finally {
      fileInput.value = '';
    }
  });

  $('btnLoadDefaultOverlays')?.addEventListener('click', async () => {
    try {
      const res = await apiJson('/api/overlays/load-default', { method: 'POST' });
      overlaysList = res.overlays || [];
      syncMap();
      renderList();
      showToast(`Завантажено оверлеїв із jcats-overlays/: ${res.loadedCount}`);
    } catch (err) {
      showToast(`Помилка: ${err.message}`, 4500);
    }
  });

  try {
    const res = await apiJson('/api/overlays');
    overlaysList = res.overlays || [];
    const btnDef = $('btnLoadDefaultOverlays');
    if (btnDef) btnDef.style.display = res.hasDefaultOverlaysDir ? '' : 'none';
    syncMap();
    renderList();
  } catch {
    // ignore startup errors
  }
}
