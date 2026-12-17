import { apiFetch } from './api.js';
import {
  getApiBaseUrl,
  setApiBaseUrl,
  applyApiBaseFromQuery,
  setCrossOriginSessionToken,
} from './config.js';
import { state } from './state.js';
import { escapeHtml, formatDateTime, openModal, closeModal, showToast } from './components.js';
import { renderHomePage } from './pages/home.js';
import { renderExplorePage } from './pages/explore.js';
import { renderReportPage } from './pages/report.js';
import { renderProblemDetailPage } from './pages/problemDetail.js';
import { renderAchievementsPage } from './pages/achievements.js';
import { renderActivitiesPage } from './pages/activities.js';
import { renderVerifyPage } from './pages/verify.js';
import { renderAdminPage } from './pages/admin.js';
import { renderAuthPage } from './pages/auth.js';

const appRoot = document.getElementById('appRoot');
const mainNav = document.getElementById('mainNav');
const mobileMenuBtn = document.getElementById('mobileMenuBtn');
const authHeaderSlot = document.getElementById('authHeaderSlot');
const notifWrapper = document.getElementById('notifWrapper');
const notifBtn = document.getElementById('notifBtn');
const notifBadge = document.getElementById('notifBadge');
const notifDropdown = document.getElementById('notifDropdown');
const notifList = document.getElementById('notifList');

function updateNavVisibility() {
  document.querySelectorAll('.auth-only').forEach((el) => {
    el.classList.toggle('hidden', !state.user);
  });
  document.querySelectorAll('.verifier-only').forEach((el) => {
    el.classList.toggle('hidden', !state.user?.can_verify);
  });
  document.querySelectorAll('.admin-only').forEach((el) => {
    el.classList.toggle('hidden', state.user?.role !== 'Admin');
  });

  notifWrapper.classList.toggle('hidden', !state.user);

  if (state.user) {
    authHeaderSlot.innerHTML = `
      <div class="user-pill">
        <span class="user-name">${escapeHtml(state.user.full_name)}</span>
        <span class="role-chip">${escapeHtml(state.user.role)}</span>
        <button id="logoutBtn" class="btn-link" type="button" style="color:var(--danger)">Log out</button>
      </div>
    `;
    document.getElementById('logoutBtn')?.addEventListener('click', async () => {
      try {
        await apiFetch('/api/auth/logout', { method: 'POST' });
      } catch (_) {
        // clear local state even if backend unreachable
      }
      setCrossOriginSessionToken('');
      await syncAuth();
      showToast('Logged out.');
      window.location.hash = '#/';
    });
  } else {
    authHeaderSlot.innerHTML = `<a href="#/auth" class="btn btn-primary btn-sm">Log In / Register</a>`;
  }
}

async function refreshNotifications() {
  if (!state.user) {
    state.notifications = [];
    state.unreadNotifications = 0;
    notifBadge.classList.add('hidden');
    return;
  }

  try {
    const data = await apiFetch('/api/notifications');
    state.notifications = data.notifications;
    state.unreadNotifications = data.unreadCount;

    if (data.unreadCount > 0) {
      notifBadge.textContent = data.unreadCount > 99 ? '99+' : String(data.unreadCount);
      notifBadge.classList.remove('hidden');
    } else {
      notifBadge.classList.add('hidden');
    }

    if (!data.notifications.length) {
      notifList.innerHTML = '<div style="padding:18px;text-align:center;color:var(--text-muted);font-size:0.9rem">No notifications yet.</div>';
      return;
    }

    notifList.innerHTML = data.notifications
      .map(
        (n) => `
        <div class="notif-item ${n.is_read ? '' : 'unread'}" data-id="${n.id}" data-problem="${n.related_problem_id || ''}">
          <strong style="font-size:0.88rem">${escapeHtml(n.title)}</strong>
          <div style="font-size:0.84rem;color:var(--text-muted)">${escapeHtml(n.message)}</div>
          <small>${formatDateTime(n.created_at)}</small>
        </div>
      `
      )
      .join('');

    notifList.querySelectorAll('.notif-item').forEach((item) => {
      item.addEventListener('click', async () => {
        const id = item.getAttribute('data-id');
        const problemId = item.getAttribute('data-problem');
        try {
          await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
          await refreshNotifications();
        } catch (_) {
          // ignore
        }
        notifDropdown.classList.add('hidden');
        if (problemId) {
          window.location.hash = `#/problems/${problemId}`;
        }
      });
    });
  } catch (_) {
    // ignore background polling errors
  }
}

async function syncAuth() {
  try {
    const me = await apiFetch('/api/auth/me');
    state.user = me.user;
    state.unreadNotifications = me.unreadNotifications || 0;
  } catch (_) {
    state.user = null;
    state.unreadNotifications = 0;
  }
  updateNavVisibility();
  await refreshNotifications();
}

state.onAuthChange = syncAuth;

function setActiveNavLink(route) {
  document.querySelectorAll('.main-nav a').forEach((a) => {
    const target = a.getAttribute('data-route');
    a.classList.toggle('active', target === route);
  });
}

async function handleRoute() {
  mainNav.classList.remove('open');
  mobileMenuBtn.setAttribute('aria-expanded', 'false');
  notifDropdown.classList.add('hidden');

  const rawHash = window.location.hash.replace(/^#/, '') || '/';
  const [pathPart, queryPart] = rawHash.split('?');
  const params = new URLSearchParams(queryPart || '');

  const problemMatch = pathPart.match(/^\/problems\/(\d+)$/);
  if (problemMatch) {
    setActiveNavLink('/explore');
    await renderProblemDetailPage(appRoot, Number(problemMatch[1]));
    return;
  }

  setActiveNavLink(pathPart);

  switch (pathPart) {
    case '/':
      await renderHomePage(appRoot);
      break;
    case '/explore':
      await renderExplorePage(appRoot);
      break;
    case '/report':
      renderReportPage(appRoot);
      break;
    case '/achievements':
      await renderAchievementsPage(appRoot);
      break;
    case '/activities':
      await renderActivitiesPage(appRoot);
      break;
    case '/verify':
      await renderVerifyPage(appRoot);
      break;
    case '/admin':
      await renderAdminPage(appRoot);
      break;
    case '/auth':
      renderAuthPage(appRoot, params.get('next') || '/activities');
      break;
    default:
      await renderHomePage(appRoot);
      break;
  }
}

mobileMenuBtn.addEventListener('click', () => {
  const isOpen = mainNav.classList.toggle('open');
  mobileMenuBtn.setAttribute('aria-expanded', String(isOpen));
});

notifBtn.addEventListener('click', async (e) => {
  e.stopPropagation();
  const hidden = notifDropdown.classList.toggle('hidden');
  notifBtn.setAttribute('aria-expanded', String(!hidden));
  if (!hidden) {
    await refreshNotifications();
  }
});

document.getElementById('markAllReadBtn').addEventListener('click', async (e) => {
  e.stopPropagation();
  await apiFetch('/api/notifications/read-all', { method: 'POST' });
  await refreshNotifications();
});

document.addEventListener('click', async (e) => {
  if (!notifWrapper.contains(e.target)) {
    notifDropdown.classList.add('hidden');
  }
  if (e.target.id === 'ccSaveBackendBtn') {
    const input = document.getElementById('ccBackendUrlInput');
    if (input) {
      setApiBaseUrl(input.value);
      updateStaticHostBanner();
      showToast('Backend URL saved. Reconnecting...', 'info');
      await syncAuth();
      await handleRoute();
    }
  }
});

function openBackendSettingsModal() {
  const current = getApiBaseUrl();
  const body = openModal(
    'Backend Server Settings',
    `
      <p style="margin-top:0;color:var(--text-muted);font-size:0.92rem">
        GitHub Pages hosts only static frontend files. Enter the live URL of your separately hosted Express + SQLite server (e.g., on Render), or leave blank for same-origin local Express.
      </p>
      <div class="form-field" style="margin-bottom:14px">
        <label for="modalBackendUrl">Backend Server URL</label>
        <input id="modalBackendUrl" type="url" value="${escapeHtml(current)}" placeholder="https://your-service.onrender.com" />
      </div>
      <div id="modalBackendStatus" class="alert alert-info hidden" style="margin-bottom:12px"></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button id="modalTestBackendBtn" type="button" class="btn btn-secondary btn-sm">Test Health</button>
        <button id="modalSaveBackendBtn" type="button" class="btn btn-primary btn-sm">Save &amp; Connect</button>
        <button id="modalResetBackendBtn" type="button" class="btn btn-secondary btn-sm">Reset (Same-Origin)</button>
      </div>
    `
  );

  const urlInput = body.querySelector('#modalBackendUrl');
  const statusBox = body.querySelector('#modalBackendStatus');

  body.querySelector('#modalTestBackendBtn').addEventListener('click', async () => {
    const candidate = urlInput.value.trim().replace(/\/+$/, '');
    const target = candidate ? `${candidate}/api/health` : '/api/health';
    statusBox.className = 'alert alert-info';
    statusBox.textContent = `Checking ${target}...`;
    statusBox.classList.remove('hidden');
    try {
      const res = await fetch(target, { credentials: candidate ? 'include' : 'same-origin' });
      const data = await res.json();
      if (res.ok && data?.ok) {
        statusBox.className = 'alert alert-success';
        statusBox.textContent = 'Connected! Backend health check succeeded.';
      } else {
        throw new Error(`Unexpected response (${res.status})`);
      }
    } catch (err) {
      statusBox.className = 'alert alert-danger';
      statusBox.textContent = `Connection failed: ${err.message}`;
    }
  });

  body.querySelector('#modalSaveBackendBtn').addEventListener('click', async () => {
    setApiBaseUrl(urlInput.value);
    updateStaticHostBanner();
    closeModal();
    showToast('Backend URL saved. Reconnecting...', 'info');
    await syncAuth();
    await handleRoute();
  });

  body.querySelector('#modalResetBackendBtn').addEventListener('click', async () => {
    setApiBaseUrl('');
    updateStaticHostBanner();
    closeModal();
    showToast('Reset to same-origin backend.', 'info');
    await syncAuth();
    await handleRoute();
  });
}

function updateStaticHostBanner() {
  const existing = document.getElementById('staticHostNotice');
  const needsBackendUrl = window.location.hostname.endsWith('github.io') && !getApiBaseUrl();
  if (!needsBackendUrl) {
    existing?.remove();
    return;
  }
  if (existing) return;

  const banner = document.createElement('div');
  banner.id = 'staticHostNotice';
  banner.className = 'container';
  banner.style.marginTop = '16px';
  banner.innerHTML = `
    <div class="alert alert-warning" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
      <span>
        <strong>Backend not connected yet:</strong> GitHub Pages only serves the static frontend. Deploy your Express + SQLite backend on Render and connect its URL to enable login, registration, reporting, and data loading.
      </span>
      <button id="bannerConnectBackendBtn" type="button" class="btn btn-primary btn-sm">Connect Render URL</button>
    </div>
  `;
  appRoot.parentNode.insertBefore(banner, appRoot);
  banner.querySelector('#bannerConnectBackendBtn').addEventListener('click', openBackendSettingsModal);
}

document.getElementById('openBackendSettingsBtn')?.addEventListener('click', openBackendSettingsModal);

document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
document.getElementById('modalBackdrop').addEventListener('click', (e) => {
  if (e.target.id === 'modalBackdrop') {
    closeModal();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});

window.addEventListener('hashchange', handleRoute);

(async function init() {
  applyApiBaseFromQuery();
  updateStaticHostBanner();
  await syncAuth();
  await handleRoute();
  setInterval(() => {
    if (state.user) refreshNotifications();
  }, 30000);
})();
