const { getDb, nowIso } = require('../db/database');
const { parseCookies } = require('../utils/security');

const SESSION_COOKIE_NAME = 'cc_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function attachUser(req, _res, next) {
  try {
    const cookies = parseCookies(req.headers.cookie);
    let sessionId = cookies[SESSION_COOKIE_NAME];
    if (!sessionId && typeof req.headers.authorization === 'string') {
      const authHeader = req.headers.authorization.trim();
      if (authHeader.toLowerCase().startsWith('bearer ')) {
        sessionId = authHeader.slice(7).trim();
      }
    }
    if (!sessionId) {
      req.user = null;
      return next();
    }

    const db = getDb();
    const row = db
      .prepare(
        `SELECT s.id AS session_id, s.expires_at,
                u.id, u.full_name, u.email, u.role, u.is_verifier, u.created_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.id = ?`
      )
      .get(sessionId);

    if (!row || row.expires_at <= nowIso()) {
      if (row) {
        db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
      }
      req.user = null;
      return next();
    }

    req.sessionId = row.session_id;
    req.user = {
      id: row.id,
      full_name: row.full_name,
      email: row.email,
      role: row.role,
      is_verifier: row.is_verifier === 1,
      can_verify: row.role === 'Admin' || row.is_verifier === 1,
      created_at: row.created_at,
    };
    return next();
  } catch (err) {
    return next(err);
  }
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }
  return next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required. Please log in.' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    return next();
  };
}

function requireVerifier(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }
  if (!req.user.can_verify) {
    return res.status(403).json({ error: 'Only Admins or authorized verifiers can review submissions.' });
  }
  return next();
}

function getAllowedOrigins() {
  const raw = process.env.FRONTEND_ORIGIN || '';
  const origins = [];
  for (const entry of raw.split(',')) {
    const trimmed = entry.trim().replace(/\/+$/, '');
    if (!trimmed) continue;
    try {
      origins.push(new URL(trimmed).origin);
    } catch (_) {
      origins.push(trimmed);
    }
  }
  return [...new Set(origins)];
}

function verifySameOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }
  const origin = req.headers.origin;
  if (origin) {
    const allowedOrigins = getAllowedOrigins();
    if (allowedOrigins.includes(origin)) {
      return next();
    }
    const host = req.headers.host;
    try {
      const parsed = new URL(origin);
      if (host && parsed.host !== host) {
        return res.status(403).json({ error: 'Cross-origin state-changing requests are blocked.' });
      }
    } catch (_) {
      return res.status(403).json({ error: 'Invalid request origin.' });
    }
  }
  return next();
}

function getCookieFlags(req) {
  const allowed = getAllowedOrigins();
  const hasHttpsFrontend = allowed.some((o) => o.startsWith('https://'));
  const isHttpsRequest = Boolean(req && (req.secure || req.headers['x-forwarded-proto'] === 'https'));
  if (hasHttpsFrontend || (process.env.NODE_ENV === 'production' && isHttpsRequest)) {
    return 'SameSite=None; Secure';
  }
  return 'SameSite=Lax';
}

function setSessionCookie(res, sessionId, req) {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionId)}; Path=/; HttpOnly; ${getCookieFlags(req)}; Max-Age=${maxAge}`
  );
}

function clearSessionCookie(res, req) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; ${getCookieFlags(req)}; Max-Age=0`
  );
}

module.exports = {
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  getAllowedOrigins,
  attachUser,
  requireAuth,
  requireRole,
  requireVerifier,
  verifySameOrigin,
  setSessionCookie,
  clearSessionCookie,
};
