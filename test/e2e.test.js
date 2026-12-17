const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');

const { createApp } = require('../server');
const { closeDb } = require('../src/db/database');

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

test('Community Connect full workflow, permissions, privacy, and notifications', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-test-'));
  const prevStorageDir = process.env.STORAGE_DIR;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.STORAGE_DIR = tempDir;
  process.env.NODE_ENV = 'test';
  const app = await createApp({ seed: true });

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
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.ok, true);
  assert.ok(fs.existsSync(path.join(tempDir, 'community_connect.db')), 'DB should use STORAGE_DIR');
  assert.ok(fs.existsSync(path.join(tempDir, 'uploads', 'seed-trail-before.png')), 'Seed photos should use STORAGE_DIR/uploads');

  const reporterClient = createCookieClient(baseUrl);
  const volunteerClient = createCookieClient(baseUrl);
  const verifierClient = createCookieClient(baseUrl);
  const adminClient = createCookieClient(baseUrl);

  // 1. Stats & active vs completed separation
  const statsRes = await reporterClient.request('/api/stats');
  assert.equal(statsRes.status, 200);
  assert.equal(statsRes.data.stats.completedAchievements, 2);
  assert.equal(statsRes.data.stats.activeProblems, 4);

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

  // 4. Reject disguised non-image file
  const badFd = new FormData();
  badFd.append('title', 'Invalid file upload check');
  badFd.append('category', 'Damaged Roads');
  badFd.append('location_area', 'Oak Avenue');
  badFd.append('description', 'Testing that non-image files are rejected.');
  badFd.append('photos', new Blob([Buffer.from('not-an-image')], { type: 'image/jpeg' }), 'fake.jpg');
  const badRes = await reporterClient.request('/api/problems', { method: 'POST', body: badFd });
  assert.equal(badRes.status, 400);

  // 5. Report a problem with EXIF-laden JPEG and verify EXIF is stripped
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

  const detailAfterReport = await reporterClient.request(`/api/problems/${problemId}`);
  const uploadedRelPath = detailAfterReport.data.problem.report_photos[0].file_path;
  const uploadedDiskPath = path.join(tempDir, uploadedRelPath.replace(/^\//, ''));
  const savedMeta = await sharp(uploadedDiskPath).metadata();
  assert.equal(savedMeta.exif, undefined, 'EXIF metadata must be stripped on upload');
  const photoResponse = await fetch(`${baseUrl}${uploadedRelPath}`);
  assert.equal(photoResponse.status, 200);
  assert.match(photoResponse.headers.get('content-type'), /^image\//);

  // 6. Non-volunteer cannot submit completion update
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

  // 7. Volunteer joins with public name consent -> transitions to In Progress & notifies reporter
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

  // 8. Also have Authorized Verifier volunteer on this same problem to test conflict-of-interest block!
  await verifierClient.request('/api/auth/login', {
    method: 'POST',
    body: { email: 'verifier@community.local', password: 'VerifyPass123!' },
  });
  await verifierClient.request(`/api/problems/${problemId}/volunteer`, {
    method: 'POST',
    body: { consent_public_name: false },
  });

  // 9. Volunteer submits multiple before & after photos -> Submitted for Verification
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

  // 10. Regular Volunteer cannot verify
  const nonVerRes = await volunteerClient.request(`/api/updates/${firstUpdateId}/review`, {
    method: 'POST',
    body: { decision: 'Approved', review_note: 'Self check' },
  });
  assert.equal(nonVerRes.status, 403);

  // 11. Verifier who volunteered on this problem is blocked from verifying it
  const conflictRes = await verifierClient.request(`/api/updates/${firstUpdateId}/review`, {
    method: 'POST',
    body: { decision: 'Approved', review_note: 'Trying to approve team work' },
  });
  assert.equal(conflictRes.status, 403);

  // 12. Independent Admin rejects first submission -> Rejected + notification
  await adminClient.request('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@community.local', password: 'AdminPass123!' },
  });
  const adminUsers = await adminClient.request('/api/admin/users');
  assert.equal(adminUsers.status, 200);
  assert.ok(adminUsers.data.users.some((user) => user.email === 'admin@community.local'));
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

  // 13. Volunteer resubmits updated work -> Admin approves -> Completed & moved to Achievements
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

  // 14. Problem left Active Problems and appears in Community Achievements
  const activeAfter = await reporterClient.request('/api/problems');
  assert.equal(activeAfter.data.problems.some((p) => p.id === problemId), false);

  const achRes = await reporterClient.request('/api/achievements?search=Willow');
  assert.equal(achRes.status, 200);
  const foundAch = achRes.data.achievements.find((a) => a.problem_id === problemId);
  assert.ok(foundAch, 'Approved problem must appear in Community Achievements');
  assert.deepEqual(foundAch.named_volunteers, ['Tariq Hassan']);
  assert.equal(foundAch.anonymous_count, 2);

  // 15. Volunteer withdraws consent -> name immediately hidden, history preserved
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
  await createApp({ seed: true });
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

  const app = await createApp({ seed: true });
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
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: secureOrigin,
      'X-Forwarded-Proto': 'https',
    },
    body: JSON.stringify({ email: 'member@community.local', password: 'MemberPass123!' }),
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
  assert.equal(meData.user.email, 'member@community.local');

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

  const appWithoutAdmin = await createApp({ seed: true });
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
  await createApp({ seed: true });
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
  await createApp({ seed: true });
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
