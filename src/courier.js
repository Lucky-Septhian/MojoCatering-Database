import { loadCourierJobs, saveCourierJobs } from './data/courierData.js';
import { requireAuth, signOutUser } from './lib/authGuard.js';
import { courierUpdateDeliveryWorkflow, fetchCourierJobs } from './data/supabaseStore.js';

const courierPage = document.body.getAttribute('data-courier-page') || 'dashboard';
const toastEl = document.getElementById('actionToast');
let toastTimer = null;

function showToast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('toast--visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('toast--visible');
  }, 2600);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

async function initCourier() {
  const authProfile = await requireAuth({ allowedRoles: ['courier'] });
  if (!authProfile) return;

  /* Courier Topbar User Dropdown */
  const courierUserBtn = document.getElementById('courierUserBtn');
  const courierDropdown = document.getElementById('courierDropdown');
  const courierLogoutBtn = document.getElementById('courierLogoutBtn');
  const courierUserNameEl = document.getElementById('courierUserName');
  const dashGreetingName = document.getElementById('dashGreetingName');

  const storedCourierName = authProfile.user_name || 'Courier';
  if (courierUserNameEl) courierUserNameEl.textContent = storedCourierName;
  if (dashGreetingName) dashGreetingName.textContent = `Welcome back, ${storedCourierName}!`;

  courierUserBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (courierDropdown) courierDropdown.hidden = !courierDropdown.hidden;
  });

  document.addEventListener('click', (e) => {
    if (courierDropdown && !courierDropdown.hidden && !courierDropdown.contains(e.target) && !courierUserBtn?.contains(e.target)) {
      courierDropdown.hidden = true;
    }
  });

  courierLogoutBtn?.addEventListener('click', async () => {
    const res = await signOutUser({ redirectTo: '/customer/login.html' });
    if (!res.ok) {
      showToast(`Unable to log out: ${res.error?.message || 'Unknown error'}`);
    }
  });

let jobs = loadCourierJobs();
const remoteJobsPromise = fetchCourierJobs();

async function advanceJob(job) {
  if (!job || job.status !== 'Pending') {
    showToast('Only pending deliveries can be started.');
    return false;
  }

  const res = await courierUpdateDeliveryWorkflow(job, {
    status: 'Out For Delivery',
    notes: job.delivery_notes || job.notes || '',
  });

  if (!res.ok) {
    showToast(res.error || 'Unable to start delivery.');
    return false;
  }

  job.status = 'In Progress';
  job.delivery_status = 'Out For Delivery';
  job.picked_up_at = res.picked_up_at || new Date().toISOString();
  saveCourierJobs(jobs);
  localStorage.setItem('mojoActiveDelivery', JSON.stringify(job));
  return true;
}

/* ==========================================================================
   PAGE 1: Courier Dashboard
   ========================================================================== */
if (courierPage === 'dashboard') {
  const startCurrentBtn = document.getElementById('startCurrentBtn');
  const callCurrentBtn = document.getElementById('callCurrentBtn');

  function syncDashboardStats() {
    const total = jobs.length;
    const inProgress = jobs.filter((j) => j.status === 'In Progress').length;
    const completed = jobs.filter((j) => j.status === 'Delivered').length;
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

    const setText = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    };

    setText('statTodayJobs', total);
    setText('statInProgress', inProgress);
    setText('statCompleted', completed);
    setText('statTotalDel', total);
    setText('progressCountText', `${completed} of ${total} deliveries completed`);
    setText('progressPctText', `${pct}%`);

    const fill = document.getElementById('progressFill');
    if (fill) fill.style.width = `${pct}%`;
  }

  startCurrentBtn?.addEventListener('click', async () => {
    const targetJob = jobs.find((j) => j.status === 'Pending');
    if (targetJob) {
      const ok = await advanceJob(targetJob);
      if (ok) {
        window.location.href = '/courier/delivery.html';
      }
      return;
    }

    const activeJob = jobs.find((j) => j.status === 'In Progress');
    if (activeJob) {
      localStorage.setItem('mojoActiveDelivery', JSON.stringify(activeJob));
      window.location.href = '/courier/delivery.html';
      return;
    }

    showToast('No pending or active deliveries assigned right now.');
  });

  callCurrentBtn?.addEventListener('click', () => {
    showToast('Calling Budi Santoso (0812-0000-0001)...');
  });

  syncDashboardStats();
  void remoteJobsPromise.then((remoteJobs) => {
    if (!remoteJobs) return;
    jobs = remoteJobs;
    saveCourierJobs(jobs);
    syncDashboardStats();
  });
}

/* ==========================================================================
   PAGE 2: Delivery Jobs (courier-jobs.html)
   ========================================================================== */
if (courierPage === 'jobs') {
  const jobsListEl = document.getElementById('jobsList');
  const filterTabs = Array.from(document.querySelectorAll('[data-job-filter]'));
  const searchInput = document.getElementById('courierSearchInput');

  let activeFilter = 'All';
  let searchQuery = '';

  function renderJobs() {
    if (!jobsListEl) return;
    const q = searchQuery.trim().toLowerCase();

    const filtered = jobs.filter((job) => {
      if (job.status === 'Delivered') return false;
      const matchTab = activeFilter === 'All' || job.status === activeFilter;
      const matchQuery =
        !q ||
        job.order_code.toLowerCase().includes(q) ||
        job.customer_name.toLowerCase().includes(q) ||
        job.address.toLowerCase().includes(q);
      return matchTab && matchQuery;
    });

    if (filtered.length === 0) {
      jobsListEl.innerHTML = `<div class="job-card"><p style="color:#6b7280;text-align:center;">No delivery jobs found for this filter.</p></div>`;
      return;
    }

    jobsListEl.innerHTML = filtered
      .map((job) => {
        const isPending = job.status === 'Pending';
        const badgeClass = isPending ? 'status-badge--pending' : 'status-badge--progress';
        const actionLabel = isPending ? 'Start Delivery' : 'Complete Delivery';
        return `
        <article class="job-card" data-code="${escapeHtml(job.order_code)}">
          <div class="job-card__header">
            <span class="job-card__code">${escapeHtml(job.order_code)}</span>
            <span class="status-badge ${badgeClass}">${escapeHtml(job.status)}</span>
          </div>

          <div class="job-card__time">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="#6B7280" stroke-width="2"/><path d="M12 7v5l3 2" stroke="#6B7280" stroke-width="2" stroke-linecap="round"/></svg>
            <span>${escapeHtml(job.window)}</span>
          </div>

          <div>
            <p class="job-section-label">Customer</p>
            <p class="job-customer-name">${escapeHtml(job.customer_name)}</p>
            <p class="job-customer-email">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none"><rect x="3" y="5" width="18" height="14" rx="2" stroke="#111827" stroke-width="1.8"/><path d="M3 7l9 6 9-6" stroke="#111827" stroke-width="1.8"/></svg>
              <span>${escapeHtml(job.customer_email)}</span>
            </p>
          </div>

          <div>
            <p class="job-section-label">Delivery Address</p>
            <p class="job-address">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10z" stroke="#EF4444" stroke-width="2"/><circle cx="12" cy="11" r="2" fill="#EF4444"/></svg>
              <span>${escapeHtml(job.address)}</span>
            </p>
          </div>

          <div>
            <p class="job-section-label">Items</p>
            <ul class="job-items-list">
              ${job.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
            </ul>
          </div>

          <div>
            <p class="job-section-label">Special Instructions</p>
            <div class="job-notes-box">${escapeHtml(job.notes)}</div>
          </div>

          <div class="job-card__actions">
            <button type="button" class="btn-courier-green" data-advance="${escapeHtml(job.order_code)}">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M2 6h12v9H2V6zm12 3h4l3 3v3h-7V9zM6 17a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm12 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" fill="#FFFFFF"/></svg>
              <span>${actionLabel}</span>
            </button>
            <button type="button" class="btn-courier-outline" data-call="${escapeHtml(job.customer_name)} (${escapeHtml(job.customer_phone)})">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z" stroke="#111827" stroke-width="1.8"/></svg>
              <span>Call Customer</span>
            </button>
          </div>
        </article>
      `;
      })
      .join('');
  }

  filterTabs.forEach((tab) => {
    tab.classList.toggle('jobs-tab--active', (tab.getAttribute('data-job-filter') || 'All') === activeFilter);
    tab.addEventListener('click', () => {
      activeFilter = tab.getAttribute('data-job-filter') || 'All';
      filterTabs.forEach((t) => t.classList.toggle('jobs-tab--active', t === tab));
      renderJobs();
    });
  });

  searchInput?.addEventListener('input', () => {
    searchQuery = searchInput.value;
    renderJobs();
  });

  jobsListEl?.addEventListener('click', async (e) => {
    const advBtn = e.target.closest('[data-advance]');
    if (advBtn) {
      const code = advBtn.getAttribute('data-advance');
      const target = jobs.find((j) => j.order_code === code);
      if (!target) return;

      if (target.status === 'Pending') {
        advBtn.disabled = true;
        const ok = await advanceJob(target);
        advBtn.disabled = false;
        if (ok) {
          window.location.href = '/courier/delivery.html';
        }
        return;
      }

      if (target.status === 'In Progress') {
        localStorage.setItem('mojoActiveDelivery', JSON.stringify(target));
        window.location.href = '/courier/confirm.html';
        return;
      }

      showToast('This delivery has already been completed.');
      return;
    }

    const callBtn = e.target.closest('[data-call]');
    if (callBtn) {
      showToast(`Calling ${callBtn.getAttribute('data-call')}...`);
    }
  });

  renderJobs();
  void remoteJobsPromise.then((remoteJobs) => {
    if (!remoteJobs) return;
    jobs = remoteJobs;
    saveCourierJobs(jobs);
    renderJobs();
  });
}

/* ==========================================================================
   PAGE 3: Order Completed (courier-completed.html)
   ========================================================================== */
if (courierPage === 'completed') {
  const completedListEl = document.getElementById('completedList');

  function renderCompleted() {
    const completedJobs = jobs.filter((j) => j.status === 'Delivered');
    if (!completedListEl) return;
    completedListEl.innerHTML = completedJobs
      .map(
        (job) => `
        <article class="job-card">
          <div class="job-card__header">
            <span class="job-card__code">${escapeHtml(job.order_code)}</span>
            <span class="status-badge status-badge--delivered">Delivered</span>
          </div>
          <div class="job-card__time">
            <span>${escapeHtml(job.window)}</span>
          </div>
          <div>
            <p class="job-section-label">Customer</p>
            <p class="job-customer-name">${escapeHtml(job.customer_name)}</p>
            <p class="job-address">${escapeHtml(job.address)}</p>
          </div>
          <div>
            <p class="job-section-label">Items Delivered</p>
            <ul class="job-items-list">
              ${job.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
            </ul>
          </div>
          <div class="job-notes-box">Completed · Rating ${job.rating}/5 · Earning Rp ${job.earning.toLocaleString('id-ID')}</div>
        </article>
      `
      )
      .join('');
  }
  renderCompleted();
  void remoteJobsPromise.then((remoteJobs) => {
    if (!remoteJobs) return;
    jobs = remoteJobs;
    saveCourierJobs(jobs);
    renderCompleted();
  });
}
}

void initCourier();
