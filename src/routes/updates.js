const express = require('express');
const { getDb, withTransaction, nowIso } = require('../db/database');
const { requireAuth, requireVerifier } = require('../middleware/auth');
const { upload, sanitizeMultipleImages, handleUploadError } = require('../middleware/upload');
const { sanitizeText } = require('../utils/security');
const { notifyUsers } = require('../utils/notifications');

const router = express.Router();

// Participating volunteer submits a completion update with multiple before & after photos
router.post(
  '/problems/:id/updates',
  requireAuth,
  upload.fields([
    { name: 'before_photos', maxCount: 6 },
    { name: 'after_photos', maxCount: 6 },
  ]),
  handleUploadError,
  async (req, res, next) => {
    try {
      const problemId = Number(req.params.id);
      if (!Number.isInteger(problemId) || problemId <= 0) {
        return res.status(400).json({ error: 'Invalid problem ID.' });
      }

      const db = getDb();
      const problem = db.prepare('SELECT * FROM problems WHERE id = ?').get(problemId);
      if (!problem) {
        return res.status(404).json({ error: 'Problem report not found.' });
      }
      const isVolunteer = db
        .prepare('SELECT id FROM volunteers WHERE problem_id = ? AND user_id = ?')
        .get(problemId, req.user.id);
      if (!isVolunteer) {
        return res.status(403).json({
          error: 'Only volunteers who have joined this problem can submit a completion update.',
        });
      }

      if (problem.status !== 'In Progress' && problem.status !== 'Rejected') {
        return res.status(400).json({
          error: `Completion updates can only be submitted when status is "In Progress" or "Rejected" (current status: "${problem.status}").`,
        });
      }

      const workCompleted = sanitizeText(req.body.work_completed, 300);
      const solutionDescription = sanitizeText(req.body.solution_description, 3000);
      const completionDate = sanitizeText(req.body.completion_date, 20);
      const locationArea = sanitizeText(req.body.location_area || problem.location_area, 180);
      const participantCount = Number(req.body.participant_count);
      const volunteerMessage = sanitizeText(req.body.volunteer_message || '', 1000);

      if (!workCompleted || workCompleted.length < 5) {
        return res.status(400).json({ error: 'Please summarize what work was completed (at least 5 characters).' });
      }
      if (!solutionDescription || solutionDescription.length < 15) {
        return res.status(400).json({ error: 'Please describe the solution in detail (at least 15 characters).' });
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(completionDate)) {
        return res.status(400).json({ error: 'Please provide a valid completion date (YYYY-MM-DD).' });
      }
      if (!locationArea || locationArea.length < 3) {
        return res.status(400).json({ error: 'Please provide the general location area.' });
      }
      if (!Number.isInteger(participantCount) || participantCount < 1 || participantCount > 500) {
        return res.status(400).json({ error: 'Number of participants must be a whole number of at least 1.' });
      }

      const beforeFiles = req.files?.before_photos || [];
      const afterFiles = req.files?.after_photos || [];
      if (beforeFiles.length === 0 || afterFiles.length === 0) {
        return res.status(400).json({
          error: 'Please upload at least one before-work photo and one after-work photo.',
        });
      }

      const beforePaths = await sanitizeMultipleImages(beforeFiles, 'before');
      const afterPaths = await sanitizeMultipleImages(afterFiles, 'after');
      const now = nowIso();

      const updateId = withTransaction((tx) => {
        const updateRes = tx
          .prepare(
            `INSERT INTO work_updates (
               problem_id, submitted_by, work_completed, solution_description,
               completion_date, location_area, participant_count, volunteer_message,
               verification_status, submitted_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Submitted for Verification', ?)`
          )
          .run(
            problemId,
            req.user.id,
            workCompleted,
            solutionDescription,
            completionDate,
            locationArea,
            participantCount,
            volunteerMessage || null,
            now
          );

        const newUpdateId = Number(updateRes.lastInsertRowid);

        const insertPhoto = tx.prepare(
          `INSERT INTO problem_photos (problem_id, update_id, photo_type, file_path, uploaded_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        );
        for (const p of beforePaths) {
          insertPhoto.run(problemId, newUpdateId, 'before', p, req.user.id, now);
        }
        for (const p of afterPaths) {
          insertPhoto.run(problemId, newUpdateId, 'after', p, req.user.id, now);
        }

        tx.prepare('UPDATE problems SET status = ?, updated_at = ? WHERE id = ?').run(
          'Submitted for Verification',
          now,
          problemId
        );

        tx.prepare(
          `INSERT INTO status_history (problem_id, from_status, to_status, changed_by, note, created_at)
           VALUES (?, ?, 'Submitted for Verification', ?, ?, ?)`
        ).run(problemId, problem.status, req.user.id, 'Completion update submitted for verification', now);

        const verifierIds = tx
          .prepare("SELECT id FROM users WHERE (role = 'Admin' OR is_verifier = 1) AND id != ?")
          .all(req.user.id)
          .map((u) => u.id);

        notifyUsers(tx, verifierIds, {
          type: 'work_submitted',
          title: 'Work submitted for verification',
          message: `${req.user.full_name} submitted a completion update for "${problem.title}".`,
          problemId,
          updateId: newUpdateId,
        });

        return newUpdateId;
      });

      return res.status(201).json({
        id: updateId,
        problem_id: problemId,
        status: 'Submitted for Verification',
        before_count: beforePaths.length,
        after_count: afterPaths.length,
      });
    } catch (err) {
      return next(err);
    }
  }
);

// Verifier/Admin queue of pending and recently reviewed completion submissions
router.get('/updates/queue', requireVerifier, (req, res, next) => {
  try {
    const db = getDb();
    const updates = db
      .prepare(
        `SELECT wu.*,
                p.title AS problem_title, p.category, p.status AS problem_status, p.location_area AS problem_location,
                sub.full_name AS submitter_name, sub.email AS submitter_email,
                rev.full_name AS reviewer_name
         FROM work_updates wu
         JOIN problems p ON p.id = wu.problem_id
         JOIN users sub ON sub.id = wu.submitted_by
         LEFT JOIN users rev ON rev.id = wu.reviewed_by
         ORDER BY
           CASE WHEN wu.verification_status = 'Submitted for Verification' THEN 0 ELSE 1 END,
           wu.submitted_at DESC`
      )
      .all();

    const myVolProblemIds = new Set(
      db
        .prepare('SELECT problem_id FROM volunteers WHERE user_id = ?')
        .all(req.user.id)
        .map((r) => r.problem_id)
    );

    const photos = db
      .prepare('SELECT id, update_id, photo_type, file_path FROM problem_photos WHERE update_id IS NOT NULL')
      .all();

    const photosByUpdate = new Map();
    for (const ph of photos) {
      if (!photosByUpdate.has(ph.update_id)) photosByUpdate.set(ph.update_id, []);
      photosByUpdate.get(ph.update_id).push(ph);
    }

    const enriched = updates.map((u) => {
      const updatePhotos = photosByUpdate.get(u.id) || [];
      const isSelfSubmitted = u.submitted_by === req.user.id;
      const isParticipant = myVolProblemIds.has(u.problem_id);
      return {
        ...u,
        before_photos: updatePhotos.filter((ph) => ph.photo_type === 'before'),
        after_photos: updatePhotos.filter((ph) => ph.photo_type === 'after'),
        can_review:
          u.verification_status === 'Submitted for Verification' && !isSelfSubmitted && !isParticipant,
        ineligible_reason: isSelfSubmitted
          ? 'You cannot verify your own submission.'
          : isParticipant
          ? 'You volunteered on this problem and cannot verify it.'
          : null,
      };
    });

    return res.json({ updates: enriched });
  } catch (err) {
    return next(err);
  }
});

// Admin or authorized verifier approves or rejects a submitted update
router.post('/updates/:updateId/review', requireVerifier, (req, res, next) => {
  try {
    const updateId = Number(req.params.updateId);
    const decision = sanitizeText(req.body.decision, 40);
    const reviewNote = sanitizeText(req.body.review_note || '', 1000);

    if (!Number.isInteger(updateId) || updateId <= 0) {
      return res.status(400).json({ error: 'Invalid work update ID.' });
    }
    if (decision !== 'Approved' && decision !== 'Rejected') {
      return res.status(400).json({ error: 'Decision must be either "Approved" or "Rejected".' });
    }
    if (decision === 'Rejected' && reviewNote.length < 5) {
      return res.status(400).json({ error: 'Please provide a clear reason when rejecting a submission.' });
    }

    const now = nowIso();
    const outcome = withTransaction((tx) => {
      const update = tx.prepare('SELECT * FROM work_updates WHERE id = ?').get(updateId);
      if (!update) {
        return { status: 404, error: 'Work update not found.' };
      }
      if (update.verification_status !== 'Submitted for Verification') {
        return { status: 400, error: 'This submission has already been reviewed.' };
      }

      // Server-side self-approval prevention
      if (update.submitted_by === req.user.id) {
        return { status: 403, error: 'You cannot approve or reject your own completion submission.' };
      }
      const participated = tx
        .prepare('SELECT id FROM volunteers WHERE problem_id = ? AND user_id = ?')
        .get(update.problem_id, req.user.id);
      if (participated) {
        return { status: 403, error: 'Volunteers who participated in this work cannot verify it.' };
      }

      const problem = tx.prepare('SELECT * FROM problems WHERE id = ?').get(update.problem_id);
      const nextProblemStatus = decision === 'Approved' ? 'Completed' : 'Rejected';

      tx.prepare(
        `UPDATE work_updates
         SET verification_status = ?, reviewed_by = ?, review_note = ?, reviewed_at = ?
         WHERE id = ?`
      ).run(decision, req.user.id, reviewNote || null, now, updateId);

      if (decision === 'Approved') {
        tx.prepare(
          'UPDATE problems SET status = ?, updated_at = ?, completed_at = ? WHERE id = ?'
        ).run('Completed', now, now, update.problem_id);
      } else {
        tx.prepare('UPDATE problems SET status = ?, updated_at = ? WHERE id = ?').run(
          'Rejected',
          now,
          update.problem_id
        );
      }

      tx.prepare(
        `INSERT INTO status_history (problem_id, from_status, to_status, changed_by, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        update.problem_id,
        problem.status,
        nextProblemStatus,
        req.user.id,
        decision === 'Approved'
          ? reviewNote || 'Work verified and moved to Community Achievements'
          : `Rejected: ${reviewNote}`,
        now
      );

      const volunteerUserIds = tx
        .prepare('SELECT user_id FROM volunteers WHERE problem_id = ?')
        .all(update.problem_id)
        .map((v) => v.user_id);

      if (decision === 'Approved') {
        const recipients = [...volunteerUserIds, update.submitted_by, problem.reported_by].filter(
          (id) => id !== req.user.id
        );
        notifyUsers(tx, recipients, {
          type: 'work_approved',
          title: 'Work approved — We Made It!',
          message: `"${problem.title}" was verified and published to Community Achievements.`,
          problemId: problem.id,
          updateId,
        });
      } else {
        const recipients = [...volunteerUserIds, update.submitted_by].filter(
          (id) => id !== req.user.id
        );
        notifyUsers(tx, recipients, {
          type: 'work_rejected',
          title: 'Work update rejected — revision needed',
          message: `Submission for "${problem.title}" was rejected: ${reviewNote}`,
          problemId: problem.id,
          updateId,
        });
      }

      return { status: 200, problemStatus: nextProblemStatus };
    });

    if (outcome.error) {
      return res.status(outcome.status).json({ error: outcome.error });
    }
    return res.json({ ok: true, decision, problem_status: outcome.problemStatus });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
