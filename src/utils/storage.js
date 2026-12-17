const path = require('node:path');

const PROJECT_ROOT = path.join(__dirname, '..', '..');

function getDbPath(overridePath) {
  if (overridePath) {
    return path.resolve(overridePath);
  }
  if (process.env.DB_PATH) {
    return path.resolve(process.env.DB_PATH);
  }
  if (process.env.STORAGE_DIR) {
    return path.join(path.resolve(process.env.STORAGE_DIR), 'community_connect.db');
  }
  return path.join(PROJECT_ROOT, 'data', 'community_connect.db');
}

function getUploadsDir(overrideDir) {
  if (overrideDir) {
    return path.resolve(overrideDir);
  }
  if (process.env.UPLOADS_DIR) {
    return path.resolve(process.env.UPLOADS_DIR);
  }
  if (process.env.STORAGE_DIR) {
    return path.join(path.resolve(process.env.STORAGE_DIR), 'uploads');
  }
  return path.join(PROJECT_ROOT, 'uploads');
}

module.exports = {
  getDbPath,
  getUploadsDir,
};
