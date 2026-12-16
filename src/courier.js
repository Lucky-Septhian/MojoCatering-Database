import { formatRp } from './data/cartStore.js';
import {
  courierUpdateDeliveryWorkflow,
  fetchCourierJobs,
  getDeliveryProofSignedUrl,
} from './data/supabaseStore.js';
import { requireAuth, signOutUser } from './lib/authGuard.js';
import { escapeHtml } from './lib/sanitize.js';
import { showConfirmDialog } from './ui/dialog.js';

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
  }, 3000);
}

function normalizePhoneToTel(phone) {
  const cleaned = String(phone || '').replace(/[^\d+]/g, '');
  if (cleaned.replace(/\D/g, '').length < 6) return null;
  return `tel:${cleaned}`;
}

function buildGoogleMapsUrl(address) {
  const query = String(address || '').trim() || 'Kota Malang, Jawa Timur';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function isCodUnpaid(job) {
  return job?.payment_method === 'Cash on Delivery' && job?.payment_status !== 'Paid';
}

function getLocalTodayYmd(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isSameLocalDay(isoString, ref = new Date()) {
  if (!isoString) return false;
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return false;
  return (
    dt.getFullYear() === ref.getFullYear() &&
    dt.getMonth() === ref.getMonth() &&
    dt.getDate() === ref.getDate()
  );
}

function isSameLocalMonth(isoString, ref = new Date()) {
  if (!isoString) return false;
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return false;
  return dt.getFullYear() === ref.getFullYear() && dt.getMonth() === ref.getMonth();
}

function formatDateTime(isoString) {
  if (!isoString) return '-';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return '-';
  return dt.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusPillClass(status) {
  if (status === 'Delivered') return 'status-badge--delivered';
  if (status === 'In Progress') return 'status-badge--progress';
  return 'status-badge--pending';
}

async function advanceJobToOutForDelivery(job) {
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
  try {
    localStorage.setItem('mojoActiveDelivery', job.order_code);
  } catch {
    // ignore storage errors
  }
  return true;
}

function renderDatabaseError(container, onRetry) {
  if (!container) return;
  container.innerHTML = `
    <div class="courier-empty-card" role="alert">
      <h3>Unable to load deliveries</h3>
      <p>We could not connect to the live delivery queue. Please check your connection and try again.</p>
      <button type="button" class="btn-courier-green" data-retry-load="true">Retry</button>
    </div>
  `;
  container.querySelector('[data-retry-load]')?.addEventListener('click', onRetry);
}

async function initCourier() {
  const authProfile = await requireAuth({ allowedRoles: ['courier'] });
  if (!authProfile) return;

  const courierName = authProfile.user_name || 'Courier';
  const courierUserBtn = document.getElementById('courierUserBtn');
  const courierDropdown = document.getElementById('courierDropdown');
  const courierLogoutBtn = document.getElementById('courierLogoutBtn');
  const courierUserNameEl = document.getElementById('courierUserName');
  const courierAvatarEl = document.getElementById('courierAvatar');
  const dashGreetingName = document.getElementById('dashGreetingName');

  if (courierUserNameEl) courierUserNameEl.textContent = courierName;
  if (courierAvatarEl) courierAvatarEl.textContent = courierName.charAt(0).toUpperCase() || 'C';
  if (dashGreetingName) dashGreetingName.textContent = `Welcome back, ${courierName}!`;

  courierUserBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!courierDropdown) return;
    const isOpening = courierDropdown.hidden;
    courierDropdown.hidden = !isOpening;
    courierUserBtn.setAttribute('aria-expanded', String(isOpening));
  });

  document.addEventListener('click', (e) => {
    if (
      courierDropdown &&
      !courierDropdown.hidden &&
      !courierDropdown.contains(e.target) &&
      !courierUserBtn?.contains(e.target)
    ) {
      courierDropdown.hidden = true;
      courierUserBtn?.setAttribute('aria-expanded', 'false');
    }
  });

  courierLogoutBtn?.addEventListener('click', async () => {
    if (courierDropdown) {
      courierDropdown.hidden = true;
      courierUserBtn?.setAttribute('aria-expanded', 'false');
    }
    const confirmed = await showConfirmDialog({
      title: 'Sign Out',
      message: 'Sign out from the Mojo Kitchen courier portal?',
      confirmLabel: 'Sign Out',
      cancelLabel: 'Stay Signed In',
      tone: 'danger',
    });
    if (!confirmed) return;

    const res = await signOutUser({ redirectTo: '/customer/login.html' });
    if (!res.ok) {
      showToast(`Unable to log out: ${res.error?.message || 'Unknown error'}`);
    }
  });

  let jobs = [];

  async function loadLiveJobs() {
    const remote = await fetchCourierJobs();
    if (remote === null) return false;
    jobs = remote;
    return true;
  }

  /* ==========================================================================
     PAGE 1: Courier Dashboard
     ========================================================================== */
  if (courierPage === 'dashboard') {
    const currentSection = document.getElementById('currentDeliverySection');
    const scheduleListEl = document.getElementById('courierScheduleList');

    const setText = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    };

    function renderCurrentDeliveryCard() {
      if (!currentSection) return;
      const activeJob = jobs.find((j) => j.status === 'In Progress') || jobs.find((j) => j.status === 'Pending');

      if (!activeJob) {
        currentSection.classList.add('current-delivery-card--empty');
        currentSection.innerHTML = `
          <div class="current-delivery__top">
            <span class="current-delivery__eyebrow">CURRENT DELIVERY</span>
          </div>
          <div class="courier-empty-card" style="border:none;padding:12px 0;">
            <h3>All caught up</h3>
            <p>You have no pending or active deliveries assigned right now.</p>
          </div>
          <div>
            <a href="/courier/jobs.html" class="btn-courier-outline" style="width:100%;">View Delivery History</a>
          </div>
        `;
        return;
      }

      currentSection.classList.remove('current-delivery-card--empty');
      const isPending = activeJob.status === 'Pending';
      const codDue = isCodUnpaid(activeJob);
      const telHref = normalizePhoneToTel(activeJob.customer_phone);
      const mapsHref = buildGoogleMapsUrl(activeJob.address);
      const detailHref = `/courier/delivery.html?order=${encodeURIComponent(activeJob.order_code)}`;

      currentSection.innerHTML = `
        <div class="current-delivery__top">
          <span class="current-delivery__eyebrow">${isPending ? 'NEXT ASSIGNED PICKUP' : 'ACTIVE DELIVERY'}</span>
          <div class="current-delivery__badges">
            ${codDue ? `<span class="cod-badge">COD Cash: ${escapeHtml(formatRp(activeJob.total_amount))}</span>` : ''}
            <span class="status-badge ${statusPillClass(activeJob.status)}">${escapeHtml(activeJob.status)}</span>
          </div>
        </div>

        <div class="current-delivery__body">
          <div class="current-delivery__left">
            <span class="current-delivery__pin" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                <path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10z" stroke="currentColor" stroke-width="1.8" />
                <circle cx="12" cy="11" r="2" fill="currentColor" />
              </svg>
            </span>
            <div>
              <p class="current-delivery__code">#${escapeHtml(activeJob.order_code)} &bull; Fee ${escapeHtml(formatRp(activeJob.earning))}</p>
              <h2 class="current-delivery__name">${escapeHtml(activeJob.customer_name)}</h2>
              <p class="current-delivery__addr">${escapeHtml(activeJob.address || 'Kota Malang')}</p>
            </div>
          </div>

          <div class="current-delivery__eta">
            <div class="current-delivery__time">${escapeHtml(activeJob.delivery_time || '-')}</div>
            <span class="current-delivery__eta-label">${escapeHtml(activeJob.delivery_date || 'Scheduled')}</span>
          </div>
        </div>

        <div class="current-delivery__actions">
          ${
            isPending
              ? `<button type="button" class="btn-courier-green" id="startCurrentBtn" data-code="${escapeHtml(activeJob.order_code)}">Start Delivery</button>`
              : `<a href="${detailHref}" class="btn-courier-green">Open Route</a>`
          }
          <a href="${telHref || '#'}" class="btn-courier-outline ${telHref ? '' : 'btn-courier-outline--disabled'}" ${
            telHref ? '' : 'aria-disabled="true"'
          }>Call</a>
          <a href="${mapsHref}" target="_blank" rel="noopener noreferrer" class="btn-courier-outline">Maps</a>
        </div>
      `;

      const startBtn = currentSection.querySelector('#startCurrentBtn');
      startBtn?.addEventListener('click', async () => {
        startBtn.disabled = true;
        startBtn.textContent = 'Starting...';
        const ok = await advanceJobToOutForDelivery(activeJob);
        if (ok) {
          window.location.href = detailHref;
          return;
        }
        startBtn.disabled = false;
        startBtn.textContent = 'Start Delivery';
      });
    }

    function renderSchedule() {
      if (!scheduleListEl) return;
      const activeJobs = jobs
        .filter((j) => j.status === 'In Progress' || j.status === 'Pending')
        .sort((a, b) => {
          if (a.status !== b.status) return a.status === 'In Progress' ? -1 : 1;
          return `${a.delivery_date} ${a.delivery_time}`.localeCompare(`${b.delivery_date} ${b.delivery_time}`);
        });

      if (activeJobs.length === 0) {
        scheduleListEl.innerHTML = `
          <div class="courier-empty-card">
            <p>No active or pending deliveries in your schedule.</p>
          </div>
        `;
        return;
      }

      scheduleListEl.innerHTML = activeJobs
        .slice(0, 6)
        .map((job, idx) => {
          const isInProgress = job.status === 'In Progress';
          const codDue = isCodUnpaid(job);
          const href = `/courier/delivery.html?order=${encodeURIComponent(job.order_code)}`;
          return `
            <a href="${href}" class="schedule-row ${isInProgress ? 'schedule-row--active' : 'schedule-row--pending'}">
              <div class="schedule-row__left">
                <span class="schedule-num ${isInProgress ? 'schedule-num--emerald' : 'schedule-num--amber'}">${idx + 1}</span>
                <div>
                  <p class="schedule-row__name">#${escapeHtml(job.order_code)} &mdash; ${escapeHtml(job.customer_name)}</p>
                  <p class="schedule-row__addr">${escapeHtml(job.address || 'Kota Malang')}</p>
                </div>
              </div>
              <div class="schedule-row__right">
                ${codDue ? `<span class="cod-badge">COD ${escapeHtml(formatRp(job.total_amount))}</span>` : ''}
                <span class="schedule-time">${escapeHtml(job.window)}</span>
                <span class="status-badge ${statusPillClass(job.status)}">${escapeHtml(job.status)}</span>
              </div>
            </a>
          `;
        })
        .join('');
    }

    function renderDashboard() {
      const now = new Date();
      const todayYmd = getLocalTodayYmd(now);

      const todayJobs = jobs.filter(
        (j) => j.delivery_date === todayYmd || isSameLocalDay(j.delivered_at, now)
      );
      const inProgressCount = jobs.filter((j) => j.status === 'In Progress').length;
      const completedCount = jobs.filter((j) => j.status === 'Delivered').length;
      const activeQueueCount = jobs.filter((j) => j.status === 'Pending' || j.status === 'In Progress').length;

      setText('statAssignedToday', todayJobs.length);
      setText('statInProgress', inProgressCount);
      setText('statCompleted', completedCount);
      setText('statTotalActive', activeQueueCount);

      const totalJobsCount = jobs.length;
      const pct = totalJobsCount > 0 ? Math.round((completedCount / totalJobsCount) * 100) : 0;
      setText('progressCountText', `${completedCount} of ${totalJobsCount} assigned deliveries completed`);
      setText('progressPctText', `${pct}%`);
      const fill = document.getElementById('progressFill');
      if (fill) fill.style.width = `${pct}%`;

      const badge = document.getElementById('progressBadge');
      if (badge) {
        if (totalJobsCount === 0) badge.textContent = 'Idle';
        else if (pct === 100) badge.textContent = 'Complete';
        else if (inProgressCount > 0) badge.textContent = 'Delivering';
        else badge.textContent = 'Pending Pickup';
      }

      const deliveredToday = jobs.filter((j) => j.status === 'Delivered' && isSameLocalDay(j.delivered_at, now));
      const todayEarnings = deliveredToday.reduce((sum, j) => sum + Number(j.earning || 0), 0);

      const deliveredMonth = jobs.filter((j) => j.status === 'Delivered' && isSameLocalMonth(j.delivered_at, now));
      const monthEarnings = deliveredMonth.reduce((sum, j) => sum + Number(j.earning || 0), 0);

      setText('todayEarningsVal', formatRp(todayEarnings));
      setText('todayDeliveredVal', deliveredToday.length);
      setText('monthEarningsVal', formatRp(monthEarnings));
      setText('monthDeliveredVal', deliveredMonth.length);

      renderCurrentDeliveryCard();
      renderSchedule();
    }

    async function refreshDashboard() {
      const ok = await loadLiveJobs();
      if (!ok) {
        renderDatabaseError(currentSection, refreshDashboard);
        if (scheduleListEl) scheduleListEl.innerHTML = '';
        return;
      }
      renderDashboard();
    }

    await refreshDashboard();
  }

  /* ==========================================================================
     PAGE 2: Delivery Jobs
     ========================================================================== */
  if (courierPage === 'jobs') {
    const jobsListEl = document.getElementById('jobsList');
    const filterTabs = Array.from(document.querySelectorAll('[data-job-filter]'));
    const searchInput = document.getElementById('courierSearchInput');
    const countSummaryEl = document.getElementById('jobsCountSummary');

    let activeFilter = 'All';
    let searchQuery = '';

    function renderJobs() {
      if (!jobsListEl) return;
      const q = searchQuery.trim().toLowerCase();

      const activeJobs = jobs.filter((job) => job.status !== 'Delivered');
      const filtered = activeJobs.filter((job) => {
        const matchTab = activeFilter === 'All' || job.status === activeFilter;
        const matchQuery =
          !q ||
          job.order_code.toLowerCase().includes(q) ||
          job.customer_name.toLowerCase().includes(q) ||
          job.address.toLowerCase().includes(q);
        return matchTab && matchQuery;
      });

      if (countSummaryEl) {
        countSummaryEl.textContent = `${filtered.length} ${filtered.length === 1 ? 'job' : 'jobs'} shown`;
      }

      if (filtered.length === 0) {
        jobsListEl.innerHTML = `
          <div class="courier-empty-card">
            <h3>No delivery jobs found</h3>
            <p>${q ? 'Try clearing your search filter.' : 'You have no deliveries matching this status right now.'}</p>
          </div>
        `;
        return;
      }

      jobsListEl.innerHTML = filtered
        .map((job) => {
          const isPending = job.status === 'Pending';
          const codDue = isCodUnpaid(job);
          const telHref = normalizePhoneToTel(job.customer_phone);
          const mapsHref = buildGoogleMapsUrl(job.address);
          const detailHref = `/courier/delivery.html?order=${encodeURIComponent(job.order_code)}`;
          const confirmHref = `/courier/confirm.html?order=${encodeURIComponent(job.order_code)}`;

          return `
            <article class="job-card" data-code="${escapeHtml(job.order_code)}">
              <div class="job-card__header">
                <div class="job-card__header-left">
                  <span class="job-card__code">#${escapeHtml(job.order_code)}</span>
                  <span class="status-badge ${statusPillClass(job.status)}">${escapeHtml(job.status)}</span>
                </div>
                <span class="job-card__earning-pill">Fee: ${escapeHtml(formatRp(job.earning))}</span>
              </div>

              ${
                codDue
                  ? `<div class="job-cod-banner">
                      <span>Cash on Delivery &mdash; Collect payment on arrival</span>
                      <strong>${escapeHtml(formatRp(job.total_amount))}</strong>
                    </div>`
                  : ''
              }

              <div class="job-card__time">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2" />
                  <path d="M12 7v5l3 2" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
                </svg>
                <span>${escapeHtml(job.window)}</span>
              </div>

              <div>
                <p class="job-section-label">Customer</p>
                <p class="job-customer-name">${escapeHtml(job.customer_name)}</p>
                <p class="job-customer-email">${escapeHtml(job.customer_phone || job.customer_email || 'No phone on file')}</p>
              </div>

              <div>
                <p class="job-section-label">Delivery Address</p>
                <p class="job-address">${escapeHtml(job.address || 'Kota Malang')}</p>
              </div>

              <div>
                <p class="job-section-label">Items (${job.items.length})</p>
                <ul class="job-items-list">
                  ${
                    job.items.length
                      ? job.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')
                      : '<li>Standard catering order</li>'
                  }
                </ul>
              </div>

              ${
                job.notes
                  ? `<div>
                      <p class="job-section-label">Delivery Notes</p>
                      <div class="job-notes-box">${escapeHtml(job.notes)}</div>
                    </div>`
                  : ''
              }

              <div class="job-card__actions">
                ${
                  isPending
                    ? `<button type="button" class="btn-courier-green" data-advance="${escapeHtml(job.order_code)}">Start Delivery</button>`
                    : `<a href="${confirmHref}" class="btn-courier-green">Complete Delivery</a>`
                }
                <a href="${detailHref}" class="btn-courier-outline">View Route</a>
                ${
                  telHref
                    ? `<a href="${telHref}" class="btn-courier-outline">Call Customer</a>`
                    : `<a href="${mapsHref}" target="_blank" rel="noopener noreferrer" class="btn-courier-outline">Google Maps</a>`
                }
              </div>
            </article>
          `;
        })
        .join('');
    }

    filterTabs.forEach((tab) => {
      const filterVal = tab.getAttribute('data-job-filter') || 'All';
      const isActive = filterVal === activeFilter;
      tab.classList.toggle('jobs-tab--active', isActive);
      tab.setAttribute('aria-selected', String(isActive));

      tab.addEventListener('click', () => {
        activeFilter = filterVal;
        filterTabs.forEach((t) => {
          const active = t === tab;
          t.classList.toggle('jobs-tab--active', active);
          t.setAttribute('aria-selected', String(active));
        });
        renderJobs();
      });
    });

    searchInput?.addEventListener('input', () => {
      searchQuery = searchInput.value;
      renderJobs();
    });

    jobsListEl?.addEventListener('click', async (e) => {
      const advBtn = e.target.closest('[data-advance]');
      if (!advBtn) return;

      const code = advBtn.getAttribute('data-advance');
      const target = jobs.find((j) => j.order_code === code);
      if (!target) return;

      advBtn.disabled = true;
      advBtn.textContent = 'Starting...';
      const ok = await advanceJobToOutForDelivery(target);
      if (ok) {
        window.location.href = `/courier/delivery.html?order=${encodeURIComponent(target.order_code)}`;
        return;
      }
      advBtn.disabled = false;
      advBtn.textContent = 'Start Delivery';
    });

    async function refreshJobs() {
      const ok = await loadLiveJobs();
      if (!ok) {
        if (countSummaryEl) countSummaryEl.textContent = 'Offline';
        renderDatabaseError(jobsListEl, refreshJobs);
        return;
      }
      renderJobs();
    }

    await refreshJobs();
  }

  /* ==========================================================================
     PAGE 3: Order Completed
     ========================================================================== */
  if (courierPage === 'completed') {
    const completedListEl = document.getElementById('completedList');
    const countBadgeEl = document.getElementById('completedCountBadge');
    const earningsTotalEl = document.getElementById('completedEarningsTotal');

    function renderCompleted() {
      if (!completedListEl) return;
      const completedJobs = jobs
        .filter((j) => j.status === 'Delivered')
        .sort((a, b) => String(b.delivered_at || '').localeCompare(String(a.delivered_at || '')));

      const totalEarned = completedJobs.reduce((sum, j) => sum + Number(j.earning || 0), 0);
      if (countBadgeEl) {
        countBadgeEl.textContent = `${completedJobs.length} completed`;
      }
      if (earningsTotalEl) {
        earningsTotalEl.textContent = `Earned: ${formatRp(totalEarned)}`;
      }

      if (completedJobs.length === 0) {
        completedListEl.innerHTML = `
          <div class="courier-empty-card">
            <h3>No completed deliveries yet</h3>
            <p>Finished deliveries and your earned delivery fees will appear here.</p>
          </div>
        `;
        return;
      }

      completedListEl.innerHTML = completedJobs
        .map(
          (job) => `
          <article class="job-card">
            <div class="job-card__header">
              <div class="job-card__header-left">
                <span class="job-card__code">#${escapeHtml(job.order_code)}</span>
                <span class="status-badge status-badge--delivered">Delivered</span>
              </div>
              <span class="job-card__earning-pill">Earned: ${escapeHtml(formatRp(job.earning))}</span>
            </div>

            <div class="job-card__time">
              <span>Delivered ${escapeHtml(formatDateTime(job.delivered_at))} &bull; ${escapeHtml(job.payment_method || 'Payment')} (${escapeHtml(job.payment_status || 'Paid')})</span>
            </div>

            <div>
              <p class="job-section-label">Customer</p>
              <p class="job-customer-name">${escapeHtml(job.customer_name)}</p>
              <p class="job-address">${escapeHtml(job.address || 'Kota Malang')}</p>
            </div>

            <div>
              <p class="job-section-label">Items Delivered</p>
              <ul class="job-items-list">
                ${
                  job.items.length
                    ? job.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')
                    : '<li>Catering order</li>'
                }
              </ul>
            </div>

            ${
              job.proof_image
                ? `<div>
                    <button type="button" class="btn-courier-outline" data-view-proof="${escapeHtml(job.proof_image)}">
                      View Proof Photo
                    </button>
                  </div>`
                : ''
            }
          </article>
        `
        )
        .join('');
    }

    completedListEl?.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-view-proof]');
      if (!btn) return;
      const proofPath = btn.getAttribute('data-view-proof');
      if (!proofPath) return;

      btn.disabled = true;
      const original = btn.textContent;
      btn.textContent = 'Opening...';
      const res = await getDeliveryProofSignedUrl(proofPath);
      btn.disabled = false;
      btn.textContent = original;

      if (!res.ok || !res.url) {
        showToast(res.error || 'Unable to load proof photo.');
        return;
      }
      window.open(res.url, '_blank', 'noopener,noreferrer');
    });

    async function refreshCompleted() {
      const ok = await loadLiveJobs();
      if (!ok) {
        renderDatabaseError(completedListEl, refreshCompleted);
        return;
      }
      renderCompleted();
    }

    await refreshCompleted();
  }
}

void initCourier();
