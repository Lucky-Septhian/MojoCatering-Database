import { formatRp } from './data/cartStore.js';
import { requireAuth, signOutUser } from './lib/authGuard.js';
import { escapeCsvCell, escapeHtml, safeImageUrl } from './lib/sanitize.js';
import {
  fetchActiveCouriers,
  fetchAdminCategories,
  fetchAdminCoupons,
  fetchAdminMenus,
  fetchAdminOrders,
  fetchAdminReservations,
  fetchAdminUsers,
  fetchSalesReports,
  getPaymentProofSignedUrl,
  saveAdminMenuItem,
  toggleAdminMenuStatus,
  updateAdminOrder,
  updateAdminReservation,
  updateAdminUserAccess,
} from './data/supabaseStore.js';
import { showConfirmDialog, showPromptDialog } from './ui/dialog.js';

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

function formatDateDisplay(isoString) {
  if (!isoString) return '-';
  const d = new Date(isoString.length === 10 ? `${isoString}T00:00:00` : isoString);
  if (Number.isNaN(d.getTime())) return String(isoString);
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatCompactRupiah(amount) {
  return `Rp${Math.round(Number(amount) || 0).toLocaleString('id-ID')}`;
}

function getBadgeClass(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'paid' || s === 'confirmed' || s === 'completed' || s === 'active') return 'admin-badge--paid';
  if (s === 'preparing') return 'admin-badge--preparing';
  if (s === 'on delivery') return 'admin-badge--delivery';
  if (s === 'cancelled' || s === 'rejected' || s === 'inactive') return 'admin-badge--cancelled';
  if (s === 'refunded') return 'admin-badge--refunded';
  return 'admin-badge--pending';
}

function setupSidebarDrawer() {
  const sidebar = document.getElementById('adminSidebar');
  const toggleBtn = document.getElementById('adminSidebarToggle');
  const backdrop = document.getElementById('adminSidebarBackdrop');

  const closeDrawer = () => {
    sidebar?.classList.remove('admin-sidebar--open');
    if (backdrop) backdrop.hidden = true;
    toggleBtn?.setAttribute('aria-expanded', 'false');
  };

  toggleBtn?.addEventListener('click', () => {
    const open = !sidebar?.classList.contains('admin-sidebar--open');
    sidebar?.classList.toggle('admin-sidebar--open', open);
    if (backdrop) backdrop.hidden = !open;
    toggleBtn.setAttribute('aria-expanded', String(open));
  });

  backdrop?.addEventListener('click', closeDrawer);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDrawer();
  });
}

async function refreshPendingNotifications(bellBtn, bellBadge) {
  if (!bellBtn || !bellBadge) return;
  const [orders, reservations] = await Promise.all([
    fetchAdminOrders(),
    fetchAdminReservations(),
  ]);
  const pendingOrdPay = (orders || []).filter(
    (o) =>
      o.order_status !== 'Cancelled' &&
      o.payment_method !== 'Cash on Delivery' &&
      o.payment_status === 'Pending'
  ).length;
  const pendingResPay = (reservations || []).filter(
    (r) => r.reservation_status !== 'Cancelled' && r.payment_status === 'Pending'
  ).length;
  const totalPending = pendingOrdPay + pendingResPay;

  bellBadge.textContent = String(totalPending);
  bellBadge.hidden = totalPending === 0;
  bellBtn.setAttribute('data-pending-summary', `${pendingOrdPay} order & ${pendingResPay} reservation payments awaiting verification.`);
}

async function initAdmin() {
  const authProfile = await requireAuth({ allowedRoles: ['admin'] });
  if (!authProfile) return;

  setupSidebarDrawer();

  /* Shared Topbar User Dropdown & Notification */
  const adminUserBtn = document.getElementById('adminUserBtn');
  const adminDropdown = document.getElementById('adminDropdown');
  const adminLogoutBtn = document.getElementById('adminLogoutBtn');
  const adminBellBtn = document.getElementById('adminBellBtn');
  const adminBellBadge = document.getElementById('adminBellBadge');
  const adminUserNameEl = document.getElementById('adminUserName');

  if (adminUserNameEl) adminUserNameEl.textContent = authProfile.user_name || 'Admin';

  adminUserBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!adminDropdown) return;
    const nextHidden = !adminDropdown.hidden;
    adminDropdown.hidden = nextHidden;
    adminUserBtn.setAttribute('aria-expanded', String(!nextHidden));
  });

  document.addEventListener('click', (e) => {
    if (adminDropdown && !adminDropdown.hidden && !adminDropdown.contains(e.target) && !adminUserBtn?.contains(e.target)) {
      adminDropdown.hidden = true;
      adminUserBtn?.setAttribute('aria-expanded', 'false');
    }
  });

  adminBellBtn?.addEventListener('click', () => {
    const summary = adminBellBtn.getAttribute('data-pending-summary');
    if (adminPage !== 'orders') {
      window.location.href = '/admin/orders.html';
      return;
    }
    showToast(summary || 'All payment verifications are up to date.');
  });

  adminLogoutBtn?.addEventListener('click', async () => {
    const confirmed = await showConfirmDialog({
      title: 'Log Out of Admin Portal?',
      message: 'Are you sure you want to sign out from your administrator session?',
      confirmLabel: 'Log Out',
      cancelLabel: 'Cancel',
      tone: 'danger',
    });
    if (!confirmed) return;

    const res = await signOutUser({ redirectTo: '/customer/login.html' });
    if (!res.ok) {
      showToast(`Unable to log out: ${res.error?.message || 'Unknown error'}`);
    }
  });

  void refreshPendingNotifications(adminBellBtn, adminBellBadge);

  /* ========================================================================
     PAGE 1: Admin Dashboard Overview
     ======================================================================== */
  if (adminPage === 'dashboard') {
    const kpiCustomersVal = document.getElementById('kpiCustomersVal');
    const kpiCustomersSub = document.getElementById('kpiCustomersSub');
    const kpiOrdersVal = document.getElementById('kpiOrdersVal');
    const kpiOrdersSub = document.getElementById('kpiOrdersSub');
    const kpiRevenueVal = document.getElementById('kpiRevenueVal');
    const kpiRevenueSub = document.getElementById('kpiRevenueSub');
    const kpiReservationsVal = document.getElementById('kpiReservationsVal');
    const kpiReservationsSub = document.getElementById('kpiReservationsSub');
    const breakdownListEl = document.getElementById('orderBreakdownList');
    const queueListEl = document.getElementById('opsActionQueue');
    const tbody = document.getElementById('recentInvoiceBody');
    const searchInput = document.getElementById('adminSearchInput');

    let orders = [];

    const renderRecent = (query = '') => {
      if (!tbody) return;
      const q = query.trim().toLowerCase();
      const filtered = orders
        .filter(
          (o) =>
            !q ||
            o.order_id.toLowerCase().includes(q) ||
            o.customer_name.toLowerCase().includes(q) ||
            o.city.toLowerCase().includes(q)
        )
        .slice(0, 10);

      if (!filtered.length) {
        tbody.innerHTML =
          '<tr><td colspan="7" class="admin-empty-cell">No matching orders found.</td></tr>';
        return;
      }

      tbody.innerHTML = filtered
        .map(
          (o, idx) => `
          <tr>
            <td>${idx + 1}.</td>
            <td><strong>${escapeHtml(o.order_id)}</strong></td>
            <td>${escapeHtml(o.customer_name)}<span class="admin-subtext">${escapeHtml(o.city)}</span></td>
            <td>${escapeHtml(formatDateDisplay(o.delivery_date))} ${escapeHtml(o.delivery_time || '')}</td>
            <td>
              <span class="admin-badge ${getBadgeClass(o.payment_status)}">${escapeHtml(o.payment_status)}</span>
              <span class="admin-subtext">${escapeHtml(o.payment_method || '-')}</span>
            </td>
            <td><span class="admin-badge ${getBadgeClass(o.order_status)}">${escapeHtml(o.order_status)}</span></td>
            <td><strong>${escapeHtml(formatRp(o.amount))}</strong></td>
          </tr>
        `
        )
        .join('');
    };

    const renderBreakdown = (allOrders) => {
      if (!breakdownListEl) return;
      const total = allOrders.length;
      if (!total) {
        breakdownListEl.innerHTML = '<p class="admin-empty-text">No orders recorded yet.</p>';
        return;
      }

      const defs = [
        { label: 'Pending', cls: 'ops-bar-fill--pending' },
        { label: 'Paid', cls: 'ops-bar-fill--paid' },
        { label: 'Preparing', cls: 'ops-bar-fill--preparing' },
        { label: 'On Delivery', cls: 'ops-bar-fill--delivery' },
        { label: 'Completed', cls: 'ops-bar-fill--completed' },
        { label: 'Cancelled', cls: 'ops-bar-fill--cancelled' },
      ];

      breakdownListEl.innerHTML = defs
        .map((d) => {
          const count = allOrders.filter((o) => o.order_status === d.label).length;
          const pct = Math.round((count / total) * 100);
          return `
            <div class="ops-bar-row">
              <div class="ops-bar-head">
                <span>${d.label}</span>
                <span>${count} (${pct}%)</span>
              </div>
              <div class="ops-bar-track">
                <div class="ops-bar-fill ${d.cls}" style="width:${pct}%"></div>
              </div>
            </div>
          `;
        })
        .join('');
    };

    const renderQueue = (allOrders, allRes) => {
      if (!queueListEl) return;
      const awaitingPay = allOrders.filter(
        (o) =>
          o.order_status !== 'Cancelled' &&
          o.payment_method !== 'Cash on Delivery' &&
          o.payment_status === 'Pending'
      ).length;
      const needsCourier = allOrders.filter(
        (o) =>
          ['Paid', 'Preparing'].includes(o.order_status) &&
          !o.db_courier_id &&
          (o.payment_status === 'Paid' || o.payment_method === 'Cash on Delivery')
      ).length;
      const pendingRes = allRes.filter(
        (r) => r.reservation_status === 'Pending' && r.payment_status === 'Pending'
      ).length;

      queueListEl.innerHTML = `
        <div class="ops-queue-item">
          <div>
            <strong>Orders Awaiting Payment Verification</strong>
            <span>${awaitingPay} non-COD order${awaitingPay === 1 ? '' : 's'} pending admin approval</span>
          </div>
          <a href="/admin/orders.html" class="ops-queue-link">Verify</a>
        </div>
        <div class="ops-queue-item">
          <div>
            <strong>Orders Ready for Courier Assignment</strong>
            <span>${needsCourier} paid/preparing order${needsCourier === 1 ? '' : 's'} unassigned</span>
          </div>
          <a href="/admin/orders.html" class="ops-queue-link">Assign</a>
        </div>
        <div class="ops-queue-item">
          <div>
            <strong>Pending Catering Reservations</strong>
            <span>${pendingRes} reservation${pendingRes === 1 ? '' : 's'} awaiting payment confirmation</span>
          </div>
          <a href="/admin/orders.html?tab=reservations" class="ops-queue-link">Review</a>
        </div>
      `;
    };

    searchInput?.addEventListener('input', () => renderRecent(searchInput.value));

    const [ordersRes, reservationsRes, usersRes] = await Promise.all([
      fetchAdminOrders(),
      fetchAdminReservations(),
      fetchAdminUsers(),
    ]);

    orders = Array.isArray(ordersRes) ? ordersRes : [];
    const reservations = Array.isArray(reservationsRes) ? reservationsRes : [];
    const users = Array.isArray(usersRes) ? usersRes : [];

    const activeCustomers = users.filter(
      (u) => u.user_role === 'Customer' && u.record_status === 'Active'
    ).length;
    const paidOrderRev = orders
      .filter((o) => o.payment_status === 'Paid')
      .reduce((sum, o) => sum + Number(o.amount || 0), 0);
    const paidResRev = reservations
      .filter((r) => r.payment_status === 'Paid')
      .reduce((sum, r) => sum + Number(r.total_amount || 0), 0);
    const activeOrdersCount = orders.filter(
      (o) => !['Completed', 'Cancelled'].includes(o.order_status)
    ).length;
    const confirmedResCount = reservations.filter(
      (r) => r.reservation_status === 'Confirmed'
    ).length;

    if (kpiCustomersVal) kpiCustomersVal.textContent = String(activeCustomers);
    if (kpiCustomersSub) kpiCustomersSub.textContent = `${users.length} total accounts`;
    if (kpiOrdersVal) kpiOrdersVal.textContent = String(orders.length);
    if (kpiOrdersSub) kpiOrdersSub.textContent = `${activeOrdersCount} active`;
    if (kpiRevenueVal) kpiRevenueVal.textContent = formatCompactRupiah(paidOrderRev + paidResRev);
    if (kpiRevenueSub) kpiRevenueSub.textContent = `${orders.filter((o) => o.payment_status === 'Paid').length} paid orders`;
    if (kpiReservationsVal) kpiReservationsVal.textContent = String(reservations.length);
    if (kpiReservationsSub) kpiReservationsSub.textContent = `${confirmedResCount} confirmed`;

    renderBreakdown(orders);
    renderQueue(orders, reservations);
    renderRecent(searchInput?.value || '');
  }

  /* ========================================================================
     PAGE 2: Admin Menu Catalog Management
     ======================================================================== */
  if (adminPage === 'menu') {
    let menus = [];
    let categories = [];
    const gridEl = document.getElementById('adminMenuGrid');
    const searchInput = document.getElementById('adminSearchInput');
    const categoryFilter = document.getElementById('menuCategoryFilter');
    const statusFilter = document.getElementById('menuStatusFilter');
    const addMenuBtn = document.getElementById('openAddMenuBtn');
    const modalBackdrop = document.getElementById('menuModalBackdrop');
    const modalTitle = document.getElementById('menuModalTitle');
    const menuForm = document.getElementById('adminMenuForm');
    const cancelModalBtn = document.getElementById('cancelMenuModalBtn');
    const closeModalBtn = document.getElementById('closeMenuModalBtn');

    let editingId = null;

    const renderCategoryOptions = () => {
      if (menuForm?.menuCategory && categories.length > 0) {
        menuForm.menuCategory.innerHTML = categories
          .map((c) => `<option value="${escapeHtml(String(c.category_id))}">${escapeHtml(c.category_name)}</option>`)
          .join('');
      }
      if (categoryFilter && categories.length > 0) {
        const cur = categoryFilter.value || 'All';
        categoryFilter.innerHTML = [
          '<option value="All">All Categories</option>',
          ...categories.map((c) => `<option value="${escapeHtml(String(c.category_id))}">${escapeHtml(c.category_name)}</option>`),
        ].join('');
        categoryFilter.value = cur;
      }
    };

    const renderMenuGrid = () => {
      if (!gridEl) return;
      const q = (searchInput?.value || '').trim().toLowerCase();
      const catVal = categoryFilter?.value || 'All';
      const stVal = statusFilter?.value || 'All';

      const filtered = menus.filter((m) => {
        const matchQ = !q || m.name.toLowerCase().includes(q) || m.category_name.toLowerCase().includes(q);
        const matchCat = catVal === 'All' || String(m.category_id) === catVal;
        const matchSt = stVal === 'All' || m.record_status === stVal;
        return matchQ && matchCat && matchSt;
      });

      if (!filtered.length) {
        gridEl.innerHTML = '<p class="admin-empty-text">No menu items match your filters.</p>';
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
            ? '<span class="admin-menu-card__inactive-tag">(Inactive)</span>'
            : '';

          return `
            <article class="admin-menu-card${isInactive ? ' admin-menu-card--inactive' : ''}">
              <img src="${safeImg}" alt="${safeName}" class="admin-menu-card__img" loading="lazy" />
              <div class="admin-menu-card__body">
                <span class="admin-menu-card__cat">${safeCat}${statusTag}</span>
                <h3 class="admin-menu-card__name">${safeName}</h3>
                <p class="admin-menu-card__price">${safePriceLabel}</p>
                <p class="admin-menu-card__meta">Daily Cap: ${escapeHtml(String(m.stock))} &middot; Min Order: ${escapeHtml(String(m.minimum_order))}</p>
                <div class="admin-menu-card__actions">
                  <button type="button" class="btn-admin-outline" data-edit-menu="${safeId}">Edit</button>
                  <button type="button" class="${isInactive ? 'btn-admin-green' : 'btn-admin-danger'}" data-toggle-menu="${safeId}" data-next-status="${nextStatus}">${toggleLabel}</button>
                </div>
              </div>
            </article>
          `;
        })
        .join('');
    };

    const closeModal = () => {
      if (modalBackdrop) modalBackdrop.hidden = true;
    };

    const openModal = (item = null) => {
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
    };

    const reloadAdminMenuData = async () => {
      const [cats, remoteMenus] = await Promise.all([fetchAdminCategories(), fetchAdminMenus()]);
      if (Array.isArray(cats) && cats.length > 0) {
        categories = cats;
        renderCategoryOptions();
      }
      if (remoteMenus) {
        menus = remoteMenus;
      } else {
        menus = [];
        showToast('Unable to load menu catalog from database.');
      }
      renderMenuGrid();
    };

    addMenuBtn?.addEventListener('click', () => openModal(null));
    cancelModalBtn?.addEventListener('click', closeModal);
    closeModalBtn?.addEventListener('click', closeModal);
    modalBackdrop?.addEventListener('click', (e) => {
      if (e.target === modalBackdrop) closeModal();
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
        if (nextStatus === 'Inactive') {
          const confirmed = await showConfirmDialog({
            title: 'Deactivate Menu Item?',
            message: 'Hidden items cannot be ordered by customers, while past order records stay intact.',
            confirmLabel: 'Deactivate',
            cancelLabel: 'Cancel',
            tone: 'danger',
          });
          if (!confirmed) return;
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

      closeModal();
      showToast(editingId ? `Updated "${name}".` : `Added "${name}" to catalog!`);
      await reloadAdminMenuData();
    });

    searchInput?.addEventListener('input', renderMenuGrid);
    categoryFilter?.addEventListener('change', renderMenuGrid);
    statusFilter?.addEventListener('change', renderMenuGrid);

    await reloadAdminMenuData();
    if (new URLSearchParams(window.location.search).get('action') === 'add') {
      openModal(null);
    }
  }

  /* ========================================================================
     PAGE 3: Admin Orders, Reservations & Payment Proof Modal
     ======================================================================== */
  if (adminPage === 'orders') {
    let orders = [];
    let reservations = [];
    let activeCouriers = [];
    let currentTab =
      new URLSearchParams(window.location.search).get('tab') === 'reservations'
        ? 'reservations'
        : 'orders';

    const ordersTabBtn = document.getElementById('ordersTabBtn');
    const resTabBtn = document.getElementById('reservationsTabBtn');
    const ordersPanel = document.getElementById('ordersPanel');
    const resPanel = document.getElementById('reservationsPanel');
    const sideOrdersSub = document.getElementById('sideOrdersSublink');
    const sideResSub = document.getElementById('sideResSublink');

    const tbodyOrders = document.getElementById('adminOrdersBody');
    const tbodyRes = document.getElementById('adminReservationsBody');
    const searchInput = document.getElementById('adminSearchInput');
    const orderStatusFilter = document.getElementById('orderStatusFilter');
    const resStatusFilter = document.getElementById('resStatusFilter');

    const proofModalBackdrop = document.getElementById('proofModalBackdrop');
    const proofModalTitle = document.getElementById('proofModalTitle');
    const proofModalBody = document.getElementById('proofModalBody');
    const proofOpenTabLink = document.getElementById('proofOpenTabLink');
    const proofModalClose = document.getElementById('proofModalClose');

    const openProofModal = async (proofPath, codeLabel) => {
      if (!proofPath) return;
      const res = await getPaymentProofSignedUrl(proofPath);
      if (!res.ok || !res.url) {
        showToast(res.error || 'Unable to load payment proof.');
        return;
      }

      if (proofModalTitle) proofModalTitle.textContent = `Payment Proof · ${codeLabel}`;
      if (proofOpenTabLink) proofOpenTabLink.href = res.url;
      if (proofModalBody) {
        const isPdf = proofPath.toLowerCase().endsWith('.pdf');
        if (isPdf) {
          proofModalBody.innerHTML =
            '<p class="admin-empty-text">PDF receipt ready. Click <strong>Open Full File</strong> below to inspect it.</p>';
        } else {
          proofModalBody.innerHTML = `<img src="${escapeHtml(res.url)}" alt="Payment proof for ${escapeHtml(codeLabel)}" class="proof-preview-img" />`;
        }
      }
      if (proofModalBackdrop) proofModalBackdrop.hidden = false;
    };

    const closeProofModal = () => {
      if (proofModalBackdrop) proofModalBackdrop.hidden = true;
      if (proofModalBody) proofModalBody.innerHTML = '';
    };

    proofModalClose?.addEventListener('click', closeProofModal);
    proofModalBackdrop?.addEventListener('click', (e) => {
      if (e.target === proofModalBackdrop) closeProofModal();
    });

    const switchOpsTab = (tabName) => {
      currentTab = tabName === 'reservations' ? 'reservations' : 'orders';
      const showRes = currentTab === 'reservations';
      ordersTabBtn?.classList.toggle('admin-tab--active', !showRes);
      resTabBtn?.classList.toggle('admin-tab--active', showRes);
      ordersTabBtn?.setAttribute('aria-selected', String(!showRes));
      resTabBtn?.setAttribute('aria-selected', String(showRes));
      sideOrdersSub?.classList.toggle('admin-nav__sublink--active', !showRes);
      sideResSub?.classList.toggle('admin-nav__sublink--active', showRes);
      if (ordersPanel) ordersPanel.hidden = showRes;
      if (resPanel) resPanel.hidden = !showRes;
    };

    ordersTabBtn?.addEventListener('click', () => switchOpsTab('orders'));
    resTabBtn?.addEventListener('click', () => switchOpsTab('reservations'));
    switchOpsTab(currentTab);

    const renderOrders = () => {
      if (!tbodyOrders) return;
      const q = (searchInput?.value || '').trim().toLowerCase();
      const sf = orderStatusFilter?.value || 'All';

      const filtered = orders.filter((o) => {
        const matchStatus = sf === 'All' || o.payment_status === sf || o.order_status === sf;
        const matchQ =
          !q ||
          o.order_id.toLowerCase().includes(q) ||
          o.customer_name.toLowerCase().includes(q) ||
          o.menu_summary.toLowerCase().includes(q);
        return matchStatus && matchQ;
      });

      if (!filtered.length) {
        tbodyOrders.innerHTML =
          '<tr><td colspan="7" class="admin-empty-cell">No orders match this filter.</td></tr>';
        return;
      }

      tbodyOrders.innerHTML = filtered
        .map((o) => {
          const safeOrderId = escapeHtml(o.order_id);
          const proofBtnHtml = o.proof_image
            ? `<div><button type="button" class="btn-admin-outline btn-proof-mini" data-proof-path="${escapeHtml(o.proof_image)}" data-proof-code="${safeOrderId}">View Proof</button></div>`
            : '';
          const methodBadge = o.payment_method
            ? `<span class="admin-subtext">${escapeHtml(o.payment_method)}</span>`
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
              <td>
                <strong>${escapeHtml(o.customer_name)}</strong>
                <span class="admin-subtext">${escapeHtml(o.city)} &middot; ${escapeHtml(formatDateDisplay(o.delivery_date))} ${escapeHtml(o.delivery_time || '')}</span>
              </td>
              <td>${escapeHtml(o.menu_summary)}</td>
              <td><strong>${escapeHtml(formatRp(o.amount))}</strong></td>
              <td>
                <select class="table-select" data-pay-order="${safeOrderId}" aria-label="Payment status for ${safeOrderId}">
                  ${['Pending', 'Paid', 'Rejected', 'Refunded']
                    .map((st) => `<option value="${st}" ${o.payment_status === st ? 'selected' : ''}>${st}</option>`)
                    .join('')}
                </select>
                ${methodBadge}
                ${proofBtnHtml}
              </td>
              <td>
                <select class="table-select" data-status-order="${safeOrderId}" aria-label="Order status for ${safeOrderId}">
                  ${['Pending', 'Paid', 'Preparing', 'On Delivery', 'Completed', 'Cancelled']
                    .map((st) => `<option value="${st}" ${o.order_status === st ? 'selected' : ''}>${st}</option>`)
                    .join('')}
                </select>
              </td>
              <td>
                <select class="table-select" data-courier-order="${safeOrderId}" aria-label="Assigned courier for ${safeOrderId}">
                  ${courierOptionsHtml}
                </select>
              </td>
            </tr>
          `;
        })
        .join('');
    };

    const renderReservations = () => {
      if (!tbodyRes) return;
      const q = (searchInput?.value || '').trim().toLowerCase();
      const sf = resStatusFilter?.value || 'All';

      const filtered = reservations.filter((r) => {
        const matchStatus = sf === 'All' || r.reservation_status === sf || r.payment_status === sf;
        const matchQ =
          !q ||
          r.reservation_code.toLowerCase().includes(q) ||
          r.customer_name.toLowerCase().includes(q) ||
          r.package_name.toLowerCase().includes(q);
        return matchStatus && matchQ;
      });

      if (!filtered.length) {
        tbodyRes.innerHTML =
          '<tr><td colspan="7" class="admin-empty-cell">No reservations match this filter.</td></tr>';
        return;
      }

      tbodyRes.innerHTML = filtered
        .map((r) => {
          const safeCode = escapeHtml(r.reservation_code);
          const safeId = escapeHtml(String(r.reservation_id));
          const proofBtnHtml = r.proof_image
            ? `<div><button type="button" class="btn-admin-outline btn-proof-mini" data-proof-path="${escapeHtml(r.proof_image)}" data-proof-code="#${safeCode}">View Proof</button></div>`
            : '';

          return `
            <tr>
              <td><strong>#${safeCode}</strong></td>
              <td>
                <strong>${escapeHtml(r.customer_name)}</strong>
                ${r.customer_phone ? `<span class="admin-subtext">${escapeHtml(r.customer_phone)}</span>` : ''}
              </td>
              <td>
                ${escapeHtml(formatDateDisplay(r.event_date))}
                <span class="admin-subtext">${escapeHtml(r.event_time || '')} &middot; ${escapeHtml(r.occasion)}</span>
              </td>
              <td>
                ${escapeHtml(r.package_name)}
                <span class="admin-subtext">${escapeHtml(String(r.guest_count))} guests</span>
              </td>
              <td><strong>${escapeHtml(formatRp(r.total_amount))}</strong></td>
              <td>
                <select class="table-select" data-res-pay-id="${safeId}" aria-label="Payment status for ${safeCode}">
                  ${['Pending', 'Paid', 'Rejected', 'Refunded']
                    .map((st) => `<option value="${st}" ${r.payment_status === st ? 'selected' : ''}>${st}</option>`)
                    .join('')}
                </select>
                <span class="admin-subtext">${escapeHtml(r.payment_method)}</span>
                ${proofBtnHtml}
              </td>
              <td>
                <select class="table-select" data-res-status-id="${safeId}" aria-label="Reservation status for ${safeCode}">
                  ${['Pending', 'Confirmed', 'Completed', 'Cancelled']
                    .map((st) => `<option value="${st}" ${r.reservation_status === st ? 'selected' : ''}>${st}</option>`)
                    .join('')}
                </select>
              </td>
            </tr>
          `;
        })
        .join('');
    };

    const handleProofClick = async (e) => {
      const proofBtn = e.target.closest('[data-proof-path]');
      if (!proofBtn) return;
      const proofPath = proofBtn.getAttribute('data-proof-path');
      const code = proofBtn.getAttribute('data-proof-code') || '';
      proofBtn.disabled = true;
      await openProofModal(proofPath, code);
      proofBtn.disabled = false;
    };

    tbodyOrders?.addEventListener('click', handleProofClick);
    tbodyRes?.addEventListener('click', handleProofClick);

    tbodyOrders?.addEventListener('change', async (e) => {
      const payId = e.target.getAttribute('data-pay-order');
      const stId = e.target.getAttribute('data-status-order');
      const cId = e.target.getAttribute('data-courier-order');
      const nextVal = e.target.value;

      const orderKey = payId || stId || cId;
      const field = payId ? 'payment_status' : stId ? 'order_status' : cId ? 'courier' : null;
      if (!orderKey || !field) return;

      const target = orders.find((o) => o.order_id === orderKey);
      if (!target?.db_order_id) {
        renderOrders();
        return;
      }

      let reason = null;
      if (payId && nextVal === 'Rejected') {
        reason = await showPromptDialog({
          title: `Reject Proof for ${orderKey}`,
          message: 'Enter a clear reason so the customer knows what to re-upload:',
          defaultValue: 'Invalid or unreadable transfer receipt.',
          confirmLabel: 'Reject Proof',
          cancelLabel: 'Cancel',
          tone: 'danger',
        });
        if (reason === null) {
          renderOrders();
          return;
        }
      } else if ((stId && nextVal === 'Cancelled') || (payId && nextVal === 'Refunded')) {
        const confirmed = await showConfirmDialog({
          title: `Cancel Order ${orderKey}?`,
          message:
            target.payment_status === 'Paid'
              ? 'This paid order will be cancelled and marked Refunded.'
              : 'This pending order will be cancelled.',
          confirmLabel: 'Confirm Cancellation',
          cancelLabel: 'Keep Order',
          tone: 'danger',
        });
        if (!confirmed) {
          renderOrders();
          return;
        }
        reason = await showPromptDialog({
          title: 'Cancellation Note (Optional)',
          message: 'Provide a short note for this cancellation:',
          defaultValue: 'Cancelled by administrator',
          confirmLabel: 'Apply',
          cancelLabel: 'Skip',
          tone: 'danger',
        });
        if (reason === null) reason = 'Cancelled by administrator';
      }

      const res = await updateAdminOrder(target, field, nextVal, reason);
      if (!res.ok) {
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
      renderOrders();
      void refreshPendingNotifications(adminBellBtn, adminBellBadge);
      showToast(`Order ${orderKey} updated.`);
    });

    tbodyRes?.addEventListener('change', async (e) => {
      const payResId = e.target.getAttribute('data-res-pay-id');
      const stResId = e.target.getAttribute('data-res-status-id');
      const nextVal = e.target.value;
      const resId = Number(payResId || stResId);
      const field = payResId ? 'payment_status' : stResId ? 'reservation_status' : null;
      if (!resId || !field) return;

      const target = reservations.find((r) => r.reservation_id === resId);
      if (!target) {
        renderReservations();
        return;
      }

      let reason = null;
      if (payResId && nextVal === 'Rejected') {
        reason = await showPromptDialog({
          title: `Reject Proof for #${target.reservation_code}`,
          message: 'Enter a clear reason for the customer:',
          defaultValue: 'Invalid or unreadable payment proof.',
          confirmLabel: 'Reject Proof',
          cancelLabel: 'Cancel',
          tone: 'danger',
        });
        if (reason === null) {
          renderReservations();
          return;
        }
      } else if ((stResId && nextVal === 'Cancelled') || (payResId && nextVal === 'Refunded')) {
        const confirmed = await showConfirmDialog({
          title: `Cancel Reservation #${target.reservation_code}?`,
          message:
            target.payment_status === 'Paid'
              ? 'This paid reservation will be cancelled and marked Refunded.'
              : 'This reservation slot will be released.',
          confirmLabel: 'Confirm Cancel',
          cancelLabel: 'Keep Reservation',
          tone: 'danger',
        });
        if (!confirmed) {
          renderReservations();
          return;
        }
      }

      const res = await updateAdminReservation(target, field, nextVal, reason);
      if (!res.ok) {
        renderReservations();
        showToast(res.error || 'Database rejected this update.');
        return;
      }

      reservations = reservations.map((r) => {
        if (r.reservation_id !== resId) return r;
        return {
          ...r,
          reservation_status: res.reservation_status || r.reservation_status,
          payment_status: res.payment_status || r.payment_status,
        };
      });
      renderReservations();
      void refreshPendingNotifications(adminBellBtn, adminBellBadge);
      showToast(`Reservation #${target.reservation_code} updated.`);
    });

    const renderActiveFilter = () => {
      renderOrders();
      renderReservations();
    };

    searchInput?.addEventListener('input', renderActiveFilter);
    orderStatusFilter?.addEventListener('change', renderOrders);
    resStatusFilter?.addEventListener('change', renderReservations);

    const [savedOrders, savedRes, couriers] = await Promise.all([
      fetchAdminOrders(),
      fetchAdminReservations(),
      fetchActiveCouriers(),
    ]);

    activeCouriers = Array.isArray(couriers) ? couriers : [];
    orders = Array.isArray(savedOrders) ? savedOrders : [];
    reservations = Array.isArray(savedRes) ? savedRes : [];
    renderOrders();
    renderReservations();
  }

  /* ========================================================================
     PAGE 4: Admin Users & Roles (users.html)
     ======================================================================== */
  if (adminPage === 'users') {
    const tbody = document.getElementById('adminUsersBody');
    const searchInput = document.getElementById('adminSearchInput');
    const roleFilter = document.getElementById('userRoleFilter');
    const statusFilter = document.getElementById('userStatusFilter');
    let users = [];

    const renderUsers = () => {
      if (!tbody) return;
      const q = (searchInput?.value || '').trim().toLowerCase();
      const rf = roleFilter?.value || 'All';
      const sf = statusFilter?.value || 'All';

      const filtered = users.filter((u) => {
        const matchQ =
          !q ||
          (u.user_name || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q) ||
          (u.phone || '').toLowerCase().includes(q);
        const matchRole = rf === 'All' || u.user_role === rf;
        const matchSt = sf === 'All' || u.record_status === sf;
        return matchQ && matchRole && matchSt;
      });

      if (!filtered.length) {
        tbody.innerHTML =
          '<tr><td colspan="6" class="admin-empty-cell">No user accounts match this filter.</td></tr>';
        return;
      }

      tbody.innerHTML = filtered
        .map((u) => {
          const isSelf = Number(u.user_id) === Number(authProfile.user_id);
          const safeUid = escapeHtml(String(u.user_id));
          return `
            <tr>
              <td>#${safeUid}</td>
              <td>
                <strong>${escapeHtml(u.user_name)}</strong>${isSelf ? ' <span class="admin-badge admin-badge--paid">You</span>' : ''}
                ${u.phone ? `<span class="admin-subtext">${escapeHtml(u.phone)}</span>` : ''}
              </td>
              <td>${escapeHtml(u.email)}</td>
              <td>
                <select class="table-select" data-user-role="${safeUid}" ${isSelf ? 'disabled title="Cannot change your own role"' : ''}>
                  ${['Customer', 'Courier', 'Admin']
                    .map((role) => `<option value="${role}" ${u.user_role === role ? 'selected' : ''}>${role}</option>`)
                    .join('')}
                </select>
              </td>
              <td>
                <select class="table-select" data-user-status="${safeUid}" ${isSelf ? 'disabled title="Cannot deactivate yourself"' : ''}>
                  ${['Active', 'Inactive']
                    .map((st) => `<option value="${st}" ${u.record_status === st ? 'selected' : ''}>${st}</option>`)
                    .join('')}
                </select>
              </td>
              <td>${escapeHtml(formatDateDisplay(u.created_at))}</td>
            </tr>
          `;
        })
        .join('');
    };

    tbody?.addEventListener('change', async (e) => {
      const roleUid = e.target.getAttribute('data-user-role');
      const statusUid = e.target.getAttribute('data-user-status');
      const userId = Number(roleUid || statusUid);
      if (!userId) return;

      const user = users.find((u) => Number(u.user_id) === userId);
      if (!user) return;

      const nextRole = roleUid ? e.target.value : user.user_role;
      const nextStatus = statusUid ? e.target.value : user.record_status;

      const confirmed = await showConfirmDialog({
        title: `Update Access for ${user.user_name}?`,
        message: `Change account access to Role "${nextRole}" and Status "${nextStatus}"?`,
        confirmLabel: 'Confirm Change',
        cancelLabel: 'Cancel',
        tone: nextStatus === 'Inactive' ? 'danger' : 'primary',
      });
      if (!confirmed) {
        renderUsers();
        return;
      }

      const res = await updateAdminUserAccess(userId, nextRole, nextStatus);
      if (!res.ok) {
        renderUsers();
        showToast(res.error || 'Unable to update user access.');
        return;
      }

      user.user_role = nextRole;
      user.record_status = nextStatus;
      renderUsers();
      showToast(`Updated ${user.user_name}: ${nextRole} (${nextStatus}).`);
    });

    searchInput?.addEventListener('input', renderUsers);
    roleFilter?.addEventListener('change', renderUsers);
    statusFilter?.addEventListener('change', renderUsers);

    const fetched = await fetchAdminUsers();
    users = Array.isArray(fetched) ? fetched : [];
    renderUsers();
  }

  /* ========================================================================
     PAGE 5: Admin Report & CSV Export (report.html)
     ======================================================================== */
  if (adminPage === 'report') {
    const exportBtn = document.getElementById('exportCsvBtn');
    const reportTableBody = document.getElementById('reportMenusBody');
    const revEl = document.getElementById('repRevenueVal');
    const aovEl = document.getElementById('repAovVal');
    const topCatEl = document.getElementById('repTopCatVal');
    const fulfillEl = document.getElementById('repFulfillVal');

    const renderReports = (reports) => {
      if (!reports) {
        if (revEl) revEl.textContent = 'Rp0';
        if (aovEl) aovEl.textContent = 'Rp0';
        if (topCatEl) topCatEl.textContent = '-';
        if (fulfillEl) fulfillEl.textContent = '0%';
        if (reportTableBody) {
          reportTableBody.innerHTML =
            '<tr><td colspan="4" class="admin-empty-cell">No analytics data available.</td></tr>';
        }
        return;
      }

      const summary = Array.isArray(reports.summary) ? reports.summary : [];
      const menus = Array.isArray(reports.menus) ? reports.menus : [];
      const paidOrders = summary.filter((row) => row.payment_status === 'Paid');
      const totalRevenue = paidOrders.reduce((sum, row) => sum + Number(row.total_amount || 0), 0);
      const average = paidOrders.length ? totalRevenue / paidOrders.length : 0;
      const deliveredCount = summary.filter((row) => row.delivery_status === 'Delivered').length;
      const fulfillment = summary.length ? (deliveredCount / summary.length) * 100 : 0;

      const categorySales = new Map();
      menus.forEach((row) => {
        categorySales.set(
          row.category_name,
          (categorySales.get(row.category_name) || 0) + Number(row.total_pendapatan || 0)
        );
      });
      const topCategory = [...categorySales.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '-';

      if (revEl) revEl.textContent = formatCompactRupiah(totalRevenue);
      if (aovEl) aovEl.textContent = formatCompactRupiah(average);
      if (topCatEl) topCatEl.textContent = topCategory;
      if (fulfillEl) fulfillEl.textContent = `${fulfillment.toFixed(1)}%`;

      if (reportTableBody) {
        if (!menus.length) {
          reportTableBody.innerHTML =
            '<tr><td colspan="4" class="admin-empty-cell">No menu sales recorded yet.</td></tr>';
          return;
        }
        reportTableBody.innerHTML = menus
          .map(
            (row) => `
            <tr>
              <td><strong>${escapeHtml(row.menu_name)}</strong></td>
              <td>${escapeHtml(row.category_name)}</td>
              <td>${escapeHtml(String(Number(row.total_porsi || 0)))}</td>
              <td><strong>${escapeHtml(formatRp(Number(row.total_pendapatan || 0)))}</strong></td>
            </tr>
          `
          )
          .join('');
      }
    };

    const reports = await fetchSalesReports();
    renderReports(reports);

    exportBtn?.addEventListener('click', async () => {
      const orders = await fetchAdminOrders();
      if (!orders || !orders.length) {
        showToast('No database orders available to export.');
        return;
      }
      const rows = [
        ['Order ID', 'Customer', 'City', 'Menu', 'Payment', 'Status', 'Courier', 'Amount'],
        ...orders.map((o) => [
          o.order_id,
          o.customer_name,
          o.city,
          o.menu_summary,
          o.payment_status,
          o.order_status,
          o.courier,
          o.amount,
        ]),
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

  /* ========================================================================
     PAGE 6: Store Policies & Coupons Directory (settings.html)
     ======================================================================== */
  if (adminPage === 'settings') {
    const couponsBody = document.getElementById('adminCouponsBody');
    const coupons = await fetchAdminCoupons();

    if (couponsBody) {
      if (!coupons || !coupons.length) {
        couponsBody.innerHTML =
          '<tr><td colspan="8" class="admin-empty-cell">No promo coupons found in database.</td></tr>';
      } else {
        couponsBody.innerHTML = coupons
          .map((c) => {
            const discountLabel =
              c.discount_type === 'Percentage'
                ? `${Number(c.discount_value)}%`
                : formatRp(Number(c.discount_value || 0));
            const capLabel =
              c.discount_type === 'Percentage' && c.max_discount_amount !== null
                ? formatRp(Number(c.max_discount_amount))
                : '-';
            return `
              <tr>
                <td><strong>${escapeHtml(c.coupon_code)}</strong></td>
                <td>${escapeHtml(c.coupon_name)}</td>
                <td>${escapeHtml(discountLabel)}</td>
                <td>${escapeHtml(formatRp(Number(c.minimum_purchase || 0)))}</td>
                <td>${escapeHtml(capLabel)}</td>
                <td>${escapeHtml(String(c.usage_limit ?? 'Unlimited'))} (1/user)</td>
                <td>${escapeHtml(formatDateDisplay(c.start_date))} &ndash; ${escapeHtml(formatDateDisplay(c.end_date))}</td>
                <td><span class="admin-badge ${getBadgeClass(c.record_status)}">${escapeHtml(c.record_status)}</span></td>
              </tr>
            `;
          })
          .join('');
      }
    }
  }
}

void initAdmin();
