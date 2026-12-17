import { apiFetch } from '../api.js';
import { CATEGORIES, state } from '../state.js';
import { escapeHtml, showToast } from '../components.js';

export function renderReportPage(root) {
  if (!state.user) {
    root.innerHTML = `
      <div class="panel" style="max-width:620px;margin:16px auto">
        <h1 style="margin-top:0">Report a Community Problem</h1>
        <p style="color:var(--text-muted)">
          Please sign in or register a free Community Member or Volunteer account to submit a problem report and track volunteer updates.
        </p>
        <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:16px">
          <a href="#/auth?next=/report" class="btn btn-primary">Log In / Register</a>
          <a href="#/explore" class="btn btn-secondary">Browse Active Problems</a>
        </div>
      </div>
    `;
    return;
  }

  root.innerHTML = `
    <div style="max-width:760px;margin:0 auto">
      <div class="section-header">
        <div>
          <h1>Report a Community Problem</h1>
          <p class="section-subtitle">Share a local issue so neighbors and volunteers can organize help.</p>
        </div>
      </div>

      <div class="alert alert-warning" style="margin-bottom:18px">
        <strong>Privacy &amp; Safety Guidelines:</strong>
        <ul style="margin:6px 0 0 18px;padding:0">
          <li>Enter a <strong>general street, park, or neighborhood area</strong> — never publish exact private home or care-facility street addresses.</li>
          <li>Do <strong>not</strong> upload faces of children, old-age home residents, or identifiable individuals without permission.</li>
          <li>Location (EXIF/GPS) metadata is automatically stripped from all uploaded images.</li>
          <li>Community Connect is a volunteer coordination platform and does not forward reports to government agencies.</li>
        </ul>
      </div>

      <form id="reportForm" class="panel form-grid">
        <div class="form-field">
          <label for="problemTitle">Problem Title *</label>
          <input id="problemTitle" name="title" type="text" required minlength="5" maxlength="140" placeholder="e.g., Broken streetlight near Cedar Lane bus stop" />
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="problemCategory">Category *</label>
            <select id="problemCategory" name="category" required>
              ${CATEGORIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="problemLocation">General Area / Neighborhood *</label>
            <input id="problemLocation" name="location_area" type="text" required minlength="3" maxlength="180" placeholder="e.g., Maple Ave & Oak St Intersection" />
          </div>
        </div>

        <div class="form-field">
          <label for="problemDesc">Problem Description *</label>
          <textarea id="problemDesc" name="description" rows="4" required minlength="15" maxlength="2500" placeholder="Describe what happened, safety concerns, and what kind of volunteer help could make a difference."></textarea>
        </div>

        <div class="form-field">
          <label for="problemPhotos">Upload Photos (Optional, up to 5 images)</label>
          <input id="problemPhotos" name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple />
          <span class="field-hint">Allowed formats: JPEG, PNG, WebP &bull; Max 5 MB per photo &bull; EXIF location data stripped on upload.</span>
          <div id="reportPhotoPreview" class="preview-grid"></div>
        </div>

        <label class="checkbox-row">
          <input id="needsVolunteers" name="needs_volunteers" type="checkbox" checked />
          <span>Immediately mark status as <strong>Volunteer Needed</strong> so local volunteers can join right away.</span>
        </label>

        <div id="reportError" class="alert alert-danger hidden" role="alert"></div>

        <div style="display:flex;gap:12px;flex-wrap:wrap">
          <button id="reportSubmitBtn" type="submit" class="btn btn-primary">Submit Problem Report</button>
          <a href="#/explore" class="btn btn-secondary">Cancel</a>
        </div>
      </form>
    </div>
  `;

  const photoInput = document.getElementById('problemPhotos');
  const preview = document.getElementById('reportPhotoPreview');

  photoInput.addEventListener('change', () => {
    preview.innerHTML = '';
    const files = Array.from(photoInput.files || []).slice(0, 5);
    for (const file of files) {
      const url = URL.createObjectURL(file);
      const item = document.createElement('div');
      item.className = 'preview-item';
      item.innerHTML = `<img src="${url}" alt="Selected photo preview" />`;
      preview.appendChild(item);
    }
  });

  document.getElementById('reportForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('reportError');
    const submitBtn = document.getElementById('reportSubmitBtn');
    errBox.classList.add('hidden');

    const files = Array.from(photoInput.files || []);
    if (files.length > 5) {
      errBox.textContent = 'Please select at most 5 photos.';
      errBox.classList.remove('hidden');
      return;
    }

    const fd = new FormData();
    fd.append('title', document.getElementById('problemTitle').value.trim());
    fd.append('category', document.getElementById('problemCategory').value);
    fd.append('location_area', document.getElementById('problemLocation').value.trim());
    fd.append('description', document.getElementById('problemDesc').value.trim());
    fd.append('needs_volunteers', document.getElementById('needsVolunteers').checked ? 'true' : 'false');
    for (const file of files) {
      fd.append('photos', file);
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting...';
    try {
      const res = await apiFetch('/api/problems', { method: 'POST', body: fd });
      showToast('Problem reported successfully!', 'success');
      window.location.hash = `#/problems/${res.id}`;
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit Problem Report';
    }
  });
}
