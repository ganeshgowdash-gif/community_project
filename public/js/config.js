export function resolveApiUrl(path) {
  return path;
}

export function resolveAssetUrl(assetPath) {
  if (!assetPath) return '';
  if (/^(https?:|data:|blob:)/i.test(assetPath)) return assetPath;
  return assetPath.startsWith('/') ? assetPath : `/${assetPath}`;
}
