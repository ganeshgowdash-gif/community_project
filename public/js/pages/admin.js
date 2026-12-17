import { apiFetch } from '../api.js';
import { state } from '../state.js';
import { escapeHtml, formatDate, loadingState, errorState, showToast } from '../components.js';

export async function renderAdminPage(root) {
  if (!state.user || state.user.role !== 'Admin') {
    root.innerHTML = `
      <div class="panel" style="max-width:600px;margin:20px auto">
        <h1 style="margin-top:0">Admin Access Required</h1>
        <div class="alert alert-danger">Only Admin accounts can manage user roles and verifier permissions.</div>
      </div>
    `;
    return;
  }

  root.innerHTML = loadingState('Loading users and permissions...');

  try {
    const data = await apiFetch('/api/admin/users');

    root.innerHTML = `
      <div class="section-header">
        <div>
          <h1>Admin — Roles &amp; Verifier Permissions</h1>
          <p class="section-subtitle">Manage Community Member, Volunteer, and Admin roles, and authorize trusted community verifiers.</p>
        </div>
      </div>

      <section class="panel">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Authorized Verifier</th>
                <th>Joined</th>
                <th>Save</th>
              </tr>
            </thead>
            <tbody>
              ${data.users
                .map(
                  (u) => `
                <tr>
                  <td><strong>${escapeHtml(u.full_name)}</strong>${u.id === state.user.id ? ' <span class="badge status-in-progress">You</span>' : ''}</td>
                  <td>${escapeHtml(u.email)}</td>
                  <td>
                    <select class="js-role-select" data-id="${u.id}" ${u.id === state.user.id ? 'disabled' : ''} style="padding:6px 10px;border-radius:8px;border:1px solid var(--border)">
                      <option value="Community Member" ${u.role === 'Community Member' ? 'selected' : ''}>Community Member</option>
                      <option value="Volunteer" ${u.role === 'Volunteer' ? 'selected' : ''}>Volunteer</option>
                      <option value="Admin" ${u.role === 'Admin' ? 'selected' : ''}>Admin</option>
                    </select>
                  </td>
                  <td>
                    <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer">
                      <input type="checkbox" class="js-verifier-check" data-id="${u.id}" ${u.can_verify ? 'checked' : ''} ${u.role === 'Admin' ? 'disabled' : ''} />
                      <span>${u.role === 'Admin' ? 'Always (Admin)' : 'Can verify'}</span>
                    </label>
                  </td>
                  <td>${formatDate(u.created_at)}</td>
                  <td>
                    <button class="btn btn-primary btn-sm js-save-user" data-id="${u.id}">Update</button>
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;

    root.querySelectorAll('.js-save-user').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const roleEl = root.querySelector(`.js-role-select[data-id="${id}"]`);
        const verEl = root.querySelector(`.js-verifier-check[data-id="${id}"]`);
        btn.disabled = true;
        try {
          await apiFetch(`/api/admin/users/${id}`, {
            method: 'PATCH',
            body: {
              role: roleEl.value,
              is_verifier: verEl.checked,
            },
          });
          showToast('User permissions updated.', 'success');
          await renderAdminPage(root);
        } catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });
  } catch (err) {
    root.innerHTML = errorState(err.message, 'retryAdminBtn');
    document.getElementById('retryAdminBtn')?.addEventListener('click', () => renderAdminPage(root));
  }
}
