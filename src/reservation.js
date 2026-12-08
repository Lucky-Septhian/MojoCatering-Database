import { fetchMenuCatalog } from './data/menuApi.js';
import { menus as fallbackMenus } from './data/menuData.js';
import { saveReservation } from './data/supabaseStore.js';
import { escapeHtml, safeImageUrl } from './lib/sanitize.js';
import { initNavbar } from './navbar.js';

/* Form & Summary DOM Elements */
const form = document.getElementById('reservationForm');
const eventDateInput = document.getElementById('eventDate');
const eventTimeInput = document.getElementById('eventTime');
const guestCountInput = document.getElementById('guestCount');
const occasionSelect = document.getElementById('eventOccasion');
const specialRequestsInput = document.getElementById('specialRequests');
const packageListEl = document.querySelector('.package-list');

const summaryDateEl = document.getElementById('summaryDate');
const summaryTimeEl = document.getElementById('summaryTime');
const summaryGuestsEl = document.getElementById('summaryGuests');
const summaryPackageEl = document.getElementById('summaryPackage');
const summarySubtotalEl = document.getElementById('summarySubtotal');
const summaryTaxEl = document.getElementById('summaryTax');
const summaryTotalEl = document.getElementById('summaryTotal');
const errorEl = document.getElementById('reservationError');

/* Modal & Toast */
const confirmModalBackdrop = document.getElementById('confirmModalBackdrop');
const confirmModalRef = document.getElementById('confirmModalRef');
const confirmModalSummary = document.getElementById('confirmModalSummary');
const toastEl = document.getElementById('actionToast');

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

initNavbar({ onToast: showToast });

function formatRupiah(amount) {
  return `Rp. ${Math.round(amount).toLocaleString('id-ID')},-`;
}

function formatDisplayDate(isoDate) {
  if (!isoDate) return '-';
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getPackageCards() {
  return Array.from(document.querySelectorAll('[data-package-card]'));
}

function getPackageRadios() {
  return Array.from(document.querySelectorAll('input[name="package_id"]'));
}

function renderPackageOptions(catalogMenus) {
  if (!packageListEl) return;
  const packages = catalogMenus.filter(
    (item) =>
      (item.category_slug === 'packages' || item.category_slug === 'pre-order') &&
      item.price !== null &&
      item.price > 0
  );
  if (packages.length === 0) return;

  const currentCheckedId = getPackageRadios().find((r) => r.checked)?.getAttribute('data-menu-id');

  packageListEl.innerHTML = packages
    .map((pkg) => {
      const pricingMode = pkg.category_slug === 'packages' && pkg.price <= 100000 ? 'per-guest' : 'flat';
      const isChecked = currentCheckedId && Number(currentCheckedId) === Number(pkg.menu_id);
      const safeName = escapeHtml(pkg.name);
      const safeImg = escapeHtml(safeImageUrl(pkg.image_url));
      const safeId = escapeHtml(pkg.menu_id);
      const priceSuffix = pricingMode === 'per-guest' ? ' / portion' : '';
      return `
        <label class="package-card ${isChecked ? 'package-card--selected' : ''}" data-package-card>
          <input
            type="radio"
            name="package_id"
            value="menu-${safeId}"
            data-menu-id="${safeId}"
            data-name="${safeName}"
            data-price="${escapeHtml(pkg.price)}"
            data-pricing-mode="${pricingMode}"
            class="package-card__radio"
            ${isChecked ? 'checked' : ''}
          />
          <span class="package-card__indicator" aria-hidden="true">
            <span class="package-card__dot"></span>
          </span>
          <div class="package-card__thumb">
            <img
              src="${safeImg}"
              alt="${safeName}"
              width="128"
              height="128"
            />
          </div>
          <div class="package-card__details">
            <div>
              <h3 class="package-card__title">${safeName}</h3>
              <p class="package-card__desc">${escapeHtml(pkg.description || 'Authentic Indonesian catering package.')}</p>
            </div>
            <p class="package-card__price">${escapeHtml(pkg.price_label || `${formatRupiah(pkg.price)}${priceSuffix}`)}</p>
          </div>
        </label>
      `;
    })
    .join('');
}

/* ==========================================================================
   Live Reservation Summary & Price Calculation
   ========================================================================== */
function getSelectedPackage() {
  const checked = getPackageRadios().find((r) => r.checked);
  if (!checked) return null;
  return {
    package_id: checked.value,
    menu_id: Number(checked.getAttribute('data-menu-id')) || 0,
    name: checked.getAttribute('data-name') || checked.value,
    unit_price: Number(checked.getAttribute('data-price')) || 0,
    pricing_mode: checked.getAttribute('data-pricing-mode') || 'flat',
  };
}

function updateSummary() {
  const dateVal = eventDateInput?.value || '';
  const timeVal = eventTimeInput?.value || '';
  const guests = Math.max(0, Number(guestCountInput?.value) || 0);
  const pkg = getSelectedPackage();

  if (summaryDateEl) summaryDateEl.textContent = formatDisplayDate(dateVal);
  if (summaryTimeEl) summaryTimeEl.textContent = timeVal || '-';
  if (summaryGuestsEl) {
    summaryGuestsEl.textContent = guests > 0 ? `${guests} guest${guests > 1 ? 's' : ''}` : '-';
  }
  if (summaryPackageEl) {
    summaryPackageEl.textContent = pkg ? pkg.name : 'Not selected';
  }

  let subtotal = 0;
  if (pkg) {
    subtotal =
      pkg.pricing_mode === 'per-guest'
        ? pkg.unit_price * Math.max(1, guests)
        : pkg.unit_price;
  }

  const tax = Math.round(subtotal * 0.1);
  const total = subtotal + tax;

  if (summarySubtotalEl) summarySubtotalEl.textContent = formatRupiah(subtotal);
  if (summaryTaxEl) summaryTaxEl.textContent = formatRupiah(tax);
  if (summaryTotalEl) summaryTotalEl.textContent = formatRupiah(total);

  getPackageCards().forEach((card) => {
    const radio = card.querySelector('input[type="radio"]');
    card.classList.toggle('package-card--selected', Boolean(radio?.checked));
  });

  if (errorEl) errorEl.hidden = true;

  return { subtotal, tax, total, guests, pkg };
}

[eventDateInput, eventTimeInput, guestCountInput, occasionSelect].forEach((el) => {
  el?.addEventListener('input', updateSummary);
  el?.addEventListener('change', updateSummary);
});

packageListEl?.addEventListener('change', (event) => {
  if (event.target.matches('input[name="package_id"]')) {
    updateSummary();
  }
});

/* Form Submission (PostgreSQL-ready reservation payload) */
form?.addEventListener('submit', async (event) => {
  event.preventDefault();

  const event_date = eventDateInput?.value || '';
  const event_time = eventTimeInput?.value || '';
  const guest_count = Number(guestCountInput?.value) || 0;
  const occasion = occasionSelect?.value || '';
  const special_notes = (specialRequestsInput?.value || '').trim();
  const { subtotal, tax, total, pkg } = updateSummary();

  if (!event_date || !event_time || guest_count < 1 || !occasion) {
    if (errorEl) {
      errorEl.textContent = 'Please complete Date, Time, Number of Guests, and Occasion.';
      errorEl.hidden = false;
    }
    return;
  }

  if (!pkg) {
    if (errorEl) {
      errorEl.textContent = 'Please select one catering package before confirming.';
      errorEl.hidden = false;
    }
    return;
  }

  const reservation_code = `RES-DEMO-${Date.now()}`;
  const reservationPayload = {
    reservation_code,
    menu_id: pkg.menu_id,
    event_date,
    event_time,
    guest_count,
    occasion,
    package_name: pkg.name,
    special_notes,
    subtotal,
    tax_amount: tax,
    total_amount: total,
    created_at: new Date().toISOString(),
  };

  if (!Number.isInteger(reservationPayload.menu_id) || reservationPayload.menu_id <= 0) {
    if (errorEl) {
      errorEl.textContent = 'The selected package is not available for booking. Please choose another package.';
      errorEl.hidden = false;
    }
    return;
  }

  const submitButton = form.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = true;
  const result = await saveReservation(reservationPayload);
  if (!result.saved) {
    if (errorEl) {
      errorEl.textContent = result.error || 'Unable to save this reservation. Please try again.';
      errorEl.hidden = false;
    }
    if (submitButton) submitButton.disabled = false;
    return;
  }

  if (confirmModalRef) confirmModalRef.textContent = `Booking ID: #${reservation_code}`;
  if (confirmModalSummary) {
    confirmModalSummary.innerHTML = `
      <div><strong>Date &amp; Time:</strong> ${escapeHtml(formatDisplayDate(event_date))} at ${escapeHtml(event_time)}</div>
      <div><strong>Guests:</strong> ${escapeHtml(guest_count)} guest${guest_count > 1 ? 's' : ''} (${escapeHtml(occasion)})</div>
      <div><strong>Package:</strong> ${escapeHtml(pkg.name)}</div>
      ${special_notes ? `<div><strong>Notes:</strong> ${escapeHtml(special_notes)}</div>` : ''}
      <div style="margin-top:8px;font-weight:700;color:#16a34a;">Total: ${escapeHtml(formatRupiah(total))}</div>
    `;
  }
  if (confirmModalBackdrop) confirmModalBackdrop.hidden = false;
  if (result.source === 'local') showToast('Reservation saved on this device. Sign in to sync it with Supabase.');
  if (submitButton) submitButton.disabled = false;
});

confirmModalBackdrop?.addEventListener('click', (e) => {
  if (e.target === confirmModalBackdrop) {
    confirmModalBackdrop.hidden = true;
  }
});

// Set minimum selectable date to today
if (eventDateInput) {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  eventDateInput.min = today;
}

renderPackageOptions(fallbackMenus);
updateSummary();

void fetchMenuCatalog()
  .then((catalog) => {
    if (Array.isArray(catalog?.menus) && catalog.menus.length > 0) {
      renderPackageOptions(catalog.menus);
      updateSummary();
    }
  })
  .catch(() => {
    // keep active fallback packages when Supabase is unconfigured/offline
  });
