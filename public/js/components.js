import { resolveAssetUrl } from './config.js';
import { apiFetch } from './api.js';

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
  return `
    <div class="alert alert-danger" role="alert">
      <strong>Could not load data:</strong> ${escapeHtml(message)}
      <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <button id="${escapeHtml(retryId)}" class="btn btn-secondary btn-sm" type="button">Try Again</button>
      </div>
    </div>
  `;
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
        ${problemPostActions(p)}
      </div>
    </article>
  `;
}

export function problemPostActions(problem) {
  if (problem.is_owner) {
    return `
      <div class="card-footer">
        <button type="button" class="btn btn-danger btn-sm" data-problem-action="delete"
          data-problem-id="${Number(problem.id)}" data-problem-title="${escapeHtml(problem.title)}">Delete Post</button>
      </div>
    `;
  }
  if (!problem.can_report) return '';
  return `
    <div class="card-footer">
      ${
        problem.has_reported
          ? '<button type="button" class="btn btn-secondary btn-sm" disabled>Post Reported</button>'
          : `<button type="button" class="btn btn-secondary btn-sm" data-problem-action="report"
              data-problem-id="${Number(problem.id)}">Report Post</button>`
      }
    </div>
  `;
}

export function bindProblemPostActions(container, onChanged) {
  container.querySelectorAll('[data-problem-action]').forEach((button) => {
    button.addEventListener('click', async () => {
      const action = button.getAttribute('data-problem-action');
      const problemId = Number(button.getAttribute('data-problem-id'));
      if (!Number.isInteger(problemId) || problemId <= 0) return;

      if (action === 'delete') {
        const title = button.getAttribute('data-problem-title') || 'this post';
        if (!window.confirm(`Delete "${title}" and its related photos and activity? This cannot be undone.`)) {
          return;
        }
      }

      button.disabled = true;
      try {
        if (action === 'delete') {
          await apiFetch(`/api/problems/${problemId}`, { method: 'DELETE' });
          showToast('Post deleted successfully.', 'success');
        } else if (action === 'report') {
          await apiFetch(`/api/problems/${problemId}/report`, { method: 'POST' });
          showToast('Post reported for review.', 'success');
        } else {
          return;
        }
      } catch (err) {
        showToast(err.message, 'error');
        button.disabled = false;
        return;
      }

      if (onChanged) await onChanged(action, problemId);
    });
  });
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
