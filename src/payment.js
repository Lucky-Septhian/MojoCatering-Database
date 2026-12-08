import {
  calculateTotals,
  formatRp,
  loadCart,
  loadCoupon,
  saveCart,
  saveCoupon,
} from './data/cartStore.js';
import {
  createOrderBundle,
  saveCartToSupabase,
  syncCartFromSupabase,
  validateCouponCode,
} from './data/supabaseStore.js';
import { initNavbar, syncCartBadge } from './navbar.js';

const methodCards = Array.from(document.querySelectorAll('[data-method-card]'));
const methodInputs = Array.from(document.querySelectorAll('input[name="payment_method"]'));
const panelBankTransfer = document.getElementById('panelBankTransfer');
const panelCod = document.getElementById('panelCod');
const copyAccountBtn = document.getElementById('copyAccountBtn');
const bankAccountNumber = document.getElementById('bankAccountNumber');

const payTotalItemsEl = document.getElementById('payTotalItems');
const paySubtotalEl = document.getElementById('paySubtotal');
const payDeliveryEl = document.getElementById('payDelivery');
const payTaxEl = document.getElementById('payTax');
const payDiscountEl = document.getElementById('payDiscount');
const payTotalEl = document.getElementById('payTotal');
const promoForm = document.getElementById('promoForm');
const promoInput = document.getElementById('promoInput');
const promoStatus = document.getElementById('promoStatus');
const paymentErrorEl = document.getElementById('paymentError');
const payNowBtn = document.getElementById('payNowBtn');

const toastEl = document.getElementById('actionToast');

let cartItems = loadCart({ seedIfEmpty: false });
let activeCoupon = loadCoupon();
let selectedMethod = '';
let toastTimer = null;

function readStoredJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

let pendingCheckout = readStoredJson('mojoPendingCheckout');
let existingActiveOrder = readStoredJson('mojoActivePayment');
if (existingActiveOrder && existingActiveOrder.order_status !== 'Pending') {
  existingActiveOrder = null;
}

function showToast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('toast--visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('toast--visible');
  }, 2500);
}

function showPaymentError(message) {
  if (!paymentErrorEl) return;
  paymentErrorEl.textContent = message;
  paymentErrorEl.hidden = false;
}

initNavbar({ onToast: showToast });

function getEffectiveItems() {
  if (cartItems.length > 0) return cartItems;
  if (existingActiveOrder && Array.isArray(existingActiveOrder.items)) {
    return existingActiveOrder.items.map((item) => ({
      menu_id: Number(item.menu_id),
      name: item.name,
      price: Number(item.price ?? item.unit_price),
      qty: Number(item.qty ?? item.quantity),
      note: item.note || '',
    }));
  }
  return [];
}

function renderSummary() {
  const effectiveItems = getEffectiveItems();
  const hasPendingOrder = Boolean(existingActiveOrder?.db_order_id || existingActiveOrder?.order_code);
  const hasCheckoutDetails = Boolean(
    pendingCheckout?.is_custom &&
      pendingCheckout?.address?.recipient_name &&
      pendingCheckout?.address?.street_address
  );

  const preCheck = calculateTotals(effectiveItems, null);
  if (
    activeCoupon &&
    preCheck.subtotal < Math.max(0, Number(activeCoupon.minimum_purchase) || 0)
  ) {
    activeCoupon = null;
    saveCoupon('');
    if (promoInput) promoInput.value = '';
  }

  const totals =
    cartItems.length === 0 && hasPendingOrder && existingActiveOrder?.totals
      ? existingActiveOrder.totals
      : calculateTotals(effectiveItems, activeCoupon);

  if (payTotalItemsEl) {
    payTotalItemsEl.textContent = `${totals.totalItems} Item${totals.totalItems === 1 ? '' : 's'}`;
  }
  if (paySubtotalEl) paySubtotalEl.textContent = formatRp(totals.subtotal);
  if (payDeliveryEl) payDeliveryEl.textContent = formatRp(totals.deliveryFee);
  if (payTaxEl) payTaxEl.textContent = formatRp(totals.tax);
  if (payDiscountEl) {
    payDiscountEl.textContent = totals.discount > 0 ? `- ${formatRp(totals.discount)}` : '-';
  }
  if (payTotalEl) payTotalEl.textContent = formatRp(totals.total);

  if (promoStatus) {
    promoStatus.textContent = activeCoupon
      ? `Applied: ${activeCoupon.label}`
      : 'Try: MOJO10 or TUMPENG50';
  }
  if (promoInput && activeCoupon && !promoInput.value) {
    promoInput.value = activeCoupon.code;
  }

  if (payNowBtn) {
    if (effectiveItems.length === 0) {
      payNowBtn.disabled = true;
      showPaymentError('Your cart is empty. Please add items and complete checkout first.');
    } else if (!hasCheckoutDetails && !hasPendingOrder) {
      payNowBtn.disabled = false;
      showPaymentError('Please complete your delivery address and schedule in Checkout before paying.');
    } else {
      payNowBtn.disabled = false;
      if (paymentErrorEl) paymentErrorEl.hidden = true;
    }
  }

  return totals;
}

function updateMethodUI(method) {
  selectedMethod = method;

  methodCards.forEach((card) => {
    const isMatch = card.getAttribute('data-method-card') === method;
    card.classList.toggle('method-card--selected', isMatch);
    const radio = card.querySelector('input[type="radio"]');
    if (radio) radio.checked = isMatch;
  });

  if (panelBankTransfer) panelBankTransfer.hidden = method !== 'BANK_TRANSFER';
  if (panelCod) panelCod.hidden = method !== 'COD';
  if (paymentErrorEl) paymentErrorEl.hidden = true;
}

methodInputs.forEach((input) => {
  input.addEventListener('change', () => {
    updateMethodUI(input.value);
  });
});

if (pendingCheckout?.payment_method) {
  updateMethodUI(pendingCheckout.payment_method);
} else if (existingActiveOrder?.payment_method) {
  updateMethodUI(existingActiveOrder.payment_method);
}

copyAccountBtn?.addEventListener('click', async () => {
  const rawNumber = (bankAccountNumber?.textContent || '0000-1111-2222-3333').replace(/[\s-]+/g, '');
  try {
    await navigator.clipboard.writeText(rawNumber);
    showToast('Account number 0000-1111-2222-3333 copied!');
  } catch {
    showToast('Account number: 0000-1111-2222-3333');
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

  const effectiveItems = getEffectiveItems();
  const { subtotal } = calculateTotals(effectiveItems, null);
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

payNowBtn?.addEventListener('click', async () => {
  pendingCheckout = readStoredJson('mojoPendingCheckout');
  const effectiveItems = getEffectiveItems();
  const hasPendingOrder = Boolean(existingActiveOrder?.db_order_id || existingActiveOrder?.order_code);
  const hasExplicitCheckout = Boolean(
    pendingCheckout?.is_custom &&
      pendingCheckout?.address?.recipient_name &&
      pendingCheckout?.address?.street_address
  );

  if (effectiveItems.length === 0) {
    showPaymentError('Your cart is empty. Please return to the menu first.');
    return;
  }
  if (!hasExplicitCheckout && !hasPendingOrder) {
    showPaymentError('Delivery details are missing. Redirecting to Checkout...');
    window.setTimeout(() => {
      window.location.href = '/customer/checkout.html';
    }, 900);
    return;
  }
  if (!selectedMethod) {
    showPaymentError('Please select a payment method first.');
    return;
  }

  const checkoutSource = hasExplicitCheckout ? pendingCheckout : existingActiveOrder;
  const idempotencyKey =
    pendingCheckout?.idempotency_key ||
    existingActiveOrder?.idempotency_key ||
    `IDEM-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const totals = renderSummary();
  const orderCode =
    existingActiveOrder?.order_code ||
    `ORD-${Date.now()}`;

  payNowBtn.disabled = true;
  const result = await createOrderBundle({
    orderCode,
    idempotencyKey,
    checkout: checkoutSource,
    paymentMethod: selectedMethod,
    items: effectiveItems,
    totals,
    couponCode: activeCoupon?.code || existingActiveOrder?.coupon_code || null,
  });

  if (!result.saved || !result.data) {
    showPaymentError(result.error || 'Unable to save this order. Please try again.');
    payNowBtn.disabled = false;
    return;
  }

  const activePaymentPayload = {
    ...result.data,
    payment_method: selectedMethod,
    idempotency_key: idempotencyKey,
    created_at: result.data.created_at || new Date().toISOString(),
  };

  try {
    localStorage.setItem('mojoActivePayment', JSON.stringify(activePaymentPayload));
    if (pendingCheckout) {
      localStorage.setItem(
        'mojoPendingCheckout',
        JSON.stringify({ ...pendingCheckout, idempotency_key: idempotencyKey })
      );
    }
  } catch (error) {
    console.warn('Unable to save active payment locally.', error);
    showPaymentError('The order was saved, but payment details could not be stored on this device.');
    payNowBtn.disabled = false;
    return;
  }

  // Clear cart once order is created so returning/re-paying does not leave stale cart items
  saveCart([]);
  saveCoupon('');
  void saveCartToSupabase([]);
  syncCartBadge();

  if (selectedMethod === 'QRIS') {
    window.location.href = '/customer/payment-qris.html';
    return;
  }

  if (selectedMethod === 'BANK_TRANSFER') {
    window.location.href = '/customer/payment-bank.html';
    return;
  }

  // Cash on Delivery: clear pending checkout and go to confirmation
  localStorage.removeItem('mojoPendingCheckout');
  if (result.source === 'local') {
    showToast('Order saved on this device. Sign in to sync it with Supabase.');
  }
  window.location.href = `/customer/order-success.html?order=${encodeURIComponent(activePaymentPayload.order_code)}`;
});

renderSummary();

void syncCartFromSupabase().then((syncedItems) => {
  cartItems = syncedItems;
  renderSummary();
});
