import {
  COD_MAX_AMOUNT,
  calculateTotals,
  formatRp,
  loadCart,
  loadCoupon,
  saveCart,
  saveCoupon,
} from './data/cartStore.js';
import {
  createOrderBundle,
  syncCartFromSupabase,
  validateCouponCode,
} from './data/supabaseStore.js';
import { requireAuth } from './lib/authGuard.js';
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

let cartItems = [];
let activeCoupon = loadCoupon();
let pendingCheckout = null;
let selectedMethod = '';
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

function showPaymentError(message) {
  if (paymentErrorEl) {
    paymentErrorEl.textContent = message;
    paymentErrorEl.hidden = false;
  }
  showToast(message);
}

function isCodEligible(totals, checkout) {
  const city = String(checkout?.address?.city || '').trim().toLowerCase();
  return totals.total <= COD_MAX_AMOUNT && city.includes('malang');
}

function updateCodAvailability(totals) {
  const codCard = document.querySelector('[data-method-card="COD"]');
  const codInput = codCard?.querySelector('input[type="radio"]');
  const codDesc = codCard?.querySelector('.method-card__desc');
  if (!codCard || !codInput) return;

  const eligible = isCodEligible(totals, pendingCheckout);
  codInput.disabled = !eligible;
  codCard.style.opacity = eligible ? '' : '0.55';
  if (codDesc) {
    codDesc.textContent = eligible
      ? `Pay cash on delivery (Kota Malang, max ${formatRp(COD_MAX_AMOUNT)})`
      : `COD unavailable (max ${formatRp(COD_MAX_AMOUNT)}, Kota Malang only)`;
  }

  if (!eligible && selectedMethod === 'COD') {
    codInput.checked = false;
    codCard.classList.remove('method-card--selected');
    selectedMethod = '';
    if (panelCod) panelCod.hidden = true;
  }
}

function renderSummary() {
  const totals = calculateTotals(cartItems, activeCoupon);
  const { totalItems, subtotal, deliveryFee, tax, discount, total } = totals;

  if (payTotalItemsEl) {
    payTotalItemsEl.textContent = `${totalItems} Item${totalItems === 1 ? '' : 's'}`;
  }
  if (paySubtotalEl) paySubtotalEl.textContent = formatRp(subtotal);
  if (payDeliveryEl) payDeliveryEl.textContent = formatRp(deliveryFee);
  if (payTaxEl) payTaxEl.textContent = formatRp(tax);
  if (payDiscountEl) {
    payDiscountEl.textContent = discount > 0 ? `- ${formatRp(discount)}` : '-';
  }
  if (payTotalEl) payTotalEl.textContent = formatRp(total);

  if (promoStatus) {
    promoStatus.textContent = activeCoupon
      ? `Applied: ${activeCoupon.label}`
      : 'Try: MOJO10, TUMPENG50, HEMAT25K, PROMO15';
  }
  if (promoInput && activeCoupon && !promoInput.value) {
    promoInput.value = activeCoupon.code;
  }

  updateCodAvailability(totals);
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
    if (!input.disabled) {
      updateMethodUI(input.value);
    }
  });
});

copyAccountBtn?.addEventListener('click', async () => {
  const rawNumber = (bankAccountNumber?.textContent || '0000-1111-2222-3333').replace(/[\s-]+/g, '');
  try {
    await navigator.clipboard.writeText(rawNumber);
    showToast('Account number copied!');
  } catch {
    showToast(`Account number: ${bankAccountNumber?.textContent || '0000-1111-2222-3333'}`);
  }
});

promoForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const code = (promoInput?.value || '').trim().toUpperCase();
  if (!code) {
    activeCoupon = null;
    saveCoupon('');
    if (pendingCheckout?.idempotency_key) {
      delete pendingCheckout.idempotency_key;
      localStorage.setItem('mojoPendingCheckout', JSON.stringify(pendingCheckout));
    }
    renderSummary();
    showToast('Promo code cleared.');
    return;
  }

  const { subtotal } = calculateTotals(cartItems, null);
  const res = await validateCouponCode(code, subtotal);
  if (!res.valid || !res.coupon) {
    showToast(res.error || 'Invalid promo code.');
    if (promoStatus) promoStatus.textContent = res.error || 'Invalid promo code.';
    return;
  }

  activeCoupon = res.coupon;
  saveCoupon(res.coupon);
  if (pendingCheckout?.idempotency_key) {
    delete pendingCheckout.idempotency_key;
    localStorage.setItem('mojoPendingCheckout', JSON.stringify(pendingCheckout));
  }
  renderSummary();
  showToast(`Promo code ${code} applied!`);
});

payNowBtn?.addEventListener('click', async () => {
  if (!selectedMethod) {
    showPaymentError('Please select a payment method first.');
    return;
  }

  if (cartItems.length === 0) {
    showPaymentError('Your cart is empty. Redirecting to Cart...');
    window.setTimeout(() => {
      window.location.replace('/customer/cart.html');
    }, 600);
    return;
  }

  if (
    !pendingCheckout?.address?.recipient_name ||
    !pendingCheckout?.address?.street_address ||
    !pendingCheckout?.delivery_date ||
    !pendingCheckout?.delivery_time
  ) {
    showPaymentError('Please complete your delivery address and schedule on Checkout first.');
    window.setTimeout(() => {
      window.location.replace('/customer/checkout.html');
    }, 800);
    return;
  }

  const totals = renderSummary();
  if (selectedMethod === 'COD' && !isCodEligible(totals, pendingCheckout)) {
    showPaymentError(
      `Cash on Delivery is only eligible for Kota Malang orders up to ${formatRp(COD_MAX_AMOUNT)}.`
    );
    return;
  }

  if (!pendingCheckout.idempotency_key) {
    pendingCheckout.idempotency_key = crypto?.randomUUID
      ? crypto.randomUUID()
      : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    try {
      localStorage.setItem('mojoPendingCheckout', JSON.stringify(pendingCheckout));
    } catch {
      // ignore
    }
  }

  payNowBtn.disabled = true;
  if (paymentErrorEl) paymentErrorEl.hidden = true;

  const result = await createOrderBundle({
    idempotencyKey: pendingCheckout.idempotency_key,
    addressId: pendingCheckout.address.address_id || null,
    checkout: pendingCheckout,
    paymentMethod: selectedMethod,
    items: cartItems,
    totals,
    couponCode: activeCoupon?.code || null,
  });

  if (!result.saved || !result.data) {
    showPaymentError(result.error || 'Unable to place your order. Please try again.');
    payNowBtn.disabled = false;
    return;
  }

  const pendingPayment = {
    ...result.data,
    payment_method: selectedMethod,
  };

  try {
    localStorage.setItem('mojoActivePayment', JSON.stringify(pendingPayment));
  } catch (error) {
    console.warn('Unable to save active payment locally.', error);
  }

  // Clear cart & pending checkout immediately so refreshing or pressing Back cannot create duplicates
  saveCart([]);
  saveCoupon('');
  try {
    localStorage.removeItem('mojoPendingCheckout');
  } catch {
    // ignore
  }
  syncCartBadge();

  if (selectedMethod === 'QRIS') {
    window.location.href = `/customer/payment-qris.html?order=${encodeURIComponent(pendingPayment.order_code)}`;
    return;
  }

  if (selectedMethod === 'BANK_TRANSFER') {
    window.location.href = `/customer/payment-bank.html?order=${encodeURIComponent(pendingPayment.order_code)}`;
    return;
  }

  window.location.href = `/customer/order-success.html?order=${encodeURIComponent(pendingPayment.order_code)}`;
});

async function initPaymentPage() {
  const profile = await requireAuth({ allowedRoles: ['customer', 'admin', 'courier'] });
  if (!profile) return;

  initNavbar({ onToast: showToast });

  cartItems = loadCart({ seedIfEmpty: false });
  const synced = await syncCartFromSupabase();
  cartItems = synced;
  activeCoupon = loadCoupon();

  if (cartItems.length === 0) {
    // Allow fallback ONLY if user just pressed Back to Payment Methods for an existing Pending order?
    // If cart is already cleared after order creation, send them cleanly to cart or approval
    window.location.replace('/customer/cart.html');
    return;
  }

  try {
    pendingCheckout = JSON.parse(localStorage.getItem('mojoPendingCheckout') || 'null');
  } catch {
    pendingCheckout = null;
  }

  if (
    !pendingCheckout?.address?.recipient_name ||
    !pendingCheckout?.address?.street_address ||
    !pendingCheckout?.delivery_date ||
    !pendingCheckout?.delivery_time
  ) {
    window.location.replace('/customer/checkout.html');
    return;
  }

  const totals = renderSummary();
  if (pendingCheckout.payment_method) {
    if (pendingCheckout.payment_method !== 'COD' || isCodEligible(totals, pendingCheckout)) {
      updateMethodUI(pendingCheckout.payment_method);
    }
  }
}

void initPaymentPage();
