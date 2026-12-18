const express = require('express');
const { getDb } = require('../db/database');

const router = express.Router();

router.get('/', (req, res, next) => {
  try {
    const db = getDb();

    const activeProblems = db
      .prepare("SELECT COUNT(*) AS count FROM problems WHERE status != 'Completed'")
      .get().count;
    const completedAchievements = db
      .prepare("SELECT COUNT(*) AS count FROM problems WHERE status = 'Completed'")
      .get().count;
    const pendingVerification = db
      .prepare("SELECT COUNT(*) AS count FROM problems WHERE status = 'Submitted for Verification'")
      .get().count;
    const totalReports = db.prepare('SELECT COUNT(*) AS count FROM problems').get().count;
    const volunteersInvolved = db
      .prepare('SELECT COUNT(DISTINCT user_id) AS count FROM volunteers')
      .get().count;
    const communityActivities =
      totalReports +
      db.prepare('SELECT COUNT(*) AS count FROM volunteers').get().count +
      db.prepare('SELECT COUNT(*) AS count FROM work_updates').get().count +
      db.prepare('SELECT COUNT(*) AS count FROM status_history').get().count;

    const recentProblems = db
      .prepare(
        `SELECT p.id, p.title, p.category, p.description, p.location_area, p.status,
                p.reported_by,
                p.created_at, p.updated_at, u.full_name AS reporter_name,
                (SELECT COUNT(*) FROM volunteers v WHERE v.problem_id = p.id) AS volunteer_count,
                (SELECT pp.file_path FROM problem_photos pp WHERE pp.problem_id = p.id AND pp.photo_type = 'report' ORDER BY pp.id ASC LIMIT 1) AS cover_photo
         FROM problems p
         JOIN users u ON u.id = p.reported_by
         WHERE p.status != 'Completed'
         ORDER BY p.created_at DESC
         LIMIT 4`
      )
      .all();

    const myReportedProblemIds =
      req.user && recentProblems.length
        ? new Set(
            db
              .prepare(
                `SELECT problem_id FROM community_post_reports
                 WHERE reporter_id = ? AND problem_id IN (${recentProblems.map(() => '?').join(',')})`
              )
              .all(req.user.id, ...recentProblems.map((problem) => problem.id))
              .map((row) => row.problem_id)
          )
        : new Set();
    const recentProblemsWithActions = recentProblems.map((problem) => ({
      ...problem,
      is_owner: Boolean(req.user && req.user.id === problem.reported_by),
      can_report: Boolean(req.user && req.user.id !== problem.reported_by),
      has_reported: myReportedProblemIds.has(problem.id),
    }));

    const recentAchievements = db
      .prepare(
        `SELECT p.id, p.title, p.category, p.location_area, p.completed_at,
                wu.id AS update_id, wu.work_completed, wu.completion_date, wu.participant_count,
                (SELECT pp.file_path FROM problem_photos pp WHERE pp.update_id = wu.id AND pp.photo_type = 'before' ORDER BY pp.id ASC LIMIT 1) AS before_photo,
                (SELECT pp.file_path FROM problem_photos pp WHERE pp.update_id = wu.id AND pp.photo_type = 'after' ORDER BY pp.id ASC LIMIT 1) AS after_photo
         FROM problems p
         JOIN work_updates wu ON wu.problem_id = p.id AND wu.verification_status = 'Approved'
         WHERE p.status = 'Completed'
         ORDER BY p.completed_at DESC, wu.reviewed_at DESC
         LIMIT 3`
      )
      .all();

    return res.json({
      stats: {
        activeProblems,
        completedAchievements,
        pendingVerification,
        totalReports,
        volunteersInvolved,
        communityActivities,
      },
      recentProblems: recentProblemsWithActions,
      recentAchievements,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
