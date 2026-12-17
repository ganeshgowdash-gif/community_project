const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const { getDb, nowIso, withTransaction } = require('./database');
const { hashPassword, verifyPassword } = require('../utils/security');
const { getUploadsDir } = require('../utils/storage');

function makeIllustrationSvg({ title, subtitle, bg1, bg2, accent, badge, sceneType }) {
  let sceneMarkup = '';
  if (sceneType === 'road-before') {
    sceneMarkup = `
      <rect x="60" y="220" width="680" height="170" rx="14" fill="#334155"/>
      <ellipse cx="320" cy="305" rx="95" ry="38" fill="#1e293b" stroke="#f59e0b" stroke-width="5" stroke-dasharray="12 8"/>
      <path d="M250 300 Q315 280 390 315 Q340 335 250 300Z" fill="#0f172a"/>
      <polygon points="520,210 555,295 485,295" fill="#f97316"/>
      <rect x="492" y="255" width="56" height="12" fill="#fff"/>
    `;
  } else if (sceneType === 'garbage-before') {
    sceneMarkup = `
      <rect x="140" y="190" width="140" height="180" rx="12" fill="#166534"/>
      <rect x="310" y="190" width="140" height="180" rx="12" fill="#1d4ed8"/>
      <circle cx="240" cy="175" r="36" fill="#94a3b8"/>
      <circle cx="290" cy="165" r="42" fill="#cbd5e1"/>
      <circle cx="350" cy="175" r="34" fill="#64748b"/>
      <circle cx="490" cy="335" r="28" fill="#94a3b8"/>
      <circle cx="535" cy="345" r="22" fill="#cbd5e1"/>
    `;
  } else if (sceneType === 'light-before') {
    sceneMarkup = `
      <rect x="80" y="90" width="640" height="290" rx="18" fill="#0f172a"/>
      <rect x="385" y="130" width="18" height="230" fill="#475569"/>
      <path d="M394 135 Q450 110 490 140" stroke="#64748b" stroke-width="12" fill="none"/>
      <circle cx="490" cy="145" r="18" fill="#334155" stroke="#94a3b8" stroke-width="3"/>
      <line x1="468" y1="125" x2="512" y2="165" stroke="#ef4444" stroke-width="5"/>
    `;
  } else if (sceneType === 'senior-before') {
    sceneMarkup = `
      <rect x="120" y="230" width="260" height="24" rx="6" fill="#92400e" opacity="0.7"/>
      <rect x="120" y="262" width="260" height="24" rx="6" fill="#78350f" opacity="0.6"/>
      <rect x="150" y="286" width="20" height="70" fill="#78350f"/>
      <rect x="330" y="286" width="20" height="70" fill="#78350f"/>
      <path d="M440 340 L630 270 L630 340 Z" fill="#94a3b8"/>
    `;
  } else if (sceneType === 'senior-after') {
    sceneMarkup = `
      <rect x="120" y="228" width="260" height="26" rx="6" fill="#0d9488"/>
      <rect x="120" y="262" width="260" height="26" rx="6" fill="#14b8a6"/>
      <rect x="150" y="288" width="20" height="70" fill="#115e59"/>
      <rect x="330" y="288" width="20" height="70" fill="#115e59"/>
      <path d="M440 340 L630 265 L630 340 Z" fill="#cbd5e1"/>
      <line x1="440" y1="305" x2="630" y2="230" stroke="#0f766e" stroke-width="10" stroke-linecap="round"/>
    `;
  } else if (sceneType === 'trail-before') {
    sceneMarkup = `
      <path d="M60 340 Q320 260 740 330 L740 400 L60 400 Z" fill="#78716c"/>
      <circle cx="240" cy="310" r="32" fill="#57534e"/>
      <circle cx="290" cy="325" r="24" fill="#a8a29e"/>
      <circle cx="480" cy="300" r="36" fill="#44403c"/>
      <rect x="360" y="250" width="90" height="30" rx="6" fill="#92400e"/>
    `;
  } else if (sceneType === 'trail-after') {
    sceneMarkup = `
      <path d="M60 340 Q320 260 740 330 L740 400 L60 400 Z" fill="#10b981"/>
      <rect x="190" y="240" width="420" height="26" rx="8" fill="#047857"/>
      <rect x="220" y="266" width="20" height="75" fill="#065f46"/>
      <rect x="560" y="266" width="20" height="75" fill="#065f46"/>
      <circle cx="130" cy="250" r="36" fill="#34d399"/>
      <circle cx="660" cy="245" r="40" fill="#22c55e"/>
    `;
  } else if (sceneType === 'drain-before') {
    sceneMarkup = `
      <rect x="120" y="260" width="560" height="120" rx="14" fill="#475569"/>
      <ellipse cx="400" cy="320" rx="180" ry="42" fill="#0284c7" opacity="0.75"/>
      <rect x="330" y="295" width="140" height="45" rx="6" fill="#334155"/>
      <circle cx="380" cy="315" r="18" fill="#78716c"/>
      <circle cx="425" cy="318" r="16" fill="#a8a29e"/>
    `;
  } else {
    sceneMarkup = `
      <rect x="120" y="260" width="560" height="120" rx="14" fill="#334155"/>
      <rect x="320" y="290" width="160" height="54" rx="8" fill="#0f172a" stroke="#10b981" stroke-width="4"/>
      <line x1="340" y1="300" x2="340" y2="334" stroke="#94a3b8" stroke-width="6"/>
      <line x1="370" y1="300" x2="370" y2="334" stroke="#94a3b8" stroke-width="6"/>
      <line x1="400" y1="300" x2="400" y2="334" stroke="#94a3b8" stroke-width="6"/>
      <line x1="430" y1="300" x2="430" y2="334" stroke="#94a3b8" stroke-width="6"/>
      <line x1="460" y1="300" x2="460" y2="334" stroke="#94a3b8" stroke-width="6"/>
    `;
  }

  const esc = (str) =>
    String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="800" height="450" fill="url(#bg)"/>
    ${sceneMarkup}
    <rect x="36" y="28" width="190" height="36" rx="18" fill="${accent}"/>
    <text x="131" y="51" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="700" fill="#ffffff" text-anchor="middle">${esc(badge)}</text>
    <text x="40" y="102" font-family="Segoe UI, Arial, sans-serif" font-size="28" font-weight="700" fill="#0f172a">${esc(title)}</text>
    <text x="40" y="134" font-family="Segoe UI, Arial, sans-serif" font-size="18" fill="#334155">${esc(subtitle)}</text>
  </svg>`;
}

async function ensureSeedImage(filename, spec) {
  const uploadsDir = getUploadsDir();
  fs.mkdirSync(uploadsDir, { recursive: true });
  const targetPath = path.join(uploadsDir, filename);
  if (!fs.existsSync(targetPath)) {
    const svg = makeIllustrationSvg(spec);
    await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(targetPath);
  }
  return `/uploads/${filename}`;
}

async function seedDatabaseIfEmpty() {
  const db = getDb();
  if (process.env.NODE_ENV === 'production') {
    const adminEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const adminPassword = process.env.ADMIN_PASSWORD || '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail) || adminPassword.length < 12) {
      console.warn(
        'Production admin bootstrap skipped: set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters in the service environment.'
      );
      return;
    }

    const admin = db
      .prepare('SELECT id, password_hash FROM users WHERE email = ?')
      .get(adminEmail);
    if (admin) {
      if (!verifyPassword(adminPassword, admin.password_hash)) {
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(admin.id);
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
          hashPassword(adminPassword),
          admin.id
        );
      }
      db.prepare("UPDATE users SET role = 'Admin', is_verifier = 1 WHERE id = ?").run(admin.id);
    } else {
      db.prepare(
        `INSERT INTO users (full_name, email, password_hash, role, is_verifier, created_at)
         VALUES (?, ?, ?, 'Admin', 1, ?)`
      ).run('Community Administrator', adminEmail, hashPassword(adminPassword), nowIso());
    }
    return;
  }

  const existingUsers = db.prepare('SELECT COUNT(*) AS count FROM users').get();
  if (existingUsers.count > 0) {
    return;
  }

  const photoPaths = {
    roadBefore: await ensureSeedImage('seed-road-before.png', {
      title: 'Maple Elementary Crosswalk',
      subtitle: 'Surface pothole & crumbling curb edge',
      bg1: '#fef3c7',
      bg2: '#fde68a',
      accent: '#d97706',
      badge: 'REPORT PHOTO',
      sceneType: 'road-before',
    }),
    garbageBefore: await ensureSeedImage('seed-garbage-before.png', {
      title: 'Riverside Park Bins',
      subtitle: 'Weekend overflow near trailhead',
      bg1: '#e0f2fe',
      bg2: '#bae6fd',
      accent: '#0284c7',
      badge: 'REPORT PHOTO',
      sceneType: 'garbage-before',
    }),
    lightBefore: await ensureSeedImage('seed-light-before.png', {
      title: 'Cedar Lane Footpath',
      subtitle: 'Two dark lamps along evening walkway',
      bg1: '#f1f5f9',
      bg2: '#cbd5e1',
      accent: '#475569',
      badge: 'REPORT PHOTO',
      sceneType: 'light-before',
    }),
    seniorBefore: await ensureSeedImage('seed-senior-before.png', {
      title: 'Senior Courtyard Bench & Ramp',
      subtitle: 'Peeling paint and loose handrail hardware',
      bg1: '#ffedd5',
      bg2: '#fed7aa',
      accent: '#ea580c',
      badge: 'BEFORE WORK',
      sceneType: 'senior-before',
    }),
    seniorAfter: await ensureSeedImage('seed-senior-after.png', {
      title: 'Senior Courtyard Refreshed',
      subtitle: 'Weatherproof bench coating & secured ramp rail',
      bg1: '#ccfbf1',
      bg2: '#99f6e4',
      accent: '#0f766e',
      badge: 'AFTER WORK',
      sceneType: 'senior-after',
    }),
    trailBefore: await ensureSeedImage('seed-trail-before.png', {
      title: 'Greenbelt Footbridge',
      subtitle: 'Storm debris & blocked side channel',
      bg1: '#fee2e2',
      bg2: '#fecaca',
      accent: '#b91c1c',
      badge: 'BEFORE WORK',
      sceneType: 'trail-before',
    }),
    trailAfter: await ensureSeedImage('seed-trail-after.png', {
      title: 'Greenbelt Trail Cleared',
      subtitle: 'Open walkway, cleared channel & fresh timber seal',
      bg1: '#dcfce7',
      bg2: '#bbf7d0',
      accent: '#15803d',
      badge: 'AFTER WORK',
      sceneType: 'trail-after',
    }),
    drainBefore: await ensureSeedImage('seed-drain-before.png', {
      title: 'Elm & 4th Storm Drain',
      subtitle: 'Standing water from clogged grate',
      bg1: '#e0e7ff',
      bg2: '#c7d2fe',
      accent: '#4338ca',
      badge: 'BEFORE WORK',
      sceneType: 'drain-before',
    }),
    drainAfter: await ensureSeedImage('seed-drain-after.png', {
      title: 'Elm & 4th Drain Flowing',
      subtitle: 'Silt removed and leaky valve gasket tightened',
      bg1: '#d1fae5',
      bg2: '#a7f3d0',
      accent: '#047857',
      badge: 'AFTER WORK',
      sceneType: 'drain-after',
    }),
  };

  const t0 = new Date(Date.now() - 10 * 86400000).toISOString();
  const t1 = new Date(Date.now() - 7 * 86400000).toISOString();
  const t2 = new Date(Date.now() - 4 * 86400000).toISOString();
  const t3 = new Date(Date.now() - 2 * 86400000).toISOString();
  const t4 = new Date(Date.now() - 1 * 86400000).toISOString();
  const now = nowIso();

  withTransaction((tx) => {
    const insertUser = tx.prepare(
      `INSERT INTO users (full_name, email, password_hash, role, is_verifier, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    const adminId = insertUser.run(
      'Asha Nair',
      'admin@community.local',
      hashPassword('AdminPass123!'),
      'Admin',
      1,
      t0
    ).lastInsertRowid;

    const verifierId = insertUser.run(
      'Rohan Kulkarni',
      'verifier@community.local',
      hashPassword('VerifyPass123!'),
      'Volunteer',
      1,
      t0
    ).lastInsertRowid;

    const volunteerId = insertUser.run(
      'Maya Lin',
      'volunteer@community.local',
      hashPassword('VolunteerPass123!'),
      'Volunteer',
      0,
      t0
    ).lastInsertRowid;

    const memberId = insertUser.run(
      'David Okafor',
      'member@community.local',
      hashPassword('MemberPass123!'),
      'Community Member',
      0,
      t0
    ).lastInsertRowid;

    const insertProblem = tx.prepare(
      `INSERT INTO problems (title, category, description, location_area, status, reported_by, created_at, updated_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertHistory = tx.prepare(
      `INSERT INTO status_history (problem_id, from_status, to_status, changed_by, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const insertVolunteer = tx.prepare(
      `INSERT INTO volunteers (problem_id, user_id, consent_public_name, joined_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    );
    const insertPhoto = tx.prepare(
      `INSERT INTO problem_photos (problem_id, update_id, photo_type, file_path, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const insertUpdate = tx.prepare(
      `INSERT INTO work_updates (
         problem_id, submitted_by, work_completed, solution_description,
         completion_date, location_area, participant_count, volunteer_message,
         verification_status, reviewed_by, review_note, submitted_at, reviewed_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertNotification = tx.prepare(
      `INSERT INTO notifications (user_id, type, title, message, related_problem_id, related_update_id, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );

    // 1. Completed Achievement: Greenbelt Footbridge Cleanup
    const p1 = insertProblem.run(
      'Greenbelt Footbridge Debris & Drainage Clearing',
      'Parks & Public Spaces',
      'Fallen branches and silt blocked the eastern side channel after heavy rain, making the footbridge muddy for morning walkers and cyclists.',
      'Greenbelt Trail Mile 2, East District',
      'Completed',
      memberId,
      t0,
      t2,
      t2
    ).lastInsertRowid;
    insertHistory.run(p1, null, 'Reported', memberId, 'Initial community report submitted', t0);
    insertHistory.run(p1, 'Reported', 'In Progress', volunteerId, 'Volunteers joined cleanup crew', t1);
    insertHistory.run(p1, 'In Progress', 'Submitted for Verification', volunteerId, 'Completion update submitted with before/after photos', t2);
    insertHistory.run(p1, 'Submitted for Verification', 'Completed', adminId, 'Verified clean pathway and clear drainage channel', t2);
    insertVolunteer.run(p1, volunteerId, 1, t1, t1);
    insertVolunteer.run(p1, memberId, 0, t1, t1); // Demonstrates anonymous volunteer privacy!
    const u1 = insertUpdate.run(
      p1,
      volunteerId,
      'Cleared 45 meters of drainage channel, removed fallen limbs, and swept bridge deck.',
      'A six-person neighborhood team used rakes, wheelbarrows, and biodegradable deck wash to reopen the side ditch and restore safe traction across the wooden footbridge.',
      t2.slice(0, 10),
      'Greenbelt Trail Mile 2, East District',
      6,
      'Thank you to everyone who brought gloves and wheelbarrows on Saturday morning!',
      'Approved',
      adminId,
      'Photos clearly verify restored drainage flow and clean walkway.',
      t2,
      t2
    ).lastInsertRowid;
    insertPhoto.run(p1, null, 'report', photoPaths.trailBefore, memberId, t0);
    insertPhoto.run(p1, u1, 'before', photoPaths.trailBefore, volunteerId, t2);
    insertPhoto.run(p1, u1, 'after', photoPaths.trailAfter, volunteerId, t2);

    // 2. Completed Achievement: Storm Drain De-silting
    const p2 = insertProblem.run(
      'Elm & 4th Street Storm Drain Clearing & Valve Gasket Fix',
      'Water Leakage',
      'Standing water pooled at the corner crosswalk due to packed leaves in the grate and a slow-dripping public spigot nearby.',
      'Elm Street & 4th Avenue Corner',
      'Completed',
      memberId,
      t1,
      t3,
      t3
    ).lastInsertRowid;
    insertHistory.run(p2, null, 'Reported', memberId, 'Initial water pooling report', t1);
    insertHistory.run(p2, 'Reported', 'In Progress', volunteerId, 'Plumbing & cleanup volunteers joined', t2);
    insertHistory.run(p2, 'In Progress', 'Submitted for Verification', volunteerId, 'Update submitted', t3);
    insertHistory.run(p2, 'Submitted for Verification', 'Completed', verifierId, 'Approved after site check', t3);
    insertVolunteer.run(p2, volunteerId, 1, t2, t2);
    const u2 = insertUpdate.run(
      p2,
      volunteerId,
      'De-silted catch basin grate and replaced worn rubber washer on park drinking spigot.',
      'Removed two buckets of compacted leaves and gravel from the storm grate and fitted a new food-grade gasket inside the communal watering point.',
      t3.slice(0, 10),
      'Elm Street & 4th Avenue Corner',
      4,
      'Zero pooling after testing the spigot for 10 minutes.',
      'Approved',
      verifierId,
      'Drain runs freely and spigot leak stopped.',
      t3,
      t3
    ).lastInsertRowid;
    insertPhoto.run(p2, null, 'report', photoPaths.drainBefore, memberId, t1);
    insertPhoto.run(p2, u2, 'before', photoPaths.drainBefore, volunteerId, t3);
    insertPhoto.run(p2, u2, 'after', photoPaths.drainAfter, volunteerId, t3);

    // 3. Submitted for Verification: Senior Center Courtyard Maintenance
    const p3 = insertProblem.run(
      'Senior Center Courtyard Bench Refinishing & Ramp Rail Tightening',
      'Old-Age Home Maintenance',
      'Two outdoor garden benches have peeling splinters and the courtyard ramp handrail bolts have loosened. (General neighborhood block listed only for privacy.)',
      'Sunnyvale Neighborhood Community Wing, West Block',
      'Submitted for Verification',
      memberId,
      t2,
      t4,
      null
    ).lastInsertRowid;
    insertHistory.run(p3, null, 'Reported', memberId, 'Reported maintenance need for community courtyard', t2);
    insertHistory.run(p3, 'Reported', 'In Progress', volunteerId, 'Volunteer carpentry team joined', t3);
    insertHistory.run(p3, 'In Progress', 'Submitted for Verification', volunteerId, 'Completion update submitted for review', t4);
    insertVolunteer.run(p3, volunteerId, 1, t3, t3);
    const u3 = insertUpdate.run(
      p3,
      volunteerId,
      'Sanded and sealed two courtyard benches and tightened all six ramp rail anchor bolts.',
      'Applied low-VOC weatherproof teal wood sealant during quiet afternoon hours and replaced two rusted stainless locknuts on the ramp handrail.',
      t4.slice(0, 10),
      'Sunnyvale Neighborhood Community Wing, West Block',
      3,
      'Ready for an independent verifier or admin review!',
      'Submitted for Verification',
      null,
      null,
      t4,
      null
    ).lastInsertRowid;
    insertPhoto.run(p3, null, 'report', photoPaths.seniorBefore, memberId, t2);
    insertPhoto.run(p3, u3, 'before', photoPaths.seniorBefore, volunteerId, t4);
    insertPhoto.run(p3, u3, 'after', photoPaths.seniorAfter, volunteerId, t4);

    // 4. In Progress: Riverside Park Overflowing Recycling Bins
    const p4 = insertProblem.run(
      'Riverside Park Trailhead Overflowing Recycling & Litter Bins',
      'Garbage Overflow',
      'Weekend picnic traffic has left the two trailhead bins overflowing onto the grass verge near the river overlook.',
      'Riverside Park North Trailhead',
      'In Progress',
      memberId,
      t3,
      t4,
      null
    ).lastInsertRowid;
    insertHistory.run(p4, null, 'Reported', memberId, 'Reported overflowing bins', t3);
    insertHistory.run(p4, 'Reported', 'In Progress', volunteerId, 'Maya Lin volunteered to coordinate cleanup', t4);
    insertVolunteer.run(p4, volunteerId, 1, t4, t4);
    insertPhoto.run(p4, null, 'report', photoPaths.garbageBefore, memberId, t3);

    // 5. Volunteer Needed: Maple Elementary Crosswalk Pothole
    const p5 = insertProblem.run(
      'Temporary Cones & Gravel Patch Needed at Maple Crosswalk Dip',
      'Damaged Roads',
      'A shallow pothole and chipped curb edge formed near the north crosswalk, posing a tripping risk for pedestrians and strollers.',
      'Maple Avenue & Oak Street Crosswalk',
      'Volunteer Needed',
      memberId,
      t4,
      t4,
      null
    ).lastInsertRowid;
    insertHistory.run(p5, null, 'Reported', memberId, 'Reported road surface hazard', t4);
    insertHistory.run(p5, 'Reported', 'Volunteer Needed', adminId, 'Marked as Volunteer Needed for safety cones & cold-patch support', t4);
    insertPhoto.run(p5, null, 'report', photoPaths.roadBefore, memberId, t4);

    // 6. Reported: Cedar Lane Streetlights
    const p6 = insertProblem.run(
      'Dim & Flickering Walkways Lights on Cedar Footpath',
      'Broken Streetlights',
      'Two pedestrian path lamps flicker intermittently after 7 PM, reducing visibility along the shortcut toward the bus stop.',
      'Cedar Lane Pedestrian Footpath',
      'Reported',
      memberId,
      now,
      now,
      null
    ).lastInsertRowid;
    insertHistory.run(p6, null, 'Reported', memberId, 'Reported dimly lit footpath', now);
    insertPhoto.run(p6, null, 'report', photoPaths.lightBefore, memberId, now);

    // Seed initial notifications
    insertNotification.run(
      memberId,
      'volunteer_joined',
      'Volunteer joined your report',
      'Maya Lin volunteered to help with "Riverside Park Trailhead Overflowing Recycling & Litter Bins".',
      p4,
      null,
      0,
      t4
    );
    insertNotification.run(
      volunteerId,
      'work_approved',
      'Completion work approved!',
      'Your completion update for "Greenbelt Footbridge Debris & Drainage Clearing" was approved and published to Community Achievements.',
      p1,
      u1,
      0,
      t2
    );
    insertNotification.run(
      adminId,
      'work_submitted',
      'Work submitted for verification',
      'Maya Lin submitted completion photos for "Senior Center Courtyard Bench Refinishing & Ramp Rail Tightening".',
      p3,
      u3,
      0,
      t4
    );
    insertNotification.run(
      verifierId,
      'work_submitted',
      'Work submitted for verification',
      'Maya Lin submitted completion photos for "Senior Center Courtyard Bench Refinishing & Ramp Rail Tightening".',
      p3,
      u3,
      0,
      t4
    );
  });
}

module.exports = {
  seedDatabaseIfEmpty,
};
