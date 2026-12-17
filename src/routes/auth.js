const express = require('express');
const { getDb, nowIso } = require('../db/database');
const { hashPassword, verifyPassword, generateSessionId, sanitizeText } = require('../utils/security');
const {
  SESSION_TTL_MS,
  getAllowedOrigins,
  setSessionCookie,
  clearSessionCookie,
} = require('../middleware/auth');

const router = express.Router();

const SELF_SIGNUP_ROLES = new Set(['Community Member', 'Volunteer']);

router.post('/register', (req, res, next) => {
  try {
    const fullName = sanitizeText(req.body.full_name, 120);
    const email = sanitizeText(req.body.email, 180).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const requestedRole = sanitizeText(req.body.role || 'Community Member', 40);

    if (!fullName || fullName.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }

    // Security: public registration only allows Community Member or Volunteer, never Admin/verifier
    const role = SELF_SIGNUP_ROLES.has(requestedRole) ? requestedRole : 'Community Member';

    const db = getDb();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const now = nowIso();
    const passwordHash = hashPassword(password);
    const result = db
      .prepare(
        `INSERT INTO users (full_name, email, password_hash, role, is_verifier, created_at)
         VALUES (?, ?, ?, ?, 0, ?)`
      )
      .run(fullName, email, passwordHash, role, now);

    const userId = Number(result.lastInsertRowid);
    const sessionId = generateSessionId();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    db.prepare('INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(
      sessionId,
      userId,
      expiresAt,
      now
    );

    setSessionCookie(res, sessionId, req);
    const isCrossOrigin =
      Boolean(req.headers.origin) && getAllowedOrigins().includes(req.headers.origin);
    return res.status(201).json({
      ...(isCrossOrigin ? { sessionToken: sessionId } : {}),
      user: {
        id: userId,
        full_name: fullName,
        email,
        role,
        is_verifier: false,
        can_verify: false,
        created_at: now,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', (req, res, next) => {
  try {
    const email = sanitizeText(req.body.email, 180).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const db = getDb();
    const user = db
      .prepare(
        `SELECT id, full_name, email, password_hash, role, is_verifier, created_at
         FROM users WHERE email = ?`
      )
      .get(email);

    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const now = nowIso();
    const sessionId = generateSessionId();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    db.prepare('INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(
      sessionId,
      user.id,
      expiresAt,
      now
    );

    setSessionCookie(res, sessionId, req);
    const isCrossOrigin =
      Boolean(req.headers.origin) && getAllowedOrigins().includes(req.headers.origin);
    return res.json({
      ...(isCrossOrigin ? { sessionToken: sessionId } : {}),
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        role: user.role,
        is_verifier: user.is_verifier === 1,
        can_verify: user.role === 'Admin' || user.is_verifier === 1,
        created_at: user.created_at,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', (req, res, next) => {
  try {
    if (req.sessionId) {
      getDb().prepare('DELETE FROM sessions WHERE id = ?').run(req.sessionId);
    }
    clearSessionCookie(res, req);
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', (req, res, next) => {
  try {
    if (!req.user) {
      return res.json({ user: null, unreadNotifications: 0 });
    }
    const row = getDb()
      .prepare('SELECT COUNT(*) AS unread FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(req.user.id);
    return res.json({
      user: req.user,
      unreadNotifications: row ? row.unread : 0,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
