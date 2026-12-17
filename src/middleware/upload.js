const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');
const sharp = require('sharp');
const { getUploadsDir } = require('../utils/storage');

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB per photo
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_SHARP_FORMATS = new Set(['jpeg', 'png', 'webp']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 12,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      return cb(new Error('Only JPEG, PNG, and WebP images are allowed.'));
    }
    return cb(null, true);
  },
});

function badUploadError(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

async function sanitizeAndSaveImage(file, prefix = 'photo') {
  if (!file || !file.buffer) {
    throw badUploadError('Invalid uploaded image file.');
  }

  let metadata;
  try {
    metadata = await sharp(file.buffer).metadata();
  } catch (_) {
    throw badUploadError('Uploaded file is not a valid image.');
  }

  if (!metadata || !ALLOWED_SHARP_FORMATS.has(metadata.format)) {
    throw badUploadError('Unsupported image content. Only JPEG, PNG, and WebP are accepted.');
  }

  const uploadsDir = getUploadsDir();
  fs.mkdirSync(uploadsDir, { recursive: true });
  const ext = metadata.format === 'jpeg' ? 'jpg' : metadata.format;
  const filename = `${prefix}-${crypto.randomUUID()}.${ext}`;
  const targetPath = path.join(uploadsDir, filename);

  // Auto-orient pixels, cap dimensions, and re-encode without calling withMetadata()
  // so all EXIF, GPS location tags, IPTC, and XMP metadata are stripped.
  const pipeline = sharp(file.buffer)
    .rotate()
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true });

  if (ext === 'jpg') {
    await pipeline.jpeg({ quality: 84, mozjpeg: true }).toFile(targetPath);
  } else if (ext === 'png') {
    await pipeline.png({ compressionLevel: 8 }).toFile(targetPath);
  } else {
    await pipeline.webp({ quality: 84 }).toFile(targetPath);
  }

  return `/uploads/${filename}`;
}

async function sanitizeMultipleImages(files, prefix = 'photo') {
  const savedPaths = [];
  for (const file of files || []) {
    const saved = await sanitizeAndSaveImage(file, prefix);
    savedPaths.push(saved);
  }
  return savedPaths;
}

function handleUploadError(err, _req, res, next) {
  if (!err) return next();
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Each image must be 5 MB or smaller.' });
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ error: 'Too many files uploaded in one request.' });
    }
    return res.status(400).json({ error: `Upload error: ${err.message}` });
  }
  return res.status(400).json({ error: err.message || 'Image upload failed.' });
}

module.exports = {
  getUploadsDir,
  MAX_FILE_SIZE_BYTES,
  upload,
  sanitizeAndSaveImage,
  sanitizeMultipleImages,
  handleUploadError,
};
