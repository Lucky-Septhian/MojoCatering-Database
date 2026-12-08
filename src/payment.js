import {
  COUPONS,
  calculateTotals,
  formatRp,
  loadCart,
  loadCoupon,
  saveCart,
  saveCoupon,
} from './data/cartStore.js';
import { initNavbar, syncCartBadge } from './navbar.js';
import { createOrderBundle, getDefaultCheckoutDetails } from './data/supabaseStore.js';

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

const payModalBackdrop = document.getElementById('payModalBackdrop');
const payModalRef = document.getElementById('payModalRef');
const payModalBody = document.getElementById('payModalBody');
const toastEl = document.getElementById('actionToast');

let cartItems = loadCart({ seedIfEmpty: true });
let activeCoupon = loadCoupon();
let selectedMethod = '';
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

function renderSummary() {
  const { totalItems, subtotal, deliveryFee, tax, discount, total } =
    calculateTotals(cartItems, activeCoupon);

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
      : 'Try: MOJO10 or TUMPENG50';
  }
  if (promoInput && activeCoupon && !promoInput.value) {
    promoInput.value = activeCoupon.code;
  }

  return { totalItems, subtotal, deliveryFee, tax, discount, total };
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

// Pre-select method if user came from checkout.html with a chosen method
try {
  const pending = JSON.parse(localStorage.getItem('mojoPendingCheckout') || 'null');
  if (pending?.payment_method) {
    updateMethodUI(pending.payment_method);
  }
} catch {
  // leave unselected (default Figma screenshot 1 state)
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

promoForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  const code = (promoInput?.value || '').trim().toUpperCase();
  if (!code) {
    activeCoupon = null;
    saveCoupon('');
    renderSummary();
    showToast('Promo code cleared.');
    return;
  }

  const matched = COUPONS[code];
  if (!matched) {
    showToast('Invalid promo code. Try MOJO10 or TUMPENG50.');
    return;
  }

  activeCoupon = matched;
  saveCoupon(code);
  renderSummary();
  showToast(`Promo code ${code} applied!`);
});

payNowBtn?.addEventListener('click', async () => {
  if (!selectedMethod) {
    if (paymentErrorEl) {
      paymentErrorEl.textContent = 'Please select a payment method first.';
      paymentErrorEl.hidden = false;
    }
    return;
  }

  let pendingCheckout = null;
  try {
    pendingCheckout = JSON.parse(localStorage.getItem('mojoPendingCheckout') || 'null');
  } catch (error) {
    console.warn('Unable to read checkout details.', error);
  }
  const hasExplicitCheckout = Boolean(
    pendingCheckout?.is_custom &&
      pendingCheckout?.address?.recipient_name &&
      pendingCheckout?.address?.street_address
  );
  const resolvedCheckout = getDefaultCheckoutDetails({
    existing: pendingCheckout,
    paymentMethod: selectedMethod,
  });
  try {
    localStorage.setItem('mojoPendingCheckout', JSON.stringify(resolvedCheckout));
  } catch {
    // ignore storage errors
  }

  const totals = renderSummary();
  const order_code = `ORD-DEMO-${Date.now()}`;

  payNowBtn.disabled = true;
  const result = await createOrderBundle({
    orderCode: order_code,
    checkout: hasExplicitCheckout ? resolvedCheckout : { ...resolvedCheckout, address: null },
    paymentMethod: selectedMethod,
    items: cartItems,
    totals,
    couponCode: activeCoupon?.code || null,
  });
  if (!result.saved) {
    if (paymentErrorEl) {
      paymentErrorEl.textContent = 'Unable to save this order. Please check available storage and try again.';
      paymentErrorEl.hidden = false;
    }
    payNowBtn.disabled = false;
    return;
  }
  const pendingPayment = {
    ...result.data,
    order_code,
    payment_method: selectedMethod,
    coupon_code: activeCoupon?.code || null,
    totals,
    items: cartItems,
    created_at: new Date().toISOString(),
  };
  try {
    localStorage.setItem('mojoActivePayment', JSON.stringify(pendingPayment));
  } catch (error) {
    console.warn('Unable to save active payment locally.', error);
    if (paymentErrorEl) {
      paymentErrorEl.textContent = 'The order was saved, but payment details could not be stored on this device.';
      paymentErrorEl.hidden = false;
    }
    payNowBtn.disabled = false;
    return;
  }

  if (selectedMethod === 'QRIS') {
    window.location.href = '/customer/payment-qris.html';
    return;
  }

  if (selectedMethod === 'BANK_TRANSFER') {
    window.location.href = '/customer/payment-bank.html';
    return;
  }

  // Cash on Delivery: finalize immediately with confirmation modal
  saveCart([]);
  saveCoupon('');
  syncCartBadge();
  if (result.source === 'local') showToast('Order saved on this device. Sign in to sync it with Supabase.');
  window.location.href = '/customer/order-success.html';
});

renderSummary();
