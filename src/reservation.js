import { formatRp } from './data/cartStore.js';
import { fetchMenuCatalog } from './data/menuApi.js';
import { createReservationAtomic, formatLocalIsoDate } from './data/supabaseStore.js';
import { getVerifiedSessionProfile } from './lib/authGuard.js';
import { escapeHtml, safeImageUrl } from './lib/sanitize.js';
import { initNavbar } from './navbar.js';

const form = document.getElementById('reservationForm');
const authNoticeEl = document.getElementById('resAuthNotice');
const eventDateInput = document.getElementById('eventDate');
const eventDateHintEl = document.getElementById('eventDateHint');
const eventTimeInput = document.getElementById('eventTime');
const guestCountInput = document.getElementById('guestCount');
const guestCountHintEl = document.getElementById('guestCountHint');
const occasionSelect = document.getElementById('eventOccasion');
const specialRequestsInput = document.getElementById('specialRequests');
const packageListEl = document.getElementById('packageList');
const submitBtn = document.getElementById('submitReservationBtn');

const summaryDateEl = document.getElementById('summaryDate');
const summaryTimeEl = document.getElementById('summaryTime');
const summaryGuestsEl = document.getElementById('summaryGuests');
const summaryPackageEl = document.getElementById('summaryPackage');
const summarySubtotalEl = document.getElementById('summarySubtotal');
const summaryTaxEl = document.getElementById('summaryTax');
const summaryTotalEl = document.getElementById('summaryTotal');
const errorEl = document.getElementById('reservationError');
const toastEl = document.getElementById('actionToast');

let toastTimer = null;
let packages = [];
let minDateIso = '';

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
  if (errorEl) {
    errorEl.textContent = message;
    errorEl.hidden = false;
  }
  showToast(message);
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

function getMinBookingDateIso() {
  const minDate = new Date();
  minDate.setDate(minDate.getDate() + 2);
  return formatLocalIsoDate(minDate);
}

function getSelectedPackage() {
  const checked = form?.querySelector('input[name="payment_method"]');
  void checked;
  const radio = packageListEl?.querySelector('input[name="package_id"]:checked');
  if (!radio) return null;
  const menuId = Number(radio.value);
  return packages.find((p) => p.menu_id === menuId) || null;
}

function getSelectedPaymentMethod() {
  return form?.querySelector('input[name="payment_method"]:checked')?.value || 'QRIS';
}

function syncPaymentOptionCards() {
  const method = getSelectedPaymentMethod();
  document.querySelectorAll('[data-res-payment-card]').forEach((card) => {
    card.classList.toggle(
      'res-payment-option--selected',
      card.getAttribute('data-res-payment-card') === method
    );
  });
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

  if (pkg && guestCountInput) {
    guestCountInput.min = String(pkg.minimum_order);
    if (guestCountHintEl) {
      guestCountHintEl.textContent = `Minimum ${pkg.minimum_order} guests required for ${pkg.name}.`;
    }
  }

  const effectiveGuests = guests > 0 ? guests : 0;
  const subtotal = pkg ? Math.round((Number(pkg.price) || 0) * effectiveGuests) : 0;
  const tax = Math.round(subtotal * 0.1);
  const total = subtotal + tax;

  if (summarySubtotalEl) summarySubtotalEl.textContent = formatRp(subtotal);
  if (summaryTaxEl) summaryTaxEl.textContent = formatRp(tax);
  if (summaryTotalEl) summaryTotalEl.textContent = formatRp(total);

  packageListEl?.querySelectorAll('[data-package-card]').forEach((card) => {
    const radio = card.querySelector('input[type="radio"]');
    card.classList.toggle('package-card--selected', Boolean(radio?.checked));
  });

  if (errorEl) errorEl.hidden = true;
  syncPaymentOptionCards();

  return { subtotal, tax, total, guests, pkg };
}

function renderPackages() {
  if (!packageListEl) return;
  if (!packages.length) {
    packageListEl.innerHTML =
      '<p class="res-loading">No catering packages are currently available. Please contact Mojo Kitchen Malang.</p>';
    if (submitBtn) submitBtn.disabled = true;
    updateSummary();
    return;
  }

  const urlPkg = Number(new URLSearchParams(window.location.search).get('package'));
  const defaultPkg =
    packages.find((p) => p.menu_id === urlPkg) || packages[0];

  packageListEl.innerHTML = packages
    .map((pkg) => {
      const checked = pkg.menu_id === defaultPkg.menu_id;
      const safeName = escapeHtml(pkg.name);
      const safeImg = escapeHtml(safeImageUrl(pkg.image_url));
      const minOrder = Math.max(1, Number(pkg.minimum_order) || 1);
      return `
        <label class="package-card${checked ? ' package-card--selected' : ''}" data-package-card>
          <input
            type="radio"
            name="package_id"
            value="${escapeHtml(pkg.menu_id)}"
            class="package-card__radio"
            ${checked ? 'checked' : ''}
          />
          <span class="package-card__indicator" aria-hidden="true">
            <span class="package-card__dot"></span>
          </span>
          <div class="package-card__thumb">
            <img src="${safeImg}" alt="${safeName}" width="128" height="128" loading="lazy" />
          </div>
          <div class="package-card__details">
            <div>
              <h3 class="package-card__title">${safeName}</h3>
              <p class="package-card__desc">${escapeHtml(pkg.description || '')}</p>
              <span class="package-card__badge">Min. ${escapeHtml(minOrder)} guests</span>
            </div>
            <p class="package-card__price">${escapeHtml(formatRp(pkg.price))} / guest</p>
          </div>
        </label>
      `;
    })
    .join('');

  if (guestCountInput && !guestCountInput.value) {
    guestCountInput.value = String(defaultPkg.minimum_order);
  }
  if (submitBtn) submitBtn.disabled = false;
  updateSummary();
}

[eventDateInput, eventTimeInput, guestCountInput, occasionSelect].forEach((el) => {
  el?.addEventListener('input', updateSummary);
  el?.addEventListener('change', updateSummary);
});

packageListEl?.addEventListener('change', (event) => {
  if (event.target.matches('input[name="package_id"]')) {
    const pkg = getSelectedPackage();
    if (pkg && guestCountInput && Number(guestCountInput.value || 0) < pkg.minimum_order) {
      guestCountInput.value = String(pkg.minimum_order);
    }
    updateSummary();
  }
});

form?.querySelectorAll('input[name="payment_method"]').forEach((radio) => {
  radio.addEventListener('change', syncPaymentOptionCards);
});

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (errorEl) errorEl.hidden = true;

  const profile = await getVerifiedSessionProfile();
  if (!profile) {
    showError('Please log in to confirm your reservation and proceed to payment.');
    window.setTimeout(() => {
      const returnTo = encodeURIComponent('/customer/reservation.html');
      window.location.href = `/customer/login.html?error=auth_required&returnTo=${returnTo}`;
    }, 650);
    return;
  }

  const event_date = eventDateInput?.value || '';
  const event_time = eventTimeInput?.value || '';
  const guest_count = Math.floor(Number(guestCountInput?.value) || 0);
  const occasion = (occasionSelect?.value || '').trim();
  const special_notes = (specialRequestsInput?.value || '').trim();
  const payment_method = getSelectedPaymentMethod();
  const { pkg } = updateSummary();

  if (!event_date || event_date < minDateIso) {
    showError(`Reservations must be booked at least H-2 (earliest date: ${formatDisplayDate(minDateIso)}).`);
    return;
  }
  if (!event_time || event_time < '07:00' || event_time > '16:00') {
    showError('Event time must be within Mojo Kitchen operating hours (07:00 – 16:00 WIB).');
    return;
  }
  if (!occasion) {
    showError('Please choose the occasion for your event.');
    return;
  }
  if (!pkg) {
    showError('Please select a catering package.');
    return;
  }
  if (guest_count < pkg.minimum_order || guest_count > 1000) {
    showError(`"${pkg.name}" requires between ${pkg.minimum_order} and 1000 guests.`);
    return;
  }
  if (payment_method !== 'QRIS' && payment_method !== 'BANK_TRANSFER') {
    showError('Reservations require QRIS or Bank Transfer full payment.');
    return;
  }

  if (submitBtn) submitBtn.disabled = true;
  const res = await createReservationAtomic({
    menu_id: pkg.menu_id,
    occasion,
    event_date,
    event_time,
    guest_count,
    special_notes,
    payment_method,
  });

  if (!res.ok || !res.data) {
    showError(res.error || 'Unable to submit reservation. Please try another slot or try again.');
    if (submitBtn) submitBtn.disabled = false;
    return;
  }

  try {
    localStorage.setItem('mojoActivePayment', JSON.stringify(res.data));
  } catch {
    // ignore storage errors
  }

  const targetPage =
    payment_method === 'BANK_TRANSFER' ? '/customer/payment-bank.html' : '/customer/payment-qris.html';
  window.location.href = `${targetPage}?reservation=${encodeURIComponent(res.data.order_code)}`;
});

async function initReservationPage() {
  initNavbar({ onToast: showToast });

  minDateIso = getMinBookingDateIso();
  if (eventDateInput) {
    eventDateInput.min = minDateIso;
    if (!eventDateInput.value || eventDateInput.value < minDateIso) {
      eventDateInput.value = minDateIso;
    }
  }
  if (eventDateHintEl) {
    eventDateHintEl.textContent = `Earliest available date: ${formatDisplayDate(minDateIso)} (H-2)`;
  }

  const [profile, catalogResult] = await Promise.all([
    getVerifiedSessionProfile(),
    fetchMenuCatalog().catch((err) => {
      console.error('Failed to load reservation packages:', err);
      return null;
    }),
  ]);

  if (authNoticeEl) {
    authNoticeEl.hidden = Boolean(profile);
  }

  const rawMenus = catalogResult?.menus || [];
  packages = rawMenus.filter(
    (item) => Number(item.category_id) === 1 && item.price !== null && Number(item.price) > 0
  );
  renderPackages();
}

void initReservationPage();
