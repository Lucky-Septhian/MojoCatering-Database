import {
  calculateTotals,
  formatRp,
  loadCart,
  loadCoupon,
  saveCart,
  saveCoupon,
} from './data/cartStore.js';
import { escapeHtml, safeImageUrl } from './lib/sanitize.js';
import { getSafeUserName, initNavbar, syncCartBadge } from './navbar.js';
import { getDefaultCheckoutDetails } from './data/supabaseStore.js';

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

const orderModalBackdrop = document.getElementById('orderModalBackdrop');
const orderModalRef = document.getElementById('orderModalRef');
const orderModalSummary = document.getElementById('orderModalSummary');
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

initNavbar({
  onToast: showToast,
  onCartClick: () => {
    window.location.href = '/customer/cart.html';
  },
});

const cartItems = loadCart({ seedIfEmpty: true });
const activeCoupon = loadCoupon();

// Pre-fill checkout form with saved/default delivery address & schedule
let existingCheckout = null;
try {
  existingCheckout = JSON.parse(localStorage.getItem('mojoPendingCheckout') || 'null');
} catch {
  existingCheckout = null;
}
const defaultCheckout = getDefaultCheckoutDetails({ existing: existingCheckout });
const storedUserName = localStorage.getItem('userName') ? getSafeUserName('Budi Santoso') : '';

if (recipientNameInput && !recipientNameInput.value) {
  recipientNameInput.value = storedUserName || defaultCheckout.address.recipient_name;
}
if (form?.phone_number && !form.phone_number.value) {
  form.phone_number.value = defaultCheckout.address.phone_number;
}
if (form?.street_address && !form.street_address.value) {
  form.street_address.value = defaultCheckout.address.street_address;
}
if (form?.city && !form.city.value) {
  form.city.value = defaultCheckout.address.city;
}
if (form?.postal_code && !form.postal_code.value) {
  form.postal_code.value = defaultCheckout.address.postal_code;
}
if (deliveryDateInput) {
  const todayIso = new Date().toISOString().split('T')[0];
  deliveryDateInput.min = todayIso;
  if (!deliveryDateInput.value) {
    deliveryDateInput.value = defaultCheckout.delivery_date;
  }
}
if (form?.delivery_time && !form.delivery_time.value) {
  form.delivery_time.value = defaultCheckout.delivery_time;
}

function renderSummary() {
  const { totalItems, subtotal, deliveryFee, tax, discount, total } =
    calculateTotals(cartItems, activeCoupon);

  if (checkoutItemsEl) {
    checkoutItemsEl.innerHTML = cartItems
      .map(
        (item) => {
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
        }
      )
      .join('');
  }

  if (coTotalItemsEl) coTotalItemsEl.textContent = `${totalItems} Item${totalItems === 1 ? '' : 's'}`;
  if (coSubtotalEl) coSubtotalEl.textContent = formatRp(subtotal);
  if (coDeliveryEl) coDeliveryEl.textContent = formatRp(deliveryFee);
  if (coTaxEl) coTaxEl.textContent = formatRp(tax);
  if (coDiscountEl) coDiscountEl.textContent = discount > 0 ? `- ${formatRp(discount)}` : '-';
  if (coTotalEl) coTotalEl.textContent = formatRp(total);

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

  const defaults = getDefaultCheckoutDetails({ existing: existingCheckout });
  const recipient_name = form.recipient_name.value.trim() || defaults.address.recipient_name;
  const phone_number = form.phone_number.value.trim() || defaults.address.phone_number;
  const street_address = form.street_address.value.trim() || defaults.address.street_address;
  const city = form.city.value.trim() || defaults.address.city;
  const postal_code = form.postal_code.value.trim() || defaults.address.postal_code;
  const delivery_date = form.delivery_date.value || defaults.delivery_date;
  const delivery_time = form.delivery_time.value || defaults.delivery_time;
  const order_notes = form.order_notes.value.trim();
  const payment_method = form.payment_method.value;

  if (checkoutErrorEl) checkoutErrorEl.hidden = true;

  const pendingCheckout = {
    address: { recipient_name, phone_number, street_address, city, postal_code },
    delivery_date,
    delivery_time,
    order_notes,
    payment_method,
    is_custom: true,
  };

  try {
    localStorage.setItem('mojoPendingCheckout', JSON.stringify(pendingCheckout));
  } catch (error) {
    console.warn('Unable to save checkout details locally.', error);
    if (checkoutErrorEl) {
      checkoutErrorEl.textContent = 'Unable to save checkout details on this device. Please check available storage and try again.';
      checkoutErrorEl.hidden = false;
    }
    return;
  }

  window.location.href = '/customer/payment.html';
});

renderSummary();
