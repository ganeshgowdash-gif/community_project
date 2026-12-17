import { getApiBaseUrl, resolveApiUrl } from './config.js';

export async function apiFetch(url, options = {}) {
  const base = getApiBaseUrl();
  const config = {
    credentials: base ? 'include' : 'same-origin',
    ...options,
    headers: {
      ...(options.headers || {}),
    },
  };

  if (config.body && !(config.body instanceof FormData) && typeof config.body === 'object') {
    config.headers['Content-Type'] = 'application/json';
    config.body = JSON.stringify(config.body);
  }

  let response;
  try {
    response = await fetch(resolveApiUrl(url), config);
  } catch (networkErr) {
    const err = new Error(
      'Unable to reach the Community Connect backend server. Check that your Express server is running or verify your configured backend URL.'
    );
    err.status = 0;
    err.isBackendMissing = true;
    throw err;
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    if (response.status === 404 && !contentType.includes('application/json')) {
      const err = new Error(
        'Backend API not found on this static host. GitHub Pages only serves static frontend files; deploy the Express/SQLite server separately (e.g., Render or Railway) and connect its URL.'
      );
      err.status = 404;
      err.isBackendMissing = true;
      throw err;
    }
    const err = new Error(data?.error || `Request failed (${response.status})`);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}
