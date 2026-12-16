const TOKEN_KEY = 'kama_qc_token';

export function getToken() { return localStorage.getItem(TOKEN_KEY); }
export function setToken(t) { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); }

let onUnauthorized = null;
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

const RETRY_DELAYS = [1000, 2000, 4000, 8000, 15000];
const LOST = 'Connection problem. Nothing is lost: check your signal, stay on this page and press Save to continue. 网络连接有问题。内容没有丢失：请检查信号，留在本页面，再按保存继续。';
// Wait before trying again; being back online ends the wait early.
const pause = (ms) => new Promise((resolve) => {
  const end = () => { clearTimeout(t); window.removeEventListener('online', end); resolve(); };
  const t = setTimeout(end, ms);
  window.addEventListener('online', end);
});

/* With retry: true, lost connections and server hiccups are tried again. Only use
   it where repeating is harmless: PATCH, DELETE, or a POST that carries a `key`
   (the server answers a repeated key with the first result; see backend once.js). */
async function request(path, { retry, onRetry, ...opts } = {}) {
  if (!retry) return send(path, opts);
  for (let i = 0; ; i += 1) {
    try {
      const data = await send(path, { timeout: opts.body instanceof FormData ? 180000 : 30000, ...opts });
      if (i > 0 && onRetry) onRetry(false);
      return data;
    } catch (e) {
      const offline = !(e instanceof ApiError);
      const again = offline || e.status >= 500 || e.status === 408 || (opts.key && e.status === 409);
      if (!again) throw e;
      if (i >= RETRY_DELAYS.length) throw offline ? new ApiError(LOST, 0) : e;
      if (onRetry) onRetry(true);
      await pause(RETRY_DELAYS[i]);
    }
  }
}

async function send(path, { method = 'GET', body, key, timeout } = {}) {
  const opts = { method, headers: {} };
  if (key) opts.headers['X-Request-Key'] = key;
  if (body !== undefined) {
    if (body instanceof FormData) {
      opts.body = body;
    } else {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
  }
  const token = getToken();
  if (token) opts.headers['Authorization'] = `Bearer ${token}`;

  const abort = timeout ? new AbortController() : null;
  const timer = abort && setTimeout(() => abort.abort(), timeout);
  if (abort) opts.signal = abort.signal;
  try {
    const res = await fetch(`/api${path}`, opts);
    if (res.status === 401 && path !== '/auth/login') {
      if (onUnauthorized) onUnauthorized();
      throw new ApiError('Your session has expired. Please log in again.', 401);
    }
    const isJson = (res.headers.get('content-type') || '').includes('application/json');
    const data = isJson ? await res.json() : null;
    if (!res.ok) throw new ApiError((data && data.error) || res.statusText, res.status);
    if (key && res.headers.get('X-Replayed')) data.replayed = true; // saved by an earlier try
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  get: (p) => request(p),
  post: (p, b, o) => request(p, { ...o, method: 'POST', body: b }),
  patch: (p, b, o) => request(p, { ...o, method: 'PATCH', body: b }),
  del: (p, o) => request(p, { ...o, method: 'DELETE' }),
  upload: (p, formData, o) => request(p, { ...o, method: 'POST', body: formData }),
};

// Fetch a protected file (with the JWT) and hand it to the browser as a download.
export async function downloadFile(path, fallbackName) {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new ApiError('Export failed', res.status);
  const dispo = res.headers.get('content-disposition') || '';
  const m = dispo.match(/filename="([^"]+)"/);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = (m && m[1]) || fallbackName || 'export.pdf';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
