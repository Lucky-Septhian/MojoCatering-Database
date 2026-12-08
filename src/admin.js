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
  fetchSalesReports,
  updateAdminOrder,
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

    tbody.innerHTML = filtered
      .map(
        (o) => {
          const safeOrderId = escapeHtml(o.order_id);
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
            </select>
          </td>
          <td>
            <select class="table-select" data-status-order="${safeOrderId}">
              ${['Pending', 'Preparing', 'On Delivery', 'Completed']
                .map((st) => `<option value="${escapeHtml(st)}" ${o.order_status === st ? 'selected' : ''}>${escapeHtml(st)}</option>`)
                .join('')}
            </select>
          </td>
          <td>
            <select class="table-select" data-courier-order="${safeOrderId}">
              ${COURIERS.map((c) => `<option value="${escapeHtml(c)}" ${o.courier === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
            </select>
          </td>
        </tr>
      `;
        }
      )
      .join('');
  }

  tbody?.addEventListener('change', async (e) => {
    const payId = e.target.getAttribute('data-pay-order');
    const stId = e.target.getAttribute('data-status-order');
    const cId = e.target.getAttribute('data-courier-order');

    if (payId) {
      orders = orders.map((o) => (o.order_id === payId ? { ...o, payment_status: e.target.value } : o));
      saveAdminOrders(orders);
      const changed = orders.find((o) => o.order_id === payId);
      const synced = changed ? await updateAdminOrder(changed, 'payment_status', e.target.value) : false;
      showToast(synced || !changed?.db_order_id ? `Payment for ${payId} set to ${e.target.value}.` : 'Saved locally; Supabase payment policy blocked the update.');
    } else if (stId) {
      orders = orders.map((o) => (o.order_id === stId ? { ...o, order_status: e.target.value } : o));
      saveAdminOrders(orders);
      const changed = orders.find((o) => o.order_id === stId);
      const synced = changed ? await updateAdminOrder(changed, 'order_status', e.target.value) : false;
      showToast(synced || !changed?.db_order_id ? `Order ${stId} updated to ${e.target.value}.` : 'Saved locally; Supabase order policy blocked the update.');
    } else if (cId) {
      orders = orders.map((o) => (o.order_id === cId ? { ...o, courier: e.target.value } : o));
      saveAdminOrders(orders);
      const changed = orders.find((o) => o.order_id === cId);
      const synced = changed ? await updateAdminOrder(changed, 'courier', e.target.value) : false;
      showToast(synced || !changed?.db_order_id ? `Courier ${e.target.value} assigned to ${cId}.` : 'Saved locally; Supabase delivery policy blocked the update.');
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
}

void initAdmin();
