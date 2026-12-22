// When the web app is hosted separately (e.g. GitHub Pages), VITE_API_URL points at the API server and a bearer token is used instead of cookies.
export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
export const LOCAL = import.meta.env.VITE_LOCAL === 'true'; // browser-only edition: the API runs inside the page
export const TOKEN_MODE = !!API_BASE || LOCAL;
const doFetch = async (url, init) => { if (LOCAL) { const { localFetch } = await import('./local/adapter.js'); return localFetch(url, init); } return fetch(url, init); };
const TKEY = 'eiko_token';
export const getToken = () => (TOKEN_MODE ? localStorage.getItem(TKEY) : null);
export const setToken = (t) => { if (!TOKEN_MODE) return; t ? localStorage.setItem(TKEY, t) : localStorage.removeItem(TKEY); };
let csrf = null;
export const setCsrf = (t) => { csrf = t; };

export class ApiError extends Error {
  constructor(status, body) { super(body?.error?.message || 'Request failed'); this.status = status; this.code = body?.error?.code; this.details = body?.error?.details; }
}

export async function api(path, { method = 'GET', body, form, query, raw } = {}) {
  const qs = query ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== '' && v != null && v !== undefined)).toString() : '';
  const headers = {};
  const tok = getToken(); if (tok) headers.Authorization = `Bearer ${tok}`;
  if (csrf && method !== 'GET') headers['X-CSRF-Token'] = csrf;
  let payload;
  if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res;
  try { res = await doFetch(`${API_BASE}/api/v1${path}${qs}`, { method, headers, body: payload, credentials: TOKEN_MODE ? 'omit' : 'same-origin' }); }
  catch (e) { console.error("[api]", e); throw new ApiError(0, { error: { message: 'Network error – check your connection and try again.' } }); }
  if (raw) { if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null)); return res; }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('eiko:unauthorized'));
    throw new ApiError(res.status, json);
  }
  return json;
}
export const get = (p, query) => api(p, { query });
export const post = (p, body) => api(p, { method: 'POST', body });
export const patch = (p, body) => api(p, { method: 'PATCH', body });
export const put = (p, body) => api(p, { method: 'PUT', body });
export const del = (p) => api(p, { method: 'DELETE' });

/** Authenticated file download (exports etc.) via blob so cookies + errors are handled. */
export async function download(path, query, fallbackName = 'download') {
  const res = await api(path, { query, raw: true });
  const cd = res.headers.get('content-disposition') || '';
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = m ? decodeURIComponent(m[1]) : fallbackName;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Open/download a stored file through the authenticated API (links can't carry the bearer token). */
export async function downloadFile(id, fallbackName = 'file') { await download(`/files/${id}/download`, undefined, fallbackName); }
