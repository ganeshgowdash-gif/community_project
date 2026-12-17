const express = require('express');
const { getDb } = require('../db/database');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/', requireAuth, (req, res, next) => {
  try {
    const db = getDb();
    const userId = req.user.id;

    const reported = db
      .prepare(
        `SELECT p.id, p.title, p.category, p.location_area, p.status, p.created_at, p.updated_at,
                (SELECT COUNT(*) FROM volunteers v WHERE v.problem_id = p.id) AS volunteer_count,
                (SELECT pp.file_path FROM problem_photos pp WHERE pp.problem_id = p.id AND pp.photo_type = 'report' ORDER BY pp.id ASC LIMIT 1) AS cover_photo
         FROM problems p
         WHERE p.reported_by = ?
         ORDER BY p.created_at DESC`
      )
      .all(userId);

    const volunteered = db
      .prepare(
        `SELECT p.id, p.title, p.category, p.location_area, p.status, p.completed_at,
                v.consent_public_name, v.joined_at,
                (SELECT pp.file_path FROM problem_photos pp WHERE pp.problem_id = p.id AND pp.photo_type = 'report' ORDER BY pp.id ASC LIMIT 1) AS cover_photo
         FROM volunteers v
         JOIN problems p ON p.id = v.problem_id
         WHERE v.user_id = ?
         ORDER BY v.joined_at DESC`
      )
      .all(userId)
      .map((row) => ({
        ...row,
        consent_public_name: row.consent_public_name === 1,
      }));

    const updates = db
      .prepare(
        `SELECT wu.id, wu.problem_id, wu.work_completed, wu.completion_date,
                wu.participant_count, wu.verification_status, wu.review_note,
                wu.submitted_at, wu.reviewed_at,
                p.title AS problem_title, p.status AS problem_status,
                rev.full_name AS reviewer_name
         FROM work_updates wu
         JOIN problems p ON p.id = wu.problem_id
         LEFT JOIN users rev ON rev.id = wu.reviewed_by
         WHERE wu.submitted_by = ?
         ORDER BY wu.submitted_at DESC`
      )
      .all(userId);

    const achievements = db
      .prepare(
        `SELECT DISTINCT p.id, p.title, p.category, p.location_area, p.completed_at,
                wu.work_completed, wu.completion_date,
                v.consent_public_name
         FROM problems p
         JOIN work_updates wu ON wu.problem_id = p.id AND wu.verification_status = 'Approved'
         LEFT JOIN volunteers v ON v.problem_id = p.id AND v.user_id = ?
         WHERE p.status = 'Completed'
           AND (v.user_id = ? OR wu.submitted_by = ?)
         ORDER BY p.completed_at DESC`
      )
      .all(userId, userId, userId)
      .map((row) => ({
        ...row,
        consent_public_name: row.consent_public_name === 1,
      }));

    return res.json({
      reported,
      volunteered,
      updates,
      achievements,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
