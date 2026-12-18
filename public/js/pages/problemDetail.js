import { apiFetch } from '../api.js';
import { resolveAssetUrl } from '../config.js';
import { state } from '../state.js';
import {
  escapeHtml,
  formatDate,
  formatDateTime,
  statusBadge,
  categoryBadge,
  loadingState,
  errorState,
  beforeAfterGallery,
  bindLightboxImages,
  problemPostActions,
  bindProblemPostActions,
  showToast,
} from '../components.js';

export async function renderProblemDetailPage(root, problemId) {
  root.innerHTML = loadingState('Loading problem report...');

  try {
    const { problem } = await apiFetch(`/api/problems/${problemId}`);
    const todayStr = new Date().toISOString().slice(0, 10);

    const canVolunteer =
      state.user &&
      !problem.has_volunteered &&
      ['Reported', 'Volunteer Needed', 'In Progress'].includes(problem.status);

    const canSubmitUpdate =
      state.user &&
      problem.has_volunteered &&
      ['In Progress', 'Rejected'].includes(problem.status);

    const isAdmin = state.user?.role === 'Admin';

    root.innerHTML = `
      <div style="margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
        <a href="${problem.status === 'Completed' ? '#/achievements' : '#/explore'}" class="btn btn-secondary btn-sm">
          &larr; Back to ${problem.status === 'Completed' ? 'Achievements' : 'Active Problems'}
        </a>
        <span style="font-size:0.86rem;color:var(--text-muted)">Report #${problem.id}</span>
      </div>

      <article class="panel">
        <div class="card-meta-row" style="margin-bottom:10px">
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${categoryBadge(problem.category)}
            ${statusBadge(problem.status)}
          </div>
          <span style="font-size:0.86rem;color:var(--text-muted)">Reported ${formatDate(problem.created_at)}</span>
        </div>

        <h1 style="margin:0 0 10px;font-size:clamp(1.4rem,2.4vw,1.95rem)">${escapeHtml(problem.title)}</h1>

        <div style="display:flex;gap:18px;flex-wrap:wrap;font-size:0.9rem;color:var(--text-muted);margin-bottom:14px">
          <span><strong>Area:</strong> ${escapeHtml(problem.location_area)}</span>
          <span><strong>Reported by:</strong> ${escapeHtml(problem.reporter_name)}</span>
          <span><strong>Volunteers joined:</strong> ${problem.volunteer_count}</span>
        </div>

        <p style="margin:0 0 16px;white-space:pre-line">${escapeHtml(problem.description)}</p>

        ${problemPostActions(problem)}

        ${
          problem.report_photos.length
            ? `
            <h3 style="margin:12px 0 8px;font-size:0.98rem">Reported Problem Photos</h3>
            <div class="photo-strip">
              ${problem.report_photos
                .map(
                  (ph) =>
                    `<img class="photo-thumb js-lightbox-img" src="${escapeHtml(resolveAssetUrl(ph.file_path))}" alt="Problem report photo" />`
                )
                .join('')}
            </div>
          `
            : ''
        }
      </article>

      <section class="panel">
        <h2 style="margin-top:0;font-size:1.2rem">Volunteers &amp; Privacy Consent</h2>
        <p style="margin:0 0 10px;color:var(--text-muted)">
          <strong>${problem.volunteer_count}</strong> community volunteer${problem.volunteer_count === 1 ? '' : 's'} joined.
          ${
            problem.anonymous_volunteer_count > 0
              ? `(${problem.anonymous_volunteer_count} chose to remain anonymous.)`
              : ''
          }
        </p>

        ${
          problem.consented_volunteers.length
            ? `
            <div style="margin-bottom:14px">
              <strong style="font-size:0.88rem">Named volunteers (with consent):</strong>
              <div class="volunteer-chips">
                ${problem.consented_volunteers
                  .map((v) => `<span class="volunteer-chip">${escapeHtml(v.full_name)}</span>`)
                  .join('')}
              </div>
            </div>
          `
            : '<p style="font-size:0.88rem;color:var(--text-muted)">No publicly named volunteers yet.</p>'
        }

        ${
          !state.user && problem.status !== 'Completed'
            ? `<div class="alert alert-info">Want to help? <a href="#/auth?next=/problems/${problem.id}"><strong>Log in or register</strong></a> to volunteer for this problem.</div>`
            : ''
        }

        ${
          canVolunteer
            ? `
            <form id="volunteerForm" style="border-top:1px solid var(--border);padding-top:14px;margin-top:12px">
              <label class="checkbox-row" style="margin-bottom:12px">
                <input id="volConsentCheck" type="checkbox" checked />
                <span>I consent to displaying my name publicly in Community Achievements if this work is completed (you can withdraw consent anytime).</span>
              </label>
              <button id="joinVolunteerBtn" type="submit" class="btn btn-primary">Volunteer to Solve This Problem</button>
            </form>
          `
            : ''
        }

        ${
          problem.has_volunteered
            ? `
            <div class="alert alert-success" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:12px">
              <span>You are a volunteer on this problem. Name visibility: <strong>${
                problem.my_consent_public_name ? 'Publicly named' : 'Anonymous'
              }</strong></span>
              <button id="toggleConsentBtn" type="button" class="btn btn-secondary btn-sm">
                ${problem.my_consent_public_name ? 'Withdraw Name Consent' : 'Consent to Show My Name'}
              </button>
            </div>
          `
            : ''
        }
      </section>

      ${
        canSubmitUpdate
          ? `
        <section class="panel">
          <h2 style="margin-top:0;font-size:1.2rem">Submit Completion Update</h2>
          <p class="section-subtitle" style="margin-bottom:14px">
            Upload before-and-after photos and describe the completed work. Submissions enter <strong>Submitted for Verification</strong> until an independent Admin or authorized verifier reviews them.
          </p>
          <div class="alert alert-warning" style="margin-bottom:14px">
            <strong>Safety check:</strong> Ensure no faces of children, senior residents, or non-consenting people appear in photos, and avoid exact private residential addresses. EXIF/GPS metadata is stripped automatically.
          </div>

          <form id="workUpdateForm" class="form-grid">
            <div class="form-row-2">
              <div class="form-field">
                <label for="updProblemId">Original Problem ID</label>
                <input id="updProblemId" type="text" value="#${problem.id}" readonly />
              </div>
              <div class="form-field">
                <label for="updCompletionDate">Completion Date *</label>
                <input id="updCompletionDate" type="date" required value="${todayStr}" />
              </div>
            </div>

            <div class="form-field">
              <label for="updWorkCompleted">What Work Was Completed *</label>
              <input id="updWorkCompleted" type="text" required minlength="5" maxlength="300" placeholder="e.g., Repaired bench slats, cleared storm grate, replaced handrail bolts" />
            </div>

            <div class="form-field">
              <label for="updSolution">Description of the Solution *</label>
              <textarea id="updSolution" rows="4" required minlength="15" maxlength="3000" placeholder="Explain how the team solved the problem and safety steps taken."></textarea>
            </div>

            <div class="form-row-2">
              <div class="form-field">
                <label for="updLocation">Location Area *</label>
                <input id="updLocation" type="text" required minlength="3" maxlength="180" value="${escapeHtml(problem.location_area)}" />
              </div>
              <div class="form-field">
                <label for="updParticipants">Total Number of Participants *</label>
                <input id="updParticipants" type="number" required min="1" max="500" value="${Math.max(1, problem.volunteer_count)}" />
                <span class="field-hint">Include everyone who helped, including volunteers who chose not to be named.</span>
              </div>
            </div>

            <div class="form-row-2">
              <div class="form-field">
                <label for="updBeforePhotos">Before-Work Photos * (1–6 images)</label>
                <input id="updBeforePhotos" type="file" accept="image/jpeg,image/png,image/webp" multiple required />
                <div id="beforePreview" class="preview-grid"></div>
              </div>
              <div class="form-field">
                <label for="updAfterPhotos">After-Work Photos * (1–6 images)</label>
                <input id="updAfterPhotos" type="file" accept="image/jpeg,image/png,image/webp" multiple required />
                <div id="afterPreview" class="preview-grid"></div>
              </div>
            </div>

            <div class="form-field">
              <label for="updMessage">Optional Message from Volunteers</label>
              <textarea id="updMessage" rows="2" maxlength="1000" placeholder="Share a thank-you note or follow-up tip for neighbors."></textarea>
            </div>

            <div id="updateFormError" class="alert alert-danger hidden" role="alert"></div>
            <div>
              <button id="submitUpdateBtn" type="submit" class="btn btn-accent">Submit Work for Verification</button>
            </div>
          </form>
        </section>
      `
          : ''
      }

      ${
        isAdmin && problem.status !== 'Completed'
          ? `
        <section class="panel">
          <h2 style="margin-top:0;font-size:1.1rem">Admin Status Triage</h2>
          <p class="field-hint" style="margin-top:0">Move reported problems to Volunteer Needed, reopen rejected items, or reject invalid reports. Marking Completed requires verifying a submitted work update.</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px">
            ${
              problem.status !== 'Volunteer Needed'
                ? `<button class="btn btn-secondary btn-sm js-admin-status" data-status="Volunteer Needed">Mark Volunteer Needed</button>`
                : ''
            }
            ${
              problem.status === 'Rejected'
                ? `<button class="btn btn-secondary btn-sm js-admin-status" data-status="In Progress">Reopen as In Progress</button>`
                : ''
            }
            ${
              problem.status !== 'Rejected'
                ? `<button class="btn btn-danger btn-sm js-admin-status" data-status="Rejected">Reject Problem</button>`
                : ''
            }
          </div>
        </section>
      `
          : ''
      }

      <section class="panel">
        <h2 style="margin-top:0;font-size:1.2rem">Completion Updates (${problem.updates.length})</h2>
        ${
          problem.updates.length
            ? problem.updates
                .map(
                  (u) => `
              <div style="border:1px solid var(--border);border-radius:12px;padding:16px;margin-bottom:14px">
                <div class="card-meta-row" style="margin-bottom:8px">
                  <strong>${escapeHtml(u.work_completed)}</strong>
                  ${statusBadge(u.verification_status)}
                </div>
                <p style="margin:0 0 10px;color:var(--text-muted)">${escapeHtml(u.solution_description)}</p>
                <div style="font-size:0.85rem;color:var(--text-muted);display:flex;gap:14px;flex-wrap:wrap;margin-bottom:8px">
                  <span><strong>Submitted by:</strong> ${escapeHtml(u.submitter_name)}</span>
                  <span><strong>Completion date:</strong> ${formatDate(u.completion_date)}</span>
                  <span><strong>Participants:</strong> ${Number(u.participant_count)}</span>
                  <span><strong>Submitted:</strong> ${formatDateTime(u.submitted_at)}</span>
                </div>
                ${
                  u.volunteer_message
                    ? `<p style="margin:6px 0 10px;font-style:italic">"${escapeHtml(u.volunteer_message)}"</p>`
                    : ''
                }
                ${beforeAfterGallery(u.before_photos, u.after_photos)}
                ${
                  u.reviewed_by
                    ? `
                    <div class="alert ${u.verification_status === 'Approved' ? 'alert-success' : 'alert-danger'}" style="margin-top:10px">
                      <strong>${u.verification_status === 'Approved' ? 'Approved' : 'Rejected'} by ${escapeHtml(u.reviewer_name)}</strong>
                      on ${formatDateTime(u.reviewed_at)}
                      ${u.review_note ? `— "${escapeHtml(u.review_note)}"` : ''}
                    </div>
                  `
                    : ''
                }
              </div>
            `
                )
                .join('')
            : '<p style="color:var(--text-muted);margin:0">No completion updates have been submitted yet.</p>'
        }
      </section>

      <section class="panel">
        <h2 style="margin-top:0;font-size:1.2rem">Preserved Status History</h2>
        <ul class="timeline">
          ${problem.history
            .map(
              (h) => `
            <li>
              <div>
                ${statusBadge(h.to_status)}
                <span style="font-size:0.85rem;color:var(--text-muted);margin-left:6px">
                  by <strong>${escapeHtml(h.changed_by_name)}</strong> (${escapeHtml(h.changed_by_role)}) &bull; ${formatDateTime(h.created_at)}
                </span>
              </div>
              ${h.note ? `<div style="font-size:0.88rem;color:var(--text-muted);margin-top:4px">${escapeHtml(h.note)}</div>` : ''}
            </li>
          `
            )
            .join('')}
        </ul>
      </section>
    `;

    bindLightboxImages(root);
    bindProblemPostActions(root, (action) => {
      if (action === 'delete') {
        window.location.hash = '#/explore';
      } else {
        return renderProblemDetailPage(root, problemId);
      }
    });

    document.getElementById('volunteerForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('joinVolunteerBtn');
      const consent = document.getElementById('volConsentCheck').checked;
      btn.disabled = true;
      try {
        await apiFetch(`/api/problems/${problem.id}/volunteer`, {
          method: 'POST',
          body: { consent_public_name: consent },
        });
        showToast('Thank you for volunteering!', 'success');
        await renderProblemDetailPage(root, problemId);
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
      }
    });

    document.getElementById('toggleConsentBtn')?.addEventListener('click', async () => {
      try {
        const nextConsent = !problem.my_consent_public_name;
        await apiFetch(`/api/problems/${problem.id}/consent`, {
          method: 'PATCH',
          body: { consent_public_name: nextConsent },
        });
        showToast(
          nextConsent ? 'Your name will now be shown publicly.' : 'Your public name consent has been withdrawn.',
          'success'
        );
        await renderProblemDetailPage(root, problemId);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    const wirePreview = (inputId, previewId) => {
      const input = document.getElementById(inputId);
      const box = document.getElementById(previewId);
      input?.addEventListener('change', () => {
        box.innerHTML = '';
        for (const f of Array.from(input.files || []).slice(0, 6)) {
          const item = document.createElement('div');
          item.className = 'preview-item';
          item.innerHTML = `<img src="${URL.createObjectURL(f)}" alt="Preview" />`;
          box.appendChild(item);
        }
      });
    };
    wirePreview('updBeforePhotos', 'beforePreview');
    wirePreview('updAfterPhotos', 'afterPreview');

    document.getElementById('workUpdateForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('updateFormError');
      const btn = document.getElementById('submitUpdateBtn');
      errBox.classList.add('hidden');

      const beforeFiles = Array.from(document.getElementById('updBeforePhotos').files || []);
      const afterFiles = Array.from(document.getElementById('updAfterPhotos').files || []);
      if (!beforeFiles.length || !afterFiles.length) {
        errBox.textContent = 'Please attach at least one before-work photo and one after-work photo.';
        errBox.classList.remove('hidden');
        return;
      }

      const fd = new FormData();
      fd.append('work_completed', document.getElementById('updWorkCompleted').value.trim());
      fd.append('solution_description', document.getElementById('updSolution').value.trim());
      fd.append('completion_date', document.getElementById('updCompletionDate').value);
      fd.append('location_area', document.getElementById('updLocation').value.trim());
      fd.append('participant_count', document.getElementById('updParticipants').value);
      fd.append('volunteer_message', document.getElementById('updMessage').value.trim());
      for (const f of beforeFiles) fd.append('before_photos', f);
      for (const f of afterFiles) fd.append('after_photos', f);

      btn.disabled = true;
      btn.textContent = 'Uploading & Submitting...';
      try {
        await apiFetch(`/api/problems/${problem.id}/updates`, { method: 'POST', body: fd });
        showToast('Work update submitted for verification!', 'success');
        await renderProblemDetailPage(root, problemId);
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Submit Work for Verification';
      }
    });

    root.querySelectorAll('.js-admin-status').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextStatus = btn.getAttribute('data-status');
        const note = window.prompt(`Optional note for changing status to "${nextStatus}":`, '') ?? '';
        try {
          await apiFetch(`/api/problems/${problem.id}/status`, {
            method: 'PATCH',
            body: { status: nextStatus, note },
          });
          showToast(`Status updated to ${nextStatus}`, 'success');
          await renderProblemDetailPage(root, problemId);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  } catch (err) {
    root.innerHTML = errorState(err.message, 'retryProblemDetail');
    document
      .getElementById('retryProblemDetail')
      ?.addEventListener('click', () => renderProblemDetailPage(root, problemId));
  }
}
