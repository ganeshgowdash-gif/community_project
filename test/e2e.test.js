const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');

const { createApp } = require('../server');
const { closeDb, getDb, initDatabase } = require('../src/db/database');

async function makePngBuffer(color = '#0f766e') {
  return sharp({
    create: { width: 120, height: 80, channels: 3, background: color },
  })
    .png()
    .toBuffer();
}

async function makeJpegWithExif() {
  return sharp({
    create: { width: 120, height: 80, channels: 3, background: '#f59e0b' },
  })
    .withExif({
      IFD0: { Make: 'TestCamera', ImageDescription: 'Secret GPS Test' },
    })
    .jpeg()
    .toBuffer();
}

function createCookieClient(baseUrl) {
  let cookie = '';
  return {
    async request(urlPath, { method = 'GET', body = null } = {}) {
      const headers = {};
      if (cookie) headers.Cookie = cookie;

      let payload = body;
      if (body && !(body instanceof FormData) && typeof body === 'object') {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
      }

      const res = await fetch(`${baseUrl}${urlPath}`, { method, headers, body: payload });
      const setCookie = res.headers.get('set-cookie');
      if (setCookie) {
        cookie = setCookie.split(';')[0];
      }
      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch (_) {
        data = text;
      }
      return { status: res.status, data };
    },
  };
}

test('removes legacy demo records once and preserves real community data', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-cleanup-'));
  const prevStorage = process.env.STORAGE_DIR;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.STORAGE_DIR = tempDir;
  process.env.NODE_ENV = 'test';

  t.after(() => {
    closeDb();
    if (prevStorage === undefined) delete process.env.STORAGE_DIR;
    else process.env.STORAGE_DIR = prevStorage;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const db = initDatabase();
  const createdAt = new Date().toISOString();
  const addUser = db.prepare(
    `INSERT INTO users (full_name, email, password_hash, role, is_verifier, created_at)
     VALUES (?, ?, 'test-hash', ?, 0, ?)`
  );
  const legacyMemberId = addUser.run(
    'Demo Member',
    'member@community.local',
    'Community Member',
    createdAt
  ).lastInsertRowid;
  const legacyVolunteerId = addUser.run(
    'Demo Volunteer',
    'volunteer@community.local',
    'Volunteer',
    createdAt
  ).lastInsertRowid;
  const legacyAdminId = addUser.run(
    'Demo Admin',
    'admin@community.local',
    'Admin',
    createdAt
  ).lastInsertRowid;
  const realUserId = addUser.run('Real Neighbor', 'neighbor@example.com', 'Community Member', createdAt)
    .lastInsertRowid;
  const addProblem = db.prepare(
    `INSERT INTO problems (title, category, description, location_area, status, reported_by, created_at, updated_at)
     VALUES (?, 'Parks & Public Spaces', 'A sufficiently detailed test description.', 'Central Park', 'Reported', ?, ?, ?)`
  );
  const sampleProblemId = addProblem.run(
    'Greenbelt Footbridge Debris & Drainage Clearing',
    legacyMemberId,
    createdAt,
    createdAt
  ).lastInsertRowid;
  const realProblemId = addProblem.run(
    'New real neighborhood report',
    realUserId,
    createdAt,
    createdAt
  ).lastInsertRowid;
  db.prepare(
    `INSERT INTO volunteers (problem_id, user_id, consent_public_name, joined_at, updated_at)
     VALUES (?, ?, 0, ?, ?)`
  ).run(sampleProblemId, legacyVolunteerId, createdAt, createdAt);
  const sampleUpdateId = db.prepare(
    `INSERT INTO work_updates
       (problem_id, submitted_by, work_completed, solution_description, completion_date, location_area,
        participant_count, verification_status, submitted_at)
     VALUES (?, ?, 'Sample cleanup', 'Sample description', ?, 'Central Park', 1,
             'Submitted for Verification', ?)`
  ).run(sampleProblemId, legacyVolunteerId, createdAt.slice(0, 10), createdAt).lastInsertRowid;
  db.prepare(
    `INSERT INTO problem_photos (problem_id, update_id, photo_type, file_path, uploaded_by, created_at)
     VALUES (?, NULL, 'report', '/uploads/seed-trail-before.png', ?, ?),
            (?, ?, 'after', '/uploads/seed-trail-after.png', ?, ?)`
  ).run(
    sampleProblemId,
    legacyMemberId,
    createdAt,
    sampleProblemId,
    sampleUpdateId,
    legacyVolunteerId,
    createdAt
  );
  db.prepare(
    `INSERT INTO status_history (problem_id, from_status, to_status, changed_by, created_at)
     VALUES (?, NULL, 'Reported', ?, ?)`
  ).run(sampleProblemId, legacyMemberId, createdAt);
  db.prepare(
    `INSERT INTO notifications (user_id, type, title, message, related_problem_id, related_update_id, created_at)
     VALUES (?, 'work_submitted', 'Sample', 'Sample notification', ?, ?, ?)`
  ).run(legacyMemberId, sampleProblemId, sampleUpdateId, createdAt);
  const seedPhoto = path.join(tempDir, 'uploads', 'seed-trail-before.png');
  fs.mkdirSync(path.dirname(seedPhoto), { recursive: true });
  fs.writeFileSync(seedPhoto, 'fixture');

  closeDb();
  await createApp();

  const cleanedDb = getDb();
  assert.equal(cleanedDb.prepare('SELECT COUNT(*) AS count FROM problems').get().count, 1);
  assert.equal(cleanedDb.prepare('SELECT id FROM problems').get().id, realProblemId);
  assert.equal(
    cleanedDb.prepare("SELECT COUNT(*) AS count FROM users WHERE email LIKE '%@community.local'").get()
      .count,
    0
  );
  for (const table of ['volunteers', 'work_updates', 'problem_photos', 'status_history', 'notifications']) {
    assert.equal(cleanedDb.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count, 0, table);
  }
  assert.equal(fs.existsSync(seedPhoto), false);
  assert.equal(cleanedDb.prepare('PRAGMA user_version').get().user_version, 1);

  getDb()
    .prepare(
      `INSERT INTO problems (title, category, description, location_area, status, reported_by, created_at, updated_at)
       VALUES (?, 'Parks & Public Spaces', 'A sufficiently detailed test description.', 'Central Park', 'Reported', ?, ?, ?)`
    )
    .run(
      'Greenbelt Footbridge Debris & Drainage Clearing',
      realUserId,
      createdAt,
      createdAt
    );
  closeDb();
  await createApp();
  assert.equal(
    getDb()
      .prepare("SELECT COUNT(*) AS count FROM problems WHERE title = 'Greenbelt Footbridge Debris & Drainage Clearing'")
      .get().count,
    1,
    'A matching title reported after cleanup must not be removed on later startups'
  );
});

test('Community Connect full workflow, permissions, privacy, and notifications', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-test-'));
  const prevStorageDir = process.env.STORAGE_DIR;
  const prevNodeEnv = process.env.NODE_ENV;
  const prevAdminEmail = process.env.ADMIN_EMAIL;
  const prevAdminPassword = process.env.ADMIN_PASSWORD;
  process.env.STORAGE_DIR = tempDir;
  process.env.NODE_ENV = 'production';
  process.env.ADMIN_EMAIL = 'owner@example.com';
  process.env.ADMIN_PASSWORD = 'A-long-test-password-2026!';
  const app = await createApp();

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(() => {
    server.close();
    closeDb();
    if (prevStorageDir === undefined) {
      delete process.env.STORAGE_DIR;
    } else {
      process.env.STORAGE_DIR = prevStorageDir;
    }
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevAdminEmail === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = prevAdminEmail;
    if (prevAdminPassword === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = prevAdminPassword;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.ok, true);
  assert.ok(fs.existsSync(path.join(tempDir, 'community_connect.db')), 'DB should use STORAGE_DIR');
  assert.equal(fs.existsSync(path.join(tempDir, 'uploads', 'seed-trail-before.png')), false);

  const reporterClient = createCookieClient(baseUrl);
  const volunteerClient = createCookieClient(baseUrl);
  const verifierClient = createCookieClient(baseUrl);
  const adminClient = createCookieClient(baseUrl);
  const anonymousClient = createCookieClient(baseUrl);

  // 1. A fresh community has no reports, volunteers, projects, or activity.
  const statsRes = await reporterClient.request('/api/stats');
  assert.equal(statsRes.status, 200);
  assert.equal(statsRes.data.stats.totalReports, 0);
  assert.equal(statsRes.data.stats.activeProblems, 0);
  assert.equal(statsRes.data.stats.volunteersInvolved, 0);
  assert.equal(statsRes.data.stats.completedAchievements, 0);
  assert.equal(statsRes.data.stats.communityActivities, 0);
  assert.deepEqual((await reporterClient.request('/api/problems')).data.problems, []);
  assert.equal((await reporterClient.request('/api/problems')).data.totalReports, 0);
  assert.deepEqual((await reporterClient.request('/api/achievements')).data.achievements, []);

  // 2. Register new Community Member (cannot escalate to Admin)
  const regRes = await reporterClient.request('/api/auth/register', {
    method: 'POST',
    body: {
      full_name: 'Elena Gomez',
      email: 'elena@example.com',
      password: 'Password123!',
      role: 'Admin', // Attempted escalation must be ignored server-side
    },
  });
  assert.equal(regRes.status, 201);
  assert.equal(regRes.data.user.role, 'Community Member');
  assert.equal(regRes.data.user.can_verify, false);
  const emptyPersonalActivities = await reporterClient.request('/api/activities');
  assert.equal(emptyPersonalActivities.status, 200);
  assert.deepEqual(emptyPersonalActivities.data.reported, []);
  assert.deepEqual(emptyPersonalActivities.data.volunteered, []);
  assert.deepEqual(emptyPersonalActivities.data.updates, []);
  assert.deepEqual(emptyPersonalActivities.data.achievements, []);

  // 3. Register new Volunteer
  const regVol = await volunteerClient.request('/api/auth/register', {
    method: 'POST',
    body: {
      full_name: 'Tariq Hassan',
      email: 'tariq@example.com',
      password: 'Password123!',
      role: 'Volunteer',
    },
  });
  assert.equal(regVol.status, 201);
  assert.equal(regVol.data.user.role, 'Volunteer');

  // 4. Register a verifier as a normal Volunteer; only the configured admin can authorize them.
  const regVerifier = await verifierClient.request('/api/auth/register', {
    method: 'POST',
    body: {
      full_name: 'Priya Shah',
      email: 'priya@example.com',
      password: 'Password123!',
      role: 'Volunteer',
    },
  });
  assert.equal(regVerifier.status, 201);
  assert.equal(regVerifier.data.user.can_verify, false);

  const adminLogin = await adminClient.request('/api/auth/login', {
    method: 'POST',
    body: { email: 'owner@example.com', password: process.env.ADMIN_PASSWORD },
  });
  assert.equal(adminLogin.status, 200);
  const verifierUpdate = await adminClient.request(`/api/admin/users/${regVerifier.data.user.id}`, {
    method: 'PATCH',
    body: { role: 'Volunteer', is_verifier: true },
  });
  assert.equal(verifierUpdate.status, 200);
  assert.equal(verifierUpdate.data.user.can_verify, true);

  // 5. Reject disguised non-image file
  const badFd = new FormData();
  badFd.append('title', 'Invalid file upload check');
  badFd.append('category', 'Damaged Roads');
  badFd.append('location_area', 'Oak Avenue');
  badFd.append('description', 'Testing that non-image files are rejected.');
  badFd.append('photos', new Blob([Buffer.from('not-an-image')], { type: 'image/jpeg' }), 'fake.jpg');
  const badRes = await reporterClient.request('/api/problems', { method: 'POST', body: badFd });
  assert.equal(badRes.status, 400);

  // 6. Report a problem with EXIF-laden JPEG and verify EXIF is stripped
  const jpegWithExif = await makeJpegWithExif();
  const rawMeta = await sharp(jpegWithExif).metadata();
  assert.ok(rawMeta.exif, 'Input test JPEG should initially contain EXIF');

  const reportFd = new FormData();
  reportFd.append('title', 'Broken Park Bench Near Willow Pond');
  reportFd.append('category', 'Parks & Public Spaces');
  reportFd.append('location_area', 'Willow Pond East Path');
  reportFd.append('description', 'Wooden slats are cracked and bolts protrude along the walking loop.');
  reportFd.append('needs_volunteers', 'true');
  reportFd.append('photos', new Blob([jpegWithExif], { type: 'image/jpeg' }), 'bench.jpg');

  const createRes = await reporterClient.request('/api/problems', { method: 'POST', body: reportFd });
  assert.equal(createRes.status, 201);
  assert.equal(createRes.data.status, 'Volunteer Needed');
  const problemId = createRes.data.id;
  const visibleToOtherUser = await volunteerClient.request('/api/problems');
  const visibleProblem = visibleToOtherUser.data.problems.find((problem) => problem.id === problemId);
  assert.ok(visibleProblem, 'A newly submitted problem should appear for other users');
  assert.ok(visibleProblem.cover_photo, 'The community feed should include the uploaded photo URL');
  assert.equal(visibleProblem.is_owner, false);
  assert.equal(visibleProblem.can_report, true);
  assert.equal(visibleProblem.has_reported, false);
  assert.equal(
    (await anonymousClient.request(`/api/problems/${problemId}`, { method: 'DELETE' })).status,
    401,
    'Deleting a post requires login'
  );
  assert.equal(
    (await anonymousClient.request(`/api/problems/${problemId}/report`, { method: 'POST' })).status,
    401,
    'Reporting a post requires login'
  );

  const selfReportRes = await reporterClient.request(`/api/problems/${problemId}/report`, {
    method: 'POST',
  });
  assert.equal(selfReportRes.status, 403, 'Post owners cannot report their own posts');
  const reportRes = await volunteerClient.request(`/api/problems/${problemId}/report`, {
    method: 'POST',
  });
  assert.equal(reportRes.status, 201);
  const duplicateReportRes = await volunteerClient.request(`/api/problems/${problemId}/report`, {
    method: 'POST',
  });
  assert.equal(duplicateReportRes.status, 409);
  assert.equal(
    getDb()
      .prepare('SELECT COUNT(*) AS count FROM community_post_reports WHERE problem_id = ? AND reporter_id = ?')
      .get(problemId, regVol.data.user.id).count,
    1,
    'Only one report per user and post should be stored'
  );
  const ownerDetailRes = await reporterClient.request(`/api/problems/${problemId}`);
  assert.equal(ownerDetailRes.data.problem.is_owner, true);
  assert.equal(ownerDetailRes.data.problem.can_report, false);
  const reportedProblemList = await volunteerClient.request('/api/problems');
  const reportedProblem = reportedProblemList.data.problems.find((problem) => problem.id === problemId);
  assert.equal(reportedProblem.has_reported, true);
  const ownerHome = await reporterClient.request('/api/stats');
  const ownerHomeProblem = ownerHome.data.recentProblems.find((problem) => problem.id === problemId);
  assert.equal(ownerHomeProblem.is_owner, true);
  const reportedHome = await volunteerClient.request('/api/stats');
  const reportedHomeProblem = reportedHome.data.recentProblems.find((problem) => problem.id === problemId);
  assert.equal(reportedHomeProblem.can_report, true);
  assert.equal(reportedHomeProblem.has_reported, true);

  const unauthorizedDeleteRes = await volunteerClient.request(`/api/problems/${problemId}`, {
    method: 'DELETE',
  });
  assert.equal(unauthorizedDeleteRes.status, 403, 'Other users cannot delete someone else’s post');
  assert.equal((await reporterClient.request(`/api/problems/${problemId}`)).status, 200);

  const deleteFd = new FormData();
  deleteFd.append('title', 'Temporary post for delete permission test');
  deleteFd.append('category', 'Other');
  deleteFd.append('location_area', 'Oak Avenue');
  deleteFd.append('description', 'A temporary post used to test secure deletion and cleanup.');
  deleteFd.append(
    'photos',
    new Blob([await makePngBuffer('#f59e0b')], { type: 'image/png' }),
    'delete-test.png'
  );
  const deleteCreateRes = await reporterClient.request('/api/problems', {
    method: 'POST',
    body: deleteFd,
  });
  assert.equal(deleteCreateRes.status, 201);
  const deleteProblemId = deleteCreateRes.data.id;
  const deleteDetailRes = await reporterClient.request(`/api/problems/${deleteProblemId}`);
  const deletePhotoPath = path.join(
    tempDir,
    deleteDetailRes.data.problem.report_photos[0].file_path.replace(/^\//, '')
  );
  assert.ok(fs.existsSync(deletePhotoPath));
  assert.equal(
    (await volunteerClient.request(`/api/problems/${deleteProblemId}/report`, { method: 'POST' })).status,
    201
  );
  assert.equal(
    (await volunteerClient.request(`/api/problems/${deleteProblemId}/volunteer`, {
      method: 'POST',
      body: { consent_public_name: false },
    })).status,
    201
  );
  const ownerDeleteRes = await reporterClient.request(`/api/problems/${deleteProblemId}`, {
    method: 'DELETE',
  });
  assert.equal(ownerDeleteRes.status, 200);
  assert.equal((await reporterClient.request(`/api/problems/${deleteProblemId}`)).status, 404);
  assert.equal(fs.existsSync(deletePhotoPath), false, 'Deleting a post should remove its uploaded photo');
  for (const table of [
    'community_post_reports',
    'problem_photos',
    'status_history',
    'volunteers',
    'work_updates',
    'notifications',
  ]) {
    assert.equal(
      getDb()
        .prepare(
          table === 'notifications'
            ? 'SELECT COUNT(*) AS count FROM notifications WHERE related_problem_id = ?'
            : `SELECT COUNT(*) AS count FROM ${table} WHERE problem_id = ?`
        )
        .get(deleteProblemId).count,
      0,
      `Deleting a post should remove related ${table}`
    );
  }

  const statsAfterReport = await reporterClient.request('/api/stats');
  assert.equal(statsAfterReport.data.stats.totalReports, 1);
  assert.equal(statsAfterReport.data.stats.activeProblems, 1);
  assert.ok(statsAfterReport.data.stats.communityActivities > 0);

  const detailAfterReport = await reporterClient.request(`/api/problems/${problemId}`);
  const uploadedRelPath = detailAfterReport.data.problem.report_photos[0].file_path;
  assert.equal(visibleProblem.cover_photo, uploadedRelPath);
  const uploadedDiskPath = path.join(tempDir, uploadedRelPath.replace(/^\//, ''));
  const savedMeta = await sharp(uploadedDiskPath).metadata();
  assert.equal(savedMeta.exif, undefined, 'EXIF metadata must be stripped on upload');
  const photoResponse = await fetch(`${baseUrl}${uploadedRelPath}`);
  assert.equal(photoResponse.status, 200);
  assert.match(photoResponse.headers.get('content-type'), /^image\//);

  // 7. Non-volunteer cannot submit completion update
  const unjoinedFd = new FormData();
  unjoinedFd.append('work_completed', 'Unauthorized work');
  unjoinedFd.append('solution_description', 'Should be blocked because user did not volunteer.');
  unjoinedFd.append('completion_date', '2026-12-17');
  unjoinedFd.append('location_area', 'Willow Pond East Path');
  unjoinedFd.append('participant_count', '1');
  const pngBuf = await makePngBuffer();
  unjoinedFd.append('before_photos', new Blob([pngBuf], { type: 'image/png' }), 'b1.png');
  unjoinedFd.append('after_photos', new Blob([pngBuf], { type: 'image/png' }), 'a1.png');
  const unjoinedRes = await volunteerClient.request(`/api/problems/${problemId}/updates`, {
    method: 'POST',
    body: unjoinedFd,
  });
  assert.equal(unjoinedRes.status, 403);

  // 8. Volunteer joins with public name consent -> transitions to In Progress & notifies reporter
  const joinRes = await volunteerClient.request(`/api/problems/${problemId}/volunteer`, {
    method: 'POST',
    body: { consent_public_name: true },
  });
  assert.equal(joinRes.status, 201);
  assert.equal(joinRes.data.problem_status, 'In Progress');

  const repNotifs = await reporterClient.request('/api/notifications');
  assert.ok(
    repNotifs.data.notifications.some(
      (n) => n.type === 'volunteer_joined' && n.related_problem_id === problemId
    )
  );

  // 9. Also have Authorized Verifier volunteer on this same problem to test conflict-of-interest block!
  await verifierClient.request(`/api/problems/${problemId}/volunteer`, {
    method: 'POST',
    body: { consent_public_name: false },
  });

  // 10. Volunteer submits multiple before & after photos -> Submitted for Verification
  const updFd = new FormData();
  updFd.append('work_completed', 'Replaced three cracked bench slats and countersunk stainless bolts.');
  updFd.append('solution_description', 'Sanded rough edges, installed weather-treated cedar planks, and applied protective oil.');
  updFd.append('completion_date', '2026-12-17');
  updFd.append('location_area', 'Willow Pond East Path');
  updFd.append('participant_count', '3');
  updFd.append('volunteer_message', 'Bench is dry and ready for morning walkers.');
  updFd.append('before_photos', new Blob([await makePngBuffer('#b91c1c')], { type: 'image/png' }), 'b1.png');
  updFd.append('before_photos', new Blob([await makePngBuffer('#991b1b')], { type: 'image/png' }), 'b2.png');
  updFd.append('after_photos', new Blob([await makePngBuffer('#059669')], { type: 'image/png' }), 'a1.png');
  updFd.append('after_photos', new Blob([await makePngBuffer('#047857')], { type: 'image/png' }), 'a2.png');

  const submitRes = await volunteerClient.request(`/api/problems/${problemId}/updates`, {
    method: 'POST',
    body: updFd,
  });
  assert.equal(submitRes.status, 201);
  assert.equal(submitRes.data.status, 'Submitted for Verification');
  assert.equal(submitRes.data.before_count, 2);
  assert.equal(submitRes.data.after_count, 2);
  const firstUpdateId = submitRes.data.id;

  // 11. Regular Volunteer cannot verify
  const nonVerRes = await volunteerClient.request(`/api/updates/${firstUpdateId}/review`, {
    method: 'POST',
    body: { decision: 'Approved', review_note: 'Self check' },
  });
  assert.equal(nonVerRes.status, 403);

  // 12. Verifier who volunteered on this problem is blocked from verifying it
  const conflictRes = await verifierClient.request(`/api/updates/${firstUpdateId}/review`, {
    method: 'POST',
    body: { decision: 'Approved', review_note: 'Trying to approve team work' },
  });
  assert.equal(conflictRes.status, 403);

  // 13. Independent Admin rejects first submission -> Rejected + notification
  const adminUsers = await adminClient.request('/api/admin/users');
  assert.equal(adminUsers.status, 200);
  assert.ok(adminUsers.data.users.some((user) => user.email === 'owner@example.com'));
  const deniedAdminUsers = await volunteerClient.request('/api/admin/users');
  assert.equal(deniedAdminUsers.status, 403);
  const rejectRes = await adminClient.request(`/api/updates/${firstUpdateId}/review`, {
    method: 'POST',
    body: { decision: 'Rejected', review_note: 'Please add close-up photo of secured bolts.' },
  });
  assert.equal(rejectRes.status, 200);
  assert.equal(rejectRes.data.problem_status, 'Rejected');

  const volNotifsRejected = await volunteerClient.request('/api/notifications');
  assert.ok(
    volNotifsRejected.data.notifications.some(
      (n) => n.type === 'work_rejected' && n.related_problem_id === problemId
    )
  );

  // 14. Volunteer resubmits updated work -> Admin approves -> Completed & moved to Achievements
  const upd2Fd = new FormData();
  upd2Fd.append('work_completed', 'Replaced bench slats and added close-up verification of flush bolts.');
  upd2Fd.append('solution_description', 'Re-checked torque on all carriage bolts and sealed wood grain.');
  upd2Fd.append('completion_date', '2026-12-17');
  upd2Fd.append('location_area', 'Willow Pond East Path');
  upd2Fd.append('participant_count', '3');
  upd2Fd.append('before_photos', new Blob([await makePngBuffer('#b91c1c')], { type: 'image/png' }), 'b3.png');
  upd2Fd.append('after_photos', new Blob([await makePngBuffer('#10b981')], { type: 'image/png' }), 'a3.png');
  const resubmitRes = await volunteerClient.request(`/api/problems/${problemId}/updates`, {
    method: 'POST',
    body: upd2Fd,
  });
  assert.equal(resubmitRes.status, 201);
  const secondUpdateId = resubmitRes.data.id;

  const approveRes = await adminClient.request(`/api/updates/${secondUpdateId}/review`, {
    method: 'POST',
    body: { decision: 'Approved', review_note: 'Bolts verified flush and safe.' },
  });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.data.problem_status, 'Completed');

  const volNotifsApproved = await volunteerClient.request('/api/notifications');
  assert.ok(
    volNotifsApproved.data.notifications.some(
      (n) => n.type === 'work_approved' && n.related_problem_id === problemId
    )
  );

  // 15. Problem left Active Problems and appears in Community Achievements
  const activeAfter = await reporterClient.request('/api/problems');
  assert.equal(activeAfter.data.problems.some((p) => p.id === problemId), false);

  const achRes = await reporterClient.request('/api/achievements?search=Willow');
  assert.equal(achRes.status, 200);
  const foundAch = achRes.data.achievements.find((a) => a.problem_id === problemId);
  assert.ok(foundAch, 'Approved problem must appear in Community Achievements');
  assert.deepEqual(foundAch.named_volunteers, ['Tariq Hassan']);
  assert.equal(foundAch.anonymous_count, 2);
  const completedStats = await reporterClient.request('/api/stats');
  assert.equal(completedStats.data.stats.totalReports, 1);
  assert.equal(completedStats.data.stats.activeProblems, 0);
  assert.equal(completedStats.data.stats.completedAchievements, 1);
  assert.equal(completedStats.data.stats.volunteersInvolved, 2);
  assert.ok(completedStats.data.stats.communityActivities > 1);

  // 16. Volunteer withdraws consent -> name immediately hidden, history preserved
  const withdrawRes = await volunteerClient.request(`/api/problems/${problemId}/consent`, {
    method: 'PATCH',
    body: { consent_public_name: false },
  });
  assert.equal(withdrawRes.status, 200);

  const achAfterWithdraw = await reporterClient.request('/api/achievements?search=Willow');
  const updatedAch = achAfterWithdraw.data.achievements.find((a) => a.problem_id === problemId);
  assert.deepEqual(updatedAch.named_volunteers, []);
  assert.equal(updatedAch.anonymous_count, 3);

  const preservedDetail = await reporterClient.request(`/api/problems/${problemId}`);
  assert.equal(preservedDetail.status, 200);
  assert.equal(preservedDetail.data.problem.updates.length, 2);
  assert.ok(preservedDetail.data.problem.history.length >= 5);

  closeDb();
  await createApp();
  const persistedDetail = await reporterClient.request(`/api/problems/${problemId}`);
  assert.equal(persistedDetail.status, 200, 'Database records should survive a server restart');
  assert.equal(persistedDetail.data.problem.updates.length, 2);
  assert.ok(fs.existsSync(uploadedDiskPath), 'Uploaded photos should remain on persistent storage');
  const persistedPhoto = await fetch(`${baseUrl}${uploadedRelPath}`);
  assert.equal(persistedPhoto.status, 200, 'Uploaded photos should still be served after restart');
});

test('Express serves the frontend and uses same-origin HTTPS session cookies', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-origin-'));
  const prevStorage = process.env.STORAGE_DIR;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.STORAGE_DIR = tempDir;
  process.env.NODE_ENV = 'test';

  const app = await createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  t.after(() => {
    server.close();
    closeDb();
    if (prevStorage === undefined) delete process.env.STORAGE_DIR;
    else process.env.STORAGE_DIR = prevStorage;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const homeResponse = await fetch(baseUrl);
  assert.equal(homeResponse.status, 200);
  const homeHtml = await homeResponse.text();
  assert.match(homeHtml, /Community Connect/);
  assert.doesNotMatch(homeHtml, /Backend Server/);
  const jsResponse = await fetch(`${baseUrl}/js/main.js`);
  assert.equal(jsResponse.status, 200);

  const host = new URL(baseUrl).host;
  const secureOrigin = `https://${host}`;
  const registrationRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: secureOrigin,
      'X-Forwarded-Proto': 'https',
    },
    body: JSON.stringify({
      full_name: 'Cookie Test User',
      email: 'cookie@example.com',
      password: 'Password123!',
    }),
  });
  assert.equal(registrationRes.status, 201);

  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: secureOrigin,
      'X-Forwarded-Proto': 'https',
    },
    body: JSON.stringify({ email: 'cookie@example.com', password: 'Password123!' }),
  });

  assert.equal(res.status, 200);
  const setCookie = res.headers.get('set-cookie') || '';
  assert.ok(setCookie.includes('SameSite=Lax'), 'Same-origin login should use a Lax cookie');
  assert.ok(setCookie.includes('Secure'), 'HTTPS login should set Secure');

  const loginData = await res.json();
  assert.equal(loginData.sessionToken, undefined, 'Same-origin login should not expose a session token');
  const cookie = setCookie.split(';')[0];
  const meWithCookie = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: cookie },
  });
  const meData = await meWithCookie.json();
  assert.equal(meData.user.email, 'cookie@example.com');

  const logoutResponse = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: {
      Origin: secureOrigin,
      'X-Forwarded-Proto': 'https',
      Cookie: cookie,
    },
  });
  assert.equal(logoutResponse.status, 200);
  const afterLogout = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie } });
  assert.equal((await afterLogout.json()).user, null);
});

test('production creates only the administrator configured in environment', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-production-'));
  const prevStorage = process.env.STORAGE_DIR;
  const prevNodeEnv = process.env.NODE_ENV;
  const prevAdminEmail = process.env.ADMIN_EMAIL;
  const prevAdminPassword = process.env.ADMIN_PASSWORD;
  process.env.STORAGE_DIR = tempDir;
  process.env.NODE_ENV = 'production';
  delete process.env.ADMIN_EMAIL;
  delete process.env.ADMIN_PASSWORD;

  t.after(() => {
    closeDb();
    if (prevStorage === undefined) delete process.env.STORAGE_DIR;
    else process.env.STORAGE_DIR = prevStorage;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevAdminEmail === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = prevAdminEmail;
    if (prevAdminPassword === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = prevAdminPassword;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const appWithoutAdmin = await createApp();
  const server = await new Promise((resolve) => {
    const s = appWithoutAdmin.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const publicHealth = await fetch(`${baseUrl}/api/health`);
  assert.equal(publicHealth.status, 200, 'App should serve publicly without seeding a default admin');

  closeDb();
  process.env.ADMIN_EMAIL = 'owner@example.com';
  process.env.ADMIN_PASSWORD = 'A-long-test-password-2026!';
  await createApp();
  const adminUsers = await fetch(`${baseUrl}/api/admin/users`);
  assert.equal(adminUsers.status, 401);
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner@example.com', password: process.env.ADMIN_PASSWORD }),
  });
  assert.equal(loginRes.status, 200);
  const admin = await loginRes.json();
  assert.equal(admin.user.role, 'Admin');
  assert.equal(admin.user.email, 'owner@example.com');
  const problemsRes = await fetch(`${baseUrl}/api/problems`);
  assert.deepEqual((await problemsRes.json()).problems, []);

  closeDb();
  process.env.ADMIN_PASSWORD = 'A-different-test-password-2026!';
  await createApp();
  const oldPasswordRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner@example.com', password: 'A-long-test-password-2026!' }),
  });
  assert.equal(oldPasswordRes.status, 401, 'Password changes should take effect on restart');
  const newPasswordRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner@example.com', password: process.env.ADMIN_PASSWORD }),
  });
  assert.equal(newPasswordRes.status, 200);
});
