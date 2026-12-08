import {
  calculateTotals,
  formatRp,
  loadCart,
  loadCoupon,
} from './data/cartStore.js';
import {
  getDefaultCheckoutDetails,
  syncCartFromSupabase,
} from './data/supabaseStore.js';
import { escapeHtml, safeImageUrl } from './lib/sanitize.js';
import { getSafeUserName, initNavbar } from './navbar.js';

const form = document.getElementById('checkoutForm');
const checkoutItemsEl = document.getElementById('checkoutItems');
const coTotalItemsEl = document.getElementById('coTotalItems');
const coSubtotalEl = document.getElementById('coSubtotal');
const coDeliveryEl = document.getElementById('coDelivery');
const coTaxEl = document.getElementById('coTax');
const coDiscountEl = document.getElementById('coDiscount');
const coTotalEl = document.getElementById('coTotal');
const checkoutErrorEl = document.getElementById('checkoutError');
const recipientNameInput = document.getElementById('recipientName');
const deliveryDateInput = document.getElementById('deliveryDate');
const paymentLabels = Array.from(document.querySelectorAll('.payment-option'));
const placeOrderBtn = document.getElementById('placeOrderBtn');

const toastEl = document.getElementById('actionToast');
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

function formatLocalIsoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function showCheckoutError(message) {
  if (!checkoutErrorEl) return;
  checkoutErrorEl.textContent = message;
  checkoutErrorEl.hidden = false;
}

initNavbar({
  onToast: showToast,
  onCartClick: () => {
    window.location.href = '/customer/cart.html';
  },
});

let cartItems = loadCart({ seedIfEmpty: false });
const activeCoupon = loadCoupon();

let existingCheckout = null;
try {
  existingCheckout = JSON.parse(localStorage.getItem('mojoPendingCheckout') || 'null');
} catch {
  existingCheckout = null;
}

const defaultCheckout = getDefaultCheckoutDetails({ existing: existingCheckout });
const storedUserName = localStorage.getItem('userName') ? getSafeUserName('') : '';

if (recipientNameInput && !recipientNameInput.value) {
  recipientNameInput.value = existingCheckout?.address?.recipient_name || storedUserName || '';
}
if (form?.phone_number && !form.phone_number.value && existingCheckout?.address?.phone_number) {
  form.phone_number.value = existingCheckout.address.phone_number;
}
if (form?.street_address && !form.street_address.value && existingCheckout?.address?.street_address) {
  form.street_address.value = existingCheckout.address.street_address;
}
if (form?.city && existingCheckout?.address?.city) {
  form.city.value = existingCheckout.address.city;
}
if (form?.postal_code && !form.postal_code.value && existingCheckout?.address?.postal_code) {
  form.postal_code.value = existingCheckout.address.postal_code;
}
if (deliveryDateInput) {
  const todayLocal = formatLocalIsoDate(new Date());
  deliveryDateInput.min = todayLocal;
  if (!deliveryDateInput.value) {
    deliveryDateInput.value =
      existingCheckout?.delivery_date && existingCheckout.delivery_date >= todayLocal
        ? existingCheckout.delivery_date
        : defaultCheckout.delivery_date;
  }
}
if (form?.delivery_time && !form.delivery_time.value) {
  form.delivery_time.value = existingCheckout?.delivery_time || defaultCheckout.delivery_time;
}

function renderSummary() {
  const { totalItems, subtotal, deliveryFee, tax, discount, total } =
    calculateTotals(cartItems, activeCoupon);

  if (checkoutItemsEl) {
    if (cartItems.length === 0) {
      checkoutItemsEl.innerHTML = `<p style="color:#6b7280;font-size:13px;">Your cart is empty. <a href="/customer/menu.html" style="color:#16a34a;font-weight:600;">Browse Menu</a></p>`;
    } else {
      checkoutItemsEl.innerHTML = cartItems
        .map((item) => {
          const safeName = escapeHtml(item.name);
          const safeImg = escapeHtml(safeImageUrl(item.image_url));
          const safeQty = escapeHtml(item.qty);
          return `
          <div class="checkout-item-row">
            <img src="${safeImg}" alt="${safeName}" class="checkout-item-row__img" width="48" height="48" />
            <div class="checkout-item-row__meta">
              <div class="checkout-item-row__name">${safeName}</div>
              <div class="checkout-item-row__qty">${safeQty} &times; ${escapeHtml(formatRp(item.price))}</div>
            </div>
            <span class="checkout-item-row__price">${escapeHtml(formatRp(item.price * item.qty))}</span>
          </div>
        `;
        })
        .join('');
    }
  }

  if (coTotalItemsEl) coTotalItemsEl.textContent = `${totalItems} Item${totalItems === 1 ? '' : 's'}`;
  if (coSubtotalEl) coSubtotalEl.textContent = formatRp(subtotal);
  if (coDeliveryEl) coDeliveryEl.textContent = formatRp(deliveryFee);
  if (coTaxEl) coTaxEl.textContent = formatRp(tax);
  if (coDiscountEl) coDiscountEl.textContent = discount > 0 ? `- ${formatRp(discount)}` : '-';
  if (coTotalEl) coTotalEl.textContent = formatRp(total);
  if (placeOrderBtn) placeOrderBtn.disabled = cartItems.length === 0;

  return { totalItems, subtotal, deliveryFee, tax, discount, total };
}

paymentLabels.forEach((label) => {
  const radio = label.querySelector('input[type="radio"]');
  radio?.addEventListener('change', () => {
    paymentLabels.forEach((l) =>
      l.classList.toggle('payment-option--selected', Boolean(l.querySelector('input')?.checked))
    );
  });
});

form?.addEventListener('submit', (event) => {
  event.preventDefault();
  if (checkoutErrorEl) checkoutErrorEl.hidden = true;

  if (cartItems.length === 0) {
    showCheckoutError('Your cart is empty. Please add menu items before proceeding to payment.');
    return;
  }

  const recipient_name = form.recipient_name.value.trim();
  const phone_number = form.phone_number.value.trim();
  const street_address = form.street_address.value.trim();
  const city = form.city.value.trim();
  const postal_code = form.postal_code.value.trim();
  const delivery_date = form.delivery_date.value;
  const delivery_time = form.delivery_time.value;
  const order_notes = form.order_notes.value.trim();
  const payment_method = form.payment_method.value;
  const todayLocal = formatLocalIsoDate(new Date());

  if (recipient_name.length < 2) {
    showCheckoutError('Please enter a valid recipient name (at least 2 characters).');
    return;
  }
  if (!/^[0-9+\-\s()]{8,20}$/.test(phone_number)) {
    showCheckoutError('Please enter a valid phone / WhatsApp number (8–20 digits).');
    return;
  }
  if (street_address.length < 5) {
    showCheckoutError('Please enter a complete street address (at least 5 characters).');
    return;
  }
  if (city.length < 2) {
    showCheckoutError('Please enter a valid delivery city.');
    return;
  }
  if (!/^\d{5}$/.test(postal_code)) {
    showCheckoutError('Please enter a valid 5-digit postal code.');
    return;
  }
  if (!delivery_date || delivery_date < todayLocal) {
    showCheckoutError('Delivery date cannot be in the past.');
    return;
  }
  if (!delivery_time || delivery_time < '07:00' || delivery_time > '21:00') {
    showCheckoutError('Delivery time must be between 07:00 and 21:00.');
    return;
  }
  if (!payment_method) {
    showCheckoutError('Please select a payment method.');
    return;
  }

  const idempotency_key =
    existingCheckout?.idempotency_key ||
    `IDEM-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const pendingCheckout = {
    address: { recipient_name, phone_number, street_address, city, postal_code },
    delivery_date,
    delivery_time,
    order_notes,
    payment_method,
    idempotency_key,
    is_custom: true,
  };

  try {
    localStorage.setItem('mojoPendingCheckout', JSON.stringify(pendingCheckout));
  } catch (error) {
    console.warn('Unable to save checkout details locally.', error);
    showCheckoutError('Unable to save checkout details on this device. Please check available storage and try again.');
    return;
  }

  window.location.href = '/customer/payment.html';
});

renderSummary();

void syncCartFromSupabase().then((syncedItems) => {
  cartItems = syncedItems;
  renderSummary();
});
