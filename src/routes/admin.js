const express = require('express');
const { getDb } = require('../db/database');
const { requireRole } = require('../middleware/auth');
const { ALLOWED_ROLES, sanitizeText } = require('../utils/security');

const router = express.Router();

router.get('/users', requireRole('Admin'), (_req, res, next) => {
  try {
    const users = getDb()
      .prepare(
        `SELECT id, full_name, email, role, is_verifier, created_at
         FROM users
         ORDER BY created_at ASC, id ASC`
      )
      .all()
      .map((u) => ({
        ...u,
        is_verifier: u.is_verifier === 1,
        can_verify: u.role === 'Admin' || u.is_verifier === 1,
      }));
    return res.json({ users });
  } catch (err) {
    return next(err);
  }
});

router.patch('/users/:id', requireRole('Admin'), (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    const db = getDb();
    const target = db.prepare('SELECT id, role, is_verifier FROM users WHERE id = ?').get(targetId);
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const nextRole = req.body.role !== undefined ? sanitizeText(req.body.role, 40) : target.role;
    if (!ALLOWED_ROLES.includes(nextRole)) {
      return res.status(400).json({ error: 'Invalid role selected.' });
    }

    if (targetId === req.user.id && nextRole !== 'Admin') {
      return res.status(400).json({ error: 'You cannot remove your own Admin role.' });
    }

    const nextVerifier =
      nextRole === 'Admin'
        ? 1
        : req.body.is_verifier !== undefined
        ? req.body.is_verifier
          ? 1
          : 0
        : target.is_verifier;

    db.prepare('UPDATE users SET role = ?, is_verifier = ? WHERE id = ?').run(
      nextRole,
      nextVerifier,
      targetId
    );

    return res.json({
      ok: true,
      user: {
        id: targetId,
        role: nextRole,
        is_verifier: nextVerifier === 1,
        can_verify: nextRole === 'Admin' || nextVerifier === 1,
      },
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
