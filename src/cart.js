import {
  calculateTotals,
  formatRp,
  loadCart,
  loadCoupon,
  saveCart,
  saveCoupon,
} from './data/cartStore.js';
import {
  saveCartToSupabase,
  syncCartFromSupabase,
  validateCouponCode,
} from './data/supabaseStore.js';
import { requireAuth } from './lib/authGuard.js';
import { escapeHtml, safeImageUrl } from './lib/sanitize.js';
import { initNavbar, syncCartBadge } from './navbar.js';

const cartListEl = document.getElementById('cartList');
const cartEmptyEl = document.getElementById('cartEmpty');
const cartSearchInput = document.getElementById('cartSearchInput');

const summaryTotalItemsEl = document.getElementById('summaryTotalItems');
const summarySubtotalEl = document.getElementById('summarySubtotal');
const summaryDeliveryEl = document.getElementById('summaryDelivery');
const summaryTaxEl = document.getElementById('summaryTax');
const summaryDiscountEl = document.getElementById('summaryDiscount');
const summaryTotalEl = document.getElementById('summaryTotal');
const promoForm = document.getElementById('promoForm');
const promoInput = document.getElementById('promoInput');
const promoStatus = document.getElementById('promoStatus');
const checkoutBtn = document.getElementById('checkoutBtn');
const toastEl = document.getElementById('actionToast');

let cartItems = [];
let activeCoupon = loadCoupon();
let searchQuery = '';
let openNoteMenuId = null;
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

function invalidatePendingCheckoutIdempotency() {
  try {
    const raw = localStorage.getItem('mojoPendingCheckout');
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.idempotency_key) {
      delete parsed.idempotency_key;
      localStorage.setItem('mojoPendingCheckout', JSON.stringify(parsed));
    }
  } catch {
    // ignore storage errors
  }
}

function renderSummary() {
  const { totalItems, subtotal, deliveryFee, tax, discount, total } =
    calculateTotals(cartItems, activeCoupon);

  if (summaryTotalItemsEl) {
    summaryTotalItemsEl.textContent = `${totalItems} Item${totalItems === 1 ? '' : 's'}`;
  }
  if (summarySubtotalEl) summarySubtotalEl.textContent = formatRp(subtotal);
  if (summaryDeliveryEl) summaryDeliveryEl.textContent = formatRp(deliveryFee);
  if (summaryTaxEl) summaryTaxEl.textContent = formatRp(tax);
  if (summaryDiscountEl) {
    summaryDiscountEl.textContent = discount > 0 ? `- ${formatRp(discount)}` : '-';
  }
  if (summaryTotalEl) summaryTotalEl.textContent = formatRp(total);

  const isEmpty = cartItems.length === 0;
  if (checkoutBtn) {
    checkoutBtn.classList.toggle('btn-checkout--disabled', isEmpty);
    checkoutBtn.setAttribute('aria-disabled', String(isEmpty));
    checkoutBtn.tabIndex = isEmpty ? -1 : 0;
  }

  if (promoStatus) {
    if (activeCoupon && subtotal > 0 && subtotal < Number(activeCoupon.minimum_purchase || 0)) {
      promoStatus.textContent = `${activeCoupon.code} requires minimum subtotal ${formatRp(activeCoupon.minimum_purchase)}.`;
    } else if (activeCoupon) {
      promoStatus.textContent = `Applied: ${activeCoupon.label}`;
    } else {
      promoStatus.textContent = 'Try: MOJO10, TUMPENG50, HEMAT25K, PROMO15';
    }
  }
  if (promoInput && activeCoupon && !promoInput.value) {
    promoInput.value = activeCoupon.code;
  }

  syncCartBadge();
}

function renderCart() {
  const q = searchQuery.trim().toLowerCase();
  const visibleItems = cartItems.filter(
    (item) =>
      !q ||
      item.name.toLowerCase().includes(q) ||
      (item.description || '').toLowerCase().includes(q)
  );

  if (!cartListEl || !cartEmptyEl) return;

  if (cartItems.length === 0) {
    cartListEl.innerHTML = '';
    cartEmptyEl.hidden = false;
    renderSummary();
    return;
  }

  cartEmptyEl.hidden = true;

  if (visibleItems.length === 0) {
    cartListEl.innerHTML = `<p style="padding:24px;color:#6b7280;text-align:center;">No cart items match "${escapeHtml(searchQuery)}".</p>`;
    renderSummary();
    return;
  }

  cartListEl.innerHTML = visibleItems
    .map((item) => {
      const safeId = escapeHtml(item.menu_id);
      const safeName = escapeHtml(item.name);
      const safeDesc = escapeHtml(item.description);
      const safeImg = escapeHtml(safeImageUrl(item.image_url));
      const safeNote = escapeHtml(item.note || '');
      const safeQty = escapeHtml(item.qty);
      const minOrder = Math.max(1, Number(item.minimum_order) || 1);
      const minHint =
        minOrder > 1
          ? `<p class="cart-item__note-tag" style="color:#6b7280;">Min. order: ${escapeHtml(minOrder)} portions</p>`
          : '';
      return `
      <article class="cart-item" data-menu-id="${safeId}">
        <div class="cart-item__main">
          <img src="${safeImg}" alt="${safeName}" class="cart-item__thumb" width="72" height="72" />
          <div class="cart-item__info">
            <h2 class="cart-item__name">${safeName}</h2>
            <p class="cart-item__desc">${safeDesc}</p>
            ${minHint}
            ${item.note ? `<p class="cart-item__note-tag">Note: ${safeNote}</p>` : ''}
          </div>
          <div class="cart-item__right">
            <span class="cart-item__price">${escapeHtml(formatRp(item.price))},-</span>
            <div class="cart-item__controls">
              <button type="button" class="icon-action-btn" data-action="remove" data-id="${safeId}" aria-label="Remove ${safeName}" title="Remove item">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <path d="M3 6h18M8 6V4h8v2m-9 0v14a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </button>
              <span class="control-sep" aria-hidden="true"></span>
              <button type="button" class="icon-action-btn icon-action-btn--note" data-action="toggle-note" data-id="${safeId}" aria-label="Add note for ${safeName}" title="Add note">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <path d="M4 4h16v16H4V4zm4 4h8M8 12h8M8 16h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                </svg>
              </button>
              <div class="qty-control">
                <button type="button" class="qty-btn" data-action="dec" data-id="${safeId}" aria-label="Decrease quantity">&minus;</button>
                <span class="qty-value">${safeQty}</span>
                <button type="button" class="qty-btn" data-action="inc" data-id="${safeId}" aria-label="Increase quantity">+</button>
              </div>
            </div>
          </div>
        </div>
        <div class="cart-item__note-editor" ${openNoteMenuId === item.menu_id ? '' : 'hidden'}>
          <input type="text" class="cart-item__note-input" data-note-input="${safeId}" value="${safeNote}" placeholder="Add note (e.g. extra sambal, less spicy)..." />
          <button type="button" class="cart-item__note-save" data-action="save-note" data-id="${safeId}">Save</button>
        </div>
      </article>
    `;
    })
    .join('');

  renderSummary();
}

cartListEl?.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.getAttribute('data-action');
  const id = Number(btn.getAttribute('data-id'));
  const idx = cartItems.findIndex((item) => item.menu_id === id);
  if (idx === -1) return;

  const target = cartItems[idx];
  const minOrder = Math.max(1, Number(target.minimum_order) || 1);

  if (action === 'inc') {
    if (target.stock !== null && target.stock !== undefined && target.qty >= target.stock) {
      showToast(`Maximum daily capacity (${target.stock}) reached for "${target.name}".`);
      return;
    }
    target.qty += 1;
  } else if (action === 'dec') {
    if (target.qty > minOrder) {
      target.qty -= 1;
    } else {
      const removed = target.name;
      cartItems.splice(idx, 1);
      showToast(
        minOrder > 1
          ? `Removed "${removed}" (minimum order is ${minOrder}).`
          : `Removed "${removed}" from cart.`
      );
    }
  } else if (action === 'remove') {
    const removed = target.name;
    cartItems.splice(idx, 1);
    showToast(`Removed "${removed}" from cart.`);
  } else if (action === 'toggle-note') {
    openNoteMenuId = openNoteMenuId === id ? null : id;
    renderCart();
    return;
  } else if (action === 'save-note') {
    const input = cartListEl.querySelector(`[data-note-input="${id}"]`);
    target.note = (input?.value || '').trim();
    openNoteMenuId = null;
    showToast('Item note saved.');
  }

  saveCart(cartItems);
  invalidatePendingCheckoutIdempotency();
  void saveCartToSupabase(cartItems);
  renderCart();
});

cartSearchInput?.addEventListener('input', () => {
  searchQuery = cartSearchInput.value;
  renderCart();
});

promoForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const code = (promoInput?.value || '').trim().toUpperCase();
  if (!code) {
    activeCoupon = null;
    saveCoupon('');
    invalidatePendingCheckoutIdempotency();
    renderSummary();
    showToast('Promo code cleared.');
    return;
  }

  if (cartItems.length === 0) {
    showToast('Add catering items before applying a promo code.');
    return;
  }

  const { subtotal } = calculateTotals(cartItems, null);
  const result = await validateCouponCode(code, subtotal);
  if (!result.valid || !result.coupon) {
    showToast(result.error || 'Invalid promo code.');
    if (promoStatus) promoStatus.textContent = result.error || 'Invalid promo code.';
    return;
  }

  activeCoupon = result.coupon;
  saveCoupon(result.coupon);
  invalidatePendingCheckoutIdempotency();
  renderSummary();
  showToast(`Promo code ${code} applied!`);
});

checkoutBtn?.addEventListener('click', (event) => {
  if (cartItems.length === 0) {
    event.preventDefault();
    showToast('Your cart is empty. Add items before checking out.');
  }
});

async function initCartPage() {
  const profile = await requireAuth({ allowedRoles: ['customer', 'admin', 'courier'] });
  if (!profile) return;

  initNavbar({ onToast: showToast });
  cartItems = loadCart({ seedIfEmpty: false });
  renderCart();

  const syncedItems = await syncCartFromSupabase();
  cartItems = syncedItems;
  renderCart();
}

void initCartPage();
