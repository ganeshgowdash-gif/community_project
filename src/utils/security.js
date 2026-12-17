const crypto = require('node:crypto');

const SCRYPT_KEYLEN = 64;
const ALLOWED_ROLES = ['Admin', 'Community Member', 'Volunteer'];
const ALLOWED_CATEGORIES = [
  'Damaged Roads',
  'Garbage Overflow',
  'Water Leakage',
  'Broken Streetlights',
  'Old-Age Home Maintenance',
  'Community Assistance',
  'Parks & Public Spaces',
  'Other',
];
const ALLOWED_STATUSES = [
  'Reported',
  'Volunteer Needed',
  'In Progress',
  'Submitted for Verification',
  'Completed',
  'Rejected',
];

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string' || !storedHash.includes(':')) {
    return false;
  }
  const [salt, keyHex] = storedHash.split(':');
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  if (expected.length !== actual.length) {
    return false;
  }
  return crypto.timingSafeEqual(expected, actual);
}

function generateSessionId() {
  return crypto.randomBytes(32).toString('hex');
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') {
    return cookies;
  }
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch (_) {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

function sanitizeText(value, maxLen = 2000) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

module.exports = {
  ALLOWED_ROLES,
  ALLOWED_CATEGORIES,
  ALLOWED_STATUSES,
  hashPassword,
  verifyPassword,
  generateSessionId,
  parseCookies,
  sanitizeText,
};
