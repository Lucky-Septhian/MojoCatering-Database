import { fetchMenuCatalog } from './data/menuApi.js';
import {
  cancelReservation,
  fetchUserReservations,
  getCurrentProfile,
  saveReservation,
} from './data/supabaseStore.js';
import { supabase } from './lib/supabase.js';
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

const myReservationsSection = document.getElementById('myReservationsSection');
const myReservationsList = document.getElementById('myReservationsList');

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

const FALLBACK_RESERVATION_PACKAGES = [
  {
    menu_id: 6,
    category_slug: 'packages',
    name: 'Tumpeng Nusantara',
    description: 'Traditional Indonesian yellow rice platter with assorted side dishes.',
    price: 60000,
    price_label: 'Start From Rp60.000/Person',
    image_url: '/images/menu-tumpeng-nusantara-78e0a6.png',
  },
  {
    menu_id: 7,
    category_slug: 'packages',
    name: 'Nasi Kuning Box',
    description:
      'Convenient yellow rice box served with chicken, noodles, egg, and traditional side dishes.',
    price: 35000,
    price_label: 'Start From Rp35.000/Person',
    image_url: '/images/menu-nasi-kuning-box.png',
  },
  {
    menu_id: 14,
    category_slug: 'pre-order',
    name: 'Tumpeng Nasi Kuning',
    description:
      'Fragrant yellow rice served with savory traditional side dishes for festive celebrations.',
    price: 150000,
    price_label: 'Start From Rp150.000',
    image_url: '/images/menu-tumpeng-nasi-kuning-7a7c79.png',
  },
];

function formatLocalIsoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getTomorrowIsoDate() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return formatLocalIsoDate(d);
}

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

function showReservationError(message, includeLoginLink = false) {
  if (!errorEl) return;
  if (includeLoginLink) {
    errorEl.innerHTML = `${escapeHtml(message)} <a href="/customer/login.html" style="color:#b91c1c;text-decoration:underline;font-weight:700;">Log In</a>`;
  } else {
    errorEl.textContent = message;
  }
  errorEl.hidden = false;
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
            <p class="package-card__price">${escapeHtml(pkg.price_label || formatRupiah(pkg.price))}</p>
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
  const guests = Math.max(0, Math.floor(Number(guestCountInput?.value) || 0));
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

async function refreshMyReservations() {
  if (!myReservationsSection || !myReservationsList) return;
  const profile = await getCurrentProfile().catch(() => null);
  if (!profile) {
    myReservationsSection.hidden = true;
    return;
  }

  myReservationsSection.hidden = false;
  myReservationsList.innerHTML = `<p style="color:#6b7280;font-size:14px;">Loading your reservations...</p>`;

  const res = await fetchUserReservations();
  if (!res.ok) {
    myReservationsList.innerHTML = `<p style="color:#b91c1c;font-size:14px;">${escapeHtml(res.error || 'Unable to load reservations.')}</p>`;
    return;
  }

  if (res.data.length === 0) {
    myReservationsList.innerHTML = `<p style="color:#6b7280;font-size:14px;">You have no reservations yet.</p>`;
    return;
  }

  myReservationsList.innerHTML = res.data
    .map((item) => {
      const canCancel = item.reservation_status === 'Pending';
      const safeResId = escapeHtml(item.reservation_id);
      const statusColor =
        item.reservation_status === 'Confirmed' || item.reservation_status === 'Completed'
          ? '#16a34a'
          : item.reservation_status === 'Cancelled'
            ? '#dc2626'
            : '#d97706';
      return `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:16px;padding:14px 16px;border:1px solid #e5e7eb;border-radius:8px;flex-wrap:wrap;">
        <div>
          <strong style="font-size:14px;">#${escapeHtml(item.reservation_code)} &mdash; ${escapeHtml(item.package_name)}</strong>
          <p style="font-size:13px;color:#4b5563;margin-top:4px;">
            ${escapeHtml(formatDisplayDate(item.event_date))} at ${escapeHtml(String(item.event_time || '').slice(0, 5))}
            &middot; ${escapeHtml(item.guest_count)} guests
            &middot; ${escapeHtml(item.occasion)}
          </p>
        </div>
        <div style="display:flex;align-items:center;gap:12px;">
          <strong style="font-size:14px;">${escapeHtml(formatRupiah(item.total_amount))}</strong>
          <span style="font-size:12px;font-weight:700;color:${statusColor};">${escapeHtml(item.reservation_status)}</span>
          ${
            canCancel
              ? `<button type="button" data-cancel-res="${safeResId}" style="padding:6px 12px;border:1px solid #dc2626;border-radius:6px;background:#fff;color:#dc2626;font-size:12px;font-weight:600;cursor:pointer;">Cancel</button>`
              : ''
          }
        </div>
      </div>
    `;
    })
    .join('');
}

myReservationsList?.addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-cancel-res]');
  if (!btn) return;
  const reservationId = Number(btn.getAttribute('data-cancel-res'));
  if (!reservationId) return;

  btn.disabled = true;
  const res = await cancelReservation(reservationId);
  if (!res.ok) {
    showToast(res.error || 'Unable to cancel reservation.');
    btn.disabled = false;
    return;
  }
  showToast('Reservation cancelled.');
  await refreshMyReservations();
});

/* Form Submission */
form?.addEventListener('submit', async (event) => {
  event.preventDefault();

  const event_date = eventDateInput?.value || '';
  const event_time = eventTimeInput?.value || '';
  const rawGuests = Number(guestCountInput?.value);
  const occasion = occasionSelect?.value || '';
  const special_notes = (specialRequestsInput?.value || '').trim();
  const { subtotal, tax, total, pkg } = updateSummary();
  const tomorrowIso = getTomorrowIsoDate();

  if (!event_date || !event_time || !occasion) {
    showReservationError('Please complete Date, Time, Number of Guests, and Occasion.');
    return;
  }
  if (event_date < tomorrowIso) {
    showReservationError('Reservations must be scheduled at least 1 day in advance.');
    return;
  }
  if (event_time < '07:00' || event_time > '21:00') {
    showReservationError('Event time must be between 07:00 and 21:00.');
    return;
  }
  if (!Number.isInteger(rawGuests) || rawGuests < 1 || rawGuests > 1000) {
    showReservationError('Number of guests must be a whole number between 1 and 1,000.');
    return;
  }
  if (!pkg || !Number.isInteger(pkg.menu_id) || pkg.menu_id <= 0) {
    showReservationError('Please select one available catering package before confirming.');
    return;
  }

  if (supabase) {
    const profile = await getCurrentProfile().catch(() => null);
    if (!profile) {
      showReservationError('Please log in to submit a catering reservation.', true);
      return;
    }
  }

  const reservation_code = `RES-${Date.now()}`;
  const reservationPayload = {
    reservation_code,
    menu_id: pkg.menu_id,
    event_date,
    event_time,
    guest_count: rawGuests,
    occasion,
    package_name: pkg.name,
    special_notes,
    subtotal,
    tax_amount: tax,
    total_amount: total,
    created_at: new Date().toISOString(),
  };

  const submitButton = form.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = true;
  const result = await saveReservation(reservationPayload);
  if (!result.saved) {
    showReservationError(
      result.error || 'Unable to save this reservation. Please check your input and try again.'
    );
    if (submitButton) submitButton.disabled = false;
    return;
  }

  const savedTotal = Number(result.data?.total_amount ?? total);
  const savedCode = result.data?.reservation_code || reservation_code;

  if (confirmModalRef) confirmModalRef.textContent = `Booking ID: #${savedCode}`;
  if (confirmModalSummary) {
    confirmModalSummary.innerHTML = `
      <div><strong>Date &amp; Time:</strong> ${escapeHtml(formatDisplayDate(event_date))} at ${escapeHtml(event_time)}</div>
      <div><strong>Guests:</strong> ${escapeHtml(rawGuests)} guest${rawGuests > 1 ? 's' : ''} (${escapeHtml(occasion)})</div>
      <div><strong>Package:</strong> ${escapeHtml(pkg.name)}</div>
      ${special_notes ? `<div><strong>Notes:</strong> ${escapeHtml(special_notes)}</div>` : ''}
      <div style="margin-top:8px;font-weight:700;color:#16a34a;">Total: ${escapeHtml(formatRupiah(savedTotal))}</div>
    `;
  }
  if (confirmModalBackdrop) confirmModalBackdrop.hidden = false;
  if (result.source === 'local') {
    showToast('Reservation saved on this device. Sign in to sync it with Supabase.');
  } else {
    await refreshMyReservations();
  }
  if (submitButton) submitButton.disabled = false;
});

confirmModalBackdrop?.addEventListener('click', (e) => {
  if (e.target === confirmModalBackdrop) {
    confirmModalBackdrop.hidden = true;
  }
});

// Set minimum selectable date to tomorrow (H-1 lead time, local timezone)
if (eventDateInput) {
  eventDateInput.min = getTomorrowIsoDate();
}

renderPackageOptions(FALLBACK_RESERVATION_PACKAGES);
updateSummary();
void refreshMyReservations();

void fetchMenuCatalog()
  .then((catalog) => {
    if (Array.isArray(catalog?.menus) && catalog.menus.length > 0) {
      renderPackageOptions(catalog.menus);
      updateSummary();
    }
  })
  .catch(() => {
    // keep active fallback packages if Supabase is offline
  });
