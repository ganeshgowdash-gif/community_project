const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { getDbPath } = require('../utils/storage');

let dbInstance = null;

const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('Admin', 'Community Member', 'Volunteer')) DEFAULT 'Community Member',
  is_verifier INTEGER NOT NULL DEFAULT 0 CHECK (is_verifier IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS problems (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN (
    'Damaged Roads',
    'Garbage Overflow',
    'Water Leakage',
    'Broken Streetlights',
    'Old-Age Home Maintenance',
    'Community Assistance',
    'Parks & Public Spaces',
    'Other'
  )),
  description TEXT NOT NULL,
  location_area TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'Reported',
    'Volunteer Needed',
    'In Progress',
    'Submitted for Verification',
    'Completed',
    'Rejected'
  )) DEFAULT 'Reported',
  reported_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS volunteers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  problem_id INTEGER NOT NULL REFERENCES problems(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  consent_public_name INTEGER NOT NULL DEFAULT 0 CHECK (consent_public_name IN (0, 1)),
  joined_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (problem_id, user_id)
);

CREATE TABLE IF NOT EXISTS work_updates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  problem_id INTEGER NOT NULL REFERENCES problems(id),
  submitted_by INTEGER NOT NULL REFERENCES users(id),
  work_completed TEXT NOT NULL,
  solution_description TEXT NOT NULL,
  completion_date TEXT NOT NULL,
  location_area TEXT NOT NULL,
  participant_count INTEGER NOT NULL CHECK (participant_count >= 1),
  volunteer_message TEXT,
  verification_status TEXT NOT NULL CHECK (verification_status IN (
    'Submitted for Verification',
    'Approved',
    'Rejected'
  )) DEFAULT 'Submitted for Verification',
  reviewed_by INTEGER REFERENCES users(id),
  review_note TEXT,
  submitted_at TEXT NOT NULL,
  reviewed_at TEXT
);

CREATE TABLE IF NOT EXISTS problem_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  problem_id INTEGER NOT NULL REFERENCES problems(id),
  update_id INTEGER REFERENCES work_updates(id),
  photo_type TEXT NOT NULL CHECK (photo_type IN ('report', 'before', 'after')),
  file_path TEXT NOT NULL,
  uploaded_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS community_post_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  problem_id INTEGER NOT NULL REFERENCES problems(id),
  reporter_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (problem_id, reporter_id)
);

CREATE TABLE IF NOT EXISTS status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  problem_id INTEGER NOT NULL REFERENCES problems(id),
  from_status TEXT,
  to_status TEXT NOT NULL CHECK (to_status IN (
    'Reported',
    'Volunteer Needed',
    'In Progress',
    'Submitted for Verification',
    'Completed',
    'Rejected'
  )),
  changed_by INTEGER NOT NULL REFERENCES users(id),
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN (
    'volunteer_joined',
    'work_submitted',
    'work_approved',
    'work_rejected'
  )),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  related_problem_id INTEGER REFERENCES problems(id),
  related_update_id INTEGER REFERENCES work_updates(id),
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_problems_status ON problems(status);
CREATE INDEX IF NOT EXISTS idx_problems_category ON problems(category);
CREATE INDEX IF NOT EXISTS idx_volunteers_problem ON volunteers(problem_id);
CREATE INDEX IF NOT EXISTS idx_volunteers_user ON volunteers(user_id);
CREATE INDEX IF NOT EXISTS idx_updates_problem ON work_updates(problem_id);
CREATE INDEX IF NOT EXISTS idx_updates_status ON work_updates(verification_status);
CREATE INDEX IF NOT EXISTS idx_photos_problem ON problem_photos(problem_id);
CREATE INDEX IF NOT EXISTS idx_post_reports_problem ON community_post_reports(problem_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read);
`;

function initDatabase(dbPath) {
  if (dbInstance) {
    return dbInstance;
  }
  const resolvedPath = getDbPath(dbPath);
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  const db = new DatabaseSync(resolvedPath);
  db.exec(SCHEMA_SQL);
  dbInstance = db;
  return dbInstance;
}

function getDb() {
  if (!dbInstance) {
    return initDatabase();
  }
  return dbInstance;
}

function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

function withTransaction(fn) {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch (_) {
      // ignore rollback errors if already closed
    }
    throw err;
  }
}

function nowIso() {
  return new Date().toISOString();
}

module.exports = {
  initDatabase,
  getDb,
  closeDb,
  withTransaction,
  nowIso,
};
