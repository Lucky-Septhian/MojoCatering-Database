import { formatRp } from './data/adminData.js';
import {
  fetchAdminCatalog,
  fetchAdminCouriers,
  fetchAdminDashboardStats,
  fetchAdminOrders,
  fetchAdminUsers,
  fetchSalesReports,
  fetchStoreSettings,
  saveAdminMenuItem,
  saveStoreSettings,
  toggleAdminMenuStatus,
  updateAdminOrder,
  updateAdminUserAccess,
  uploadMenuImage,
} from './data/supabaseStore.js';
import { requireAuth, signOutUser } from './lib/authGuard.js';
import { escapeCsvCell, escapeHtml, safeImageUrl } from './lib/sanitize.js';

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

function formatShortDate(isoStr) {
  if (!isoStr) return '-';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatCompactRp(amount) {
  const num = Number(amount) || 0;
  if (num >= 1000000) {
    return `Rp${(num / 1000000).toFixed(1)} jt`;
  }
  return formatRp(num);
}

function renderRevenueOrderChart(svgEl, orders) {
  if (!svgEl) return;
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthly = Array.from({ length: 12 }, (_, idx) => ({
    label: monthNames[idx],
    revenue: 0,
    count: 0,
  }));

  for (const order of orders) {
    const dt = new Date(order.order_date);
    if (Number.isNaN(dt.getTime())) continue;
    const m = dt.getMonth();
    monthly[m].count += 1;
    if (order.payment_status === 'Paid') {
      monthly[m].revenue += Number(order.amount || 0);
    }
  }

  const maxRev = Math.max(1, ...monthly.map((m) => m.revenue));
  const maxCnt = Math.max(1, ...monthly.map((m) => m.count));

  const xStart = 42;
  const xStep = 45;
  const yTop = 24;
  const yBottom = 160;
  const plotHeight = yBottom - yTop;

  const revPoints = monthly
    .map((m, idx) => {
      const x = xStart + idx * xStep;
      const y = Math.round(yBottom - (m.revenue / maxRev) * plotHeight);
      return `${x},${y}`;
    })
    .join(' ');

  const cntPoints = monthly
    .map((m, idx) => {
      const x = xStart + idx * xStep;
      const y = Math.round(yBottom - (m.count / maxCnt) * plotHeight);
      return `${x},${y}`;
    })
    .join(' ');

  const xLabels = monthly
    .map((m, idx) => `<text x="${xStart + idx * xStep - 8}" y="182">${m.label}</text>`)
    .join('');

  svgEl.innerHTML = `
    <g stroke="#E5E7EB" stroke-width="1">
      <line x1="32" y1="24" x2="548" y2="24" />
      <line x1="32" y1="58" x2="548" y2="58" />
      <line x1="32" y1="92" x2="548" y2="92" />
      <line x1="32" y1="126" x2="548" y2="126" />
      <line x1="32" y1="160" x2="548" y2="160" />
    </g>
    <g fill="#9CA3AF" font-size="10" font-family="Inter, sans-serif">
      ${xLabels}
    </g>
    <polyline points="${revPoints}" stroke="#2563EB" stroke-width="2" fill="none" />
    <polyline points="${cntPoints}" stroke="#EF4444" stroke-width="1.8" fill="none" />
  `;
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

  adminBellBtn?.addEventListener('click', async () => {
    const stats = await fetchAdminDashboardStats();
    if (!stats) {
      showToast('Unable to check pending payments right now.');
      return;
    }
    const pending = stats.pendingPaymentCount;
    showToast(
      pending > 0
        ? `${pending} order${pending === 1 ? '' : 's'} awaiting payment validation.`
        : 'No orders awaiting payment validation.'
    );
  });

  adminLogoutBtn?.addEventListener('click', async () => {
    const res = await signOutUser({ redirectTo: '/customer/login.html' });
    if (!res.ok) {
      showToast(`Unable to log out: ${res.error?.message || 'Unknown error'}`);
    }
  });

  /* ==========================================================================
     PAGE 1: Admin Dashboard Overview (dashboard.html)
     ========================================================================== */
  if (adminPage === 'dashboard') {
    let orders = [];
    const tbody = document.getElementById('recentInvoiceBody');
    const kpiCustomers = document.getElementById('kpiCustomersVal');
    const kpiOrders = document.getElementById('kpiOrdersVal');
    const kpiRevenue = document.getElementById('kpiRevenueVal');
    const kpiGrowth = document.getElementById('kpiGrowthVal');
    const chartSvg = document.getElementById('revenueChartSvg');
    const searchInput = document.getElementById('adminSearchInput');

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

      if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#6b7280;padding:20px;">No orders found.</td></tr>`;
        return;
      }

      tbody.innerHTML = filtered
        .slice(0, 15)
        .map(
          (o, idx) => `
          <tr>
            <td>${idx + 1}.</td>
            <td>${escapeHtml(o.order_id)}</td>
            <td>${escapeHtml(o.customer_name)}</td>
            <td>${escapeHtml(o.city)}</td>
            <td>${escapeHtml(formatShortDate(o.order_date))}</td>
            <td>
              <span class="status-dot-label">
                <span class="status-dot ${o.payment_status === 'Paid' ? 'status-dot--paid' : 'status-dot--pending'}"></span>
                <span>${escapeHtml(o.payment_status)}</span>
              </span>
            </td>
            <td>${escapeHtml(formatRp(o.amount))}</td>
          </tr>
        `
        )
        .join('');
    }

    searchInput?.addEventListener('input', () => renderRecent(searchInput.value));
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#6b7280;padding:20px;">Loading dashboard data...</td></tr>`;
    }

    const [savedOrders, stats] = await Promise.all([
      fetchAdminOrders(),
      fetchAdminDashboardStats(),
    ]);

    orders = Array.isArray(savedOrders) ? savedOrders : [];
    const totalRevenue = orders
      .filter((o) => o.payment_status === 'Paid')
      .reduce((sum, o) => sum + Number(o.amount || 0), 0);
    const completedCount = orders.filter((o) => o.order_status === 'Completed').length;
    const completionRate = orders.length > 0 ? Math.round((completedCount / orders.length) * 100) : 0;

    if (kpiCustomers) kpiCustomers.textContent = stats ? String(stats.customerCount) : '-';
    if (kpiOrders) kpiOrders.textContent = String(orders.length);
    if (kpiRevenue) kpiRevenue.textContent = formatCompactRp(totalRevenue);
    if (kpiGrowth) kpiGrowth.textContent = `${completionRate}%`;

    renderRevenueOrderChart(chartSvg, orders);
    renderRecent(searchInput?.value || '');
  }

  /* ==========================================================================
     PAGE 2: Admin Menu Catalog Management (menu.html)
     ========================================================================== */
  if (adminPage === 'menu') {
    let categories = [];
    let menus = [];
    const gridEl = document.getElementById('adminMenuGrid');
    const searchInput = document.getElementById('adminSearchInput');
    const addMenuBtn = document.getElementById('openAddMenuBtn');
    const modalBackdrop = document.getElementById('menuModalBackdrop');
    const modalTitle = document.getElementById('menuModalTitle');
    const menuForm = document.getElementById('adminMenuForm');
    const cancelModalBtn = document.getElementById('cancelMenuModalBtn');
    const contactPricingCheckbox = document.getElementById('menuContactPricing');
    const priceInput = document.getElementById('menuPrice');
    const imageFileInput = document.getElementById('menuImageFile');

    let editingId = null;

    function syncContactPricingUI() {
      const isContact = Boolean(contactPricingCheckbox?.checked);
      if (priceInput) {
        priceInput.disabled = isContact;
        priceInput.required = !isContact;
        if (isContact) priceInput.value = '';
      }
    }

    contactPricingCheckbox?.addEventListener('change', syncContactPricingUI);

    function populateCategoryOptions() {
      const selectEl = menuForm?.menuCategory;
      if (!selectEl) return;
      selectEl.innerHTML = categories
        .map(
          (cat) =>
            `<option value="${escapeHtml(cat.category_id)}">${escapeHtml(cat.category_name)}</option>`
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
        gridEl.innerHTML = `<p style="color:#6b7280;padding:16px;">No menu items found.</p>`;
        return;
      }

      gridEl.innerHTML = filtered
        .map((m) => {
          const safeId = escapeHtml(m.menu_id);
          const safeName = escapeHtml(m.name);
          const safeCat = escapeHtml(m.category_name);
          const safePriceLabel = escapeHtml(m.price_label);
          const safeImg = escapeHtml(safeImageUrl(m.image_url));
          const isInactive = m.record_status === 'Inactive';
          const statusColor = isInactive ? '#dc2626' : '#16a34a';
          const toggleLabel = isInactive ? 'Activate' : 'Deactivate';
          const nextStatus = isInactive ? 'Active' : 'Inactive';
          return `
          <article class="admin-menu-card" style="${isInactive ? 'opacity:0.7;' : ''}">
            <img src="${safeImg}" alt="${safeName}" class="admin-menu-card__img" />
            <div class="admin-menu-card__body">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <span class="admin-menu-card__cat">${safeCat}</span>
                <span style="font-size:11px;font-weight:700;color:${statusColor};">${escapeHtml(m.record_status)}</span>
              </div>
              <h3 class="admin-menu-card__name">${safeName}</h3>
              <p class="admin-menu-card__price">${safePriceLabel}</p>
              <p style="font-size:12px;color:#6b7280;">Stock: ${escapeHtml(m.stock)} &middot; Min. order: ${escapeHtml(m.minimum_order)}</p>
              <div class="admin-menu-card__actions">
                <button type="button" class="btn-admin-outline" data-edit-menu="${safeId}">Edit</button>
                <button type="button" class="btn-admin-danger" data-toggle-menu="${safeId}" data-next-status="${nextStatus}">${toggleLabel}</button>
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
        if (item?.category_id) {
          menuForm.menuCategory.value = String(item.category_id);
        } else if (categories[0]) {
          menuForm.menuCategory.value = String(categories[0].category_id);
        }
        menuForm.menuStatus.value = item?.record_status || 'Active';
        const isContact = item ? item.price === null : false;
        if (contactPricingCheckbox) contactPricingCheckbox.checked = isContact;
        menuForm.menuPrice.value = item?.price ?? '';
        menuForm.menuPriceLabel.value = item?.price_label || '';
        menuForm.menuStock.value = item?.stock ?? 20;
        menuForm.menuMinOrder.value = item?.minimum_order ?? 1;
        menuForm.menuImageUrl.value = item?.image_url || '/images/menu-tumpeng-nusantara-78e0a6.png';
        if (imageFileInput) imageFileInput.value = '';
        menuForm.menuDesc.value = item?.description || '';
        syncContactPricingUI();
      }
      if (modalBackdrop) modalBackdrop.hidden = false;
    }

    async function loadCatalog() {
      if (gridEl) gridEl.innerHTML = `<p style="color:#6b7280;padding:16px;">Loading menu catalog...</p>`;
      const res = await fetchAdminCatalog();
      if (!res.ok) {
        if (gridEl) {
          gridEl.innerHTML = `<p style="color:#b91c1c;padding:16px;">${escapeHtml(res.error || 'Unable to load menu catalog.')}</p>`;
        }
        return;
      }
      categories = res.categories;
      menus = res.menus;
      populateCategoryOptions();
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
        toggleBtn.disabled = true;
        const res = await toggleAdminMenuStatus(id, nextStatus);
        if (!res.ok) {
          showToast(res.error || 'Unable to update menu status.');
          toggleBtn.disabled = false;
          return;
        }
        showToast(`Menu item set to ${nextStatus}.`);
        await loadCatalog();
      }
    });

    menuForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = menuForm.querySelector('button[type="submit"]');
      const contactForPricing = Boolean(contactPricingCheckbox?.checked);
      let imagePath = menuForm.menuImageUrl.value.trim();

      if (submitBtn) submitBtn.disabled = true;
      try {
        const file = imageFileInput?.files?.[0];
        if (file) {
          const uploadRes = await uploadMenuImage(file);
          if (!uploadRes.ok) {
            showToast(uploadRes.error || 'Image upload failed.');
            return;
          }
          imagePath = uploadRes.url || imagePath;
        }

        const res = await saveAdminMenuItem(
          {
            menu_name: menuForm.menuName.value.trim(),
            category_id: Number(menuForm.menuCategory.value),
            contact_for_pricing: contactForPricing,
            price: contactForPricing ? null : Number(menuForm.menuPrice.value),
            price_label: menuForm.menuPriceLabel.value.trim(),
            stock: Number(menuForm.menuStock.value),
            minimum_order: Number(menuForm.menuMinOrder.value),
            record_status: menuForm.menuStatus.value,
            image: imagePath,
            description: menuForm.menuDesc.value.trim(),
          },
          editingId
        );

        if (!res.ok) {
          showToast(res.error || 'Unable to save menu item.');
          return;
        }

        if (modalBackdrop) modalBackdrop.hidden = true;
        showToast(editingId ? 'Menu item updated.' : 'New menu item added.');
        await loadCatalog();
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    searchInput?.addEventListener('input', () => renderMenuGrid(searchInput.value));
    await loadCatalog();

    if (new URLSearchParams(window.location.search).get('action') === 'add') {
      openModal(null);
    }
  }

  /* ==========================================================================
     PAGE 3: Admin Orders, Payment Validation & Courier Assignment (orders.html)
     ========================================================================== */
  if (adminPage === 'orders') {
    let orders = [];
    let couriers = [];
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
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#6b7280;padding:20px;">No orders matched the current filter.</td></tr>`;
        return;
      }

      tbody.innerHTML = filtered
        .map((o) => {
          const safeOrderId = escapeHtml(o.order_id);
          const selectedCourierId = o.db_courier_id ? String(o.db_courier_id) : '';
          return `
          <tr>
            <td><strong>${safeOrderId}</strong></td>
            <td>${escapeHtml(o.customer_name)}<br /><span style="font-size:11px;color:#6b7280;">${escapeHtml(o.city)}</span></td>
            <td>${escapeHtml(o.menu_summary || '-')}</td>
            <td>${escapeHtml(formatRp(o.amount))}</td>
            <td>
              <select class="table-select" data-pay-order="${safeOrderId}">
                ${['Pending', 'Paid', 'Rejected']
                  .map((ps) => `<option value="${ps}" ${o.payment_status === ps ? 'selected' : ''}>${ps}</option>`)
                  .join('')}
              </select>
            </td>
            <td>
              <select class="table-select" data-status-order="${safeOrderId}">
                ${['Pending', 'Paid', 'Preparing', 'On Delivery', 'Completed', 'Cancelled']
                  .map((st) => `<option value="${st}" ${o.order_status === st ? 'selected' : ''}>${st}</option>`)
                  .join('')}
              </select>
            </td>
            <td>
              <select class="table-select" data-courier-order="${safeOrderId}">
                <option value="" ${selectedCourierId === '' ? 'selected' : ''}>Unassigned</option>
                ${couriers
                  .map(
                    (c) =>
                      `<option value="${escapeHtml(c.user_id)}" ${selectedCourierId === String(c.user_id) ? 'selected' : ''}>${escapeHtml(c.user_name)}</option>`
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
      const targetEl = e.target;
      if (!(targetEl instanceof HTMLSelectElement)) return;
      const payId = targetEl.getAttribute('data-pay-order');
      const stId = targetEl.getAttribute('data-status-order');
      const cId = targetEl.getAttribute('data-courier-order');
      const orderId = payId || stId || cId;
      if (!orderId) return;

      const targetOrder = orders.find((o) => o.order_id === orderId);
      if (!targetOrder) return;

      const field = payId ? 'payment_status' : stId ? 'order_status' : 'courier';
      targetEl.disabled = true;
      const res = await updateAdminOrder(targetOrder, field, targetEl.value);
      targetEl.disabled = false;

      if (!res.ok) {
        showToast(res.error || 'Unable to update order in Supabase.');
        renderOrders();
        return;
      }

      if (field === 'payment_status') {
        targetOrder.payment_status = targetEl.value;
        showToast(`Payment for ${orderId} set to ${targetEl.value}.`);
      } else if (field === 'order_status') {
        targetOrder.order_status = targetEl.value;
        showToast(`Order ${orderId} updated to ${targetEl.value}.`);
      } else if (field === 'courier') {
        targetOrder.db_delivery_id = res.delivery_id ?? null;
        targetOrder.db_courier_id = res.courier_id ?? null;
        targetOrder.courier = res.courier_name || 'Unassigned';
        showToast(
          res.courier_id
            ? `Courier ${targetOrder.courier} assigned to ${orderId}.`
            : `Courier unassigned from ${orderId}.`
        );
      }
    });

    searchInput?.addEventListener('input', renderOrders);
    statusFilter?.addEventListener('change', renderOrders);
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#6b7280;padding:20px;">Loading orders...</td></tr>`;
    }

    const [savedOrders, activeCouriers] = await Promise.all([
      fetchAdminOrders(),
      fetchAdminCouriers(),
    ]);
    orders = Array.isArray(savedOrders) ? savedOrders : [];
    couriers = Array.isArray(activeCouriers) ? activeCouriers : [];
    renderOrders();
  }

  /* ==========================================================================
     PAGE 4: Admin Users (users.html)
     ========================================================================== */
  if (adminPage === 'users') {
    let users = [];
    const tbody = document.getElementById('adminUsersBody');
    const searchInput = document.getElementById('adminSearchInput');

    function renderUsers(query = '') {
      if (!tbody) return;
      const q = query.trim().toLowerCase();
      const filtered = users.filter(
        (u) =>
          !q ||
          String(u.user_name || '').toLowerCase().includes(q) ||
          String(u.email || '').toLowerCase().includes(q) ||
          String(u.user_role || '').toLowerCase().includes(q)
      );

      if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#6b7280;padding:20px;">No users found.</td></tr>`;
        return;
      }

      tbody.innerHTML = filtered
        .map((u) => {
          const isSelf = Number(u.user_id) === Number(authProfile.user_id);
          const safeId = escapeHtml(u.user_id);
          const disabledAttr = isSelf ? 'disabled title="You cannot change your own role or status"' : '';
          return `
          <tr>
            <td>#${safeId}</td>
            <td><strong>${escapeHtml(u.user_name)}</strong>${isSelf ? ' <span style="font-size:11px;color:#16a34a;">(You)</span>' : ''}</td>
            <td>${escapeHtml(u.email)}</td>
            <td>
              <select class="table-select" data-user-role="${safeId}" ${disabledAttr}>
                ${['Customer', 'Courier', 'Admin']
                  .map((r) => `<option value="${r}" ${u.user_role === r ? 'selected' : ''}>${r}</option>`)
                  .join('')}
              </select>
            </td>
            <td>
              <select class="table-select" data-user-status="${safeId}" ${disabledAttr}>
                ${['Active', 'Inactive']
                  .map((st) => `<option value="${st}" ${u.record_status === st ? 'selected' : ''}>${st}</option>`)
                  .join('')}
              </select>
            </td>
            <td>${escapeHtml(formatShortDate(u.created_at))}</td>
          </tr>
        `;
        })
        .join('');
    }

    tbody?.addEventListener('change', async (e) => {
      const targetEl = e.target;
      if (!(targetEl instanceof HTMLSelectElement)) return;
      const roleUserId = targetEl.getAttribute('data-user-role');
      const statusUserId = targetEl.getAttribute('data-user-status');
      const userId = Number(roleUserId || statusUserId);
      if (!userId) return;

      const userRow = users.find((u) => Number(u.user_id) === userId);
      if (!userRow) return;

      const nextRole = roleUserId ? targetEl.value : userRow.user_role;
      const nextStatus = statusUserId ? targetEl.value : userRow.record_status;

      targetEl.disabled = true;
      const res = await updateAdminUserAccess(userId, nextRole, nextStatus);
      targetEl.disabled = false;

      if (!res.ok) {
        showToast(res.error || 'Unable to update user access.');
        renderUsers(searchInput?.value || '');
        return;
      }

      userRow.user_role = nextRole;
      userRow.record_status = nextStatus;
      showToast(`Updated access for ${userRow.user_name}.`);
    });

    searchInput?.addEventListener('input', () => renderUsers(searchInput.value));
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#6b7280;padding:20px;">Loading users...</td></tr>`;
    }

    const res = await fetchAdminUsers();
    if (!res.ok) {
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#b91c1c;padding:20px;">${escapeHtml(res.error || 'Unable to load users.')}</td></tr>`;
      }
    } else {
      users = res.data;
      renderUsers();
    }
  }

  /* ==========================================================================
     PAGE 5: Admin Report & CSV Export (report.html)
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
          .map(
            (row) => `
            <tr>
              <td><strong>${escapeHtml(row.menu_name)}</strong></td>
              <td>${escapeHtml(row.category_name)}</td>
              <td>${Number(row.total_porsi || 0)}</td>
              <td>${escapeHtml(formatRp(Number(row.total_pendapatan || 0)))}</td>
            </tr>
          `
          )
          .join('');
      }
    }

    void fetchSalesReports().then(renderReports);

    exportBtn?.addEventListener('click', async () => {
      const orders = (await fetchAdminOrders()) ?? [];
      if (orders.length === 0) {
        showToast('No orders available to export.');
        return;
      }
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
     PAGE 6: Admin Settings (settings.html)
     ========================================================================== */
  if (adminPage === 'settings') {
    const settingsForm = document.getElementById('adminSettingsForm');
    const storeNameInput = document.getElementById('storeName');
    const storeCityInput = document.getElementById('storeCity');
    const storeTaxInput = document.getElementById('storeTax');
    const storeDeliveryInput = document.getElementById('storeDelivery');

    const res = await fetchStoreSettings();
    if (res.ok && res.data) {
      if (storeNameInput) storeNameInput.value = res.data.store_name || '';
      if (storeCityInput) storeCityInput.value = res.data.service_area || '';
      if (storeTaxInput) storeTaxInput.value = String(res.data.tax_rate ?? 10);
      if (storeDeliveryInput) storeDeliveryInput.value = String(res.data.delivery_fee ?? 40000);
    } else if (!res.ok) {
      showToast(res.error || 'Unable to load store settings.');
    }

    settingsForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = settingsForm.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;
      try {
        const saveRes = await saveStoreSettings({
          store_name: storeNameInput?.value,
          service_area: storeCityInput?.value,
          tax_rate: Number(storeTaxInput?.value),
          delivery_fee: Number(storeDeliveryInput?.value),
        });
        if (!saveRes.ok) {
          showToast(saveRes.error || 'Unable to save store settings.');
          return;
        }
        showToast('Store settings saved!');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }
}

void initAdmin();
