import { apiFetch } from '../api.js';
import { state } from '../state.js';
import {
  escapeHtml,
  formatDate,
  statusBadge,
  loadingState,
  emptyState,
  errorState,
  showToast,
} from '../components.js';

export async function renderActivitiesPage(root) {
  if (!state.user) {
    root.innerHTML = `
      <div class="panel" style="max-width:580px;margin:20px auto">
        <h1 style="margin-top:0">My Activities</h1>
        <p style="color:var(--text-muted)">Please log in to view your reported problems, volunteering commitments, name consent settings, and completed work.</p>
        <a href="#/auth?next=/activities" class="btn btn-primary">Log In / Register</a>
      </div>
    `;
    return;
  }

  root.innerHTML = loadingState('Loading your community activities...');

  try {
    const data = await apiFetch('/api/activities');

    root.innerHTML = `
      <div class="section-header">
        <div>
          <h1>My Activities</h1>
          <p class="section-subtitle">Signed in as <strong>${escapeHtml(state.user.full_name)}</strong> (${escapeHtml(state.user.role)})</p>
        </div>
        <a href="#/report" class="btn btn-primary">+ Report a Problem</a>
      </div>

      <section class="panel">
        <h2 style="margin-top:0;font-size:1.15rem">Problems I Volunteered For (${data.volunteered.length})</h2>
        ${
          data.volunteered.length
            ? `
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Problem</th>
                    <th>Status</th>
                    <th>Public Name Consent</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${data.volunteered
                    .map(
                      (v) => `
                    <tr>
                      <td>
                        <a href="#/problems/${v.id}"><strong>${escapeHtml(v.title)}</strong></a>
                        <div style="font-size:0.82rem;color:var(--text-muted)">${escapeHtml(v.location_area)}</div>
                      </td>
                      <td>${statusBadge(v.status)}</td>
                      <td>
                        <button class="btn btn-secondary btn-sm js-act-consent" data-id="${v.id}" data-consent="${v.consent_public_name ? '1' : '0'}">
                          ${v.consent_public_name ? 'Public (Withdraw)' : 'Private (Show Name)'}
                        </button>
                      </td>
                      <td>
                        <a href="#/problems/${v.id}" class="btn btn-primary btn-sm">
                          ${v.status === 'In Progress' || v.status === 'Rejected' ? 'Submit / View Update' : 'View'}
                        </a>
                      </td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `
            : emptyState(
                'No volunteering activity yet',
                'Browse active problems and join a neighborhood effort to get started.',
                '<a href="#/explore" class="btn btn-primary btn-sm">Explore Problems</a>'
              )
        }
      </section>

      <section class="panel">
        <h2 style="margin-top:0;font-size:1.15rem">Work Updates I Submitted (${data.updates.length})</h2>
        ${
          data.updates.length
            ? `
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Problem &amp; Work</th>
                    <th>Completed On</th>
                    <th>Verification</th>
                    <th>Reviewer Notes</th>
                  </tr>
                </thead>
                <tbody>
                  ${data.updates
                    .map(
                      (u) => `
                    <tr>
                      <td>
                        <a href="#/problems/${u.problem_id}"><strong>${escapeHtml(u.problem_title)}</strong></a>
                        <div style="font-size:0.82rem;color:var(--text-muted)">${escapeHtml(u.work_completed)}</div>
                      </td>
                      <td>${formatDate(u.completion_date)}</td>
                      <td>${statusBadge(u.verification_status)}</td>
                      <td>${u.review_note ? escapeHtml(u.review_note) : '<span style="color:var(--text-muted)">—</span>'}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `
            : '<p style="color:var(--text-muted);margin:0">You have not submitted any completion updates yet.</p>'
        }
      </section>

      <section class="panel">
        <h2 style="margin-top:0;font-size:1.15rem">Problems I Reported (${data.reported.length})</h2>
        ${
          data.reported.length
            ? `
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Category</th>
                    <th>Status</th>
                    <th>Volunteers</th>
                    <th>Reported</th>
                  </tr>
                </thead>
                <tbody>
                  ${data.reported
                    .map(
                      (r) => `
                    <tr>
                      <td><a href="#/problems/${r.id}"><strong>${escapeHtml(r.title)}</strong></a></td>
                      <td>${escapeHtml(r.category)}</td>
                      <td>${statusBadge(r.status)}</td>
                      <td>${Number(r.volunteer_count)}</td>
                      <td>${formatDate(r.created_at)}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `
            : '<p style="color:var(--text-muted);margin:0">You have not reported any problems yet.</p>'
        }
      </section>

      <section class="panel">
        <h2 style="margin-top:0;font-size:1.15rem">My Completed Achievements (${data.achievements.length})</h2>
        ${
          data.achievements.length
            ? `
            <div style="display:grid;gap:10px">
              ${data.achievements
                .map(
                  (a) => `
                <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;border:1px solid var(--border);border-radius:10px;padding:12px">
                  <div>
                    <span class="achievement-banner" style="margin-bottom:4px">Completed</span>
                    <div><a href="#/problems/${a.id}"><strong>${escapeHtml(a.title)}</strong></a></div>
                    <small style="color:var(--text-muted)">${escapeHtml(a.work_completed)} &bull; ${formatDate(a.completion_date)}</small>
                  </div>
                  <a href="#/achievements" class="btn btn-secondary btn-sm">View in Achievements</a>
                </div>
              `
                )
                .join('')}
            </div>
          `
            : '<p style="color:var(--text-muted);margin:0">Once a problem you volunteered on is verified, it will be celebrated here.</p>'
        }
      </section>
    `;

    root.querySelectorAll('.js-act-consent').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const current = btn.getAttribute('data-consent') === '1';
        try {
          await apiFetch(`/api/problems/${id}/consent`, {
            method: 'PATCH',
            body: { consent_public_name: !current },
          });
          showToast(
            !current ? 'Public recognition consent enabled.' : 'Public recognition consent withdrawn.',
            'success'
          );
          await renderActivitiesPage(root);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  } catch (err) {
    root.innerHTML = errorState(err.message, 'retryActivitiesBtn');
    document
      .getElementById('retryActivitiesBtn')
      ?.addEventListener('click', () => renderActivitiesPage(root));
  }
}
