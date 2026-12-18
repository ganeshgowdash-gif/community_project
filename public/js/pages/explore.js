import { apiFetch } from '../api.js';
import { CATEGORIES, ACTIVE_STATUSES } from '../state.js';
import {
  escapeHtml,
  loadingState,
  emptyState,
  errorState,
  problemCard,
  bindProblemPostActions,
} from '../components.js';

export async function renderExplorePage(root) {
  root.innerHTML = `
    <div class="section-header">
      <div>
        <h1>Explore Active Community Problems</h1>
        <p class="section-subtitle">Only active problems needing attention appear here. Approved completed work moves automatically to Community Achievements.</p>
      </div>
      <a href="#/report" class="btn btn-primary">+ Report a Problem</a>
    </div>

    <form id="exploreFilters" class="filter-bar">
      <div class="form-field">
        <label for="expSearch">Search</label>
        <input id="expSearch" type="search" placeholder="Title, keyword, or area..." />
      </div>
      <div class="form-field">
        <label for="expCategory">Category</label>
        <select id="expCategory">
          <option value="All">All Categories</option>
          ${CATEGORIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
        </select>
      </div>
      <div class="form-field">
        <label for="expStatus">Status</label>
        <select id="expStatus">
          <option value="All">All Active Statuses</option>
          ${ACTIVE_STATUSES.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('')}
        </select>
      </div>
      <div class="form-field">
        <label for="expLocation">Location Area</label>
        <input id="expLocation" type="text" placeholder="Filter by area..." />
      </div>
    </form>

    <div id="exploreResults"></div>
  `;

  const resultsEl = document.getElementById('exploreResults');

  async function loadProblems() {
    resultsEl.innerHTML = loadingState('Loading active problems...');
    try {
      const params = new URLSearchParams();
      const search = document.getElementById('expSearch').value.trim();
      const category = document.getElementById('expCategory').value;
      const status = document.getElementById('expStatus').value;
      const location = document.getElementById('expLocation').value.trim();

      if (search) params.set('search', search);
      if (category !== 'All') params.set('category', category);
      if (status !== 'All') params.set('status', status);
      if (location) params.set('location', location);

      const data = await apiFetch(`/api/problems?${params.toString()}`);
      if (!data.problems.length) {
        if (data.totalReports === 0) {
          resultsEl.innerHTML = emptyState(
            'No problems reported yet. Be the first to report a problem!',
            'Share a neighborhood issue so neighbors and volunteers can help.',
            '<a href="#/report" class="btn btn-primary btn-sm">Report a Problem</a>'
          );
          return;
        }

        resultsEl.innerHTML = emptyState(
          'No matching active problems',
          'Try clearing your filters, check Community Achievements for resolved work, or report a new issue.',
          '<a href="#/achievements" class="btn btn-secondary btn-sm">View Community Achievements</a>'
        );
        return;
      }

      resultsEl.innerHTML = `<div class="card-grid">${data.problems.map(problemCard).join('')}</div>`;
      bindProblemPostActions(resultsEl, loadProblems);
    } catch (err) {
      resultsEl.innerHTML = errorState(err.message, 'retryExploreBtn');
      document.getElementById('retryExploreBtn')?.addEventListener('click', loadProblems);
    }
  }

  let debounceTimer = null;
  const triggerDebounced = () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(loadProblems, 200);
  };

  document.getElementById('expSearch').addEventListener('input', triggerDebounced);
  document.getElementById('expLocation').addEventListener('input', triggerDebounced);
  document.getElementById('expCategory').addEventListener('change', loadProblems);
  document.getElementById('expStatus').addEventListener('change', loadProblems);
  document.getElementById('exploreFilters').addEventListener('submit', (e) => {
    e.preventDefault();
    loadProblems();
  });

  await loadProblems();
}
