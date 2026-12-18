const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { getDb, withTransaction, nowIso } = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');
const { upload, sanitizeMultipleImages, handleUploadError } = require('../middleware/upload');
const { ALLOWED_CATEGORIES, sanitizeText } = require('../utils/security');
const { createNotification } = require('../utils/notifications');
const { getUploadsDir } = require('../utils/storage');

const router = express.Router();

function getPhotosByProblem(db, problemIds) {
  if (!problemIds.length) return new Map();
  const placeholders = problemIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT id, problem_id, update_id, photo_type, file_path, created_at
       FROM problem_photos
       WHERE problem_id IN (${placeholders})
       ORDER BY id ASC`
    )
    .all(...problemIds);

  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.problem_id)) map.set(row.problem_id, []);
    map.get(row.problem_id).push(row);
  }
  return map;
}

// List active problems (excludes Completed unless include_completed=1)
router.get('/', (req, res, next) => {
  try {
    const db = getDb();
    const search = sanitizeText(req.query.search || '', 120);
    const category = sanitizeText(req.query.category || '', 80);
    const status = sanitizeText(req.query.status || '', 50);
    const location = sanitizeText(req.query.location || '', 120);
    const includeCompleted = req.query.include_completed === '1';

    const where = [];
    const params = [];

    if (!includeCompleted) {
      where.push("p.status != 'Completed'");
    }
    if (category && category !== 'All') {
      where.push('p.category = ?');
      params.push(category);
    }
    if (status && status !== 'All') {
      where.push('p.status = ?');
      params.push(status);
    }
    if (location) {
      where.push('p.location_area LIKE ?');
      params.push(`%${location}%`);
    }
    if (search) {
      where.push('(p.title LIKE ? OR p.description LIKE ? OR p.location_area LIKE ?)');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const rows = db
      .prepare(
        `SELECT p.id, p.title, p.category, p.description, p.location_area, p.status,
                p.reported_by, p.created_at, p.updated_at, p.completed_at,
                u.full_name AS reporter_name,
                (SELECT COUNT(*) FROM volunteers v WHERE v.problem_id = p.id) AS volunteer_count
         FROM problems p
         JOIN users u ON u.id = p.reported_by
         ${whereSql}
         ORDER BY p.updated_at DESC, p.id DESC`
      )
      .all(...params);

    const photosMap = getPhotosByProblem(
      db,
      rows.map((r) => r.id)
    );

    const myReportedProblemIds =
      req.user && rows.length
        ? new Set(
            db
              .prepare(
                `SELECT problem_id FROM community_post_reports
                 WHERE reporter_id = ? AND problem_id IN (${rows.map(() => '?').join(',')})`
              )
              .all(req.user.id, ...rows.map((row) => row.id))
              .map((row) => row.problem_id)
          )
        : new Set();

    let myVolSet = new Map();
    if (req.user && rows.length) {
      const myVols = db
        .prepare('SELECT problem_id, consent_public_name FROM volunteers WHERE user_id = ?')
        .all(req.user.id);
      for (const mv of myVols) {
        myVolSet.set(mv.problem_id, mv.consent_public_name === 1);
      }
    }

    const problems = rows.map((row) => {
      const allPhotos = photosMap.get(row.id) || [];
      const reportPhotos = allPhotos.filter((ph) => ph.photo_type === 'report');
      return {
        ...row,
        report_photos: reportPhotos,
        cover_photo: reportPhotos[0]?.file_path || allPhotos[0]?.file_path || null,
        has_volunteered: myVolSet.has(row.id),
        my_consent_public_name: myVolSet.get(row.id) ?? false,
        is_owner: Boolean(req.user && req.user.id === row.reported_by),
        can_report: Boolean(req.user && req.user.id !== row.reported_by),
        has_reported: myReportedProblemIds.has(row.id),
      };
    });

    const totalReports = db.prepare('SELECT COUNT(*) AS count FROM problems').get().count;
    return res.json({ problems, totalReports });
  } catch (err) {
    return next(err);
  }
});

// Single problem detail (preserves full history across all statuses including Completed)
router.get('/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid problem ID.' });
    }

    const db = getDb();
    const problem = db
      .prepare(
        `SELECT p.*, u.full_name AS reporter_name
         FROM problems p
         JOIN users u ON u.id = p.reported_by
         WHERE p.id = ?`
      )
      .get(id);

    if (!problem) {
      return res.status(404).json({ error: 'Problem report not found.' });
    }

    const photos = db
      .prepare(
        `SELECT id, problem_id, update_id, photo_type, file_path, created_at
         FROM problem_photos WHERE problem_id = ? ORDER BY id ASC`
      )
      .all(id);

    const volunteersAll = db
      .prepare(
        `SELECT v.user_id, v.consent_public_name, v.joined_at, u.full_name, u.role
         FROM volunteers v
         JOIN users u ON u.id = v.user_id
         WHERE v.problem_id = ?
         ORDER BY v.joined_at ASC`
      )
      .all(id);

    const consentedVolunteers = volunteersAll
      .filter((v) => v.consent_public_name === 1)
      .map((v) => ({
        user_id: v.user_id,
        full_name: v.full_name,
        role: v.role,
        joined_at: v.joined_at,
      }));

    const myVolunteerRow = req.user
      ? volunteersAll.find((v) => v.user_id === req.user.id) || null
      : null;
    const isOwner = Boolean(req.user && req.user.id === problem.reported_by);
    const hasReported = Boolean(
      req.user &&
        db
          .prepare('SELECT 1 FROM community_post_reports WHERE problem_id = ? AND reporter_id = ?')
          .get(id, req.user.id)
    );

    const updatesRaw = db
      .prepare(
        `SELECT wu.*,
                sub.full_name AS submitter_name,
                rev.full_name AS reviewer_name
         FROM work_updates wu
         JOIN users sub ON sub.id = wu.submitted_by
         LEFT JOIN users rev ON rev.id = wu.reviewed_by
         WHERE wu.problem_id = ?
         ORDER BY wu.submitted_at DESC, wu.id DESC`
      )
      .all(id);

    const updates = updatesRaw.map((u) => ({
      ...u,
      before_photos: photos.filter((ph) => ph.update_id === u.id && ph.photo_type === 'before'),
      after_photos: photos.filter((ph) => ph.update_id === u.id && ph.photo_type === 'after'),
    }));

    const history = db
      .prepare(
        `SELECT sh.*, u.full_name AS changed_by_name, u.role AS changed_by_role
         FROM status_history sh
         JOIN users u ON u.id = sh.changed_by
         WHERE sh.problem_id = ?
         ORDER BY sh.created_at ASC, sh.id ASC`
      )
      .all(id);

    return res.json({
      problem: {
        ...problem,
        report_photos: photos.filter((ph) => ph.photo_type === 'report'),
        volunteer_count: volunteersAll.length,
        anonymous_volunteer_count: volunteersAll.length - consentedVolunteers.length,
        is_owner: isOwner,
        can_report: Boolean(req.user && !isOwner),
        has_reported: hasReported,
        consented_volunteers: consentedVolunteers,
        has_volunteered: Boolean(myVolunteerRow),
        my_consent_public_name: myVolunteerRow ? myVolunteerRow.consent_public_name === 1 : false,
        updates,
        history,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', requireAuth, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid problem ID.' });
    }

    const outcome = withTransaction((tx) => {
      const problem = tx.prepare('SELECT id, reported_by FROM problems WHERE id = ?').get(id);
      if (!problem) {
        return { status: 404, error: 'Problem report not found.' };
      }
      if (problem.reported_by !== req.user.id) {
        return { status: 403, error: 'Only the original poster can delete this post.' };
      }

      const photos = tx
        .prepare('SELECT file_path FROM problem_photos WHERE problem_id = ?')
        .all(id);

      tx.prepare(
        `DELETE FROM notifications
         WHERE related_problem_id = ?
            OR related_update_id IN (SELECT id FROM work_updates WHERE problem_id = ?)`
      ).run(id, id);
      tx.prepare('DELETE FROM community_post_reports WHERE problem_id = ?').run(id);
      tx.prepare('DELETE FROM problem_photos WHERE problem_id = ?').run(id);
      tx.prepare('DELETE FROM status_history WHERE problem_id = ?').run(id);
      tx.prepare('DELETE FROM volunteers WHERE problem_id = ?').run(id);
      tx.prepare('DELETE FROM work_updates WHERE problem_id = ?').run(id);

      const deleted = tx
        .prepare('DELETE FROM problems WHERE id = ? AND reported_by = ?')
        .run(id, req.user.id);
      if (deleted.changes !== 1) {
        throw new Error('The post could not be deleted.');
      }

      return { photos };
    });

    if (outcome.error) {
      return res.status(outcome.status).json({ error: outcome.error });
    }

    const uploadsDir = path.resolve(getUploadsDir());
    for (const photo of outcome.photos) {
      const filename = path.basename(photo.file_path);
      const photoPath = path.resolve(uploadsDir, filename);
      if (photoPath.startsWith(`${uploadsDir}${path.sep}`)) {
        fs.rmSync(photoPath, { force: true });
      }
    }

    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/report', requireAuth, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid problem ID.' });
    }

    const outcome = withTransaction((tx) => {
      const problem = tx.prepare('SELECT reported_by FROM problems WHERE id = ?').get(id);
      if (!problem) {
        return { status: 404, error: 'Problem report not found.' };
      }
      if (problem.reported_by === req.user.id) {
        return { status: 403, error: 'You cannot report your own post.' };
      }

      const existing = tx
        .prepare('SELECT id FROM community_post_reports WHERE problem_id = ? AND reporter_id = ?')
        .get(id, req.user.id);
      if (existing) {
        return { status: 409, error: 'You have already reported this post.' };
      }

      tx.prepare(
        'INSERT INTO community_post_reports (problem_id, reporter_id, created_at) VALUES (?, ?, ?)'
      ).run(id, req.user.id, nowIso());
      return { status: 201 };
    });

    if (outcome.error) {
      return res.status(outcome.status).json({ error: outcome.error });
    }
    return res.status(201).json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

// Report a new problem with optional multiple photos (up to 5)
router.post('/', requireAuth, upload.array('photos', 5), handleUploadError, async (req, res, next) => {
  try {
    const title = sanitizeText(req.body.title, 140);
    const category = sanitizeText(req.body.category, 80);
    const description = sanitizeText(req.body.description, 2500);
    const locationArea = sanitizeText(req.body.location_area, 180);
    const needsVolunteers = req.body.needs_volunteers === 'true' || req.body.needs_volunteers === '1';

    if (!title || title.length < 5) {
      return res.status(400).json({ error: 'Please provide a clear problem title (at least 5 characters).' });
    }
    if (!ALLOWED_CATEGORIES.includes(category)) {
      return res.status(400).json({ error: 'Please select a valid problem category.' });
    }
    if (!description || description.length < 15) {
      return res.status(400).json({ error: 'Please describe the problem (at least 15 characters).' });
    }
    if (!locationArea || locationArea.length < 3) {
      return res.status(400).json({ error: 'Please provide the general neighborhood or street area.' });
    }

    const savedPaths = await sanitizeMultipleImages(req.files, 'report');
    const initialStatus = needsVolunteers ? 'Volunteer Needed' : 'Reported';
    const now = nowIso();

    const problemId = withTransaction((tx) => {
      const info = tx
        .prepare(
          `INSERT INTO problems (title, category, description, location_area, status, reported_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(title, category, description, locationArea, initialStatus, req.user.id, now, now);

      const newId = Number(info.lastInsertRowid);

      const insertPhoto = tx.prepare(
        `INSERT INTO problem_photos (problem_id, update_id, photo_type, file_path, uploaded_by, created_at)
         VALUES (?, NULL, 'report', ?, ?, ?)`
      );
      for (const filePath of savedPaths) {
        insertPhoto.run(newId, filePath, req.user.id, now);
      }

      tx.prepare(
        `INSERT INTO status_history (problem_id, from_status, to_status, changed_by, note, created_at)
         VALUES (?, NULL, ?, ?, ?, ?)`
      ).run(
        newId,
        initialStatus,
        req.user.id,
        needsVolunteers ? 'Reported and opened for volunteers' : 'Initial problem report submitted',
        now
      );

      return newId;
    });

    return res.status(201).json({
      id: problemId,
      status: initialStatus,
      photos_uploaded: savedPaths.length,
    });
  } catch (err) {
    return next(err);
  }
});

// Volunteer to solve a problem (transitions Reported / Volunteer Needed -> In Progress)
router.post('/:id/volunteer', requireAuth, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid problem ID.' });
    }

    const consentPublicName = req.body.consent_public_name === true || req.body.consent_public_name === 'true' || req.body.consent_public_name === 1 ? 1 : 0;
    const now = nowIso();

    const outcome = withTransaction((tx) => {
      const problem = tx.prepare('SELECT * FROM problems WHERE id = ?').get(id);
      if (!problem) {
        return { status: 404, error: 'Problem report not found.' };
      }
      if (problem.status === 'Completed') {
        return { status: 400, error: 'This problem has already been completed and archived.' };
      }
      if (problem.status === 'Submitted for Verification') {
        return { status: 400, error: 'This problem is currently awaiting verification.' };
      }

      const existing = tx
        .prepare('SELECT id FROM volunteers WHERE problem_id = ? AND user_id = ?')
        .get(id, req.user.id);
      if (existing) {
        return { status: 409, error: 'You have already volunteered for this problem.' };
      }

      tx.prepare(
        `INSERT INTO volunteers (problem_id, user_id, consent_public_name, joined_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(id, req.user.id, consentPublicName, now, now);

      let newStatus = problem.status;
      if (problem.status === 'Reported' || problem.status === 'Volunteer Needed') {
        newStatus = 'In Progress';
        tx.prepare('UPDATE problems SET status = ?, updated_at = ? WHERE id = ?').run(newStatus, now, id);
        tx.prepare(
          `INSERT INTO status_history (problem_id, from_status, to_status, changed_by, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(id, problem.status, newStatus, req.user.id, `${req.user.full_name} volunteered to help`, now);
      } else {
        tx.prepare('UPDATE problems SET updated_at = ? WHERE id = ?').run(now, id);
      }

      if (problem.reported_by !== req.user.id) {
        createNotification(tx, {
          userId: problem.reported_by,
          type: 'volunteer_joined',
          title: 'A volunteer joined your report',
          message: `${req.user.full_name} volunteered to help resolve "${problem.title}".`,
          problemId: id,
        });
      }

      return { status: 201, problemStatus: newStatus };
    });

    if (outcome.error) {
      return res.status(outcome.status).json({ error: outcome.error });
    }
    return res.status(201).json({
      ok: true,
      problem_status: outcome.problemStatus,
      consent_public_name: consentPublicName === 1,
    });
  } catch (err) {
    return next(err);
  }
});

// Volunteer updates or withdraws their public recognition consent for a problem
router.patch('/:id/consent', requireAuth, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid problem ID.' });
    }
    const consent = req.body.consent_public_name === true || req.body.consent_public_name === 'true' || req.body.consent_public_name === 1 ? 1 : 0;
    const now = nowIso();

    const db = getDb();
    const result = db
      .prepare(
        `UPDATE volunteers SET consent_public_name = ?, updated_at = ?
         WHERE problem_id = ? AND user_id = ?`
      )
      .run(consent, now, id, req.user.id);

    if (result.changes === 0) {
      return res.status(404).json({ error: 'You are not registered as a volunteer on this problem.' });
    }

    return res.json({ ok: true, consent_public_name: consent === 1 });
  } catch (err) {
    return next(err);
  }
});

// Admin triage: move Reported -> Volunteer Needed, or reopen Rejected -> Volunteer Needed / In Progress
router.patch('/:id/status', requireRole('Admin'), (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const targetStatus = sanitizeText(req.body.status, 50);
    const note = sanitizeText(req.body.note || '', 400);

    const allowedTargets = new Set(['Volunteer Needed', 'In Progress', 'Rejected']);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid problem ID.' });
    }
    if (!allowedTargets.has(targetStatus)) {
      return res.status(400).json({
        error: 'Admin status triage only supports Volunteer Needed, In Progress, or Rejected. Completion requires verifying a submitted work update.',
      });
    }

    const now = nowIso();
    const outcome = withTransaction((tx) => {
      const problem = tx.prepare('SELECT * FROM problems WHERE id = ?').get(id);
      if (!problem) {
        return { status: 404, error: 'Problem report not found.' };
      }
      if (problem.status === 'Completed') {
        return { status: 400, error: 'Completed achievements cannot be reverted.' };
      }
      if (problem.status === targetStatus) {
        return { status: 400, error: `Problem is already in status "${targetStatus}".` };
      }

      tx.prepare('UPDATE problems SET status = ?, updated_at = ? WHERE id = ?').run(targetStatus, now, id);
      tx.prepare(
        `INSERT INTO status_history (problem_id, from_status, to_status, changed_by, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(id, problem.status, targetStatus, req.user.id, note || `Status updated by Admin`, now);

      return { status: 200, newStatus: targetStatus };
    });

    if (outcome.error) {
      return res.status(outcome.status).json({ error: outcome.error });
    }
    return res.json({ ok: true, status: outcome.newStatus });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
