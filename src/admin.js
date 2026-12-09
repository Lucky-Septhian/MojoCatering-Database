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
  fetchActiveCouriers,
  fetchAdminCategories,
  fetchAdminMenus,
  fetchAdminOrders,
  fetchSalesReports,
  getPaymentProofSignedUrl,
  saveAdminMenuItem,
  toggleAdminMenuStatus,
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
  let menus = [];
  let categories = [];
  const gridEl = document.getElementById('adminMenuGrid');
  const searchInput = document.getElementById('adminSearchInput');
  const addMenuBtn = document.getElementById('openAddMenuBtn');
  const modalBackdrop = document.getElementById('menuModalBackdrop');
  const modalTitle = document.getElementById('menuModalTitle');
  const menuForm = document.getElementById('adminMenuForm');
  const cancelModalBtn = document.getElementById('cancelMenuModalBtn');

  let editingId = null;

  function renderCategoryOptions() {
    if (!menuForm?.menuCategory || categories.length === 0) return;
    menuForm.menuCategory.innerHTML = categories
      .map(
        (c) =>
          `<option value="${escapeHtml(String(c.category_id))}">${escapeHtml(c.category_name)}</option>`
      )
      .join('');
  }

  function renderMenuGrid(query = '') {
    if (!gridEl) return;
    const q = query.trim().toLowerCase();
    const filtered = menus.filter(
      (m) =>
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.category_name.toLowerCase().includes(q)
    );

    if (filtered.length === 0) {
      gridEl.innerHTML =
        '<p style="color:#6b7280;padding:16px;">No menu items match this search.</p>';
      return;
    }

    gridEl.innerHTML = filtered
      .map((m) => {
        const safeId = escapeHtml(String(m.menu_id));
        const safeName = escapeHtml(m.name);
        const safeCat = escapeHtml(m.category_name);
        const safePriceLabel = escapeHtml(
          m.price_label || (m.price === null ? 'Contact for Pricing' : formatRp(m.price))
        );
        const safeImg = escapeHtml(safeImageUrl(m.image_url));
        const isInactive = m.record_status === 'Inactive';
        const toggleLabel = isInactive ? 'Activate' : 'Deactivate';
        const nextStatus = isInactive ? 'Active' : 'Inactive';
        const statusTag = isInactive
          ? '<span style="font-size:11px;font-weight:600;color:#b91c1c;margin-left:6px;">(Inactive)</span>'
          : '';
        return `
        <article class="admin-menu-card" style="${isInactive ? 'opacity:0.68;' : ''}">
          <img src="${safeImg}" alt="${safeName}" class="admin-menu-card__img" />
          <div class="admin-menu-card__body">
            <span class="admin-menu-card__cat">${safeCat}${statusTag}</span>
            <h3 class="admin-menu-card__name">${safeName}</h3>
            <p class="admin-menu-card__price">${safePriceLabel}</p>
            <p style="font-size:12px;color:#6b7280;margin:0 0 10px;">Daily Cap: ${escapeHtml(String(m.stock))} &middot; Min Order: ${escapeHtml(String(m.minimum_order))}</p>
            <div class="admin-menu-card__actions">
              <button type="button" class="btn-admin-outline" data-edit-menu="${safeId}">Edit</button>
              <button type="button" class="${isInactive ? 'btn-admin-green' : 'btn-admin-danger'}" data-toggle-menu="${safeId}" data-next-status="${nextStatus}">${toggleLabel}</button>
            </div>
          </div>
        </article>
      `;
      })
      .join('');
  }

  function openModal(item = null) {
    editingId = item ? item.menu_id : null;
    if (modalTitle) modalTitle.textContent = item ? 'Edit Menu Item' : 'Add New Menu Item';
    if (menuForm) {
      menuForm.menuName.value = item?.name || '';
      if (menuForm.menuCategory) {
        menuForm.menuCategory.value = String(item?.category_id || categories[0]?.category_id || 1);
      }
      menuForm.menuPrice.value = item?.price !== null && item?.price !== undefined ? String(item.price) : '';
      if (menuForm.menuPriceLabel) menuForm.menuPriceLabel.value = item?.price_label || '';
      if (menuForm.menuStock) menuForm.menuStock.value = String(item?.stock ?? 50);
      if (menuForm.menuMinOrder) menuForm.menuMinOrder.value = String(item?.minimum_order ?? 1);
      if (menuForm.menuStatus) menuForm.menuStatus.value = item?.record_status || 'Active';
      if (menuForm.menuImage) {
        menuForm.menuImage.value = item?.image_url || '/images/menu-tumpeng-nusantara-78e0a6.png';
      }
      menuForm.menuDesc.value = item?.description || '';
    }
    if (modalBackdrop) modalBackdrop.hidden = false;
  }

  async function reloadAdminMenuData() {
    const [cats, remoteMenus] = await Promise.all([fetchAdminCategories(), fetchAdminMenus()]);
    if (Array.isArray(cats) && cats.length > 0) {
      categories = cats;
      renderCategoryOptions();
    }
    if (remoteMenus) {
      menus = remoteMenus;
      saveAdminMenus(menus);
    } else {
      menus = loadAdminMenus();
      showToast('Could not reach Supabase catalog; showing cached view.');
    }
    renderMenuGrid(searchInput?.value || '');
  }

  addMenuBtn?.addEventListener('click', () => openModal(null));
  cancelModalBtn?.addEventListener('click', () => {
    if (modalBackdrop) modalBackdrop.hidden = true;
  });

  gridEl?.addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-edit-menu]');
    if (editBtn) {
      const id = Number(editBtn.getAttribute('data-edit-menu'));
      const found = menus.find((m) => m.menu_id === id);
      if (found) openModal(found);
      return;
    }

    const toggleBtn = e.target.closest('[data-toggle-menu]');
    if (toggleBtn) {
      const id = Number(toggleBtn.getAttribute('data-toggle-menu'));
      const nextStatus = toggleBtn.getAttribute('data-next-status') || 'Inactive';
      if (
        nextStatus === 'Inactive' &&
        !window.confirm('Deactivate this menu item? It will be hidden from customers while preserving past orders.')
      ) {
        return;
      }

      toggleBtn.disabled = true;
      const res = await toggleAdminMenuStatus(id, nextStatus);
      toggleBtn.disabled = false;
      if (!res.ok) {
        showToast(res.error || 'Unable to update menu status.');
        return;
      }
      showToast(`Menu item ${nextStatus === 'Active' ? 'activated' : 'deactivated'}.`);
      await reloadAdminMenuData();
    }
  });

  menuForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = menuForm.menuName.value.trim();
    const category_id = Number(menuForm.menuCategory.value) || 1;
    const rawPrice = menuForm.menuPrice.value.trim();
    const price = rawPrice === '' ? null : Number(rawPrice);
    const price_label = menuForm.menuPriceLabel?.value.trim() || '';
    const stock = Number(menuForm.menuStock?.value ?? 50);
    const minimum_order = Number(menuForm.menuMinOrder?.value ?? 1);
    const record_status = menuForm.menuStatus?.value || 'Active';
    const image_url = menuForm.menuImage?.value.trim() || '';
    const description = menuForm.menuDesc.value.trim();

    if (!name) {
      showToast('Please enter a menu name.');
      return;
    }
    if (price !== null && (!Number.isFinite(price) || price < 0)) {
      showToast('Price must be 0 or higher (or blank for Contact for Pricing).');
      return;
    }
    if (!Number.isFinite(stock) || stock < 0) {
      showToast('Daily capacity must be 0 or greater.');
      return;
    }
    if (!Number.isFinite(minimum_order) || minimum_order < 1) {
      showToast('Minimum order must be at least 1.');
      return;
    }

    const submitBtn = menuForm.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    const res = await saveAdminMenuItem({
      menu_id: editingId,
      category_id,
      name,
      price,
      price_label,
      stock,
      minimum_order,
      record_status,
      image_url,
      description,
    });
    if (submitBtn) submitBtn.disabled = false;

    if (!res.ok) {
      showToast(res.error || 'Failed to save menu item to database.');
      return;
    }

    if (modalBackdrop) modalBackdrop.hidden = true;
    showToast(editingId ? `Updated "${name}".` : `Added "${name}" to catalog!`);
    await reloadAdminMenuData();
  });

  searchInput?.addEventListener('input', () => renderMenuGrid(searchInput.value));
  void reloadAdminMenuData().then(() => {
    if (new URLSearchParams(window.location.search).get('action') === 'add') {
      openModal(null);
    }
  });
}

/* ==========================================================================
   PAGE 3: Admin Orders, Payment Validation & Courier Assignment (admin-orders.html)
   ========================================================================== */
if (adminPage === 'orders') {
  let orders = [];
  let activeCouriers = [];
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

    if (filtered.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="7" style="color:#6b7280;text-align:center;">No orders match this filter.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((o) => {
        const safeOrderId = escapeHtml(o.order_id);
        const proofBtnHtml = o.proof_image
          ? `<div style="margin-top:6px;"><button type="button" class="btn-admin-outline" style="padding:4px 8px;font-size:11px;" data-proof-path="${escapeHtml(o.proof_image)}">View Proof</button></div>`
          : '';
        const methodBadge = o.payment_method
          ? `<div style="font-size:11px;color:#6b7280;margin-top:4px;">${escapeHtml(o.payment_method)}</div>`
          : '';
        const courierOptionsHtml = [
          `<option value="Unassigned" ${!o.db_courier_id ? 'selected' : ''}>Unassigned</option>`,
          ...activeCouriers.map(
            (c) =>
              `<option value="${escapeHtml(String(c.user_id))}" ${Number(o.db_courier_id) === Number(c.user_id) ? 'selected' : ''}>${escapeHtml(c.user_name)}</option>`
          ),
        ].join('');

        return `
        <tr>
          <td><strong>${safeOrderId}</strong></td>
          <td>${escapeHtml(o.customer_name)}<br /><span style="font-size:11px;color:#6b7280;">${escapeHtml(o.city)}</span></td>
          <td>${escapeHtml(o.menu_summary)}</td>
          <td>${escapeHtml(formatRp(o.amount))}</td>
          <td>
            <select class="table-select" data-pay-order="${safeOrderId}">
              ${['Pending', 'Paid', 'Rejected', 'Refunded']
                .map((st) => `<option value="${st}" ${o.payment_status === st ? 'selected' : ''}>${st}</option>`)
                .join('')}
            </select>
            ${methodBadge}
            ${proofBtnHtml}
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
              ${courierOptionsHtml}
            </select>
          </td>
        </tr>
      `;
      })
      .join('');
  }

  tbody?.addEventListener('click', async (e) => {
    const proofBtn = e.target.closest('[data-proof-path]');
    if (!proofBtn) return;
    const proofPath = proofBtn.getAttribute('data-proof-path');
    if (!proofPath) return;

    proofBtn.disabled = true;
    const res = await getPaymentProofSignedUrl(proofPath);
    proofBtn.disabled = false;

    if (!res.ok || !res.url) {
      showToast(res.error || 'Unable to load payment proof.');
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

    const orderKey = payId || stId || cId;
    const field = payId ? 'payment_status' : stId ? 'order_status' : cId ? 'courier' : null;
    if (!orderKey || !field) return;

    const target = orders.find((o) => o.order_id === orderKey);
    if (!target?.db_order_id) {
      renderOrders();
      showToast('Cannot update non-database order record.');
      return;
    }

    let reason = null;
    if (payId && nextVal === 'Rejected') {
      reason = window.prompt('Reason for rejecting this payment proof:', 'Invalid or unreadable transfer receipt.') || null;
    } else if ((stId && nextVal === 'Cancelled') || (payId && nextVal === 'Refunded')) {
      if (!window.confirm(`Cancel order ${orderKey}${target.payment_status === 'Paid' ? ' and mark payment Refunded' : ''}?`)) {
        renderOrders();
        return;
      }
      reason = window.prompt('Cancellation reason (optional):', 'Cancelled by administrator') || null;
    }

    const res = await updateAdminOrder(target, field, nextVal, reason);
    if (!res.ok) {
      orders = prevOrders;
      renderOrders();
      showToast(res.error || 'Database rejected this status update.');
      return;
    }

    orders = orders.map((o) => {
      if (o.order_id !== orderKey) return o;
      return {
        ...o,
        order_status: res.order_status || o.order_status,
        payment_status: res.payment_status || o.payment_status,
        db_delivery_id: res.delivery_id !== undefined ? res.delivery_id : o.db_delivery_id,
        db_courier_id: res.courier_id !== undefined ? res.courier_id : o.db_courier_id,
        courier: res.courier_name || (res.courier_id ? o.courier : 'Unassigned'),
      };
    });
    saveAdminOrders(orders);
    renderOrders();
    showToast(`Order ${orderKey} updated.`);
  });

  searchInput?.addEventListener('input', renderOrders);
  statusFilter?.addEventListener('change', renderOrders);
  Promise.all([fetchAdminOrders(), fetchActiveCouriers()]).then(([savedOrders, couriers]) => {
    activeCouriers = Array.isArray(couriers) ? couriers : [];
    if (savedOrders) {
      orders = savedOrders;
    } else {
      orders = loadAdminOrders();
      showToast('Could not reach Supabase orders; showing cached view.');
    }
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
