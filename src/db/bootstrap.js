const fs = require('node:fs');
const path = require('node:path');
const { getDb, nowIso, withTransaction } = require('./database');
const { hashPassword, verifyPassword } = require('../utils/security');

const LEGACY_SAMPLE_USER_EMAILS = [
  'admin@community.local',
  'member@community.local',
  'verifier@community.local',
  'volunteer@community.local',
];

const LEGACY_SAMPLE_PROBLEM_TITLES = [
  'Greenbelt Footbridge Debris & Drainage Clearing',
  'Elm & 4th Street Storm Drain Clearing & Valve Gasket Fix',
  'Senior Center Courtyard Bench Refinishing & Ramp Rail Tightening',
  'Riverside Park Trailhead Overflowing Recycling & Litter Bins',
  'Temporary Cones & Gravel Patch Needed at Maple Crosswalk Dip',
  'Dim & Flickering Walkways Lights on Cedar Footpath',
];

const LEGACY_SAMPLE_UPLOADS = [
  'seed-drain-after.png',
  'seed-drain-before.png',
  'seed-garbage-before.png',
  'seed-light-before.png',
  'seed-road-before.png',
  'seed-senior-after.png',
  'seed-senior-before.png',
  'seed-trail-after.png',
  'seed-trail-before.png',
];

function inClause(values) {
  return `(${values.map(() => '?').join(', ')})`;
}

function removeLegacySampleData(uploadsDir) {
  const db = getDb();
  if (db.prepare('PRAGMA user_version').get().user_version >= 1) return;

  const sampleUserIds = db
    .prepare(`SELECT id FROM users WHERE email IN ${inClause(LEGACY_SAMPLE_USER_EMAILS)}`)
    .all(...LEGACY_SAMPLE_USER_EMAILS)
    .map((row) => row.id);
  const sampleProblemIds = db
    .prepare(`SELECT id FROM problems WHERE title IN ${inClause(LEGACY_SAMPLE_PROBLEM_TITLES)}`)
    .all(...LEGACY_SAMPLE_PROBLEM_TITLES)
    .map((row) => row.id);
  const sampleUpdateIds = sampleProblemIds.length
    ? db
        .prepare(`SELECT id FROM work_updates WHERE problem_id IN ${inClause(sampleProblemIds)}`)
        .all(...sampleProblemIds)
        .map((row) => row.id)
    : [];

  withTransaction((tx) => {
    const notificationFilters = [];
    const notificationParams = [];
    if (sampleProblemIds.length) {
      notificationFilters.push(`related_problem_id IN ${inClause(sampleProblemIds)}`);
      notificationParams.push(...sampleProblemIds);
    }
    if (sampleUpdateIds.length) {
      notificationFilters.push(`related_update_id IN ${inClause(sampleUpdateIds)}`);
      notificationParams.push(...sampleUpdateIds);
    }
    if (sampleUserIds.length) {
      notificationFilters.push(`user_id IN ${inClause(sampleUserIds)}`);
      notificationParams.push(...sampleUserIds);
    }
    if (notificationFilters.length) {
      tx.prepare(`DELETE FROM notifications WHERE ${notificationFilters.join(' OR ')}`).run(
        ...notificationParams
      );
    }

    if (sampleProblemIds.length) {
      const problemList = inClause(sampleProblemIds);
      tx.prepare(`DELETE FROM problem_photos WHERE problem_id IN ${problemList}`).run(
        ...sampleProblemIds
      );
      tx.prepare(`DELETE FROM status_history WHERE problem_id IN ${problemList}`).run(
        ...sampleProblemIds
      );
      tx.prepare(`DELETE FROM volunteers WHERE problem_id IN ${problemList}`).run(
        ...sampleProblemIds
      );
      tx.prepare(`DELETE FROM work_updates WHERE problem_id IN ${problemList}`).run(
        ...sampleProblemIds
      );
      tx.prepare(`DELETE FROM problems WHERE id IN ${problemList}`).run(...sampleProblemIds);
    }

    if (sampleUserIds.length) {
      tx.prepare(`DELETE FROM sessions WHERE user_id IN ${inClause(sampleUserIds)}`).run(
        ...sampleUserIds
      );
      const remainingReferences = tx.prepare(
        `SELECT
           (SELECT COUNT(*) FROM problems WHERE reported_by = ?) +
           (SELECT COUNT(*) FROM volunteers WHERE user_id = ?) +
           (SELECT COUNT(*) FROM work_updates WHERE submitted_by = ? OR reviewed_by = ?) +
           (SELECT COUNT(*) FROM problem_photos WHERE uploaded_by = ?) +
           (SELECT COUNT(*) FROM status_history WHERE changed_by = ?) AS count`
      );
      const deleteUser = tx.prepare('DELETE FROM users WHERE id = ?');
      for (const userId of sampleUserIds) {
        const { count } = remainingReferences.get(
          userId,
          userId,
          userId,
          userId,
          userId,
          userId
        );
        if (count === 0) deleteUser.run(userId);
      }
    }
  });

  for (const filename of LEGACY_SAMPLE_UPLOADS) {
    fs.rmSync(path.join(uploadsDir, filename), { force: true });
  }
  db.exec('PRAGMA user_version = 1');
}

function bootstrapAdminAccount() {
  if (process.env.NODE_ENV !== 'production') return;

  const adminEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail) || adminPassword.length < 12) {
    console.warn(
      'Production admin bootstrap skipped: set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters in the service environment.'
    );
    return;
  }

  const db = getDb();
  const admin = db.prepare('SELECT id, password_hash FROM users WHERE email = ?').get(adminEmail);
  if (admin) {
    if (!verifyPassword(adminPassword, admin.password_hash)) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(admin.id);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
        hashPassword(adminPassword),
        admin.id
      );
    }
    db.prepare("UPDATE users SET role = 'Admin', is_verifier = 1 WHERE id = ?").run(admin.id);
  } else {
    db.prepare(
      `INSERT INTO users (full_name, email, password_hash, role, is_verifier, created_at)
       VALUES (?, ?, ?, 'Admin', 1, ?)`
    ).run('Community Administrator', adminEmail, hashPassword(adminPassword), nowIso());
  }
}

function bootstrapCommunityDatabase(uploadsDir) {
  removeLegacySampleData(uploadsDir);
  bootstrapAdminAccount();
}

module.exports = { bootstrapCommunityDatabase };
