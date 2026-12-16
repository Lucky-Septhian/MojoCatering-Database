import { formatRp } from './data/cartStore.js';
import { cancelOrder, fetchOrderByNumber } from './data/supabaseStore.js';
import { requireAuth } from './lib/authGuard.js';
import { escapeHtml } from './lib/sanitize.js';
import { initNavbar } from './navbar.js';
import { showConfirmDialog } from './ui/dialog.js';

const orderPage = document.body.getAttribute('data-order-page') || '';
const toastEl = document.getElementById('actionToast');
let toastTimer = null;

function formatDateTimeDisplay(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return String(isoString);
  return d.toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function formatDateOnlyDisplay(isoDate) {
  if (!isoDate) return '';
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(isoDate);
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function showToast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('toast--visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('toast--visible');
  }, 2600);
}

function getLatestStoredOrder() {
  try {
    const active = JSON.parse(localStorage.getItem('mojoActivePayment') || 'null');
    if (active?.order_code) return active;
  } catch {
    // ignore
  }
  return null;
}

async function initOrderPage() {
  const profile = await requireAuth({ allowedRoles: ['customer', 'admin', 'courier'] });
  if (!profile) return;

  if (orderPage === 'tracking') {
    initNavbar({ onToast: showToast });
  }

  const urlOrder = new URLSearchParams(window.location.search).get('order');
  let order = getLatestStoredOrder();
  const orderCode = urlOrder || order?.order_code || '';

  if (!orderCode) {
    window.location.replace('/customer/profile-orders.html');
    return;
  }

  const savedOrder = await fetchOrderByNumber(orderCode);
  if (savedOrder) {
    order = {
      ...(order || {}),
      ...savedOrder,
      totals: savedOrder.totals || order?.totals,
    };
  } else if (!order) {
    showToast('Order details not found.');
    return;
  }

  /* ==========================================================================
     Order Success Page
     ========================================================================== */
  if (orderPage === 'success') {
    const successOrderId = document.getElementById('successOrderId');
    const iconEl = document.getElementById('orderSuccessIcon');
    const headingEl = document.getElementById('orderSuccessHeading');
    const subtitleEl = document.getElementById('orderSuccessSubtitle');
    const trackOrderLink = document.getElementById('trackOrderLink');
    const reuploadProofLink = document.getElementById('reuploadProofLink');
    const downloadReceiptBtn = document.getElementById('downloadReceiptBtn');

    if (successOrderId) {
      successOrderId.textContent = `#${order.order_code}`;
    }
    if (trackOrderLink) {
      trackOrderLink.href = `/customer/order-tracking.html?order=${encodeURIComponent(order.order_code)}`;
    }

    const methodLabel =
      { BANK_TRANSFER: 'Bank Transfer', QRIS: 'QRIS', COD: 'Cash on Delivery' }[
        order.payment_method
      ] ||
      order.payment_method ||
      'QRIS';

    if (headingEl && subtitleEl) {
      iconEl?.classList.remove('order-success-icon--pending', 'order-success-icon--danger');
      headingEl.classList.remove('order-success-title--pending', 'order-success-title--danger');
      if (reuploadProofLink) reuploadProofLink.hidden = true;

      if (order.order_status === 'Cancelled' || order.order_status === 'Refunded') {
        iconEl?.classList.add('order-success-icon--danger');
        headingEl.classList.add('order-success-title--danger');
        headingEl.textContent = order.order_status === 'Refunded' ? 'Order Refunded' : 'Order Cancelled';
        subtitleEl.textContent =
          order.rejection_reason || `This order has been marked as ${order.order_status.toLowerCase()}.`;
      } else if (order.payment_status === 'Rejected') {
        iconEl?.classList.add('order-success-icon--danger');
        headingEl.classList.add('order-success-title--danger');
        headingEl.textContent = 'Payment Rejected';
        subtitleEl.textContent =
          order.rejection_reason || 'Your payment proof was rejected. Please upload a valid receipt.';
        if (reuploadProofLink) {
          const target =
            order.payment_method === 'QRIS' ? '/customer/payment-qris.html' : '/customer/payment-bank.html';
          reuploadProofLink.href = `${target}?order=${encodeURIComponent(order.order_code)}`;
          reuploadProofLink.hidden = false;
        }
      } else if (order.payment_status === 'Paid') {
        headingEl.textContent = 'Thank You for Your Order!';
        subtitleEl.textContent =
          'Your payment was verified and your catering order is officially confirmed.';
      } else if (methodLabel === 'Cash on Delivery') {
        headingEl.textContent = 'Order Received (COD)!';
        subtitleEl.textContent =
          'Your Cash on Delivery order has been placed. Please prepare exact cash upon delivery.';
      } else {
        iconEl?.classList.add('order-success-icon--pending');
        headingEl.classList.add('order-success-title--pending');
        headingEl.textContent = 'Order Received — Awaiting Verification';
        subtitleEl.textContent =
          'Your order is recorded and awaiting payment verification by our team.';
      }
    }

    downloadReceiptBtn?.addEventListener('click', () => {
      const totalAmount = order.totals?.total ?? order.total_amount ?? 0;
      const receiptText = [
        'MOJO KITCHEN CATERING — ORDER RECEIPT',
        '=======================================',
        `Order ID       : #${order.order_code}`,
        `Payment Method : ${methodLabel}`,
        `Total Amount   : ${formatRp(totalAmount)}`,
        `Payment Status : ${order.payment_status || 'Pending'}`,
        `Order Status   : ${order.order_status || 'Pending'}`,
        '=======================================',
        'Thank you for ordering with Mojo Kitchen Malang!',
      ].join('\n');

      const blob = new Blob([receiptText], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Receipt-${order.order_code}.txt`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showToast(`Receipt-${order.order_code}.txt downloaded.`);
    });
  }

  /* ==========================================================================
     Order Tracking Page
     ========================================================================== */
  if (orderPage === 'tracking') {
    const trackingOrderId = document.getElementById('trackingOrderId');
    const statusBannerEl = document.getElementById('trackingStatusBanner');
    const stepperLineFillEl = document.getElementById('trackingStepperLineFill');
    const trackingEtaEl = document.getElementById('trackingEta');
    const trackingAddressEl = document.getElementById('trackingAddress');
    const trackingCourierNameEl = document.getElementById('trackingCourierName');
    const trackingCourierPhoneEl = document.getElementById('trackingCourierPhone');
    const trackingScheduleEl = document.getElementById('trackingSchedule');
    const trackingItemsListEl = document.getElementById('trackingItemsList');
    const trackingTimelineListEl = document.getElementById('trackingTimelineList');
    const trackingReuploadLink = document.getElementById('trackingReuploadLink');
    const contactCourierBtn = document.getElementById('contactCourierBtn');
    const needHelpBtn = document.getElementById('needHelpBtn');
    const cancelOrderBtn = document.getElementById('cancelOrderBtn');

    if (trackingOrderId) {
      trackingOrderId.textContent = `Order #${order.order_code} · ${order.order_status || 'Pending'} (${order.payment_status || 'Pending'})`;
    }

    if (statusBannerEl) {
      statusBannerEl.className = 'tracking-status-banner';
      if (order.order_status === 'Cancelled' || order.order_status === 'Refunded') {
        statusBannerEl.textContent = `This order is ${order.order_status.toLowerCase()}.${order.rejection_reason ? ` Reason: ${order.rejection_reason}` : ''}`;
        statusBannerEl.classList.add('tracking-status-banner--danger');
        statusBannerEl.hidden = false;
      } else if (order.payment_status === 'Rejected') {
        statusBannerEl.textContent = `Payment proof rejected: ${order.rejection_reason || 'Please upload a valid receipt.'}`;
        statusBannerEl.classList.add('tracking-status-banner--danger');
        statusBannerEl.hidden = false;
      } else if (order.order_status === 'Pending' && order.payment_method !== 'COD') {
        statusBannerEl.textContent = 'Awaiting payment verification before kitchen preparation begins.';
        statusBannerEl.classList.add('tracking-status-banner--warning');
        statusBannerEl.hidden = false;
      } else {
        statusBannerEl.hidden = true;
      }
    }

    if (trackingReuploadLink) {
      if (order.payment_status === 'Rejected' && order.order_status !== 'Cancelled' && order.order_status !== 'Refunded') {
        const target =
          order.payment_method === 'QRIS' ? '/customer/payment-qris.html' : '/customer/payment-bank.html';
        trackingReuploadLink.href = `${target}?order=${encodeURIComponent(order.order_code)}`;
        trackingReuploadLink.hidden = false;
      } else {
        trackingReuploadLink.hidden = true;
      }
    }

    const resolveActiveStep = () => {
      if (order.order_status === 'Cancelled' || order.order_status === 'Refunded') return 0;
      const deliveryStatus = order.delivery?.delivery_status;
      if (order.order_status === 'Completed' || deliveryStatus === 'Delivered') return 4;
      if (order.order_status === 'On Delivery' || deliveryStatus === 'Out For Delivery') return 3;
      if (order.order_status === 'Paid' || order.order_status === 'Preparing' || deliveryStatus === 'Assigned') return 2;
      return 1;
    };

    const currentStep = resolveActiveStep();
    const fillMap = { 0: '0%', 1: '0%', 2: '33%', 3: '66%', 4: '100%' };
    if (stepperLineFillEl) stepperLineFillEl.style.width = fillMap[currentStep] || '0%';

    document.querySelectorAll('.stepper__step[data-step]').forEach((stepEl) => {
      const stepNum = Number(stepEl.getAttribute('data-step'));
      const circle = stepEl.querySelector('.stepper__circle');
      stepEl.classList.remove('stepper__step--done', 'stepper__step--active');
      circle?.classList.remove('stepper__circle--pending');
      if (currentStep === 0 || stepNum > currentStep) {
        circle?.classList.add('stepper__circle--pending');
      } else if (stepNum < currentStep || currentStep === 4) {
        stepEl.classList.add('stepper__step--done');
      } else {
        stepEl.classList.add('stepper__step--active');
      }
    });

    const formattedDeliveryDate = formatDateOnlyDisplay(order.delivery_date);
    const formattedSchedule = formattedDeliveryDate
      ? `${formattedDeliveryDate}${order.delivery_time ? `, ${order.delivery_time}` : ''}`
      : 'Schedule confirmed after verification';
    if (trackingEtaEl) trackingEtaEl.textContent = formattedSchedule;
    if (trackingScheduleEl) trackingScheduleEl.textContent = formattedSchedule;

    if (trackingAddressEl) {
      if (order.address) {
        const parts = [
          order.address.recipient_name,
          order.address.street_address,
          order.address.district,
          order.address.city,
          order.address.postal_code,
        ].filter(Boolean);
        trackingAddressEl.textContent = parts.join(', ');
      } else {
        trackingAddressEl.textContent = 'Delivery address unavailable';
      }
    }

    if (trackingCourierNameEl) {
      trackingCourierNameEl.textContent = order.courier?.user_name || 'Awaiting courier assignment';
    }
    if (trackingCourierPhoneEl) {
      if (order.courier?.phone) {
        const cleanTel = String(order.courier.phone).replace(/[^\d+]/g, '');
        trackingCourierPhoneEl.innerHTML = `<a class="details-phone-link" href="tel:${escapeHtml(cleanTel)}">${escapeHtml(order.courier.phone)}</a>`;
      } else {
        trackingCourierPhoneEl.textContent = order.delivery?.delivery_status
          ? `Delivery status: ${order.delivery.delivery_status}`
          : '';
      }
    }

    if (trackingItemsListEl) {
      const items = Array.isArray(order.items) ? order.items : [];
      if (items.length === 0) {
        trackingItemsListEl.innerHTML =
          '<li class="tracking-item-row"><span class="tracking-item-row__meta">No itemized dishes found for this order.</span></li>';
      } else {
        trackingItemsListEl.innerHTML = items
          .map(
            (item) => `
            <li class="tracking-item-row">
              <div>
                <p class="tracking-item-row__name">${escapeHtml(item.name)} &times; ${escapeHtml(item.quantity)}</p>
                ${item.note ? `<p class="tracking-item-row__meta">Note: ${escapeHtml(item.note)}</p>` : ''}
              </div>
              <span class="tracking-item-row__price">${escapeHtml(formatRp((Number(item.unit_price) || 0) * (Number(item.quantity) || 1)))}</span>
            </li>
          `
          )
          .join('');
      }
    }

    if (trackingTimelineListEl) {
      const events = [];
      events.push({
        title: 'Order Placed',
        time: formatDateTimeDisplay(order.created_at) || 'Recorded',
        current: currentStep === 1,
      });

      if (order.payment_status === 'Paid' || currentStep >= 2) {
        events.push({
          title: order.payment_method === 'COD' ? 'COD Order Confirmed & Preparing' : 'Payment Verified & Preparing',
          time: order.delivery?.assigned_at
            ? `Prepared before ${formatDateTimeDisplay(order.delivery.assigned_at)}`
            : 'In progress',
          current: currentStep === 2,
        });
      }

      if (order.delivery?.assigned_at) {
        events.push({
          title: `Courier Assigned (${order.courier?.user_name || 'Courier'})`,
          time: formatDateTimeDisplay(order.delivery.assigned_at),
          current: currentStep === 2 && !order.delivery?.picked_up_at,
        });
      }

      if (order.delivery?.picked_up_at || currentStep >= 3) {
        events.push({
          title: 'Out for Delivery',
          time: formatDateTimeDisplay(order.delivery?.picked_up_at) || 'In transit',
          current: currentStep === 3,
        });
      }

      if (order.delivery?.delivered_at || currentStep === 4) {
        events.push({
          title: 'Delivered & Completed',
          time: formatDateTimeDisplay(order.delivery?.delivered_at) || 'Completed',
          current: currentStep === 4,
        });
      }

      if (order.order_status === 'Cancelled' || order.order_status === 'Refunded') {
        events.push({
          title: `Order ${order.order_status}`,
          time: order.rejection_reason || 'Order closed',
          current: true,
        });
      }

      trackingTimelineListEl.innerHTML = events
        .map(
          (ev) => `
          <li class="timeline-item${ev.current ? ' timeline-item--current' : ''}">
            <div class="timeline-item__top">
              <span class="timeline-dot${ev.current ? ' timeline-dot--current' : ''}" aria-hidden="true"></span>
              <strong class="timeline-item__title${ev.current ? ' timeline-item__title--green' : ''}">${escapeHtml(ev.title)}</strong>
            </div>
            <p class="timeline-item__time">${escapeHtml(ev.time)}</p>
          </li>
        `
        )
        .join('');
    }

    if (cancelOrderBtn) {
      cancelOrderBtn.hidden = !(
        order.db_order_id &&
        order.order_status === 'Pending' &&
        order.payment_status !== 'Paid'
      );
      cancelOrderBtn.addEventListener('click', async () => {
        const confirmed = await showConfirmDialog({
          title: 'Cancel Pending Order?',
          message: `Are you sure you want to cancel order #${order.order_code}? This action cannot be undone.`,
          confirmLabel: 'Yes, Cancel Order',
          cancelLabel: 'Keep Order',
          tone: 'danger',
        });
        if (!confirmed) return;

        cancelOrderBtn.disabled = true;
        const res = await cancelOrder(order.db_order_id, 'Cancelled by customer');
        if (!res.ok) {
          cancelOrderBtn.disabled = false;
          showToast(res.error || 'Unable to cancel order.');
          return;
        }
        order.order_status = 'Cancelled';
        if (trackingOrderId) {
          trackingOrderId.textContent = `Order #${order.order_code} · Cancelled`;
        }
        if (statusBannerEl) {
          statusBannerEl.className = 'tracking-status-banner tracking-status-banner--danger';
          statusBannerEl.textContent = 'This order has been cancelled.';
          statusBannerEl.hidden = false;
        }
        cancelOrderBtn.hidden = true;
        showToast('Order cancelled.');
      });
    }

    if (contactCourierBtn) {
      contactCourierBtn.hidden = !order.courier?.user_name;
      contactCourierBtn.addEventListener('click', () => {
        if (order.courier?.phone) {
          const cleanTel = String(order.courier.phone).replace(/[^\d+]/g, '');
          window.location.href = `tel:${cleanTel}`;
        } else if (order.courier?.user_name) {
          showToast(`Courier ${order.courier.user_name} — contact details unavailable.`);
        }
      });
    }

    needHelpBtn?.addEventListener('click', () => {
      showToast('Mojo Kitchen Malang Support — WhatsApp / call admin for assistance.');
    });
  }
}

void initOrderPage();
