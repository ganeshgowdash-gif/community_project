const express = require('express');
const { getDb } = require('../db/database');
const { sanitizeText } = require('../utils/security');

const router = express.Router();

router.get('/', (req, res, next) => {
  try {
    const db = getDb();
    const search = sanitizeText(req.query.search || '', 120);
    const category = sanitizeText(req.query.category || '', 80);
    const location = sanitizeText(req.query.location || '', 120);
    const dateFrom = sanitizeText(req.query.date_from || '', 20);
    const dateTo = sanitizeText(req.query.date_to || '', 20);

    const where = ["p.status = 'Completed'", "wu.verification_status = 'Approved'"];
    const params = [];

    if (category && category !== 'All') {
      where.push('p.category = ?');
      params.push(category);
    }
    if (location) {
      where.push('(wu.location_area LIKE ? OR p.location_area LIKE ?)');
      params.push(`%${location}%`, `%${location}%`);
    }
    if (dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
      where.push('wu.completion_date >= ?');
      params.push(dateFrom);
    }
    if (dateTo && /^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      where.push('wu.completion_date <= ?');
      params.push(dateTo);
    }
    if (search) {
      where.push(
        '(p.title LIKE ? OR wu.work_completed LIKE ? OR wu.solution_description LIKE ? OR wu.location_area LIKE ?)'
      );
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }

    const rows = db
      .prepare(
        `SELECT p.id AS problem_id, p.title, p.category, p.description AS original_description,
                p.location_area AS original_location, p.created_at AS reported_at, p.completed_at,
                rep.full_name AS reporter_name,
                wu.id AS update_id, wu.work_completed, wu.solution_description,
                wu.completion_date, wu.location_area, wu.participant_count, wu.volunteer_message,
                wu.submitted_at, wu.reviewed_at,
                sub.full_name AS submitter_name,
                rev.full_name AS reviewer_name
         FROM problems p
         JOIN work_updates wu ON wu.problem_id = p.id AND wu.verification_status = 'Approved'
         JOIN users rep ON rep.id = p.reported_by
         JOIN users sub ON sub.id = wu.submitted_by
         LEFT JOIN users rev ON rev.id = wu.reviewed_by
         WHERE ${where.join(' AND ')}
         ORDER BY wu.completion_date DESC, p.completed_at DESC`
      )
      .all(...params);

    if (!rows.length) {
      return res.json({ achievements: [] });
    }

    const problemIds = rows.map((r) => r.problem_id);
    const updateIds = rows.map((r) => r.update_id);

    const photoPlaceholders = updateIds.map(() => '?').join(',');
    const photos = db
      .prepare(
        `SELECT id, problem_id, update_id, photo_type, file_path
         FROM problem_photos
         WHERE update_id IN (${photoPlaceholders})
         ORDER BY id ASC`
      )
      .all(...updateIds);

    const volPlaceholders = problemIds.map(() => '?').join(',');
    const volunteers = db
      .prepare(
        `SELECT v.problem_id, v.consent_public_name, u.full_name
         FROM volunteers v
         JOIN users u ON u.id = v.user_id
         WHERE v.problem_id IN (${volPlaceholders})
         ORDER BY v.joined_at ASC`
      )
      .all(...problemIds);

    const photosByUpdate = new Map();
    for (const ph of photos) {
      if (!photosByUpdate.has(ph.update_id)) photosByUpdate.set(ph.update_id, []);
      photosByUpdate.get(ph.update_id).push(ph);
    }

    const volsByProblem = new Map();
    for (const v of volunteers) {
      if (!volsByProblem.has(v.problem_id)) volsByProblem.set(v.problem_id, []);
      volsByProblem.get(v.problem_id).push(v);
    }

    const achievements = rows.map((row) => {
      const updatePhotos = photosByUpdate.get(row.update_id) || [];
      const probVols = volsByProblem.get(row.problem_id) || [];
      const namedVolunteers = probVols
        .filter((v) => v.consent_public_name === 1)
        .map((v) => v.full_name);

      return {
        ...row,
        before_photos: updatePhotos.filter((ph) => ph.photo_type === 'before'),
        after_photos: updatePhotos.filter((ph) => ph.photo_type === 'after'),
        named_volunteers: namedVolunteers,
        anonymous_count: Math.max(0, row.participant_count - namedVolunteers.length),
      };
    });

    return res.json({ achievements });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
