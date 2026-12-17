import { getApiBaseUrl, setApiBaseUrl, resolveAssetUrl } from './config.js';

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return escapeHtml(iso);
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return escapeHtml(iso);
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function statusClass(status) {
  switch (status) {
    case 'Reported':
      return 'status-reported';
    case 'Volunteer Needed':
      return 'status-volunteer-needed';
    case 'In Progress':
      return 'status-in-progress';
    case 'Submitted for Verification':
      return 'status-submitted';
    case 'Completed':
    case 'Approved':
      return 'status-completed';
    case 'Rejected':
      return 'status-rejected';
    default:
      return 'status-reported';
  }
}

export function statusBadge(status) {
  return `<span class="badge ${statusClass(status)}">${escapeHtml(status)}</span>`;
}

export function categoryBadge(category) {
  return `<span class="badge badge-category">${escapeHtml(category)}</span>`;
}

export function loadingState(message = 'Loading...') {
  return `
    <div class="state-box" role="status">
      <div class="spinner" aria-hidden="true"></div>
      <div>${escapeHtml(message)}</div>
    </div>
  `;
}

export function emptyState(title, message, actionHtml = '') {
  return `
    <div class="state-box">
      <h3 style="margin:0 0 6px;color:var(--text)">${escapeHtml(title)}</h3>
      <p style="margin:0 0 14px">${escapeHtml(message)}</p>
      ${actionHtml}
    </div>
  `;
}

export function errorState(message, retryId = 'retryBtn') {
  const currentBase = getApiBaseUrl();
  const showBackendHelper =
    window.location.hostname.endsWith('github.io') ||
    message.includes('Backend API not found') ||
    Boolean(currentBase);

  return `
    <div class="alert alert-danger" role="alert">
      <strong>Could not load data:</strong> ${escapeHtml(message)}
      <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <button id="${escapeHtml(retryId)}" class="btn btn-secondary btn-sm" type="button">Try Again</button>
      </div>
      ${
        showBackendHelper
          ? `
          <div style="margin-top:12px;padding-top:12px;border-top:1px solid rgba(127,29,29,0.2)">
            <label for="ccBackendUrlInput" style="display:block;font-weight:600;font-size:0.85rem;margin-bottom:6px">
              Separately Hosted Backend URL (Express + SQLite server):
            </label>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <input id="ccBackendUrlInput" type="url" value="${escapeHtml(currentBase)}" placeholder="https://your-community-api.onrender.com" style="flex:1;min-width:220px;padding:7px 10px;border-radius:8px;border:1px solid var(--border)" />
              <button id="ccSaveBackendBtn" class="btn btn-primary btn-sm" type="button">Save &amp; Reconnect</button>
            </div>
          </div>
        `
          : ''
      }
    </div>
  `;
}

export function bindBackendHelper(onReconnect) {
  const btn = document.getElementById('ccSaveBackendBtn');
  const input = document.getElementById('ccBackendUrlInput');
  if (!btn || !input) return;
  btn.addEventListener('click', () => {
    setApiBaseUrl(input.value);
    if (typeof onReconnect === 'function') {
      onReconnect();
    } else {
      window.location.reload();
    }
  });
}

export function problemCard(p) {
  const cover = p.cover_photo
    ? `<img class="card-cover" src="${escapeHtml(resolveAssetUrl(p.cover_photo))}" alt="${escapeHtml(p.title)}" loading="lazy" />`
    : `<div class="card-cover-placeholder">No photo uploaded</div>`;

  return `
    <article class="card">
      ${cover}
      <div class="card-body">
        <div class="card-meta-row">
          ${categoryBadge(p.category)}
          ${statusBadge(p.status)}
        </div>
        <h3 class="card-title">
          <a href="#/problems/${p.id}" style="color:var(--text)">${escapeHtml(p.title)}</a>
        </h3>
        <p class="card-desc">${escapeHtml(p.description)}</p>
        <div style="font-size:0.84rem;color:var(--text-muted)">
          <strong>Area:</strong> ${escapeHtml(p.location_area)}
        </div>
        <div class="card-footer">
          <span>${Number(p.volunteer_count || 0)} volunteer${Number(p.volunteer_count) === 1 ? '' : 's'}</span>
          <a href="#/problems/${p.id}" class="btn btn-secondary btn-sm">View Details</a>
        </div>
      </div>
    </article>
  `;
}

export function beforeAfterGallery(beforePhotos = [], afterPhotos = []) {
  const renderStrip = (photos, emptyText) => {
    if (!photos.length) {
      return `<div style="font-size:0.84rem;color:var(--text-muted)">${escapeHtml(emptyText)}</div>`;
    }
    return `
      <div class="photo-strip">
        ${photos
          .map(
            (ph) =>
              `<img class="photo-thumb js-lightbox-img" src="${escapeHtml(resolveAssetUrl(ph.file_path))}" alt="Community work photo" loading="lazy" />`
          )
          .join('')}
      </div>
    `;
  };

  return `
    <div class="before-after-grid">
      <div class="ba-column">
        <span class="ba-label before">Before Work (${beforePhotos.length})</span>
        ${renderStrip(beforePhotos, 'No before-work photos')}
      </div>
      <div class="ba-column">
        <span class="ba-label after">After Work (${afterPhotos.length})</span>
        ${renderStrip(afterPhotos, 'No after-work photos')}
      </div>
    </div>
  `;
}

export function bindLightboxImages(container) {
  container.querySelectorAll('.js-lightbox-img').forEach((img) => {
    img.addEventListener('click', () => {
      openModal(
        'Photo Preview',
        `<img src="${escapeHtml(img.getAttribute('src'))}" alt="Enlarged work photo" style="width:100%;border-radius:10px" />`
      );
    });
  });
}

export function openModal(title, bodyHtml) {
  const backdrop = document.getElementById('modalBackdrop');
  document.getElementById('modalTitle').textContent = title;
  const body = document.getElementById('modalBody');
  body.innerHTML = bodyHtml;
  backdrop.classList.remove('hidden');
  return body;
}

export function closeModal() {
  const backdrop = document.getElementById('modalBackdrop');
  backdrop.classList.add('hidden');
  document.getElementById('modalBody').innerHTML = '';
}

export function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 4000);
}
