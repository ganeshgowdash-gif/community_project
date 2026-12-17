import { apiUpload } from '../api.js';
import { CATEGORIES, state } from '../state.js';
import { escapeHtml, showToast } from '../components.js';

const PHOTO_LIMIT = 5;
const MAX_PHOTO_SIZE = 5 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const CATEGORY_LABELS = {
  'Damaged Roads': 'Road damage / potholes',
  'Garbage Overflow': 'Garbage and waste',
  'Water Leakage': 'Water leakage / drainage problems',
  'Broken Streetlights': 'Street lights',
};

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
          <li>GPS locations are rounded to an approximate area and included in the public report.</li>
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
              ${CATEGORIES.map(
                (category) =>
                  `<option value="${escapeHtml(category)}">${escapeHtml(CATEGORY_LABELS[category] || category)}</option>`
              ).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="problemLocation">General Area / Neighborhood *</label>
            <div class="gps-location-row">
              <input id="problemLocation" name="location_area" type="text" required minlength="3" maxlength="180" placeholder="e.g., Maple Ave & Oak St Intersection" />
              <button id="useCurrentLocationBtn" type="button" class="btn btn-secondary">Use Current Location</button>
            </div>
            <span id="locationMessage" class="field-hint" aria-live="polite">GPS permission is requested only when you choose to use your current location.</span>
          </div>
        </div>

        <div class="form-field">
          <label for="problemDesc">Problem Description *</label>
          <textarea id="problemDesc" name="description" rows="4" required minlength="15" maxlength="2500" placeholder="Describe what happened, safety concerns, and what kind of volunteer help could make a difference."></textarea>
        </div>

        <div class="form-field">
          <span class="form-field-label">Photos (Optional, up to ${PHOTO_LIMIT})</span>
          <input id="cameraPhotoInput" class="hidden" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" />
          <input id="galleryPhotoInput" class="hidden" type="file" accept="image/jpeg,image/png,image/webp" multiple />
          <div class="photo-picker-actions">
            <button id="takePhotoBtn" type="button" class="btn btn-secondary">Take Photo</button>
            <button id="chooseGalleryBtn" type="button" class="btn btn-secondary">Choose from Gallery</button>
            <span id="photoCount" class="field-hint" aria-live="polite">0 of ${PHOTO_LIMIT} photos selected</span>
          </div>
          <span class="field-hint">JPEG, PNG, or WebP &bull; Max 5 MB each &bull; photo location metadata is removed on upload.</span>
          <div id="reportPhotoError" class="alert alert-danger hidden" role="alert"></div>
          <div id="reportPhotoPreview" class="preview-grid"></div>
        </div>

        <label class="checkbox-row">
          <input id="needsVolunteers" name="needs_volunteers" type="checkbox" checked />
          <span>Immediately mark status as <strong>Volunteer Needed</strong> so local volunteers can join right away.</span>
        </label>

        <div id="reportError" class="alert alert-danger hidden" role="alert"></div>

        <div id="reportUploadProgress" class="upload-progress hidden" role="status" aria-live="polite">
          <progress id="reportUploadBar" max="100" value="0"></progress>
          <span id="reportUploadText">Preparing upload...</span>
        </div>

        <div style="display:flex;gap:12px;flex-wrap:wrap">
          <button id="reportSubmitBtn" type="submit" class="btn btn-primary">Submit Problem</button>
          <a href="#/explore" class="btn btn-secondary">Cancel</a>
        </div>
      </form>
    </div>
  `;

  const cameraInput = document.getElementById('cameraPhotoInput');
  const galleryInput = document.getElementById('galleryPhotoInput');
  const preview = document.getElementById('reportPhotoPreview');
  const photoError = document.getElementById('reportPhotoError');
  const photoCount = document.getElementById('photoCount');
  const locationInput = document.getElementById('problemLocation');
  const locationMessage = document.getElementById('locationMessage');
  const selectedPhotos = [];
  const previewUrls = [];
  let replacementIndex = null;

  function showPhotoError(message = '') {
    photoError.textContent = message;
    photoError.classList.toggle('hidden', !message);
  }

  function releasePreviewUrls() {
    while (previewUrls.length) {
      URL.revokeObjectURL(previewUrls.pop());
    }
  }

  function renderSelectedPhotos() {
    releasePreviewUrls();
    preview.innerHTML = selectedPhotos
      .map((file, index) => {
        const url = URL.createObjectURL(file);
        previewUrls.push(url);
        return `
          <div class="preview-item report-photo-item">
            <img src="${url}" alt="Preview of ${escapeHtml(file.name)}" />
            <span class="report-photo-name">${escapeHtml(file.name)}</span>
            <div class="report-photo-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-photo-action="replace" data-photo-index="${index}">Replace</button>
              <button type="button" class="btn btn-secondary btn-sm" data-photo-action="remove" data-photo-index="${index}">Remove</button>
            </div>
          </div>
        `;
      })
      .join('');
    photoCount.textContent = `${selectedPhotos.length} of ${PHOTO_LIMIT} photos selected`;
  }

  function validPhotos(files) {
    const accepted = [];
    for (const file of files) {
      if (!ALLOWED_PHOTO_TYPES.has(file.type)) {
        showPhotoError('Choose a JPEG, PNG, or WebP image.');
      } else if (file.size > MAX_PHOTO_SIZE) {
        showPhotoError(`${file.name} is larger than 5 MB. Choose a smaller photo.`);
      } else {
        accepted.push(file);
      }
    }
    return accepted;
  }

  function addPhotos(files) {
    const accepted = validPhotos(files);
    const availableSlots = PHOTO_LIMIT - selectedPhotos.length;
    selectedPhotos.push(...accepted.slice(0, availableSlots));
    if (accepted.length > availableSlots) {
      showPhotoError(`You can attach up to ${PHOTO_LIMIT} photos. Remove a photo before adding another.`);
    }
    renderSelectedPhotos();
  }

  document.getElementById('takePhotoBtn').addEventListener('click', () => {
    cameraInput.click();
  });

  document.getElementById('chooseGalleryBtn').addEventListener('click', () => {
    replacementIndex = null;
    galleryInput.multiple = true;
    galleryInput.value = '';
    galleryInput.click();
  });

  cameraInput.addEventListener('change', () => {
    showPhotoError();
    addPhotos(Array.from(cameraInput.files || []));
    cameraInput.value = '';
  });

  galleryInput.addEventListener('change', () => {
    const files = Array.from(galleryInput.files || []);
    showPhotoError();
    if (replacementIndex !== null && files.length) {
      const [replacement] = validPhotos(files.slice(0, 1));
      if (replacement) selectedPhotos[replacementIndex] = replacement;
      renderSelectedPhotos();
    } else if (replacementIndex === null) {
      addPhotos(files);
    }
    replacementIndex = null;
    galleryInput.multiple = true;
    galleryInput.value = '';
  });

  preview.addEventListener('click', (event) => {
    const button = event.target.closest('[data-photo-action]');
    if (!button) return;

    const index = Number(button.getAttribute('data-photo-index'));
    if (!Number.isInteger(index) || index < 0 || index >= selectedPhotos.length) return;

    showPhotoError();
    if (button.getAttribute('data-photo-action') === 'remove') {
      selectedPhotos.splice(index, 1);
      renderSelectedPhotos();
      return;
    }

    replacementIndex = index;
    galleryInput.multiple = false;
    galleryInput.value = '';
    galleryInput.click();
  });

  window.addEventListener('hashchange', releasePreviewUrls, { once: true });

  document.getElementById('useCurrentLocationBtn').addEventListener('click', () => {
    if (!navigator.geolocation) {
      locationMessage.textContent = 'Current location is not available in this browser. Enter the general area manually.';
      return;
    }

    const locationButton = document.getElementById('useCurrentLocationBtn');
    locationButton.disabled = true;
    locationMessage.textContent = 'Requesting location permission...';
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const latitude = coords.latitude.toFixed(3);
        const longitude = coords.longitude.toFixed(3);
        locationInput.value = `Approximate GPS area: ${latitude}, ${longitude}`;
        locationMessage.textContent = 'Approximate location added and rounded to about 100 metres. Review it before submitting.';
        locationButton.disabled = false;
      },
      (error) => {
        const message =
          error.code === 1
            ? 'Location permission was denied. Allow it in your browser settings or enter the area manually.'
            : error.code === 3
              ? 'Getting your location timed out. Try again or enter the area manually.'
              : 'Unable to get your location. Enter the general area manually.';
        locationMessage.textContent = message;
        locationButton.disabled = false;
      },
      { enableHighAccuracy: false, maximumAge: 60000, timeout: 10000 }
    );
  });

  document.getElementById('reportForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('reportError');
    const submitBtn = document.getElementById('reportSubmitBtn');
    errBox.classList.add('hidden');

    const fd = new FormData();
    fd.append('title', document.getElementById('problemTitle').value.trim());
    fd.append('category', document.getElementById('problemCategory').value);
    fd.append('location_area', document.getElementById('problemLocation').value.trim());
    fd.append('description', document.getElementById('problemDesc').value.trim());
    fd.append('needs_volunteers', document.getElementById('needsVolunteers').checked ? 'true' : 'false');
    for (const file of selectedPhotos) {
      fd.append('photos', file);
    }

    const progressContainer = document.getElementById('reportUploadProgress');
    const progressBar = document.getElementById('reportUploadBar');
    const progressText = document.getElementById('reportUploadText');
    const photoButtons = [
      document.getElementById('takePhotoBtn'),
      document.getElementById('chooseGalleryBtn'),
      ...preview.querySelectorAll('[data-photo-action]'),
    ];
    progressBar.value = 0;
    progressText.textContent = 'Uploading report...';
    progressContainer.classList.remove('hidden');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Uploading...';
    photoButtons.forEach((button) => {
      button.disabled = true;
    });
    try {
      const res = await apiUpload('/api/problems', fd, (percent) => {
        progressBar.value = percent;
        progressText.textContent =
          percent === 100 ? 'Upload complete. Saving report...' : `Uploading report... ${percent}%`;
      });
      showToast('Problem reported successfully!', 'success');
      window.location.hash = `#/problems/${res.id}`;
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
      progressContainer.classList.add('hidden');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit Problem';
      photoButtons.forEach((button) => {
        button.disabled = false;
      });
    }
  });
}
