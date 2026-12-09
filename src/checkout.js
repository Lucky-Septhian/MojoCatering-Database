import {
  COD_MAX_AMOUNT,
  calculateTotals,
  formatRp,
  loadCart,
  loadCoupon,
} from './data/cartStore.js';
import {
  fetchUserAddresses,
  formatLocalIsoDate,
  getDefaultCheckoutDetails,
  syncCartFromSupabase,
} from './data/supabaseStore.js';
import { requireAuth } from './lib/authGuard.js';
import { escapeHtml, safeImageUrl } from './lib/sanitize.js';
import { initNavbar } from './navbar.js';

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
const toastEl = document.getElementById('actionToast');

let toastTimer = null;
let cartItems = [];
let activeCoupon = loadCoupon();
let existingCheckout = null;
let savedDbAddresses = [];

function showToast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('toast--visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('toast--visible');
  }, 2600);
}

function showError(message) {
  if (checkoutErrorEl) {
    checkoutErrorEl.textContent = message;
    checkoutErrorEl.hidden = false;
  }
  showToast(message);
}

function getRequiredLeadDays(items) {
  return items.some((item) => Number(item.category_id) === 4) ? 2 : 1;
}

function renderSummary() {
  const { totalItems, subtotal, deliveryFee, tax, discount, total } =
    calculateTotals(cartItems, activeCoupon);

  if (checkoutItemsEl) {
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
  if (checkoutErrorEl) checkoutErrorEl.hidden = true;

  if (cartItems.length === 0) {
    showError('Your cart is empty. Redirecting to Cart...');
    window.setTimeout(() => {
      window.location.href = '/customer/cart.html';
    }, 800);
    return;
  }

  const recipient_name = (form.recipient_name?.value || '').trim();
  const phone_number = (form.phone_number?.value || '').trim();
  const street_address = (form.street_address?.value || '').trim();
  const city = (form.city?.value || '').trim();
  const postal_code = (form.postal_code?.value || '').trim();
  const delivery_date = form.delivery_date?.value || '';
  const delivery_time = form.delivery_time?.value || '';
  const order_notes = (form.order_notes?.value || '').trim();
  const payment_method = form.payment_method?.value || 'QRIS';

  if (recipient_name.length < 2) {
    showError('Please enter a valid recipient name.');
    return;
  }
  const digitCount = phone_number.replace(/\D/g, '').length;
  if (digitCount < 9 || digitCount > 15) {
    showError('Please enter a valid phone / WhatsApp number (9–15 digits).');
    return;
  }
  if (street_address.length < 6) {
    showError('Please enter a complete street address.');
    return;
  }
  if (!city.toLowerCase().includes('malang')) {
    showError('Delivery service is currently available for Kota Malang only.');
    return;
  }
  if (!/^\d{5}$/.test(postal_code)) {
    showError('Please enter a valid 5-digit postal code (e.g. 65112).');
    return;
  }

  const leadDays = getRequiredLeadDays(cartItems);
  const minDateObj = new Date();
  minDateObj.setDate(minDateObj.getDate() + leadDays);
  const minDateIso = formatLocalIsoDate(minDateObj);

  if (!delivery_date || delivery_date < minDateIso) {
    showError(
      leadDays === 2
        ? `Special Pre-Order items require booking at least H-2 (${minDateIso} or later).`
        : `Delivery date must be at least H-1 (${minDateIso} or later).`
    );
    return;
  }

  if (!delivery_time || delivery_time < '07:00' || delivery_time > '21:00') {
    showError('Please choose a delivery time between 07:00 and 21:00.');
    return;
  }

  const totals = renderSummary();
  if (payment_method === 'COD' && totals.total > COD_MAX_AMOUNT) {
    showError(
      `Cash on Delivery is limited to orders up to ${formatRp(COD_MAX_AMOUNT)}. Please select QRIS or Bank Transfer.`
    );
    return;
  }

  const matchedSaved = savedDbAddresses.find(
    (addr) =>
      addr.recipient_name?.trim().toLowerCase() === recipient_name.toLowerCase() &&
      addr.full_address?.trim().toLowerCase() === street_address.toLowerCase() &&
      addr.city?.trim().toLowerCase() === city.toLowerCase() &&
      addr.postal_code === postal_code
  );

  const idempotency_key =
    existingCheckout?.idempotency_key ||
    (crypto?.randomUUID
      ? crypto.randomUUID()
      : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

  const pendingCheckout = {
    address: {
      address_id: matchedSaved?.address_id ?? null,
      recipient_name,
      phone_number,
      street_address,
      district: matchedSaved?.district || '',
      city,
      postal_code,
    },
    delivery_date,
    delivery_time,
    order_notes,
    payment_method,
    is_custom: true,
    idempotency_key,
  };

  try {
    localStorage.setItem('mojoPendingCheckout', JSON.stringify(pendingCheckout));
  } catch (error) {
    console.warn('Unable to save checkout details locally.', error);
    showError('Unable to save checkout details on this device. Please try again.');
    return;
  }

  window.location.href = '/customer/payment.html';
});

async function initCheckoutPage() {
  const profile = await requireAuth({ allowedRoles: ['customer', 'admin', 'courier'] });
  if (!profile) return;

  initNavbar({
    onToast: showToast,
    onCartClick: () => {
      window.location.href = '/customer/cart.html';
    },
  });

  cartItems = loadCart({ seedIfEmpty: false });
  const synced = await syncCartFromSupabase();
  cartItems = synced;
  activeCoupon = loadCoupon();

  if (cartItems.length === 0) {
    showError('Your cart is empty. Redirecting back to cart...');
    window.setTimeout(() => {
      window.location.replace('/customer/cart.html');
    }, 600);
    return;
  }

  try {
    existingCheckout = JSON.parse(localStorage.getItem('mojoPendingCheckout') || 'null');
  } catch {
    existingCheckout = null;
  }

  savedDbAddresses = await fetchUserAddresses();
  const leadDays = getRequiredLeadDays(cartItems);
  const defaults = getDefaultCheckoutDetails({
    profile,
    existing: existingCheckout,
    savedAddresses: savedDbAddresses,
    minLeadDays: leadDays,
  });

  if (recipientNameInput && !recipientNameInput.value) {
    recipientNameInput.value = defaults.address.recipient_name;
  }
  if (form?.phone_number && !form.phone_number.value) {
    form.phone_number.value = defaults.address.phone_number;
  }
  if (form?.street_address && !form.street_address.value) {
    form.street_address.value = defaults.address.street_address;
  }
  if (form?.city) {
    form.city.value = defaults.address.city || 'Kota Malang';
  }
  if (form?.postal_code && !form.postal_code.value) {
    form.postal_code.value = defaults.address.postal_code;
  }

  const minDateObj = new Date();
  minDateObj.setDate(minDateObj.getDate() + leadDays);
  const minDateIso = formatLocalIsoDate(minDateObj);

  if (deliveryDateInput) {
    deliveryDateInput.min = minDateIso;
    deliveryDateInput.value =
      defaults.delivery_date && defaults.delivery_date >= minDateIso
        ? defaults.delivery_date
        : minDateIso;
  }
  if (form?.delivery_time && !form.delivery_time.value) {
    form.delivery_time.value = defaults.delivery_time || '12:00';
  }
  if (form?.order_notes && existingCheckout?.order_notes && !form.order_notes.value) {
    form.order_notes.value = existingCheckout.order_notes;
  }

  renderSummary();
}

void initCheckoutPage();
