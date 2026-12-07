/**
 * REST API client for the local jcats2delta Node.js backend.
 */

export async function apiJson(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export async function fetchExportBlob(payload) {
  const res = await fetch('/api/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error);
  }
  return {
    blob: await res.blob(),
    filename: res.headers.get('X-Export-Filename') || `delta_export.${payload.format || 'geojson'}`,
    count: res.headers.get('X-Export-Count') || '?',
  };
}
