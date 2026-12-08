import {
  COURIERS,
  DEFAULT_USERS,
  formatRp,
  loadAdminMenus,
  loadAdminOrders,
  saveAdminMenus,
  saveAdminOrders,
} from './data/adminData.js';
import { requireAuth, signOutUser } from './lib/authGuard.js';
import { escapeCsvCell, escapeHtml, safeImageUrl } from './lib/sanitize.js';
import {
  fetchAdminOrders,
  fetchAdminReservations,
  fetchSalesReports,
  getPaymentProofSignedUrl,
  updateAdminOrder,
  updateAdminReservationStatus,
} from './data/supabaseStore.js';

const adminPage = document.body.getAttribute('data-admin-page') || 'dashboard';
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

async function initAdmin() {
  const authProfile = await requireAuth({ allowedRoles: ['admin'] });
  if (!authProfile) return;

  /* Shared Topbar User Dropdown & Notification */
  const adminUserBtn = document.getElementById('adminUserBtn');
  const adminDropdown = document.getElementById('adminDropdown');
  const adminLogoutBtn = document.getElementById('adminLogoutBtn');
  const adminBellBtn = document.getElementById('adminBellBtn');
  const adminUserNameEl = document.getElementById('adminUserName');

  if (adminUserNameEl) adminUserNameEl.textContent = authProfile.user_name || 'Admin';

  adminUserBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (adminDropdown) adminDropdown.hidden = !adminDropdown.hidden;
  });

  document.addEventListener('click', (e) => {
    if (adminDropdown && !adminDropdown.hidden && !adminDropdown.contains(e.target) && !adminUserBtn?.contains(e.target)) {
      adminDropdown.hidden = true;
    }
  });

  adminBellBtn?.addEventListener('click', () => {
    showToast('2 orders awaiting payment validation.');
  });

  adminLogoutBtn?.addEventListener('click', async () => {
    const res = await signOutUser({ redirectTo: '/customer/login.html' });
    if (!res.ok) {
      showToast(`Unable to log out: ${res.error?.message || 'Unknown error'}`);
    }
  });

/* ==========================================================================
   PAGE 1: Admin Dashboard Overview
   ========================================================================== */
if (adminPage === 'dashboard') {
  let orders = loadAdminOrders();
  const tbody = document.getElementById('recentInvoiceBody');
  const kpiOrders = document.getElementById('kpiOrdersVal');
  const searchInput = document.getElementById('adminSearchInput');

  if (kpiOrders) kpiOrders.textContent = String(orders.length + 28);

  function renderRecent(query = '') {
    if (!tbody) return;
    const q = query.trim().toLowerCase();
    const filtered = orders.filter(
      (o) =>
        !q ||
        o.order_id.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        o.city.toLowerCase().includes(q)
    );

    tbody.innerHTML = filtered
      .map(
        (o, idx) => `
        <tr>
          <td>${idx + 1}.</td>
          <td>${escapeHtml(o.order_id)}</td>
          <td>${escapeHtml(o.customer_name)}</td>
          <td>${escapeHtml(o.city)}</td>
          <td>${escapeHtml(o.order_date)}</td>
          <td>
            <span class="status-dot-label">
              <span class="status-dot ${o.payment_status === 'Paid' ? 'status-dot--paid' : 'status-dot--pending'}"></span>
              <span>${escapeHtml(o.payment_status)}</span>
            </span>
          </td>
          <td>${formatRp(o.amount)}</td>
        </tr>
      `
      )
      .join('');
  }

  searchInput?.addEventListener('input', () => renderRecent(searchInput.value));
  renderRecent();
  void fetchAdminOrders().then((savedOrders) => {
    if (!savedOrders) return;
    orders = savedOrders;
    if (kpiOrders) kpiOrders.textContent = String(orders.length);
    renderRecent(searchInput?.value || '');
  });
}

/* ==========================================================================
   PAGE 2: Admin Menu Catalog Management (admin-menu.html)
   ========================================================================== */
if (adminPage === 'menu') {
  let menus = loadAdminMenus();
  const gridEl = document.getElementById('adminMenuGrid');
  const searchInput = document.getElementById('adminSearchInput');
  const addMenuBtn = document.getElementById('openAddMenuBtn');
  const modalBackdrop = document.getElementById('menuModalBackdrop');
  const modalTitle = document.getElementById('menuModalTitle');
  const menuForm = document.getElementById('adminMenuForm');
  const cancelModalBtn = document.getElementById('cancelMenuModalBtn');

  let editingId = null;

  function renderMenuGrid(query = '') {
    if (!gridEl) return;
    const q = query.trim().toLowerCase();
    const filtered = menus.filter(
      (m) =>
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.category_name.toLowerCase().includes(q)
    );

    gridEl.innerHTML = filtered
      .map(
        (m) => {
          const safeId = escapeHtml(m.menu_id);
          const safeName = escapeHtml(m.name);
          const safeCat = escapeHtml(m.category_name);
          const safePriceLabel = escapeHtml(m.price_label);
          const safeImg = escapeHtml(safeImageUrl(m.image_url));
          return `
        <article class="admin-menu-card">
          <img src="${safeImg}" alt="${safeName}" class="admin-menu-card__img" />
          <div class="admin-menu-card__body">
            <span class="admin-menu-card__cat">${safeCat}</span>
            <h3 class="admin-menu-card__name">${safeName}</h3>
            <p class="admin-menu-card__price">${safePriceLabel}</p>
            <div class="admin-menu-card__actions">
              <button type="button" class="btn-admin-outline" data-edit-menu="${safeId}">Edit</button>
              <button type="button" class="btn-admin-danger" data-delete-menu="${safeId}">Delete</button>
            </div>
          </div>
        </article>
      `;
        }
      )
      .join('');
  }

  function openModal(item = null) {
    editingId = item ? item.menu_id : null;
    if (modalTitle) modalTitle.textContent = item ? 'Edit Menu Item' : 'Add New Menu Item';
    if (menuForm) {
      menuForm.menuName.value = item?.name || '';
      menuForm.menuCategory.value = item?.category_name || 'Packages';
      menuForm.menuPrice.value = item?.price || '';
      menuForm.menuDesc.value = item?.description || '';
    }
    if (modalBackdrop) modalBackdrop.hidden = false;
  }

  addMenuBtn?.addEventListener('click', () => openModal(null));
  cancelModalBtn?.addEventListener('click', () => {
    if (modalBackdrop) modalBackdrop.hidden = true;
  });

  gridEl?.addEventListener('click', (e) => {
    const editBtn = e.target.closest('[data-edit-menu]');
    if (editBtn) {
      const id = Number(editBtn.getAttribute('data-edit-menu'));
      const found = menus.find((m) => m.menu_id === id);
      if (found) openModal(found);
      return;
    }

    const delBtn = e.target.closest('[data-delete-menu]');
    if (delBtn) {
      const id = Number(delBtn.getAttribute('data-delete-menu'));
      menus = menus.filter((m) => m.menu_id !== id);
      saveAdminMenus(menus);
      renderMenuGrid(searchInput?.value || '');
      showToast('Menu item deleted.');
    }
  });

  menuForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = menuForm.menuName.value.trim();
    const category_name = menuForm.menuCategory.value;
    const price = Number(menuForm.menuPrice.value) || 0;
    const description = menuForm.menuDesc.value.trim();

    if (!name || price <= 0) {
      showToast('Please enter a valid menu name and price.');
      return;
    }

    const price_label = `Rp${price.toLocaleString('id-ID')}`;
    if (editingId) {
      menus = menus.map((m) =>
        m.menu_id === editingId ? { ...m, name, category_name, price, price_label, description } : m
      );
      showToast(`Updated "${name}".`);
    } else {
      menus.unshift({
        menu_id: Date.now(),
        category_id: 1,
        category_slug: category_name.toLowerCase().replace(/\s+/g, '-'),
        category_name,
        name,
        description: description || 'Freshly prepared Mojo Kitchen catering dish.',
        price,
        price_label,
        image_url: '/images/menu-tumpeng-nusantara-78e0a6.png',
        is_available: true,
      });
      showToast(`Added "${name}" to catalog!`);
    }

    saveAdminMenus(menus);
    if (modalBackdrop) modalBackdrop.hidden = true;
    renderMenuGrid(searchInput?.value || '');
  });

  searchInput?.addEventListener('input', () => renderMenuGrid(searchInput.value));
  renderMenuGrid();

  if (new URLSearchParams(window.location.search).get('action') === 'add') {
    openModal(null);
  }
}

/* ==========================================================================
   PAGE 3: Admin Orders, Payment Validation & Courier Assignment (admin-orders.html)
   ========================================================================== */
if (adminPage === 'orders') {
  let orders = loadAdminOrders();
  const tbody = document.getElementById('adminOrdersBody');
  const searchInput = document.getElementById('adminSearchInput');
  const statusFilter = document.getElementById('orderStatusFilter');

  function renderOrders() {
    if (!tbody) return;
    const q = (searchInput?.value || '').trim().toLowerCase();
    const sf = statusFilter?.value || 'All';

    const filtered = orders.filter((o) => {
      const matchStatus = sf === 'All' || o.payment_status === sf || o.order_status === sf;
      const matchQ =
        !q ||
        o.order_id.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        o.menu_summary.toLowerCase().includes(q);
      return matchStatus && matchQ;
    });

    const courierOptions = COURIERS.includes('Unassigned') ? COURIERS : ['Unassigned', ...COURIERS];

    tbody.innerHTML = filtered
      .map(
        (o) => {
          const safeOrderId = escapeHtml(o.order_id);
          const proofHtml = o.proof_image
            ? `<div style="margin-top:6px;"><button type="button" class="btn-admin-outline" style="padding:4px 8px;font-size:11px;" data-proof-path="${escapeHtml(o.proof_image)}">View Proof</button></div>`
            : '';
          return `
        <tr>
          <td><strong>${safeOrderId}</strong></td>
          <td>${escapeHtml(o.customer_name)}<br /><span style="font-size:11px;color:#6b7280;">${escapeHtml(o.city)}</span></td>
          <td>${escapeHtml(o.menu_summary)}</td>
          <td>${escapeHtml(formatRp(o.amount))}</td>
          <td>
            <select class="table-select" data-pay-order="${safeOrderId}">
              <option value="Pending" ${o.payment_status === 'Pending' ? 'selected' : ''}>Pending</option>
              <option value="Paid" ${o.payment_status === 'Paid' ? 'selected' : ''}>Paid</option>
              <option value="Rejected" ${o.payment_status === 'Rejected' ? 'selected' : ''}>Rejected</option>
            </select>
            ${proofHtml}
          </td>
          <td>
            <select class="table-select" data-status-order="${safeOrderId}">
              ${['Pending', 'Paid', 'Preparing', 'On Delivery', 'Completed', 'Cancelled']
                .map((st) => `<option value="${escapeHtml(st)}" ${o.order_status === st ? 'selected' : ''}>${escapeHtml(st)}</option>`)
                .join('')}
            </select>
          </td>
          <td>
            <select class="table-select" data-courier-order="${safeOrderId}">
              ${courierOptions.map((c) => `<option value="${escapeHtml(c)}" ${o.courier === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
            </select>
          </td>
        </tr>
      `;
        }
      )
      .join('');
  }

  tbody?.addEventListener('click', async (e) => {
    const proofBtn = e.target.closest?.('[data-proof-path]');
    if (!proofBtn) return;
    const proofPath = proofBtn.getAttribute('data-proof-path');
    if (!proofPath) return;

    proofBtn.disabled = true;
    const res = await getPaymentProofSignedUrl(proofPath);
    proofBtn.disabled = false;

    if (!res.ok || !res.url) {
      showToast(res.error || 'Unable to open payment proof.');
      return;
    }
    window.open(res.url, '_blank', 'noopener,noreferrer');
  });

  tbody?.addEventListener('change', async (e) => {
    const payId = e.target.getAttribute('data-pay-order');
    const stId = e.target.getAttribute('data-status-order');
    const cId = e.target.getAttribute('data-courier-order');
    const nextVal = e.target.value;
    const prevOrders = orders;

    if (payId) {
      const target = orders.find((o) => o.order_id === payId);
      orders = orders.map((o) => {
        if (o.order_id !== payId) return o;
        const syncedOrderStatus =
          nextVal === 'Paid' && o.order_status === 'Pending' ? 'Paid' : o.order_status;
        return { ...o, payment_status: nextVal, order_status: syncedOrderStatus };
      });
      if (target?.db_order_id) {
        const res = await updateAdminOrder(target, 'payment_status', nextVal);
        if (!res?.ok) {
          orders = prevOrders;
          renderOrders();
          showToast(res?.error || 'Supabase payment update failed.');
          return;
        }
      }
      saveAdminOrders(orders);
      renderOrders();
      showToast(`Payment for ${payId} set to ${nextVal}.`);
    } else if (stId) {
      const target = orders.find((o) => o.order_id === stId);
      orders = orders.map((o) => (o.order_id === stId ? { ...o, order_status: nextVal } : o));
      if (target?.db_order_id) {
        const res = await updateAdminOrder(target, 'order_status', nextVal);
        if (!res?.ok) {
          orders = prevOrders;
          renderOrders();
          showToast(res?.error || 'Supabase order update failed.');
          return;
        }
      }
      saveAdminOrders(orders);
      showToast(`Order ${stId} updated to ${nextVal}.`);
    } else if (cId) {
      const target = orders.find((o) => o.order_id === cId);
      orders = orders.map((o) => (o.order_id === cId ? { ...o, courier: nextVal } : o));
      if (target?.db_order_id) {
        const res = await updateAdminOrder(target, 'courier', nextVal);
        if (!res?.ok) {
          orders = prevOrders;
          renderOrders();
          showToast(res?.error || 'Supabase delivery assignment failed.');
          return;
        }
        orders = orders.map((o) =>
          o.order_id === cId
            ? {
                ...o,
                courier: res.courier_name || nextVal,
                delivery_id: res.delivery_id ?? o.delivery_id,
                courier_id: res.courier_id !== undefined ? res.courier_id : o.courier_id,
              }
            : o
        );
      }
      saveAdminOrders(orders);
      showToast(`Courier ${nextVal} assigned to ${cId}.`);
    }
  });

  searchInput?.addEventListener('input', renderOrders);
  statusFilter?.addEventListener('change', renderOrders);
  renderOrders();
  void fetchAdminOrders().then((savedOrders) => {
    if (!savedOrders) return;
    orders = savedOrders;
    renderOrders();
  });
}

/* ==========================================================================
   PAGE 4: Admin Users (admin-users.html)
   ========================================================================== */
if (adminPage === 'users') {
  const tbody = document.getElementById('adminUsersBody');
  const searchInput = document.getElementById('adminSearchInput');

  function renderUsers(query = '') {
    if (!tbody) return;
    const q = query.trim().toLowerCase();
    const filtered = DEFAULT_USERS.filter(
      (u) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || u.role.toLowerCase().includes(q)
    );
    tbody.innerHTML = filtered
      .map(
        (u) => `
        <tr>
          <td>#${escapeHtml(u.user_id)}</td>
          <td><strong>${escapeHtml(u.name)}</strong></td>
          <td>${escapeHtml(u.email)}</td>
          <td>${escapeHtml(u.role)}</td>
          <td><span class="status-dot-label"><span class="status-dot status-dot--paid"></span>${escapeHtml(u.status)}</span></td>
          <td>${escapeHtml(u.joined)}</td>
        </tr>
      `
      )
      .join('');
  }

  searchInput?.addEventListener('input', () => renderUsers(searchInput.value));
  renderUsers();
}

/* ==========================================================================
   PAGE 5: Admin Report & CSV Export (admin-report.html)
   ========================================================================== */
if (adminPage === 'report') {
  const exportBtn = document.getElementById('exportCsvBtn');
  const reportTableBody = document.querySelector('.panel-card table tbody');
  const reportKpis = Array.from(document.querySelectorAll('.kpi-card__value'));

  function renderReports(reports) {
    if (!reports) return;
    const paidOrders = reports.summary.filter((row) => row.payment_status === 'Paid');
    const totalRevenue = paidOrders.reduce((sum, row) => sum + Number(row.total_amount || 0), 0);
    const average = paidOrders.length ? totalRevenue / paidOrders.length : 0;
    const deliveredCount = reports.summary.filter((row) => row.delivery_status === 'Delivered').length;
    const fulfillment = reports.summary.length ? (deliveredCount / reports.summary.length) * 100 : 0;
    const categorySales = new Map();
    reports.menus.forEach((row) => {
      categorySales.set(row.category_name, (categorySales.get(row.category_name) || 0) + Number(row.total_pendapatan || 0));
    });
    const topCategory = [...categorySales.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '-';
    const compactRupiah = (amount) => `Rp${Math.round(amount).toLocaleString('id-ID')}`;

    if (reportKpis[0]) reportKpis[0].textContent = compactRupiah(totalRevenue);
    if (reportKpis[1]) reportKpis[1].textContent = compactRupiah(average);
    if (reportKpis[2]) reportKpis[2].textContent = topCategory;
    if (reportKpis[3]) reportKpis[3].textContent = `${fulfillment.toFixed(1)}%`;
    if (reportTableBody) {
      reportTableBody.innerHTML = reports.menus
        .slice(0, 5)
        .map((row) => `
          <tr>
            <td><strong>${escapeHtml(row.menu_name)}</strong></td>
            <td>${escapeHtml(row.category_name)}</td>
            <td>${Number(row.total_porsi || 0)}</td>
            <td>${formatRp(Number(row.total_pendapatan || 0))}</td>
          </tr>
        `)
        .join('');
    }
  }

  void fetchSalesReports().then(renderReports);

  exportBtn?.addEventListener('click', async () => {
    const orders = (await fetchAdminOrders()) ?? loadAdminOrders();
    const rows = [
      ['Order ID', 'Customer', 'City', 'Menu', 'Payment', 'Status', 'Courier', 'Amount'],
      ...orders.map((o) => [o.order_id, o.customer_name, o.city, o.menu_summary, o.payment_status, o.order_status, o.courier, o.amount]),
    ];
    const csv = rows.map((r) => r.map((cell) => escapeCsvCell(cell)).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mojo-kitchen-report.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Sales report exported as CSV.');
  });
}

/* ==========================================================================
   PAGE 6: Admin Settings (admin-settings.html)
   ========================================================================== */
if (adminPage === 'settings') {
  const settingsForm = document.getElementById('adminSettingsForm');
  settingsForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    showToast('Store settings saved!');
  });
}

/* ==========================================================================
   PAGE 7: Admin Reservations (reservations.html)
   ========================================================================== */
if (adminPage === 'reservations') {
  let reservations = [];
  const tbody = document.getElementById('adminReservationsBody');
  const searchInput = document.getElementById('adminSearchInput');
  const statusFilter = document.getElementById('reservationStatusFilter');

  function renderReservations(errorMsg = '') {
    if (!tbody) return;
    if (errorMsg) {
      tbody.innerHTML = `<tr><td colspan="7" style="color:#b91c1c;">${escapeHtml(errorMsg)}</td></tr>`;
      return;
    }

    const q = (searchInput?.value || '').trim().toLowerCase();
    const sf = statusFilter?.value || 'All';

    const filtered = reservations.filter((r) => {
      const matchStatus = sf === 'All' || r.reservation_status === sf;
      const matchQ =
        !q ||
        String(r.reservation_code || '').toLowerCase().includes(q) ||
        String(r.customer_name || '').toLowerCase().includes(q) ||
        String(r.package_name || '').toLowerCase().includes(q) ||
        String(r.occasion || '').toLowerCase().includes(q);
      return matchStatus && matchQ;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="color:#6b7280;">No catering reservations match this filter.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((r) => {
        const safeId = escapeHtml(String(r.reservation_id));
        const contactLine = r.customer_phone || r.customer_email || '-';
        const notesLine = r.special_notes
          ? `<br /><span style="font-size:11px;color:#6b7280;">Note: ${escapeHtml(r.special_notes)}</span>`
          : '';
        return `
        <tr>
          <td><strong>${escapeHtml(r.reservation_code || `#${r.reservation_id}`)}</strong></td>
          <td>${escapeHtml(r.customer_name)}<br /><span style="font-size:11px;color:#6b7280;">${escapeHtml(contactLine)}</span></td>
          <td>${escapeHtml(r.package_name)}<br /><span style="font-size:11px;color:#6b7280;">${escapeHtml(r.occasion || '-')}</span>${notesLine}</td>
          <td>${escapeHtml(r.event_date)}<br /><span style="font-size:11px;color:#6b7280;">${escapeHtml(String(r.event_time || '').slice(0, 5))}</span></td>
          <td>${escapeHtml(String(r.guest_count))} pax</td>
          <td>${escapeHtml(formatRp(r.total_amount || 0))}</td>
          <td>
            <select class="table-select" data-res-status="${safeId}">
              ${['Pending', 'Confirmed', 'Completed', 'Cancelled']
                .map(
                  (st) =>
                    `<option value="${escapeHtml(st)}" ${r.reservation_status === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
                )
                .join('')}
            </select>
          </td>
        </tr>
      `;
      })
      .join('');
  }

  tbody?.addEventListener('change', async (e) => {
    const resId = e.target.getAttribute('data-res-status');
    if (!resId) return;
    const nextStatus = e.target.value;
    const prevReservations = reservations;
    reservations = reservations.map((r) =>
      String(r.reservation_id) === String(resId)
        ? { ...r, reservation_status: nextStatus }
        : r
    );

    const result = await updateAdminReservationStatus(Number(resId), nextStatus);
    if (!result.ok) {
      reservations = prevReservations;
      renderReservations();
      showToast(result.error || 'Failed to update reservation status.');
      return;
    }

    showToast(`Reservation #${resId} updated to ${nextStatus}.`);
  });

  searchInput?.addEventListener('input', () => renderReservations());
  statusFilter?.addEventListener('change', () => renderReservations());

  void fetchAdminReservations().then((res) => {
    if (!res.ok) {
      renderReservations(res.error || 'Unable to load reservations.');
      return;
    }
    reservations = res.data || [];
    renderReservations();
  });
}
}

void initAdmin();
