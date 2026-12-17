const STORAGE_KEY = 'cc_api_base_url';
const SESSION_TOKEN_KEY = 'cc_session_token';

function normalizeBaseUrl(raw) {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch (_) {
    return '';
  }
}

export function getApiBaseUrl() {
  if (window.CC_CONFIG && typeof window.CC_CONFIG.apiBaseUrl === 'string') {
    const fromGlobal = normalizeBaseUrl(window.CC_CONFIG.apiBaseUrl);
    if (fromGlobal) return fromGlobal;
  }
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const fromStorage = normalizeBaseUrl(saved);
      if (fromStorage) return fromStorage;
    }
  } catch (_) {
    // ignore storage restriction
  }
  const meta = document.querySelector('meta[name="cc-api-base"]');
  if (meta) {
    const fromMeta = normalizeBaseUrl(meta.getAttribute('content'));
    if (fromMeta) return fromMeta;
  }
  return '';
}

export function setApiBaseUrl(url) {
  const normalized = normalizeBaseUrl(url);
  try {
    if (normalized) {
      window.localStorage.setItem(STORAGE_KEY, normalized);
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    window.localStorage.removeItem(SESSION_TOKEN_KEY);
  } catch (_) {
    // ignore storage restriction
  }
  return normalized;
}

export function getCrossOriginSessionToken() {
  if (!getApiBaseUrl()) return '';
  try {
    return window.localStorage.getItem(SESSION_TOKEN_KEY) || '';
  } catch (_) {
    return '';
  }
}

export function setCrossOriginSessionToken(token) {
  try {
    if (token && getApiBaseUrl()) {
      window.localStorage.setItem(SESSION_TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(SESSION_TOKEN_KEY);
    }
  } catch (_) {
    // ignore storage restriction
  }
}

export function applyApiBaseFromQuery() {
  try {
    const params = new URLSearchParams(window.location.search);
    const apiParam = params.get('api');
    if (apiParam) {
      setApiBaseUrl(apiParam);
    }
  } catch (_) {
    // ignore malformed query
  }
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
