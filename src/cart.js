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

let cartItems = loadCart({ seedIfEmpty: false });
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
  }, 2500);
}

initNavbar({ onToast: showToast });

function invalidatePendingCheckoutKey() {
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
  const preCheck = calculateTotals(cartItems, null);
  if (
    activeCoupon &&
    preCheck.subtotal < Math.max(0, Number(activeCoupon.minimum_purchase) || 0)
  ) {
    const removedCode = activeCoupon.code;
    activeCoupon = null;
    saveCoupon('');
    if (promoInput) promoInput.value = '';
    if (cartItems.length > 0) {
      showToast(`Promo ${removedCode} removed: cart subtotal is below minimum purchase.`);
    }
  }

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

  if (checkoutBtn) {
    const isEmpty = cartItems.length === 0;
    checkoutBtn.classList.toggle('btn-checkout--disabled', isEmpty);
    if (isEmpty) {
      checkoutBtn.setAttribute('aria-disabled', 'true');
      checkoutBtn.setAttribute('tabindex', '-1');
    } else {
      checkoutBtn.removeAttribute('aria-disabled');
      checkoutBtn.removeAttribute('tabindex');
    }
  }

  if (promoStatus) {
    promoStatus.textContent = activeCoupon
      ? `Applied: ${activeCoupon.label}`
      : 'Try: MOJO10 or TUMPENG50';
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
      item.description.toLowerCase().includes(q)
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
      return `
      <article class="cart-item" data-menu-id="${safeId}">
        <div class="cart-item__main">
          <img src="${safeImg}" alt="${safeName}" class="cart-item__thumb" width="72" height="72" />
          <div class="cart-item__info">
            <h2 class="cart-item__name">${safeName}</h2>
            <p class="cart-item__desc">${safeDesc}</p>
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
  const idx = cartItems.findIndex((item) => Number(item.menu_id) === id);
  if (idx === -1) return;

  if (action === 'inc') {
    const stock = cartItems[idx].stock;
    if (stock !== null && stock !== undefined && cartItems[idx].qty + 1 > stock) {
      showToast(`Only ${stock} available in stock for "${cartItems[idx].name}".`);
      return;
    }
    cartItems[idx].qty += 1;
  } else if (action === 'dec') {
    const minOrder = Math.max(1, Number(cartItems[idx].minimum_order) || 1);
    if (cartItems[idx].qty > minOrder) {
      cartItems[idx].qty -= 1;
    } else {
      const removed = cartItems[idx].name;
      cartItems.splice(idx, 1);
      showToast(`Removed "${removed}" from cart.`);
    }
  } else if (action === 'remove') {
    const removed = cartItems[idx].name;
    cartItems.splice(idx, 1);
    showToast(`Removed "${removed}" from cart.`);
  } else if (action === 'toggle-note') {
    openNoteMenuId = openNoteMenuId === id ? null : id;
    renderCart();
    return;
  } else if (action === 'save-note') {
    const input = cartListEl.querySelector(`[data-note-input="${id}"]`);
    cartItems[idx].note = (input?.value || '').trim();
    openNoteMenuId = null;
    showToast('Item note saved.');
  }

  invalidatePendingCheckoutKey();
  saveCart(cartItems);
  void saveCartToSupabase(cartItems);
  renderCart();
});

cartSearchInput?.addEventListener('input', () => {
  searchQuery = cartSearchInput.value;
  renderCart();
});

checkoutBtn?.addEventListener('click', (event) => {
  if (cartItems.length === 0) {
    event.preventDefault();
    showToast('Your cart is empty. Add items from the menu first.');
  }
});

promoForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const code = (promoInput?.value || '').trim().toUpperCase();
  if (!code) {
    activeCoupon = null;
    saveCoupon('');
    renderSummary();
    showToast('Promo code cleared.');
    return;
  }

  const { subtotal } = calculateTotals(cartItems, null);
  const submitBtn = promoForm.querySelector('button[type="submit"]');
  if (submitBtn) submitBtn.disabled = true;
  try {
    const res = await validateCouponCode(code, subtotal);
    if (!res.valid || !res.coupon) {
      showToast(res.message || 'Invalid promo code.');
      return;
    }
    activeCoupon = res.coupon;
    saveCoupon(res.coupon);
    renderSummary();
    showToast(res.message || `Promo code ${code} applied!`);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
});

renderCart();

void syncCartFromSupabase().then((syncedItems) => {
  cartItems = syncedItems;
  renderCart();
});
