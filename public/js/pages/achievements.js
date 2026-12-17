import { apiFetch } from '../api.js';
import { CATEGORIES } from '../state.js';
import {
  escapeHtml,
  formatDate,
  loadingState,
  emptyState,
  errorState,
  beforeAfterGallery,
  bindLightboxImages,
} from '../components.js';

export async function renderAchievementsPage(root) {
  root.innerHTML = `
    <div class="section-header">
      <div>
        <h1>Community Achievements — "We Made It!"</h1>
        <p class="section-subtitle">Celebrating verified work completed by local volunteers. Every achievement links back to its original report and preserved history.</p>
      </div>
      <a href="#/explore" class="btn btn-secondary">Browse Active Problems</a>
    </div>

    <form id="achFilters" class="filter-bar">
      <div class="form-field">
        <label for="achSearch">Search</label>
        <input id="achSearch" type="search" placeholder="Search work, title, solution..." />
      </div>
      <div class="form-field">
        <label for="achCategory">Category</label>
        <select id="achCategory">
          <option value="All">All Categories</option>
          ${CATEGORIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
        </select>
      </div>
      <div class="form-field">
        <label for="achLocation">Location Area</label>
        <input id="achLocation" type="text" placeholder="Filter by neighborhood..." />
      </div>
      <div class="form-field">
        <label for="achFrom">Completed From</label>
        <input id="achFrom" type="date" />
      </div>
      <div class="form-field">
        <label for="achTo">Completed To</label>
        <input id="achTo" type="date" />
      </div>
    </form>

    <div id="achResults"></div>
  `;

  const resultsEl = document.getElementById('achResults');

  async function loadAchievements() {
    resultsEl.innerHTML = loadingState('Loading community achievements...');
    try {
      const params = new URLSearchParams();
      const search = document.getElementById('achSearch').value.trim();
      const category = document.getElementById('achCategory').value;
      const location = document.getElementById('achLocation').value.trim();
      const dateFrom = document.getElementById('achFrom').value;
      const dateTo = document.getElementById('achTo').value;

      if (search) params.set('search', search);
      if (category !== 'All') params.set('category', category);
      if (location) params.set('location', location);
      if (dateFrom) params.set('date_from', dateFrom);
      if (dateTo) params.set('date_to', dateTo);

      const data = await apiFetch(`/api/achievements?${params.toString()}`);
      if (!data.achievements.length) {
        resultsEl.innerHTML = emptyState(
          'No achievements match these filters',
          'Try widening your date range or clearing filters to see verified community completions.'
        );
        return;
      }

      resultsEl.innerHTML = data.achievements
        .map(
          (a) => `
          <article class="achievement-card">
            <div class="card-meta-row" style="margin-bottom:10px">
              <span class="achievement-banner">We Made It! &bull; ${escapeHtml(a.category)}</span>
              <span style="font-size:0.86rem;color:var(--text-muted)">
                Completed on <strong>${formatDate(a.completion_date)}</strong>
              </span>
            </div>

            <h2 style="margin:0 0 8px;font-size:1.35rem">${escapeHtml(a.title)}</h2>
            <p style="margin:0 0 6px"><strong>Work Completed:</strong> ${escapeHtml(a.work_completed)}</p>
            <p style="margin:0 0 12px;color:var(--text-muted)">${escapeHtml(a.solution_description)}</p>

            <div style="display:flex;gap:16px;flex-wrap:wrap;font-size:0.88rem;color:var(--text-muted);margin-bottom:12px">
              <span><strong>Location:</strong> ${escapeHtml(a.location_area)}</span>
              <span><strong>Total Participants:</strong> ${Number(a.participant_count)}</span>
              <span><strong>Verified by:</strong> ${escapeHtml(a.reviewer_name || 'Authorized Verifier')}</span>
            </div>

            ${beforeAfterGallery(a.before_photos, a.after_photos)}

            <div style="margin-top:12px">
              <strong style="font-size:0.88rem">Volunteer Recognition:</strong>
              <div class="volunteer-chips">
                ${
                  a.named_volunteers.length
                    ? a.named_volunteers
                        .map((name) => `<span class="volunteer-chip">${escapeHtml(name)}</span>`)
                        .join('')
                    : '<span style="font-size:0.85rem;color:var(--text-muted)">All volunteers chose privacy</span>'
                }
                ${
                  a.anonymous_count > 0
                    ? `<span class="volunteer-chip" style="color:var(--text-muted)">+${a.anonymous_count} anonymous helper${a.anonymous_count === 1 ? '' : 's'}</span>`
                    : ''
                }
              </div>
            </div>

            ${
              a.volunteer_message
                ? `<blockquote style="margin:12px 0 0;padding:10px 14px;background:var(--surface-alt);border-left:3px solid var(--accent);border-radius:6px">"${escapeHtml(a.volunteer_message)}"</blockquote>`
                : ''
            }

            <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
              <span style="font-size:0.84rem;color:var(--text-muted)">Original Report #${a.problem_id} &bull; Reported by ${escapeHtml(a.reporter_name)}</span>
              <a href="#/problems/${a.problem_id}" class="btn btn-secondary btn-sm">View Original Report &amp; History</a>
            </div>
          </article>
        `
        )
        .join('');

      bindLightboxImages(resultsEl);
    } catch (err) {
      resultsEl.innerHTML = errorState(err.message, 'retryAchBtn');
      document.getElementById('retryAchBtn')?.addEventListener('click', loadAchievements);
    }
  }

  let timer = null;
  const debounced = () => {
    clearTimeout(timer);
    timer = setTimeout(loadAchievements, 200);
  };

  document.getElementById('achSearch').addEventListener('input', debounced);
  document.getElementById('achLocation').addEventListener('input', debounced);
  document.getElementById('achCategory').addEventListener('change', loadAchievements);
  document.getElementById('achFrom').addEventListener('change', loadAchievements);
  document.getElementById('achTo').addEventListener('change', loadAchievements);
  document.getElementById('achFilters').addEventListener('submit', (e) => {
    e.preventDefault();
    loadAchievements();
  });

  await loadAchievements();
}
