import { apiFetch } from '../api.js';
import { state } from '../state.js';
import {
  escapeHtml,
  formatDate,
  formatDateTime,
  statusBadge,
  categoryBadge,
  loadingState,
  emptyState,
  errorState,
  beforeAfterGallery,
  bindLightboxImages,
  showToast,
} from '../components.js';

export async function renderVerifyPage(root) {
  if (!state.user || !state.user.can_verify) {
    root.innerHTML = `
      <div class="panel" style="max-width:600px;margin:20px auto">
        <h1 style="margin-top:0">Verification Queue</h1>
        <div class="alert alert-danger">
          Only Admins or authorized verifiers can access the verification queue.
        </div>
      </div>
    `;
    return;
  }

  root.innerHTML = loadingState('Loading verification queue...');

  try {
    const data = await apiFetch('/api/updates/queue');
    const pending = data.updates.filter((u) => u.verification_status === 'Submitted for Verification');
    const reviewed = data.updates.filter((u) => u.verification_status !== 'Submitted for Verification');

    root.innerHTML = `
      <div class="section-header">
        <div>
          <h1>Work Verification Queue</h1>
          <p class="section-subtitle">
            Review submitted before-and-after completion updates. Verifiers cannot approve or reject their own work or problems they volunteered on.
          </p>
        </div>
      </div>

      <section style="margin-bottom:28px">
        <h2 style="font-size:1.2rem;margin-bottom:12px">Pending Review (${pending.length})</h2>
        ${
          pending.length
            ? pending
                .map(
                  (u) => `
              <article class="panel">
                <div class="card-meta-row" style="margin-bottom:8px">
                  <div style="display:flex;gap:8px;flex-wrap:wrap">
                    ${categoryBadge(u.category)}
                    ${statusBadge(u.verification_status)}
                  </div>
                  <span style="font-size:0.84rem;color:var(--text-muted)">Submitted ${formatDateTime(u.submitted_at)}</span>
                </div>

                <h3 style="margin:0 0 6px"><a href="#/problems/${u.problem_id}">${escapeHtml(u.problem_title)}</a></h3>
                <p style="margin:0 0 6px"><strong>Completed Work:</strong> ${escapeHtml(u.work_completed)}</p>
                <p style="margin:0 0 10px;color:var(--text-muted)">${escapeHtml(u.solution_description)}</p>
                <div style="font-size:0.86rem;color:var(--text-muted);display:flex;gap:14px;flex-wrap:wrap;margin-bottom:10px">
                  <span><strong>Submitted by:</strong> ${escapeHtml(u.submitter_name)}</span>
                  <span><strong>Completion date:</strong> ${formatDate(u.completion_date)}</span>
                  <span><strong>Area:</strong> ${escapeHtml(u.location_area)}</span>
                  <span><strong>Participants:</strong> ${Number(u.participant_count)}</span>
                </div>

                ${beforeAfterGallery(u.before_photos, u.after_photos)}

                ${
                  u.can_review
                    ? `
                    <div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--border)">
                      <div class="form-field" style="margin-bottom:10px">
                        <label for="reviewNote-${u.id}">Verification Note / Reason (required if rejecting)</label>
                        <input id="reviewNote-${u.id}" type="text" maxlength="1000" placeholder="Enter verification remarks or reason for rejection..." />
                      </div>
                      <div style="display:flex;gap:10px;flex-wrap:wrap">
                        <button class="btn btn-accent js-verify-btn" data-id="${u.id}" data-decision="Approved">Approve &amp; Move to Achievements</button>
                        <button class="btn btn-danger js-verify-btn" data-id="${u.id}" data-decision="Rejected">Reject Submission</button>
                      </div>
                    </div>
                  `
                    : `
                    <div class="alert alert-warning" style="margin-top:12px">
                      <strong>Blocked by self-verification policy:</strong> ${escapeHtml(u.ineligible_reason)}
                    </div>
                  `
                }
              </article>
            `
                )
                .join('')
            : emptyState('Queue is clear', 'There are currently no work updates awaiting verification.')
        }
      </section>

      <section class="panel">
        <h2 style="margin-top:0;font-size:1.15rem">Recently Reviewed History (${reviewed.length})</h2>
        ${
          reviewed.length
            ? `
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Problem</th>
                    <th>Submitted By</th>
                    <th>Decision</th>
                    <th>Reviewed By</th>
                    <th>Note</th>
                  </tr>
                </thead>
                <tbody>
                  ${reviewed
                    .map(
                      (u) => `
                    <tr>
                      <td><a href="#/problems/${u.problem_id}">${escapeHtml(u.problem_title)}</a></td>
                      <td>${escapeHtml(u.submitter_name)}</td>
                      <td>${statusBadge(u.verification_status)}</td>
                      <td>${escapeHtml(u.reviewer_name || '—')}</td>
                      <td>${u.review_note ? escapeHtml(u.review_note) : '—'}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `
            : '<p style="color:var(--text-muted);margin:0">No reviewed updates yet.</p>'
        }
      </section>
    `;

    bindLightboxImages(root);

    root.querySelectorAll('.js-verify-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const decision = btn.getAttribute('data-decision');
        const note = document.getElementById(`reviewNote-${id}`)?.value.trim() || '';

        if (decision === 'Rejected' && note.length < 5) {
          showToast('Please enter a rejection reason (at least 5 characters).', 'error');
          return;
        }

        btn.disabled = true;
        try {
          await apiFetch(`/api/updates/${id}/review`, {
            method: 'POST',
            body: { decision, review_note: note },
          });
          showToast(
            decision === 'Approved'
              ? 'Approved! Problem moved to Community Achievements.'
              : 'Submission rejected and volunteer notified.',
            'success'
          );
          if (state.onAuthChange) await state.onAuthChange();
          await renderVerifyPage(root);
        } catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });
  } catch (err) {
    root.innerHTML = errorState(err.message, 'retryVerifyBtn');
    document.getElementById('retryVerifyBtn')?.addEventListener('click', () => renderVerifyPage(root));
  }
}
