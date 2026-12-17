import { apiFetch } from '../api.js';
import { state } from '../state.js';
import { showToast } from '../components.js';

export function renderAuthPage(root, nextRoute = '/activities') {
  if (state.user) {
    window.location.hash = `#${nextRoute}`;
    return;
  }

  root.innerHTML = `
    <div style="max-width:520px;margin:16px auto">
      <div class="tabs">
        <button id="tabLogin" class="tab-btn active" type="button">Log In</button>
        <button id="tabRegister" class="tab-btn" type="button">Create Account</button>
      </div>

      <section id="loginPanel" class="panel">
        <h1 style="margin-top:0;font-size:1.5rem">Log In to Community Connect</h1>
        <form id="loginForm" class="form-grid">
          <div class="form-field">
            <label for="loginEmail">Email</label>
            <input id="loginEmail" type="email" required autocomplete="email" placeholder="you@example.com" />
          </div>
          <div class="form-field">
            <label for="loginPassword">Password</label>
            <input id="loginPassword" type="password" required autocomplete="current-password" placeholder="Enter your password" />
          </div>
          <div id="loginError" class="alert alert-danger hidden" role="alert"></div>
          <button id="loginSubmit" type="submit" class="btn btn-primary">Log In</button>
        </form>

        <div style="margin-top:20px;padding-top:16px;border-top:1px solid var(--border)">
          <strong style="font-size:0.88rem">Seeded Demo Accounts (for testing roles &amp; workflow):</strong>
          <div style="display:grid;gap:8px;margin-top:10px">
            <button type="button" class="btn btn-secondary btn-sm js-demo-fill" data-email="member@community.local" data-pass="MemberPass123!">
              Fill Community Member (member@community.local)
            </button>
            <button type="button" class="btn btn-secondary btn-sm js-demo-fill" data-email="volunteer@community.local" data-pass="VolunteerPass123!">
              Fill Volunteer (volunteer@community.local)
            </button>
            <button type="button" class="btn btn-secondary btn-sm js-demo-fill" data-email="verifier@community.local" data-pass="VerifyPass123!">
              Fill Authorized Verifier (verifier@community.local)
            </button>
            <button type="button" class="btn btn-secondary btn-sm js-demo-fill" data-email="admin@community.local" data-pass="AdminPass123!">
              Fill Admin (admin@community.local)
            </button>
          </div>
        </div>
      </section>

      <section id="registerPanel" class="panel hidden">
        <h1 style="margin-top:0;font-size:1.5rem">Register for Community Connect</h1>
        <form id="registerForm" class="form-grid">
          <div class="form-field">
            <label for="regName">Full Name *</label>
            <input id="regName" type="text" required minlength="2" maxlength="120" autocomplete="name" placeholder="Your full name" />
          </div>
          <div class="form-field">
            <label for="regEmail">Email *</label>
            <input id="regEmail" type="email" required autocomplete="email" placeholder="you@example.com" />
          </div>
          <div class="form-field">
            <label for="regRole">Account Role *</label>
            <select id="regRole">
              <option value="Community Member">Community Member (Report issues &amp; participate)</option>
              <option value="Volunteer">Volunteer (Solve issues &amp; submit work updates)</option>
            </select>
          </div>
          <div class="form-field">
            <label for="regPassword">Password * (min 8 characters)</label>
            <input id="regPassword" type="password" required minlength="8" autocomplete="new-password" placeholder="At least 8 characters" />
          </div>
          <div id="registerError" class="alert alert-danger hidden" role="alert"></div>
          <button id="registerSubmit" type="submit" class="btn btn-accent">Create Account</button>
        </form>
      </section>
    </div>
  `;

  const tabLogin = document.getElementById('tabLogin');
  const tabRegister = document.getElementById('tabRegister');
  const loginPanel = document.getElementById('loginPanel');
  const registerPanel = document.getElementById('registerPanel');

  tabLogin.addEventListener('click', () => {
    tabLogin.classList.add('active');
    tabRegister.classList.remove('active');
    loginPanel.classList.remove('hidden');
    registerPanel.classList.add('hidden');
  });

  tabRegister.addEventListener('click', () => {
    tabRegister.classList.add('active');
    tabLogin.classList.remove('active');
    registerPanel.classList.remove('hidden');
    loginPanel.classList.add('hidden');
  });

  root.querySelectorAll('.js-demo-fill').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('loginEmail').value = btn.getAttribute('data-email');
      document.getElementById('loginPassword').value = btn.getAttribute('data-pass');
    });
  });

  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('loginError');
    const submit = document.getElementById('loginSubmit');
    errBox.classList.add('hidden');
    submit.disabled = true;
    try {
      await apiFetch('/api/auth/login', {
        method: 'POST',
        body: {
          email: document.getElementById('loginEmail').value.trim(),
          password: document.getElementById('loginPassword').value,
        },
      });
      if (state.onAuthChange) await state.onAuthChange();
      showToast('Welcome back!', 'success');
      window.location.hash = `#${nextRoute}`;
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    } finally {
      submit.disabled = false;
    }
  });

  document.getElementById('registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('registerError');
    const submit = document.getElementById('registerSubmit');
    errBox.classList.add('hidden');
    submit.disabled = true;
    try {
      await apiFetch('/api/auth/register', {
        method: 'POST',
        body: {
          full_name: document.getElementById('regName').value.trim(),
          email: document.getElementById('regEmail').value.trim(),
          role: document.getElementById('regRole').value,
          password: document.getElementById('regPassword').value,
        },
      });
      if (state.onAuthChange) await state.onAuthChange();
      showToast('Account created successfully!', 'success');
      window.location.hash = `#${nextRoute}`;
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    } finally {
      submit.disabled = false;
    }
  });
}
