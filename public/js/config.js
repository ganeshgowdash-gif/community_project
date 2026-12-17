const STORAGE_KEY = 'cc_api_base_url';

export function getApiBaseUrl() {
  if (window.CC_CONFIG && typeof window.CC_CONFIG.apiBaseUrl === 'string') {
    return window.CC_CONFIG.apiBaseUrl.trim().replace(/\/+$/, '');
  }
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved ? saved.trim().replace(/\/+$/, '') : '';
  } catch (_) {
    return '';
  }
}

export function setApiBaseUrl(url) {
  const normalized = String(url || '').trim().replace(/\/+$/, '');
  try {
    if (normalized) {
      window.localStorage.setItem(STORAGE_KEY, normalized);
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch (_) {
    // ignore storage restriction
  }
  return normalized;
}

export function resolveApiUrl(path) {
  if (!path) return path;
  if (/^https?:\/\//i.test(path)) return path;
  const base = getApiBaseUrl();
  if (base) {
    return `${base}${path.startsWith('/') ? path : `/${path}`}`;
  }
  return path;
}

export function resolveAssetUrl(assetPath) {
  if (!assetPath) return '';
  if (/^(https?:|data:|blob:)/i.test(assetPath)) return assetPath;
  const base = getApiBaseUrl();
  const normalized = assetPath.startsWith('/') ? assetPath : `/${assetPath}`;
  if (base) {
    return `${base}${normalized}`;
  }
  if (window.location.pathname.includes('/public/')) {
    return `..${normalized}`;
  }
  return `.${normalized}`;
}
