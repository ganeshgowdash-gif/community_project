const { nowIso } = require('../db/database');

function createNotification(db, { userId, type, title, message, problemId = null, updateId = null }) {
  return db
    .prepare(
      `INSERT INTO notifications (user_id, type, title, message, related_problem_id, related_update_id, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
    )
    .run(userId, type, title, message, problemId, updateId, nowIso());
}

function notifyUsers(db, userIds, payload) {
  const uniqueIds = [...new Set(userIds.filter((id) => id !== null && id !== undefined))];
  for (const userId of uniqueIds) {
    createNotification(db, { ...payload, userId });
  }
}

module.exports = {
  createNotification,
  notifyUsers,
};
