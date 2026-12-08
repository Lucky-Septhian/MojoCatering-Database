import { DEFAULT_SAMPLE_CART, formatRp, saveCart } from './data/cartStore.js';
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

/* ==========================================================================
   Shared Profile Data Helpers (localStorage)
   ========================================================================== */
const DEFAULT_PROFILE = {
  full_name: 'Budi Santoso',
  email: 'budi.santoso@example.com',
  phone: '0812-0000-0001',
};

const DEFAULT_ADDRESSES = [
  {
    address_id: 1,
    label: 'Home',
    street: 'Jl. Melati No. 10, Blok A',
    city_zip: 'Malang, East Java 65112',
    is_default: true,
  },
  {
    address_id: 2,
    label: 'Office',
    street: 'Jl. Anggrek No. 25, Kav. 3',
    city_zip: 'Malang, East Java 65141',
    is_default: false,
  },
];

const SAMPLE_PAST_ORDERS = [
  {
    order_code: 'ORD-DEMO-001',
    date: 'Today, 12:30 PM',
    items: 'Tumpeng Nusantara Packages (1), Nasi Kuning Box (5), Sate Komoh (2)',
    total: 913000,
    status: 'Completed',
  },
  {
    order_code: 'ORD-DEMO-002',
    date: 'Oct 12, 18:45 PM',
    items: 'Mini Tumpeng Personal (10), Galantine (4), Pastel Tutup (4)',
    total: 1170000,
    status: 'Completed',
  },
  {
    order_code: 'ORD-DEMO-003',
    date: 'Sep 04, 10:15 AM',
    items: 'Nasi Kuning Box (25), Ayam Bumbu Rujak (5)',
    total: 1250000,
    status: 'Completed',
  },
];

function loadProfile() {
  try {
    const raw = JSON.parse(localStorage.getItem('mojoProfile') || 'null');
    if (raw && typeof raw === 'object') {
      return { ...DEFAULT_PROFILE, ...raw };
    }
  } catch {
    // ignore
  }
  const storedName = (localStorage.getItem('userName') || '').trim();
  return {
    ...DEFAULT_PROFILE,
    ...(storedName ? { full_name: storedName } : {}),
  };
}

function loadAddresses() {
  try {
    const raw = JSON.parse(localStorage.getItem('mojoAddresses') || 'null');
    if (Array.isArray(raw) && raw.length > 0) return raw;
  } catch {
    // ignore
  }
  return [...DEFAULT_ADDRESSES];
}

function saveAddresses(addresses) {
  localStorage.setItem('mojoAddresses', JSON.stringify(addresses));
}

async function initProfile() {
  const authProfile = await requireAuth({ allowedRoles: ['customer', 'admin', 'courier'] });
  if (!authProfile) return;

  const { syncAuthNavbar } = initNavbar({ onToast: showToast });

  function saveProfile(profile) {
    localStorage.setItem('mojoProfile', JSON.stringify(profile));
    localStorage.setItem('userName', profile.full_name || authProfile.user_name || DEFAULT_PROFILE.full_name);
    syncAuthNavbar();
  }

/* ==========================================================================
   PAGE 1: Profile Overview (profile.html)
   ========================================================================== */
if (profilePage === 'profile') {
  const profile = {
    ...loadProfile(),
    full_name: authProfile.user_name || loadProfile().full_name,
    email: authProfile.email || loadProfile().email,
    phone: authProfile.phone || loadProfile().phone,
  };
  const bannerName = document.getElementById('profileBannerName');
  const fullNameInput = document.getElementById('profileFullName');
  const emailInput = document.getElementById('profileEmail');
  const phoneInput = document.getElementById('profilePhone');
  const personalForm = document.getElementById('personalInfoForm');
  const miniAddressesEl = document.getElementById('miniAddresses');

  if (bannerName) bannerName.textContent = profile.full_name;
  if (fullNameInput) fullNameInput.value = profile.full_name;
  if (emailInput) emailInput.value = profile.email;
  if (phoneInput) phoneInput.value = profile.phone;

  personalForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const updated = {
      full_name: fullNameInput.value.trim() || DEFAULT_PROFILE.full_name,
      email: emailInput.value.trim() || DEFAULT_PROFILE.email,
      phone: phoneInput.value.trim() || DEFAULT_PROFILE.phone,
    };
    saveProfile(updated);
    if (bannerName) bannerName.textContent = updated.full_name;
    showToast('Profile information updated!');
  });

  if (miniAddressesEl) {
    const addrs = loadAddresses().slice(0, 2);
    miniAddressesEl.innerHTML = addrs
      .map(
        (addr) => `
        <div class="address-box ${addr.is_default ? 'address-box--default' : ''}">
          <div>
            <div class="address-box__top">
              <span class="address-box__label">${escapeHtml(addr.label)}</span>
              ${addr.is_default ? '<span class="default-pill">Default</span>' : ''}
            </div>
            <p class="address-box__text">${escapeHtml(addr.street)}<br />${escapeHtml(addr.city_zip)}</p>
          </div>
        </div>
      `
      )
      .join('');
  }
}

/* ==========================================================================
   PAGE 2: My Orders (profile-orders.html)
   ========================================================================== */
if (profilePage === 'orders') {
  const listEl = document.getElementById('activeOrdersList');
  let activeOrder = null;
  try {
    activeOrder = JSON.parse(localStorage.getItem('mojoActivePayment') || 'null');
  } catch {
    activeOrder = null;
  }

  const ordersToShow = [
    {
      order_code: activeOrder?.order_code || 'ORD-DEMO-001',
      date: 'April 29, 2026 at 12:00 PM',
      items: 'Tumpeng Nusantara Packages (1), Nasi Kuning Box (5), Sate Komoh (2)',
      total: activeOrder?.totals?.total || 913000,
      status: 'On Delivery',
      statusClass: 'status-pill--delivery',
    },
    {
      order_code: 'ORD-DEMO-004',
      date: 'May 02, 2026 at 09:00 AM',
      items: 'Mini Tumpeng Personal (15), Pastel Tutup (6)',
      total: 1455000,
      status: 'Preparing',
      statusClass: 'status-pill--preparing',
    },
  ];

  if (listEl) {
    listEl.innerHTML = ordersToShow
      .map(
        (order) => `
        <article class="order-full-card">
          <div class="order-full-card__top">
            <div>
              <strong class="order-mini-row__id">Order #${escapeHtml(order.order_code)}</strong>
              <p class="order-mini-row__date">Scheduled: ${escapeHtml(order.date)}</p>
            </div>
            <span class="status-pill ${escapeHtml(order.statusClass)}">${escapeHtml(order.status)}</span>
          </div>
          <p class="order-full-card__items">${escapeHtml(order.items)}</p>
          <div class="order-full-card__bottom">
            <span class="order-full-card__total">${escapeHtml(formatRp(order.total))}</span>
            <div class="order-full-card__btns">
              <a href="/customer/order-tracking.html" class="btn-green">Track Order</a>
            </div>
          </div>
        </article>
      `
      )
      .join('');
  }
}

/* ==========================================================================
   PAGE 3: Order History (profile-history.html)
   ========================================================================== */
if (profilePage === 'history') {
  const historyListEl = document.getElementById('historyList');
  if (historyListEl) {
    historyListEl.innerHTML = SAMPLE_PAST_ORDERS.map(
      (order) => `
      <article class="order-full-card">
        <div class="order-full-card__top">
          <div>
            <strong class="order-mini-row__id">Order #${escapeHtml(order.order_code)}</strong>
            <p class="order-mini-row__date">${escapeHtml(order.date)}</p>
          </div>
          <span class="status-pill status-pill--completed">${escapeHtml(order.status)}</span>
        </div>
        <p class="order-full-card__items">${escapeHtml(order.items)}</p>
        <div class="order-full-card__bottom">
          <span class="order-full-card__total">${escapeHtml(formatRp(order.total))}</span>
          <div class="order-full-card__btns">
            <button type="button" class="btn-outline" data-reorder="${escapeHtml(order.order_code)}">Reorder</button>
            <a href="/customer/order-success.html" class="btn-green">View Receipt</a>
          </div>
        </div>
      </article>
    `
    ).join('');

    historyListEl.addEventListener('click', (e) => {
      const reorderBtn = e.target.closest('[data-reorder]');
      if (!reorderBtn) return;
      saveCart(DEFAULT_SAMPLE_CART);
      syncCartBadge();
      showToast('Items added back to your cart!');
      window.setTimeout(() => {
        window.location.href = '/customer/cart.html';
      }, 700);
    });
  }
}

/* ==========================================================================
   PAGE 4: Saved Addresses (profile-addresses.html)
   ========================================================================== */
if (profilePage === 'addresses') {
  const addressListEl = document.getElementById('savedAddressesList');
  const addAddressForm = document.getElementById('addAddressForm');
  let addresses = loadAddresses();

  function renderAddresses() {
    if (!addressListEl) return;
    addressListEl.innerHTML = addresses
      .map(
        (addr) => {
          const safeId = escapeHtml(addr.address_id);
          return `
        <div class="address-box ${addr.is_default ? 'address-box--default' : ''}">
          <div>
            <div class="address-box__top">
              <span class="address-box__label">${escapeHtml(addr.label)}</span>
              ${addr.is_default ? '<span class="default-pill">Default</span>' : ''}
            </div>
            <p class="address-box__text">${escapeHtml(addr.street)}<br />${escapeHtml(addr.city_zip)}</p>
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
        }
      )
      .join('');
  }

  addressListEl?.addEventListener('click', (e) => {
    const defBtn = e.target.closest('[data-default-id]');
    if (defBtn) {
      const id = Number(defBtn.getAttribute('data-default-id'));
      addresses = addresses.map((a) => ({ ...a, is_default: a.address_id === id }));
      saveAddresses(addresses);
      renderAddresses();
      showToast('Default delivery address updated.');
      return;
    }

    const delBtn = e.target.closest('[data-delete-id]');
    if (delBtn) {
      const id = Number(delBtn.getAttribute('data-delete-id'));
      addresses = addresses.filter((a) => a.address_id !== id);
      if (addresses.length > 0 && !addresses.some((a) => a.is_default)) {
        addresses[0].is_default = true;
      }
      saveAddresses(addresses);
      renderAddresses();
      showToast('Address removed.');
    }
  });

  addAddressForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const label = addAddressForm.addrLabel.value.trim();
    const street = addAddressForm.addrStreet.value.trim();
    const city_zip = addAddressForm.addrCity.value.trim();
    if (!label || !street || !city_zip) {
      showToast('Please fill all address fields.');
      return;
    }
    addresses.push({
      address_id: Date.now(),
      label,
      street,
      city_zip,
      is_default: addresses.length === 0,
    });
    saveAddresses(addresses);
    addAddressForm.reset();
    renderAddresses();
    showToast(`Address "${label}" saved!`);
  });

  renderAddresses();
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
