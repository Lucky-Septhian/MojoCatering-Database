import { formatRp, loadCart, saveCart } from './data/cartStore.js';
import {
  createUserAddress,
  deleteUserAddress,
  fetchUserAddresses,
  fetchUserOrders,
  setDefaultUserAddress,
  updateCurrentUserProfile,
} from './data/supabaseStore.js';
import { requireAuth, signOutUser } from './lib/authGuard.js';
import { escapeHtml } from './lib/sanitize.js';
import { supabase } from './lib/supabase.js';
import { initNavbar, syncCartBadge } from './navbar.js';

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

function formatDisplayDateTime(isoStr, timeStr = '') {
  if (!isoStr) return '-';
  const dateObj = new Date(isoStr);
  if (Number.isNaN(dateObj.getTime())) {
    return `${isoStr}${timeStr ? ` at ${timeStr}` : ''}`;
  }
  const dateText = dateObj.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  if (timeStr) return `${dateText} at ${String(timeStr).slice(0, 5)}`;
  return dateObj.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getStatusPillClass(status) {
  if (status === 'Completed' || status === 'Paid') return 'status-pill--completed';
  if (status === 'On Delivery') return 'status-pill--delivery';
  return 'status-pill--preparing';
}

function parseCityAndPostal(cityZip = '') {
  const text = String(cityZip || '').trim();
  const postalMatch = text.match(/\b(\d{4,10})\b/);
  const postal_code = postalMatch ? postalMatch[1] : '';
  const city = text.split(',')[0]?.replace(/\b\d{4,10}\b/g, '').trim() || text || 'Malang';
  return { city, postal_code };
}

function formatAddressLine(addr) {
  const parts = [addr.city, addr.postal_code].filter(Boolean);
  return parts.join(' ');
}

async function initProfile() {
  const authProfile = await requireAuth({ allowedRoles: ['customer', 'admin', 'courier'] });
  if (!authProfile) return;

  const { syncAuthNavbar } = initNavbar({ onToast: showToast });

  /* ==========================================================================
     PAGE 1: Profile Overview (profile.html)
     ========================================================================== */
  if (profilePage === 'profile') {
    const bannerName = document.getElementById('profileBannerName');
    const fullNameInput = document.getElementById('profileFullName');
    const emailInput = document.getElementById('profileEmail');
    const phoneInput = document.getElementById('profilePhone');
    const personalForm = document.getElementById('personalInfoForm');
    const miniAddressesEl = document.getElementById('miniAddresses');
    const miniOrdersEl = document.getElementById('miniOrderHistory');

    if (bannerName) bannerName.textContent = authProfile.user_name || 'Customer';
    if (fullNameInput) fullNameInput.value = authProfile.user_name || '';
    if (emailInput) emailInput.value = authProfile.email || '';
    if (phoneInput) phoneInput.value = authProfile.phone || '';

    personalForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = personalForm.querySelector('button[type="submit"]');
      const userName = fullNameInput?.value.trim() || '';
      const phone = phoneInput?.value.trim() || '';

      if (!userName || userName.length > 100) {
        showToast('Please enter a valid full name (1–100 characters).');
        return;
      }
      if (phone && !/^[0-9+\-\s()]{6,20}$/.test(phone)) {
        showToast('Please enter a valid phone number (6–20 digits/characters).');
        return;
      }

      if (submitBtn) submitBtn.disabled = true;
      try {
        const res = await updateCurrentUserProfile({ user_name: userName, phone });
        if (!res.ok) {
          showToast(res.error || 'Unable to update profile.');
          return;
        }
        authProfile.user_name = res.data.user_name;
        authProfile.phone = res.data.phone || '';
        localStorage.setItem('userName', authProfile.user_name);
        if (bannerName) bannerName.textContent = authProfile.user_name;
        syncAuthNavbar();
        showToast('Profile information updated!');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    if (miniAddressesEl) {
      const addrRes = await fetchUserAddresses();
      if (!addrRes.ok) {
        miniAddressesEl.innerHTML = `<p style="color:#b91c1c;font-size:13px;">${escapeHtml(addrRes.error || 'Unable to load addresses.')}</p>`;
      } else if (addrRes.data.length === 0) {
        miniAddressesEl.innerHTML = `<p style="color:#6b7280;font-size:13px;">No saved addresses yet. <a href="/customer/profile-addresses.html" style="color:#16a34a;font-weight:600;">Add one</a></p>`;
      } else {
        miniAddressesEl.innerHTML = addrRes.data
          .slice(0, 2)
          .map(
            (addr) => `
          <div class="address-box ${addr.is_default ? 'address-box--default' : ''}">
            <div>
              <div class="address-box__top">
                <span class="address-box__label">${escapeHtml(addr.address_label || 'Address')}</span>
                ${addr.is_default ? '<span class="default-pill">Default</span>' : ''}
              </div>
              <p class="address-box__text">${escapeHtml(addr.full_address)}<br />${escapeHtml(formatAddressLine(addr))}</p>
            </div>
          </div>
        `
          )
          .join('');
      }
    }

    if (miniOrdersEl) {
      const ordersRes = await fetchUserOrders();
      if (!ordersRes.ok) {
        miniOrdersEl.innerHTML = `<p style="color:#b91c1c;font-size:13px;">${escapeHtml(ordersRes.error || 'Unable to load orders.')}</p>`;
      } else if (ordersRes.data.length === 0) {
        miniOrdersEl.innerHTML = `<p style="color:#6b7280;font-size:13px;">You have not placed any orders yet.</p>`;
      } else {
        miniOrdersEl.innerHTML = ordersRes.data
          .slice(0, 3)
          .map(
            (order) => `
          <div class="order-mini-row">
            <div>
              <p class="order-mini-row__id">Order #${escapeHtml(order.order_code)}</p>
              <p class="order-mini-row__date">${escapeHtml(formatDisplayDateTime(order.order_date))}</p>
            </div>
            <span class="status-pill ${escapeHtml(getStatusPillClass(order.order_status))}">${escapeHtml(order.order_status)}</span>
          </div>
        `
          )
          .join('');
      }
    }
  }

  /* ==========================================================================
     PAGE 2: My Orders (profile-orders.html)
     ========================================================================== */
  if (profilePage === 'orders') {
    const listEl = document.getElementById('activeOrdersList');
    if (listEl) {
      listEl.innerHTML = `<p style="color:#6b7280;font-size:14px;">Loading active orders...</p>`;
      const ordersRes = await fetchUserOrders();
      if (!ordersRes.ok) {
        listEl.innerHTML = `<p style="color:#b91c1c;font-size:14px;">${escapeHtml(ordersRes.error || 'Unable to load active orders.')}</p>`;
      } else {
        const activeOrders = ordersRes.data.filter(
          (order) => !['Completed', 'Cancelled'].includes(order.order_status)
        );
        if (activeOrders.length === 0) {
          listEl.innerHTML = `<p style="color:#6b7280;font-size:14px;">No active orders right now. <a href="/customer/menu.html" style="color:#16a34a;font-weight:600;">Browse Menu</a></p>`;
        } else {
          listEl.innerHTML = activeOrders
            .map(
              (order) => `
              <article class="order-full-card">
                <div class="order-full-card__top">
                  <div>
                    <strong class="order-mini-row__id">Order #${escapeHtml(order.order_code)}</strong>
                    <p class="order-mini-row__date">Scheduled: ${escapeHtml(formatDisplayDateTime(order.delivery_date, order.delivery_time))}</p>
                  </div>
                  <span class="status-pill ${escapeHtml(getStatusPillClass(order.order_status))}">${escapeHtml(order.order_status)}</span>
                </div>
                <p class="order-full-card__items">${escapeHtml(order.items_summary)}</p>
                <div class="order-full-card__bottom">
                  <span class="order-full-card__total">${escapeHtml(formatRp(order.total_amount))}</span>
                  <div class="order-full-card__btns">
                    <a href="/customer/order-tracking.html?order=${encodeURIComponent(order.order_code)}" class="btn-green">Track Order</a>
                  </div>
                </div>
              </article>
            `
            )
            .join('');
        }
      }
    }
  }

  /* ==========================================================================
     PAGE 3: Order History (profile-history.html)
     ========================================================================== */
  if (profilePage === 'history') {
    const historyListEl = document.getElementById('historyList');
    if (historyListEl) {
      historyListEl.innerHTML = `<p style="color:#6b7280;font-size:14px;">Loading order history...</p>`;
      const ordersRes = await fetchUserOrders();
      if (!ordersRes.ok) {
        historyListEl.innerHTML = `<p style="color:#b91c1c;font-size:14px;">${escapeHtml(ordersRes.error || 'Unable to load order history.')}</p>`;
      } else {
        const pastOrders = ordersRes.data.filter((order) =>
          ['Completed', 'Cancelled'].includes(order.order_status)
        );
        if (pastOrders.length === 0) {
          historyListEl.innerHTML = `<p style="color:#6b7280;font-size:14px;">No completed or cancelled orders yet.</p>`;
        } else {
          historyListEl.innerHTML = pastOrders
            .map(
              (order) => `
              <article class="order-full-card">
                <div class="order-full-card__top">
                  <div>
                    <strong class="order-mini-row__id">Order #${escapeHtml(order.order_code)}</strong>
                    <p class="order-mini-row__date">${escapeHtml(formatDisplayDateTime(order.order_date))}</p>
                  </div>
                  <span class="status-pill ${escapeHtml(getStatusPillClass(order.order_status))}">${escapeHtml(order.order_status)}</span>
                </div>
                <p class="order-full-card__items">${escapeHtml(order.items_summary)}</p>
                <div class="order-full-card__bottom">
                  <span class="order-full-card__total">${escapeHtml(formatRp(order.total_amount))}</span>
                  <div class="order-full-card__btns">
                    <button type="button" class="btn-outline" data-reorder="${escapeHtml(order.order_code)}">Reorder</button>
                    <a href="/customer/order-success.html?order=${encodeURIComponent(order.order_code)}" class="btn-green">View Receipt</a>
                  </div>
                </div>
              </article>
            `
            )
            .join('');

          historyListEl.addEventListener('click', (e) => {
            const reorderBtn = e.target.closest('[data-reorder]');
            if (!reorderBtn) return;
            const code = reorderBtn.getAttribute('data-reorder');
            const selectedOrder = pastOrders.find((o) => o.order_code === code);
            if (!selectedOrder) return;

            const orderable = selectedOrder.line_items.filter(
              (li) =>
                li.record_status === 'Active' &&
                li.current_price !== null &&
                li.current_price > 0 &&
                li.stock > 0
            );
            if (orderable.length === 0) {
              showToast('None of the items in this order are currently available to reorder.');
              return;
            }

            const cart = loadCart({ seedIfEmpty: false });
            for (const li of orderable) {
              const targetQty = Math.min(
                li.stock,
                Math.max(li.minimum_order || 1, li.qty || 1)
              );
              const existing = cart.find((entry) => Number(entry.menu_id) === Number(li.menu_id));
              if (existing) {
                existing.qty = Math.min(li.stock, existing.qty + targetQty);
                existing.price = li.current_price;
                existing.stock = li.stock;
                existing.minimum_order = li.minimum_order;
              } else {
                cart.push({
                  menu_id: li.menu_id,
                  name: li.name,
                  description: li.description,
                  price: li.current_price,
                  qty: targetQty,
                  note: '',
                  image_url: li.image_url,
                  stock: li.stock,
                  minimum_order: li.minimum_order,
                });
              }
            }

            saveCart(cart);
            syncCartBadge();
            showToast('Order items added to your cart!');
            window.setTimeout(() => {
              window.location.href = '/customer/cart.html';
            }, 600);
          });
        }
      }
    }
  }

  /* ==========================================================================
     PAGE 4: Saved Addresses (profile-addresses.html)
     ========================================================================== */
  if (profilePage === 'addresses') {
    const addressListEl = document.getElementById('savedAddressesList');
    const addAddressForm = document.getElementById('addAddressForm');
    let addresses = [];

    function renderAddresses() {
      if (!addressListEl) return;
      if (addresses.length === 0) {
        addressListEl.innerHTML = `<p style="color:#6b7280;font-size:14px;">No saved addresses yet. Add your first delivery address below.</p>`;
        return;
      }
      addressListEl.innerHTML = addresses
        .map((addr) => {
          const safeId = escapeHtml(addr.address_id);
          return `
          <div class="address-box ${addr.is_default ? 'address-box--default' : ''}">
            <div>
              <div class="address-box__top">
                <span class="address-box__label">${escapeHtml(addr.address_label || 'Address')}</span>
                ${addr.is_default ? '<span class="default-pill">Default</span>' : ''}
              </div>
              <p class="address-box__text">${escapeHtml(addr.full_address)}<br />${escapeHtml(formatAddressLine(addr))}</p>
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
    }

    async function refreshAddresses() {
      const res = await fetchUserAddresses();
      if (!res.ok) {
        if (addressListEl) {
          addressListEl.innerHTML = `<p style="color:#b91c1c;font-size:14px;">${escapeHtml(res.error || 'Unable to load addresses.')}</p>`;
        }
        return;
      }
      addresses = res.data;
      renderAddresses();
    }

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
        await refreshAddresses();
        showToast('Default delivery address updated.');
        return;
      }

      const delBtn = e.target.closest('[data-delete-id]');
      if (delBtn) {
        const id = Number(delBtn.getAttribute('data-delete-id'));
        delBtn.disabled = true;
        const res = await deleteUserAddress(id);
        if (!res.ok) {
          showToast(res.error || 'Unable to delete address.');
          delBtn.disabled = false;
          return;
        }
        await refreshAddresses();
        showToast('Address removed.');
      }
    });

    addAddressForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = addAddressForm.querySelector('button[type="submit"]');
      const label = addAddressForm.addrLabel.value.trim();
      const street = addAddressForm.addrStreet.value.trim();
      const cityZip = addAddressForm.addrCity.value.trim();

      if (!label || !street || !cityZip) {
        showToast('Please fill all address fields.');
        return;
      }

      const { city, postal_code } = parseCityAndPostal(cityZip);
      if (submitBtn) submitBtn.disabled = true;
      try {
        const res = await createUserAddress({
          address_label: label,
          recipient_name: authProfile.user_name,
          phone: authProfile.phone,
          full_address: street,
          city,
          postal_code,
          is_default: addresses.length === 0,
        });
        if (!res.ok) {
          showToast(res.error || 'Unable to save address.');
          return;
        }
        addAddressForm.reset();
        await refreshAddresses();
        showToast(`Address "${label}" saved!`);
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    await refreshAddresses();
  }

  /* ==========================================================================
     PAGE 5: Security (profile-security.html)
     ========================================================================== */
  if (profilePage === 'security') {
    const passwordForm = document.getElementById('changePasswordForm');
    const logoutAllBtn = document.getElementById('securityLogoutBtn');

    passwordForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = passwordForm.querySelector('button[type="submit"]');
      const cur = passwordForm.currentPassword.value;
      const next = passwordForm.newPassword.value;
      const confirm = passwordForm.confirmPassword.value;

      if (!cur || !next || !confirm) {
        showToast('Please complete all password fields.');
        return;
      }
      if (next.length < 8 || !/[A-Za-z]/.test(next) || !/\d/.test(next)) {
        showToast('New password must be at least 8 characters and include letters and numbers.');
        return;
      }
      if (next !== confirm) {
        showToast('New passwords do not match.');
        return;
      }
      if (cur === next) {
        showToast('New password must be different from your current password.');
        return;
      }
      if (!supabase || !authProfile.email) {
        showToast('Authentication service is unavailable.');
        return;
      }

      if (submitBtn) submitBtn.disabled = true;
      try {
        const { error: verifyError } = await supabase.auth.signInWithPassword({
          email: authProfile.email,
          password: cur,
        });
        if (verifyError) {
          showToast('Current password is incorrect.');
          return;
        }

        const { error: updateError } = await supabase.auth.updateUser({ password: next });
        if (updateError) {
          showToast(updateError.message || 'Unable to update password.');
          return;
        }

        passwordForm.reset();
        showToast('Password updated successfully!');
      } catch (error) {
        console.error(error);
        showToast(error instanceof Error ? error.message : 'Unable to update password.');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    logoutAllBtn?.addEventListener('click', async () => {
      const res = await signOutUser({ redirectTo: '/customer/index.html' });
      if (!res.ok) {
        showToast(`Unable to log out: ${res.error?.message || 'Unknown error'}`);
      }
    });
  }
}

void initProfile();
