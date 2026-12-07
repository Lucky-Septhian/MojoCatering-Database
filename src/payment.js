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

payNowBtn?.addEventListener('click', () => {
  if (!selectedMethod) {
    if (paymentErrorEl) {
      paymentErrorEl.textContent = 'Please select a payment method first.';
      paymentErrorEl.hidden = false;
    }
    return;
  }

  const totals = renderSummary();
  const order_code = `ORD-DEMO-${String(Math.floor(100 + Math.random() * 900))}`;

  const pendingPayment = {
    order_code,
    payment_method: selectedMethod,
    coupon_code: activeCoupon?.code || null,
    totals,
    items: cartItems,
    created_at: new Date().toISOString(),
  };

  try {
    localStorage.setItem('mojoActivePayment', JSON.stringify(pendingPayment));
  } catch {
    // ignore storage errors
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
  const completedOrder = {
    order_code,
    coupon_code: activeCoupon?.code || null,
    items: cartItems.map((item) => ({
      menu_id: item.menu_id,
      name: item.name,
      unit_price: item.price,
      quantity: item.qty,
      note: item.note || '',
    })),
    payment: {
      method: 'COD',
      subtotal: totals.subtotal,
      delivery_fee: totals.deliveryFee,
      tax: totals.tax,
      discount: totals.discount,
      total_amount: totals.total,
      status: 'UNPAID_COD',
    },
    created_at: new Date().toISOString(),
  };

  try {
    const orders = JSON.parse(localStorage.getItem('mojoOrders') || '[]');
    orders.push(completedOrder);
    localStorage.setItem('mojoOrders', JSON.stringify(orders));
  } catch {
    // ignore storage errors
  }

  saveCart([]);
  saveCoupon('');
  syncCartBadge();
  window.location.href = '/customer/order-success.html';
});

renderSummary();
