import { formatRp, loadCart, saveCart } from './data/cartStore.js';
import { fetchMenuCatalog } from './data/menuApi.js';
import {
  cancelOrder,
  cancelReservation,
  createUserAddress,
  deleteUserAddress,
  fetchCustomerOrders,
  fetchCustomerReservations,
  fetchUserAddresses,
  saveCartToSupabase,
  setDefaultUserAddress,
  submitOrderReview,
  updateUserProfile,
} from './data/supabaseStore.js';
import { requireAuth, signOutUser } from './lib/authGuard.js';
import { escapeHtml } from './lib/sanitize.js';
import { supabase } from './lib/supabase.js';
import { initNavbar, syncCartBadge } from './navbar.js';
import { showConfirmDialog } from './ui/dialog.js';

const profilePage = document.body.getAttribute('data-profile-page') || 'profile';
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

function getStatusPillClass(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'completed') return 'status-pill--completed';
  if (s === 'paid' || s === 'confirmed') return 'status-pill--paid';
  if (s === 'preparing') return 'status-pill--preparing';
  if (s === 'on delivery') return 'status-pill--delivery';
  if (s === 'cancelled' || s === 'rejected') return 'status-pill--cancelled';
  if (s === 'refunded') return 'status-pill--refunded';
  return 'status-pill--pending';
}

function configureStaffPortalUi(authProfile) {
  const isStaff = authProfile.user_role === 'Admin' || authProfile.user_role === 'Courier';
  if (!isStaff) return false;

  if (profilePage === 'orders' || profilePage === 'history' || profilePage === 'addresses') {
    window.location.replace('/customer/profile.html');
    return true;
  }

  document.querySelectorAll('[data-customer-only="true"]').forEach((el) => {
    el.hidden = true;
  });

  const overviewGrid = document.getElementById('profileOverviewGrid');
  overviewGrid?.classList.add('profile-overview-grid--single');

  const staffLink = document.getElementById('staffPortalNavLink');
  if (staffLink) {
    const isAdmin = authProfile.user_role === 'Admin';
    staffLink.href = isAdmin ? '/admin/dashboard.html' : '/courier/dashboard.html';
    const labelSpan = staffLink.querySelector('span');
    if (labelSpan) labelSpan.textContent = isAdmin ? 'Admin Dashboard' : 'Courier Portal';
    staffLink.hidden = false;
  }

  return false;
}

async function initProfile() {
  const authProfile = await requireAuth({ allowedRoles: ['customer', 'admin', 'courier'] });
  if (!authProfile) return;

  if (configureStaffPortalUi(authProfile)) return;

  const { syncAuthNavbar } = initNavbar({ onToast: showToast });
  const isStaff = authProfile.user_role === 'Admin' || authProfile.user_role === 'Courier';

  /* ==========================================================================
     PAGE 1: Profile Overview (profile.html)
     ========================================================================== */
  if (profilePage === 'profile') {
    const bannerName = document.getElementById('profileBannerName');
    const bannerMeta = document.getElementById('profileBannerMeta');
    const fullNameInput = document.getElementById('profileFullName');
    const emailInput = document.getElementById('profileEmail');
    const phoneInput = document.getElementById('profilePhone');
    const personalForm = document.getElementById('personalInfoForm');
    const personalErrorEl = document.getElementById('personalInfoError');
    const saveProfileBtn = document.getElementById('saveProfileBtn');
    const miniAddressesEl = document.getElementById('miniAddresses');
    const miniRecentOrdersEl = document.getElementById('miniRecentOrders');

    const memberYear = authProfile.created_at
      ? new Date(authProfile.created_at).getFullYear()
      : new Date().getFullYear();

    if (bannerName) bannerName.textContent = authProfile.user_name || 'Mojo Kitchen Account';
    if (bannerMeta) {
      bannerMeta.textContent = `${authProfile.user_role || 'Customer'} · Member since ${memberYear}`;
    }
    if (fullNameInput) fullNameInput.value = authProfile.user_name || '';
    if (emailInput) emailInput.value = authProfile.email || '';
    if (phoneInput) phoneInput.value = authProfile.phone || '';

    personalForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (personalErrorEl) personalErrorEl.hidden = true;

      const user_name = (fullNameInput?.value || '').trim();
      const phone = (phoneInput?.value || '').trim();

      if (saveProfileBtn) saveProfileBtn.disabled = true;
      const res = await updateUserProfile({ user_name, phone });
      if (saveProfileBtn) saveProfileBtn.disabled = false;

      if (!res.ok || !res.profile) {
        if (personalErrorEl) {
          personalErrorEl.textContent = res.error || 'Unable to update profile.';
          personalErrorEl.hidden = false;
        }
        return;
      }

      authProfile.user_name = res.profile.user_name;
      authProfile.phone = res.profile.phone;
      try {
        localStorage.setItem('userName', res.profile.user_name);
      } catch {
        // ignore
      }
      if (bannerName) bannerName.textContent = res.profile.user_name;
      syncAuthNavbar();
      showToast('Profile information updated!');
    });

    if (!isStaff) {
      const [addresses, orders] = await Promise.all([
        fetchUserAddresses(),
        fetchCustomerOrders(),
      ]);

      if (miniAddressesEl) {
        const topAddrs = addresses.slice(0, 2);
        if (!topAddrs.length) {
          miniAddressesEl.innerHTML = `
            <div class="profile-empty">
              <p>No saved delivery addresses yet.</p>
              <a href="/customer/profile-addresses.html" class="btn-outline profile-empty__cta">Add Address</a>
            </div>
          `;
        } else {
          miniAddressesEl.innerHTML = topAddrs
            .map(
              (addr) => `
              <div class="address-box ${addr.is_default ? 'address-box--default' : ''}">
                <div>
                  <div class="address-box__top">
                    <span class="address-box__label">${escapeHtml(addr.address_label || 'Address')}</span>
                    ${addr.is_default ? '<span class="default-pill">Default</span>' : ''}
                  </div>
                  <p class="address-box__text">${escapeHtml(addr.full_address || '')}<br />${escapeHtml(`${addr.city || ''} ${addr.postal_code || ''}`.trim())}</p>
                </div>
              </div>
            `
            )
            .join('');
        }
      }

      if (miniRecentOrdersEl) {
        const recent = orders.slice(0, 3);
        if (!recent.length) {
          miniRecentOrdersEl.innerHTML = `
            <div class="profile-empty">
              <p>You have not placed any catering orders yet.</p>
              <a href="/customer/menu.html" class="btn-green profile-empty__cta">Browse Menu</a>
            </div>
          `;
        } else {
          miniRecentOrdersEl.innerHTML = recent
            .map(
              (ord) => `
              <div class="order-mini-row">
                <div>
                  <a href="/customer/order-tracking.html?order=${encodeURIComponent(ord.order_code)}" class="order-mini-row__id">Order #${escapeHtml(ord.order_code)}</a>
                  <p class="order-mini-row__date">${escapeHtml(formatDateDisplay(ord.order_date))} · ${escapeHtml(formatRp(ord.total_amount))}</p>
                </div>
                <span class="status-pill ${getStatusPillClass(ord.order_status)}">${escapeHtml(ord.order_status)}</span>
              </div>
            `
            )
            .join('');
        }
      }
    }
  }

  /* ==========================================================================
     PAGE 2: Active Orders & Reservations (profile-orders.html)
     ========================================================================== */
  if (profilePage === 'orders') {
    const activeOrdersListEl = document.getElementById('activeOrdersList');
    const reservationsListEl = document.getElementById('reservationsList');
    const tabActiveOrders = document.getElementById('tabActiveOrders');
    const tabReservations = document.getElementById('tabReservations');
    const activeOrdersPanel = document.getElementById('activeOrdersPanel');
    const reservationsPanel = document.getElementById('reservationsPanel');

    const params = new URLSearchParams(window.location.search);
    if (params.get('paid') === '1') {
      showToast('Reservation payment confirmed!');
    }

    const switchTab = (tabName) => {
      const showRes = tabName === 'reservations';
      tabActiveOrders?.classList.toggle('filter-tab--active', !showRes);
      tabReservations?.classList.toggle('filter-tab--active', showRes);
      tabActiveOrders?.setAttribute('aria-selected', String(!showRes));
      tabReservations?.setAttribute('aria-selected', String(showRes));
      if (activeOrdersPanel) activeOrdersPanel.hidden = showRes;
      if (reservationsPanel) reservationsPanel.hidden = !showRes;
    };

    tabActiveOrders?.addEventListener('click', () => switchTab('orders'));
    tabReservations?.addEventListener('click', () => switchTab('reservations'));

    if (params.get('tab') === 'reservations') {
      switchTab('reservations');
    }

    const renderActiveOrders = async () => {
      if (!activeOrdersListEl) return;
      const allOrders = await fetchCustomerOrders();
      const activeOrders = allOrders.filter(
        (o) => !['Completed', 'Cancelled', 'Refunded'].includes(o.order_status)
      );

      if (!activeOrders.length) {
        activeOrdersListEl.innerHTML = `
          <div class="profile-empty">
            <p>You have no active orders right now.</p>
            <a href="/customer/menu.html" class="btn-green profile-empty__cta">Order Catering Menu</a>
          </div>
        `;
        return;
      }

      activeOrdersListEl.innerHTML = activeOrders
        .map((order) => {
          const isNonCodUnpaid =
            order.payment_method !== 'Cash on Delivery' &&
            order.payment_status !== 'Paid' &&
            order.order_status === 'Pending';
          const payUrl =
            order.payment_method === 'Bank Transfer'
              ? `/customer/payment-bank.html?order=${encodeURIComponent(order.order_code)}`
              : `/customer/payment-qris.html?order=${encodeURIComponent(order.order_code)}`;
          const payBtnLabel =
            order.payment_status === 'Rejected' ? 'Re-upload Proof' : 'Pay / Upload Proof';
          const canCancel = order.order_status === 'Pending' && order.payment_status !== 'Paid';

          return `
            <article class="order-full-card">
              <div class="order-full-card__top">
                <div>
                  <strong class="order-mini-row__id">Order #${escapeHtml(order.order_code)}</strong>
                  <p class="order-mini-row__date">Scheduled: ${escapeHtml(formatDateDisplay(order.delivery_date))} ${escapeHtml(order.delivery_time || '')} · Payment: ${escapeHtml(order.payment_method)} (${escapeHtml(order.payment_status)})</p>
                </div>
                <span class="status-pill ${getStatusPillClass(order.order_status)}">${escapeHtml(order.order_status)}</span>
              </div>
              <p class="order-full-card__items">${escapeHtml(order.items_summary)}</p>
              <div class="order-full-card__bottom">
                <span class="order-full-card__total">${escapeHtml(formatRp(order.total_amount))}</span>
                <div class="order-full-card__btns">
                  ${canCancel ? `<button type="button" class="btn-danger-soft" data-cancel-order="${escapeHtml(order.db_order_id)}" data-order-code="${escapeHtml(order.order_code)}">Cancel Order</button>` : ''}
                  ${isNonCodUnpaid ? `<a href="${payUrl}" class="btn-outline">${payBtnLabel}</a>` : ''}
                  <a href="/customer/order-tracking.html?order=${encodeURIComponent(order.order_code)}" class="btn-green">Track Order</a>
                </div>
              </div>
            </article>
          `;
        })
        .join('');
    };

    const renderReservations = async () => {
      if (!reservationsListEl) return;
      const reservations = await fetchCustomerReservations();
      if (!reservations.length) {
        reservationsListEl.innerHTML = `
          <div class="profile-empty">
            <p>You have no event catering reservations yet.</p>
            <a href="/customer/reservation.html" class="btn-green profile-empty__cta">Book Event Reservation</a>
          </div>
        `;
        return;
      }

      reservationsListEl.innerHTML = reservations
        .map((res) => {
          const canPay =
            res.reservation_status === 'Pending' && res.payment_status !== 'Paid';
          const payUrl =
            res.payment_method === 'Bank Transfer'
              ? `/customer/payment-bank.html?reservation=${encodeURIComponent(res.reservation_code)}`
              : `/customer/payment-qris.html?reservation=${encodeURIComponent(res.reservation_code)}`;
          const payLabel =
            res.payment_status === 'Rejected' ? 'Re-upload Proof' : 'Pay / Upload Proof';
          const canCancel = res.reservation_status === 'Pending' && res.payment_status !== 'Paid';

          return `
            <article class="order-full-card">
              <div class="order-full-card__top">
                <div>
                  <strong class="order-mini-row__id">Reservation #${escapeHtml(res.reservation_code)}</strong>
                  <p class="order-mini-row__date">Event: ${escapeHtml(formatDateDisplay(res.event_date))} at ${escapeHtml(res.event_time || '')} · ${escapeHtml(res.guest_count)} guests (${escapeHtml(res.occasion)})</p>
                </div>
                <span class="status-pill ${getStatusPillClass(res.reservation_status)}">${escapeHtml(res.reservation_status)}</span>
              </div>
              <p class="order-full-card__items">${escapeHtml(res.package_name)} · Payment: ${escapeHtml(res.payment_method)} (${escapeHtml(res.payment_status)})</p>
              <div class="order-full-card__bottom">
                <span class="order-full-card__total">${escapeHtml(formatRp(res.total_amount))}</span>
                <div class="order-full-card__btns">
                  ${canCancel ? `<button type="button" class="btn-danger-soft" data-cancel-res="${escapeHtml(res.reservation_id)}" data-res-code="${escapeHtml(res.reservation_code)}">Cancel</button>` : ''}
                  ${canPay ? `<a href="${payUrl}" class="btn-green">${payLabel}</a>` : ''}
                </div>
              </div>
            </article>
          `;
        })
        .join('');
    };

    activeOrdersListEl?.addEventListener('click', async (e) => {
      const cancelBtn = e.target.closest('[data-cancel-order]');
      if (!cancelBtn) return;
      const orderId = Number(cancelBtn.getAttribute('data-cancel-order'));
      const orderCode = cancelBtn.getAttribute('data-order-code') || '';
      const confirmed = await showConfirmDialog({
        title: 'Cancel Pending Order?',
        message: `Are you sure you want to cancel order #${orderCode}?`,
        confirmLabel: 'Yes, Cancel Order',
        cancelLabel: 'Keep Order',
        tone: 'danger',
      });
      if (!confirmed) return;

      cancelBtn.disabled = true;
      const res = await cancelOrder(orderId, 'Cancelled by customer');
      if (!res.ok) {
        cancelBtn.disabled = false;
        showToast(res.error || 'Unable to cancel order.');
        return;
      }
      showToast(`Order #${orderCode} cancelled.`);
      await renderActiveOrders();
    });

    reservationsListEl?.addEventListener('click', async (e) => {
      const cancelBtn = e.target.closest('[data-cancel-res]');
      if (!cancelBtn) return;
      const resId = Number(cancelBtn.getAttribute('data-cancel-res'));
      const resCode = cancelBtn.getAttribute('data-res-code') || '';
      const confirmed = await showConfirmDialog({
        title: 'Cancel Pending Reservation?',
        message: `Are you sure you want to cancel reservation #${resCode}?`,
        confirmLabel: 'Yes, Cancel Reservation',
        cancelLabel: 'Keep Reservation',
        tone: 'danger',
      });
      if (!confirmed) return;

      cancelBtn.disabled = true;
      const res = await cancelReservation(resId);
      if (!res.ok) {
        cancelBtn.disabled = false;
        showToast(res.error || 'Unable to cancel reservation.');
        return;
      }
      showToast(`Reservation #${resCode} cancelled.`);
      await renderReservations();
    });

    await Promise.all([renderActiveOrders(), renderReservations()]);
  }

  /* ==========================================================================
     PAGE 3: Order History + Immutable Reviews (profile-history.html)
     ========================================================================== */
  if (profilePage === 'history') {
    const historyListEl = document.getElementById('historyList');
    const filterTabs = Array.from(document.querySelectorAll('[data-history-filter]'));
    const reviewBackdrop = document.getElementById('reviewModalBackdrop');
    const reviewModalClose = document.getElementById('reviewModalClose');
    const reviewForm = document.getElementById('reviewForm');
    const reviewOrderLabel = document.getElementById('reviewOrderLabel');
    const reviewStarPicker = document.getElementById('reviewStarPicker');
    const reviewCommentInput = document.getElementById('reviewComment');
    const reviewErrorEl = document.getElementById('reviewError');
    const submitReviewBtn = document.getElementById('submitReviewBtn');

    let allPastOrders = [];
    let currentFilter = 'all';
    let reviewTargetOrder = null;
    let selectedStars = 5;

    const updateStarUi = () => {
      reviewStarPicker?.querySelectorAll('[data-star]').forEach((btn) => {
        const starVal = Number(btn.getAttribute('data-star'));
        btn.classList.toggle('star-btn--active', starVal <= selectedStars);
      });
    };

    const openReviewModal = (order) => {
      reviewTargetOrder = order;
      selectedStars = 5;
      updateStarUi();
      if (reviewOrderLabel) reviewOrderLabel.textContent = `Order #${order.order_code}`;
      if (reviewCommentInput) reviewCommentInput.value = '';
      if (reviewErrorEl) reviewErrorEl.hidden = true;
      if (reviewBackdrop) reviewBackdrop.hidden = false;
      reviewCommentInput?.focus();
    };

    const closeReviewModal = () => {
      if (reviewBackdrop) reviewBackdrop.hidden = true;
      reviewTargetOrder = null;
    };

    reviewStarPicker?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-star]');
      if (!btn) return;
      selectedStars = Number(btn.getAttribute('data-star')) || 5;
      updateStarUi();
    });

    reviewModalClose?.addEventListener('click', closeReviewModal);
    reviewBackdrop?.addEventListener('click', (e) => {
      if (e.target === reviewBackdrop) closeReviewModal();
    });

    const renderHistory = () => {
      if (!historyListEl) return;
      const filtered =
        currentFilter === 'all'
          ? allPastOrders
          : allPastOrders.filter((o) => o.order_status === currentFilter);

      if (!filtered.length) {
        historyListEl.innerHTML = `
          <div class="profile-empty">
            <p>No ${currentFilter === 'all' ? 'past' : escapeHtml(currentFilter.toLowerCase())} orders found.</p>
            <a href="/customer/menu.html" class="btn-green profile-empty__cta">Explore Menu</a>
          </div>
        `;
        return;
      }

      historyListEl.innerHTML = filtered
        .map((order) => {
          const isCompleted = order.order_status === 'Completed';
          let reviewAction = '';
          if (isCompleted) {
            if (order.review) {
              reviewAction = `<span class="reviewed-badge" aria-label="Reviewed ${escapeHtml(order.review.rating)} out of 5 stars">&#9733; ${escapeHtml(order.review.rating)}/5 Reviewed</span>`;
            } else {
              reviewAction = `<button type="button" class="btn-outline" data-review-order-id="${escapeHtml(order.db_order_id)}">Write Review</button>`;
            }
          }

          return `
            <article class="order-full-card">
              <div class="order-full-card__top">
                <div>
                  <strong class="order-mini-row__id">Order #${escapeHtml(order.order_code)}</strong>
                  <p class="order-mini-row__date">${escapeHtml(formatDateDisplay(order.order_date))}</p>
                </div>
                <span class="status-pill ${getStatusPillClass(order.order_status)}">${escapeHtml(order.order_status)}</span>
              </div>
              <p class="order-full-card__items">${escapeHtml(order.items_summary)}</p>
              <div class="order-full-card__bottom">
                <span class="order-full-card__total">${escapeHtml(formatRp(order.total_amount))}</span>
                <div class="order-full-card__btns">
                  ${reviewAction}
                  <button type="button" class="btn-outline" data-reorder-id="${escapeHtml(order.db_order_id)}">Reorder</button>
                  <a href="/customer/order-success.html?order=${encodeURIComponent(order.order_code)}" class="btn-green">View Receipt</a>
                </div>
              </div>
            </article>
          `;
        })
        .join('');
    };

    filterTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        currentFilter = tab.getAttribute('data-history-filter') || 'all';
        filterTabs.forEach((t) => {
          const active = t === tab;
          t.classList.toggle('filter-tab--active', active);
          t.setAttribute('aria-selected', String(active));
        });
        renderHistory();
      });
    });

    historyListEl?.addEventListener('click', async (e) => {
      const reviewBtn = e.target.closest('[data-review-order-id]');
      if (reviewBtn) {
        const oid = Number(reviewBtn.getAttribute('data-review-order-id'));
        const found = allPastOrders.find((o) => o.db_order_id === oid);
        if (found) openReviewModal(found);
        return;
      }

      const reorderBtn = e.target.closest('[data-reorder-id]');
      if (reorderBtn) {
        const oid = Number(reorderBtn.getAttribute('data-reorder-id'));
        const order = allPastOrders.find((o) => o.db_order_id === oid);
        if (!order || !order.items?.length) return;

        reorderBtn.disabled = true;
        try {
          const catalog = await fetchMenuCatalog();
          const menuMap = new Map(catalog.menus.map((m) => [Number(m.menu_id), m]));
          const nextCart = loadCart({ seedIfEmpty: false });
          let addedCount = 0;

          order.items.forEach((oldItem) => {
            const menu = menuMap.get(Number(oldItem.menu_id));
            if (!menu || menu.price === null || menu.price <= 0 || menu.stock <= 0) return;

            const minOrder = Math.max(1, Number(menu.minimum_order) || 1);
            const maxStock = Number(menu.stock) || 9999;
            const desiredQty = Math.min(maxStock, Math.max(minOrder, Number(oldItem.quantity) || minOrder));
            const existing = nextCart.find((c) => c.menu_id === menu.menu_id);
            if (existing) {
              existing.qty = Math.min(maxStock, existing.qty + desiredQty);
            } else {
              nextCart.push({
                menu_id: menu.menu_id,
                category_id: menu.category_id,
                name: menu.name,
                description: menu.description || '',
                price: menu.price,
                price_label: menu.price_label,
                image_url: menu.image_url,
                qty: desiredQty,
                note: oldItem.note || '',
                stock: maxStock,
                minimum_order: minOrder,
              });
            }
            addedCount += 1;
          });

          if (!addedCount) {
            showToast('None of the dishes from this order are currently available.');
            reorderBtn.disabled = false;
            return;
          }

          saveCart(nextCart);
          await saveCartToSupabase(nextCart);
          syncCartBadge();
          showToast('Available items added to your cart!');
          window.setTimeout(() => {
            window.location.href = '/customer/cart.html';
          }, 600);
        } catch (err) {
          console.error('Reorder failed:', err);
          showToast('Unable to reorder right now. Please try again.');
          reorderBtn.disabled = false;
        }
      }
    });

    reviewForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!reviewTargetOrder) return;
      if (reviewErrorEl) reviewErrorEl.hidden = true;

      const comment = (reviewCommentInput?.value || '').trim();
      if (submitReviewBtn) submitReviewBtn.disabled = true;
      const res = await submitOrderReview(reviewTargetOrder.db_order_id, selectedStars, comment);
      if (submitReviewBtn) submitReviewBtn.disabled = false;

      if (!res.ok) {
        if (reviewErrorEl) {
          reviewErrorEl.textContent = res.error || 'Unable to submit review.';
          reviewErrorEl.hidden = false;
        }
        return;
      }

      reviewTargetOrder.review = {
        rating: selectedStars,
        review_comment: comment,
        created_at: new Date().toISOString(),
      };
      closeReviewModal();
      renderHistory();
      showToast('Thank you! Your review has been published.');
    });

    const orders = await fetchCustomerOrders();
    allPastOrders = orders.filter((o) =>
      ['Completed', 'Cancelled', 'Refunded'].includes(o.order_status)
    );
    renderHistory();
  }

  /* ==========================================================================
     PAGE 4: Saved Addresses (profile-addresses.html)
     ========================================================================== */
  if (profilePage === 'addresses') {
    const addressListEl = document.getElementById('savedAddressesList');
    const addAddressForm = document.getElementById('addAddressForm');
    const addrFormErrorEl = document.getElementById('addrFormError');
    const addAddressBtn = document.getElementById('addAddressBtn');

    if (addAddressForm?.addrRecipient && !addAddressForm.addrRecipient.value) {
      addAddressForm.addrRecipient.value = authProfile.user_name || '';
    }
    if (addAddressForm?.addrPhone && !addAddressForm.addrPhone.value) {
      addAddressForm.addrPhone.value = authProfile.phone || '';
    }

    const loadAndRenderAddresses = async () => {
      if (!addressListEl) return;
      const addresses = await fetchUserAddresses();
      if (!addresses.length) {
        addressListEl.innerHTML = `
          <div class="profile-empty">
            <p>No saved delivery addresses yet. Add your Kota Malang address below.</p>
          </div>
        `;
        return;
      }

      addressListEl.innerHTML = addresses
        .map((addr) => {
          const safeId = escapeHtml(addr.address_id);
          const line2 = [addr.district, addr.city, addr.postal_code].filter(Boolean).join(', ');
          return `
            <div class="address-box ${addr.is_default ? 'address-box--default' : ''}">
              <div>
                <div class="address-box__top">
                  <span class="address-box__label">${escapeHtml(addr.address_label || 'Address')}</span>
                  ${addr.is_default ? '<span class="default-pill">Default</span>' : ''}
                </div>
                <p class="address-box__text">
                  <strong>${escapeHtml(addr.recipient_name || '')}</strong> (${escapeHtml(addr.phone || '')})<br />
                  ${escapeHtml(addr.full_address || '')}<br />
                  ${escapeHtml(line2)}
                </p>
              </div>
              <div class="address-box__actions">
                ${
                  addr.is_default
                    ? ''
                    : `<button type="button" class="btn-outline" data-default-id="${safeId}">Set Default</button>`
                }
                <button type="button" class="btn-danger-soft" data-delete-id="${safeId}">Delete</button>
              </div>
            </div>
          `;
        })
        .join('');
    };

    addressListEl?.addEventListener('click', async (e) => {
      const defBtn = e.target.closest('[data-default-id]');
      if (defBtn) {
        const id = Number(defBtn.getAttribute('data-default-id'));
        defBtn.disabled = true;
        const res = await setDefaultUserAddress(id);
        if (!res.ok) {
          showToast(res.error || 'Unable to set default address.');
          defBtn.disabled = false;
          return;
        }
        showToast('Default delivery address updated.');
        await loadAndRenderAddresses();
        return;
      }

      const delBtn = e.target.closest('[data-delete-id]');
      if (delBtn) {
        const confirmed = await showConfirmDialog({
          title: 'Remove Saved Address?',
          message: 'Are you sure you want to remove this delivery address?',
          confirmLabel: 'Remove',
          cancelLabel: 'Keep',
          tone: 'danger',
        });
        if (!confirmed) return;

        const id = Number(delBtn.getAttribute('data-delete-id'));
        delBtn.disabled = true;
        const res = await deleteUserAddress(id);
        if (!res.ok) {
          showToast(res.error || 'Unable to delete address.');
          delBtn.disabled = false;
          return;
        }
        showToast('Address removed.');
        await loadAndRenderAddresses();
      }
    });

    addAddressForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (addrFormErrorEl) addrFormErrorEl.hidden = true;

      if (addAddressBtn) addAddressBtn.disabled = true;
      const res = await createUserAddress({
        address_label: addAddressForm.addrLabel?.value,
        recipient_name: addAddressForm.addrRecipient?.value,
        phone: addAddressForm.addrPhone?.value,
        full_address: addAddressForm.addrStreet?.value,
        district: addAddressForm.addrDistrict?.value,
        city: addAddressForm.addrCity?.value,
        postal_code: addAddressForm.addrPostal?.value,
        is_default: Boolean(addAddressForm.addrSetDefault?.checked),
      });
      if (addAddressBtn) addAddressBtn.disabled = false;

      if (!res.ok) {
        if (addrFormErrorEl) {
          addrFormErrorEl.textContent = res.error || 'Unable to save address.';
          addrFormErrorEl.hidden = false;
        }
        return;
      }

      addAddressForm.reset();
      if (addAddressForm.addrCity) addAddressForm.addrCity.value = 'Kota Malang';
      if (addAddressForm.addrRecipient) addAddressForm.addrRecipient.value = authProfile.user_name || '';
      if (addAddressForm.addrPhone) addAddressForm.addrPhone.value = authProfile.phone || '';
      showToast('Delivery address saved!');
      await loadAndRenderAddresses();
    });

    await loadAndRenderAddresses();
  }

  /* ==========================================================================
     PAGE 5: Security (profile-security.html)
     ========================================================================== */
  if (profilePage === 'security') {
    const passwordForm = document.getElementById('changePasswordForm');
    const passwordErrorEl = document.getElementById('passwordFormError');
    const logoutAllBtn = document.getElementById('securityLogoutBtn');

    document.querySelectorAll('[data-toggle-pw]').forEach((toggleBtn) => {
      toggleBtn.addEventListener('click', () => {
        const targetId = toggleBtn.getAttribute('data-toggle-pw');
        const input = targetId ? document.getElementById(targetId) : null;
        if (!input) return;
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        toggleBtn.textContent = show ? 'Hide' : 'Show';
        toggleBtn.setAttribute('aria-pressed', String(show));
      });
    });

    passwordForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (passwordErrorEl) passwordErrorEl.hidden = true;

      const showPwError = (msg) => {
        if (passwordErrorEl) {
          passwordErrorEl.textContent = msg;
          passwordErrorEl.hidden = false;
        } else {
          showToast(msg);
        }
      };

      const submitBtn = passwordForm.querySelector('button[type="submit"]');
      const cur = passwordForm.currentPassword.value;
      const next = passwordForm.newPassword.value;
      const confirm = passwordForm.confirmPassword.value;

      if (!cur || !next || !confirm) {
        showPwError('Please complete all password fields.');
        return;
      }
      if (next.length < 8 || !/[A-Za-z]/.test(next) || !/\d/.test(next)) {
        showPwError('New password must be at least 8 characters and include letters and numbers.');
        return;
      }
      if (next !== confirm) {
        showPwError('New passwords do not match.');
        return;
      }
      if (cur === next) {
        showPwError('New password must be different from your current password.');
        return;
      }
      if (!supabase || !authProfile.email) {
        showPwError('Authentication service is unavailable.');
        return;
      }

      if (submitBtn) submitBtn.disabled = true;
      try {
        const { error: verifyError } = await supabase.auth.signInWithPassword({
          email: authProfile.email,
          password: cur,
        });
        if (verifyError) {
          showPwError('Current password is incorrect.');
          return;
        }

        const { error: updateError } = await supabase.auth.updateUser({ password: next });
        if (updateError) {
          showPwError(updateError.message || 'Unable to update password.');
          return;
        }

        passwordForm.reset();
        showToast('Password updated successfully!');
      } catch (error) {
        console.error(error);
        showPwError(error instanceof Error ? error.message : 'Unable to update password.');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    logoutAllBtn?.addEventListener('click', async () => {
      const confirmed = await showConfirmDialog({
        title: 'Log Out of Mojo Kitchen?',
        message: 'Are you sure you want to end your current session?',
        confirmLabel: 'Log Out',
        cancelLabel: 'Stay Signed In',
        tone: 'danger',
      });
      if (!confirmed) return;

      const res = await signOutUser({ redirectTo: '/customer/index.html' });
      if (!res.ok) {
        showToast(`Unable to log out: ${res.error?.message || 'Unknown error'}`);
      }
    });
  }
}

void initProfile();
