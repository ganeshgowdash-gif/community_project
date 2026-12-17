const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

const { initDatabase } = require('./src/db/database');
const { seedDatabaseIfEmpty } = require('./src/db/seed');
const { attachUser, verifySameOrigin, getAllowedOrigins } = require('./src/middleware/auth');
const { getUploadsDir } = require('./src/utils/storage');

const authRoutes = require('./src/routes/auth');
const statsRoutes = require('./src/routes/stats');
const problemsRoutes = require('./src/routes/problems');
const updatesRoutes = require('./src/routes/updates');
const achievementsRoutes = require('./src/routes/achievements');
const activitiesRoutes = require('./src/routes/activities');
const notificationsRoutes = require('./src/routes/notifications');
const adminRoutes = require('./src/routes/admin');

async function createApp(options = {}) {
  initDatabase(options.dbPath);
  if (options.seed !== false) {
    await seedDatabaseIfEmpty();
  }

  const uploadsDir = getUploadsDir(options.uploadsDir);
  fs.mkdirSync(uploadsDir, { recursive: true });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    const origin = req.headers.origin;
    const allowedOrigins = getAllowedOrigins();
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Vary', 'Origin');
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
    }
    return next();
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(verifySameOrigin);
  app.use(attachUser);

  app.use(
    '/uploads',
    (_req, res, next) => {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      next();
    },
    express.static(uploadsDir, { maxAge: '1d' })
  );
  app.use(express.static(path.join(__dirname, 'public')));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, status: 'healthy', timestamp: new Date().toISOString() });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/stats', statsRoutes);
  app.use('/api/problems', problemsRoutes);
  app.use('/api', updatesRoutes);
  app.use('/api/achievements', achievementsRoutes);
  app.use('/api/activities', activitiesRoutes);
  app.use('/api/notifications', notificationsRoutes);
  app.use('/api/admin', adminRoutes);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    return res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });

  app.use((err, _req, res, _next) => {
    console.error(err);
    const status = err.status || 500;
    res.status(status).json({ error: err.message || 'An unexpected server error occurred.' });
  });

  return app;
}

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3000;
  createApp()
    .then((app) => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`Community Connect running on port ${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}

module.exports = { createApp };
