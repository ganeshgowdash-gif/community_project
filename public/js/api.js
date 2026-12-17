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

export function apiUpload(url, formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', resolveApiUrl(url));
    xhr.withCredentials = true;

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    });

    xhr.addEventListener('load', () => {
      const contentType = xhr.getResponseHeader('content-type') || '';
      let data = null;
      if (contentType.includes('application/json') && xhr.responseText) {
        try {
          data = JSON.parse(xhr.responseText);
        } catch (_) {
          reject(new Error('The server returned an invalid upload response.'));
          return;
        }
      }

      if (xhr.status < 200 || xhr.status >= 300) {
        const err = new Error(data?.error || `Request failed (${xhr.status})`);
        err.status = xhr.status;
        err.data = data;
        reject(err);
        return;
      }

      resolve(data);
    });

    xhr.addEventListener('error', () => {
      const err = new Error('Unable to reach Community Connect. Check your internet connection and try again.');
      err.status = 0;
      reject(err);
    });

    xhr.addEventListener('abort', () => {
      const err = new Error('The upload was canceled.');
      err.status = 0;
      reject(err);
    });

    xhr.send(formData);
  });
}
