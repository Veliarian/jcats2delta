/**
 * File Upload modal: drag-and-drop auto-classification & manual file selectors for JCATS .dat logs.
 */

import { $, formatBytes, showToast } from '../utils/dom.js';
import { icon, refreshIcons } from '../utils/icons.js';
import { state } from '../state.js';
import { apiJson } from '../api.js';

function setFileBadge(elId, file) {
  const el = $(elId);
  el.innerHTML = `${icon('check', 'ic-sm')} ${file.name} (${formatBytes(file.size)})`;
  refreshIcons(el);
}

async function stageFiles(fileList) {
  for (const file of fileList) {
    const name = file.name.toLowerCase();
    const text = await file.text();
    if (name.includes('datorg')) {
      state.stagedUpload.datorg = { name: file.name, content: text };
      setFileBadge('lblFileDatorg', file);
    } else if (name.includes('datevent')) {
      state.stagedUpload.datevent = { name: file.name, content: text };
      setFileBadge('lblFileDatevent', file);
    } else {
      state.stagedUpload.datspot = { name: file.name, content: text };
      setFileBadge('lblFileDatspot', file);
    }
  }
}

export function bindUploadModal({ onUploaded }) {
  $('btnOpenUpload').addEventListener('click', () => {
    state.stagedUpload = { datspot: null, datorg: null, datevent: null };
    $('lblFileDatspot').textContent = '';
    $('lblFileDatorg').textContent = '';
    $('lblFileDatevent').textContent = '';
    $('uploadModal').classList.add('open');
  });

  const dz = $('dropzone');
  $('btnPickMulti').addEventListener('click', () => $('inputMultiFiles').click());
  $('inputMultiFiles').addEventListener('change', (e) => stageFiles(e.target.files));
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('dragover'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('dragover');
    stageFiles(e.dataTransfer.files);
  });

  $('fileDatspot').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (f) {
      state.stagedUpload.datspot = { name: f.name, content: await f.text() };
      setFileBadge('lblFileDatspot', f);
    }
  });
  $('fileDatorg').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (f) {
      state.stagedUpload.datorg = { name: f.name, content: await f.text() };
      setFileBadge('lblFileDatorg', f);
    }
  });
  $('fileDatevent').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (f) {
      state.stagedUpload.datevent = { name: f.name, content: await f.text() };
      setFileBadge('lblFileDatevent', f);
    }
  });

  $('btnSubmitUpload').addEventListener('click', async () => {
    const payload = {};
    if (state.stagedUpload.datspot) payload.datspot = state.stagedUpload.datspot;
    if (state.stagedUpload.datorg) payload.datorg = state.stagedUpload.datorg;
    if (state.stagedUpload.datevent) payload.datevent = state.stagedUpload.datevent;
    if (!payload.datspot && !state.meta?.loaded) {
      showToast('Оберіть хоча б файл datspot_temp.dat або datspot0000.dat');
      return;
    }
    try {
      showToast('Обробка файлів...');
      const newMeta = await apiJson('/api/upload', { method: 'POST', body: JSON.stringify(payload) });
      $('uploadModal').classList.remove('open');
      await onUploaded?.(newMeta, Boolean(payload.datspot));
      showToast('Файли успішно оброблено');
    } catch (err) {
      showToast(`Помилка: ${err.message}`, 5000);
    }
  });
}
