import { resolveApiUrl } from './config.js';

export async function apiFetch(url, options = {}) {
  const headers = {
    ...(options.headers || {}),
  };

  const config = {
    credentials: 'same-origin',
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
  } catch (networkErr) {
    const err = new Error('Unable to reach Community Connect. Check your internet connection and try again.');
    err.status = 0;
    err.cause = networkErr;
    throw err;
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const err = new Error(data?.error || `Request failed (${response.status})`);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}
