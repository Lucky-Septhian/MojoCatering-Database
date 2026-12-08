import {
  calculateTotals,
  formatRp,
  loadCart,
  loadCoupon,
  saveCart,
  saveCoupon,
} from './data/cartStore.js';
import { getSafeUserName, initNavbar, syncCartBadge } from './navbar.js';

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

// Pre-fill logged-in user name if available
const storedUserName = localStorage.getItem('userName') ? getSafeUserName('Budi Santoso') : '';
if (recipientNameInput && storedUserName) {
  recipientNameInput.value = storedUserName;
}

if (deliveryDateInput) {
  deliveryDateInput.min = new Date().toISOString().split('T')[0];
}

function renderSummary() {
  const { totalItems, subtotal, deliveryFee, tax, discount, total } =
    calculateTotals(cartItems, activeCoupon);

  if (checkoutItemsEl) {
    checkoutItemsEl.innerHTML = cartItems
      .map(
        (item) => `
        <div class="checkout-item-row">
          <img src="${item.image_url}" alt="${item.name}" class="checkout-item-row__img" width="48" height="48" />
          <div class="checkout-item-row__meta">
            <div class="checkout-item-row__name">${item.name}</div>
            <div class="checkout-item-row__qty">${item.qty} &times; ${formatRp(item.price)}</div>
          </div>
          <span class="checkout-item-row__price">${formatRp(item.price * item.qty)}</span>
        </div>
      `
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

  const recipient_name = form.recipient_name.value.trim();
  const phone_number = form.phone_number.value.trim();
  const street_address = form.street_address.value.trim();
  const city = form.city.value.trim();
  const postal_code = form.postal_code.value.trim();
  const delivery_date = form.delivery_date.value;
  const delivery_time = form.delivery_time.value;
  const order_notes = form.order_notes.value.trim();
  const payment_method = form.payment_method.value;

  if (
    !recipient_name ||
    !phone_number ||
    !street_address ||
    !city ||
    !postal_code ||
    !delivery_date ||
    !delivery_time
  ) {
    if (checkoutErrorEl) {
      checkoutErrorEl.textContent = 'Please complete all required delivery address and schedule fields.';
      checkoutErrorEl.hidden = false;
    }
    return;
  }

  if (checkoutErrorEl) checkoutErrorEl.hidden = true;

  const pendingCheckout = {
    address: { recipient_name, phone_number, street_address, city, postal_code },
    delivery_date,
    delivery_time,
    order_notes,
    payment_method,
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
