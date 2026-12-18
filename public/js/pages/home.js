import { apiFetch } from '../api.js';
import {
  escapeHtml,
  formatDate,
  loadingState,
  errorState,
  emptyState,
  problemCard,
  bindProblemPostActions,
  beforeAfterGallery,
  bindLightboxImages,
} from '../components.js';

export async function renderHomePage(root) {
  root.innerHTML = loadingState('Loading community overview...');

  try {
    const data = await apiFetch('/api/stats');
    const { stats, recentProblems, recentAchievements } = data;

    root.innerHTML = `
      <section class="hero">
        <div>
          <h1>Neighbors turning local problems into shared achievements.</h1>
          <p>
            Report neighborhood issues, join local volunteers, document real before-and-after results, and celebrate completed community work together.
          </p>
          <div class="hero-actions">
            <a href="#/report" class="btn btn-accent">Report a Problem</a>
            <a href="#/explore" class="btn btn-secondary">Explore Active Problems</a>
            <a href="#/achievements" class="btn btn-secondary">We Made It! Achievements</a>
          </div>
        </div>
        <aside class="hero-panel" aria-label="How Community Connect works">
          <h3>HOW IT WORKS</h3>
          <ol class="workflow-steps">
            <li><span class="step-num">1</span> <span><strong>Reported</strong> — Share issue &amp; general area</span></li>
            <li><span class="step-num">2</span> <span><strong>Volunteer Needed</strong> — Neighbors discover &amp; join</span></li>
            <li><span class="step-num">3</span> <span><strong>In Progress</strong> — Volunteers collaborate on site</span></li>
            <li><span class="step-num">4</span> <span><strong>Submitted for Verification</strong> — Before &amp; after proof</span></li>
            <li><span class="step-num">5</span> <span><strong>Completed</strong> — Verified &amp; celebrated!</span></li>
          </ol>
        </aside>
      </section>

      <section class="stats-grid" aria-label="Community statistics">
        <div class="stat-card">
          <div class="stat-value">${stats.totalReports}</div>
          <div class="stat-label">Problems Reported</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${stats.volunteersInvolved}</div>
          <div class="stat-label">Volunteers Participating</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${stats.completedAchievements}</div>
          <div class="stat-label">Completed Projects</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${stats.communityActivities}</div>
          <div class="stat-label">Community Activities</div>
        </div>
      </section>

      <section style="margin-bottom:36px">
        <div class="section-header">
          <div>
            <h2>Recent Active Problems</h2>
            <p class="section-subtitle">Issues currently awaiting volunteers, in progress, or under review.</p>
          </div>
          <a href="#/explore" class="btn btn-secondary btn-sm">View All Active Problems</a>
        </div>
        ${
          recentProblems.length
            ? `<div class="card-grid">${recentProblems.map(problemCard).join('')}</div>`
            : stats.totalReports === 0
              ? emptyState(
                  'No problems reported yet. Be the first to report a problem!',
                  'Share a neighborhood issue so neighbors and volunteers can help.',
                  '<a href="#/report" class="btn btn-primary btn-sm">Report a Problem</a>'
                )
              : emptyState(
                  'No active problems right now',
                  'Everything reported has been resolved.',
                  '<a href="#/achievements" class="btn btn-secondary btn-sm">View Achievements</a>'
                )
        }
      </section>

      <section>
        <div class="section-header">
          <div>
            <h2>Recent Community Achievements — "We Made It!"</h2>
            <p class="section-subtitle">Verified neighborhood improvements completed by volunteers.</p>
          </div>
          <a href="#/achievements" class="btn btn-secondary btn-sm">Explore All Achievements</a>
        </div>
        ${
          recentAchievements.length
            ? recentAchievements
                .map(
                  (a) => `
                <article class="achievement-card">
                  <div class="card-meta-row" style="margin-bottom:8px">
                    <span class="achievement-banner">We Made It! &bull; ${escapeHtml(a.category)}</span>
                    <span style="font-size:0.85rem;color:var(--text-muted)">Completed ${formatDate(a.completion_date)}</span>
                  </div>
                  <h3 style="margin:0 0 6px"><a href="#/problems/${a.id}" style="color:var(--text)">${escapeHtml(a.title)}</a></h3>
                  <p style="margin:0 0 10px;color:var(--text-muted)">${escapeHtml(a.work_completed)}</p>
                  <div style="font-size:0.86rem;color:var(--text-muted);margin-bottom:10px">
                    <strong>Area:</strong> ${escapeHtml(a.location_area)} &bull; <strong>Participants:</strong> ${Number(a.participant_count)}
                  </div>
                  ${beforeAfterGallery(
                    a.before_photo ? [{ file_path: a.before_photo }] : [],
                    a.after_photo ? [{ file_path: a.after_photo }] : []
                  )}
                </article>
              `
                )
                .join('')
            : emptyState('No achievements yet', 'Verified completed work will appear here automatically.')
        }
      </section>
    `;

    bindProblemPostActions(root, () => renderHomePage(root));
    bindLightboxImages(root);
  } catch (err) {
    root.innerHTML = errorState(err.message);
    document.getElementById('retryBtn')?.addEventListener('click', () => renderHomePage(root));
  }
}
