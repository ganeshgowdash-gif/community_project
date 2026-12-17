import {
  getApiBaseUrl,
  resolveApiUrl,
  getCrossOriginSessionToken,
  setCrossOriginSessionToken,
} from './config.js';

export async function apiFetch(url, options = {}) {
  const base = getApiBaseUrl();
  const headers = {
    ...(options.headers || {}),
  };

  const token = getCrossOriginSessionToken();
  if (base && token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  const config = {
    credentials: base ? 'include' : 'same-origin',
    ...options,
    headers,
  };

  if (config.body && !(config.body instanceof FormData) && typeof config.body === 'object') {
    config.headers['Content-Type'] = 'application/json';
    config.body = JSON.stringify(config.body);
  }

  let response;
  try {
    response = await fetch(resolveApiUrl(url), config);
  } catch (_networkErr) {
    const err = new Error(
      'Unable to reach the Community Connect backend server. Check that your Express server is running on Render and that its URL is saved in Backend Server settings.'
    );
    err.status = 0;
    err.isBackendMissing = true;
    throw err;
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    if ((response.status === 404 || response.status === 405) && !contentType.includes('application/json')) {
      const err = new Error(
        'No backend server is connected to this GitHub Pages site. Deploy the Express/SQLite server separately (e.g., on Render) and save its URL under "Backend Server".'
      );
      err.status = response.status;
      err.isBackendMissing = true;
      throw err;
    }
    if (response.status === 401) {
      setCrossOriginSessionToken('');
    }
    const err = new Error(data?.error || `Request failed (${response.status})`);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  if (data && typeof data.sessionToken === 'string') {
    setCrossOriginSessionToken(data.sessionToken);
  }
  if (url === '/api/auth/logout') {
    setCrossOriginSessionToken('');
  }

  return data;
}
