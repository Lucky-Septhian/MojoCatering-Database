import { formatRp } from './data/cartStore.js';
import { cancelOrder, fetchOrderByNumber } from './data/supabaseStore.js';
import { escapeHtml } from './lib/sanitize.js';
import { initNavbar } from './navbar.js';

const orderPage = document.body.getAttribute('data-order-page') || '';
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

function getLatestOrder() {
  const queryOrder = new URLSearchParams(window.location.search).get('order');
  if (queryOrder) {
    return {
      order_code: queryOrder.trim(),
      payment_method: '',
      totals: { totalItems: 0, subtotal: 0, deliveryFee: 0, tax: 0, discount: 0, total: 0 },
    };
  }
  try {
    const active = JSON.parse(localStorage.getItem('mojoActivePayment') || 'null');
    if (active?.order_code) return active;
  } catch {
    // ignore
  }
  return {
    order_code: 'ORD-DEMO-001',
    payment_method: 'QRIS',
    totals: { totalItems: 0, subtotal: 0, deliveryFee: 0, tax: 0, discount: 0, total: 0 },
  };
}

function formatScheduleDateTime(dateStr, timeStr) {
  if (!dateStr) return '-';
  const parsed = new Date(`${dateStr}T00:00:00`);
  const formattedDate = Number.isNaN(parsed.getTime())
    ? dateStr
    : parsed.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  return timeStr ? `${formattedDate} at ${String(timeStr).slice(0, 5)}` : formattedDate;
}

function formatTimestamp(isoStr) {
  if (!isoStr) return '-';
  const parsed = new Date(isoStr);
  if (Number.isNaN(parsed.getTime())) return isoStr;
  return parsed.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

let order = getLatestOrder();

/* ==========================================================================
   Order Success Page
   ========================================================================== */
if (orderPage === 'success') {
  const successOrderId = document.getElementById('successOrderId');
  const successTitle = document.getElementById('orderSuccessHeading');
  const successSubtitle = document.querySelector('.order-success-subtitle');
  const downloadReceiptBtn = document.getElementById('downloadReceiptBtn');
  const trackOrderLink = document.querySelector('.btn-track-order');

  if (successOrderId) {
    successOrderId.textContent = `#${order.order_code}`;
  }
  if (trackOrderLink && order.order_code) {
    trackOrderLink.setAttribute(
      'href',
      `/customer/order-tracking.html?order=${encodeURIComponent(order.order_code)}`
    );
  }

  void fetchOrderByNumber(order.order_code).then((savedOrder) => {
    if (!savedOrder) return;
    order = {
      ...order,
      ...savedOrder,
      totals: { ...order.totals, total: savedOrder.total_amount },
    };

    const isCod =
      savedOrder.payment_method === 'Cash on Delivery' || savedOrder.payment_method === 'COD';
    if (savedOrder.order_status === 'Cancelled' || savedOrder.payment_status === 'Rejected') {
      if (successTitle) successTitle.textContent = 'Order Cancelled / Payment Rejected';
      if (successSubtitle) {
        successSubtitle.textContent =
          savedOrder.rejection_reason || 'This order was cancelled or payment could not be verified.';
      }
    } else if (!isCod && savedOrder.payment_status !== 'Paid') {
      if (successTitle) successTitle.textContent = 'Order Received — Pending Verification';
      if (successSubtitle) {
        successSubtitle.textContent =
          'Your order is recorded and awaiting admin payment verification.';
      }
    }
  });

  downloadReceiptBtn?.addEventListener('click', () => {
    const receiptText = [
      'MOJO KITCHEN CATERING — PAYMENT RECEIPT',
      '=======================================',
      `Order ID       : #${order.order_code}`,
      `Payment Method : ${
        { BANK_TRANSFER: 'Bank Transfer', QRIS: 'QRIS', COD: 'Cash on Delivery' }[order.payment_method] ||
        order.payment_method ||
        'QRIS'
      }`,
      `Total Amount   : ${formatRp(order.totals?.total ?? 0)}`,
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
  initNavbar({ onToast: showToast });

  const trackingOrderId = document.getElementById('trackingOrderId');
  const trackingEta = document.getElementById('trackingEta');
  const trackingAddress = document.getElementById('trackingAddress');
  const trackingSchedule = document.getElementById('trackingSchedule');
  const trackingCourierName = document.getElementById('trackingCourierName');
  const trackingCourierPhone = document.getElementById('trackingCourierPhone');
  const trackingTimeline = document.getElementById('trackingTimeline');
  const cancelOrderBtn = document.getElementById('cancelOrderBtn');
  const contactCourierBtn = document.getElementById('contactCourierBtn');
  const needHelpBtn = document.getElementById('needHelpBtn');

  const stepReceived = document.getElementById('stepReceived');
  const stepPreparing = document.getElementById('stepPreparing');
  const stepDelivery = document.getElementById('stepDelivery');
  const stepCompleted = document.getElementById('stepCompleted');
  const stepperFill = document.getElementById('stepperFill');

  let activeCourierPhone = '';
  let activeCourierName = '';

  function updateStepper(orderStatus) {
    const steps = [stepReceived, stepPreparing, stepDelivery, stepCompleted];
    steps.forEach((step) => {
      if (!step) return;
      step.classList.remove('stepper__step--done', 'stepper__step--active');
      step.querySelector('.stepper__circle')?.classList.add('stepper__circle--pending');
    });

    if (orderStatus === 'Cancelled') {
      if (stepperFill) stepperFill.style.width = '0%';
      return;
    }

    const stageMap = {
      Pending: 0,
      Paid: 0,
      Preparing: 1,
      'On Delivery': 2,
      Completed: 3,
    };
    const activeIdx = stageMap[orderStatus] ?? 0;
    const widthPct = [16, 48, 76, 100][activeIdx] ?? 16;
    if (stepperFill) stepperFill.style.width = `${widthPct}%`;

    steps.forEach((step, idx) => {
      if (!step) return;
      const circle = step.querySelector('.stepper__circle');
      if (idx < activeIdx || (activeIdx === 3 && idx === 3)) {
        step.classList.add('stepper__step--done');
        circle?.classList.remove('stepper__circle--pending');
      } else if (idx === activeIdx) {
        step.classList.add('stepper__step--active');
        circle?.classList.remove('stepper__circle--pending');
      }
    });
  }

  function renderTimeline(data) {
    if (!trackingTimeline) return;
    const events = [
      {
        title: 'Order Received',
        time: formatTimestamp(data.created_at),
        current: data.order_status === 'Pending' || data.order_status === 'Paid',
      },
    ];

    if (['Preparing', 'On Delivery', 'Completed'].includes(data.order_status)) {
      events.push({
        title: 'Preparing Your Order',
        time: data.payment_status === 'Paid' ? 'Payment verified' : 'In kitchen queue',
        current: data.order_status === 'Preparing',
      });
    }
    if (['On Delivery', 'Completed'].includes(data.order_status)) {
      events.push({
        title: 'Out for Delivery',
        time: data.delivery?.picked_up_at
          ? formatTimestamp(data.delivery.picked_up_at)
          : 'Assigned to courier',
        current: data.order_status === 'On Delivery',
      });
    }
    if (data.order_status === 'Completed') {
      events.push({
        title: 'Order Completed',
        time: data.delivery?.delivered_at ? formatTimestamp(data.delivery.delivered_at) : 'Delivered',
        current: true,
      });
    }
    if (data.order_status === 'Cancelled') {
      events.push({
        title: 'Order Cancelled',
        time: data.rejection_reason || 'Cancelled',
        current: true,
      });
    }

    trackingTimeline.innerHTML = events
      .map(
        (ev) => `
        <li class="timeline-item ${ev.current ? 'timeline-item--current' : ''}">
          <div class="timeline-item__top">
            <span class="timeline-dot ${ev.current ? 'timeline-dot--current' : ''}" aria-hidden="true"></span>
            <strong class="timeline-item__title ${ev.current ? 'timeline-item__title--green' : ''}">${escapeHtml(ev.title)}</strong>
          </div>
          <p class="timeline-item__time">${escapeHtml(ev.time)}</p>
        </li>
      `
      )
      .join('');
  }

  function applyOrderDetails(data) {
    if (!data) return;
    order = { ...order, ...data };
    if (trackingOrderId) {
      trackingOrderId.textContent = `Order #${data.order_code} · ${data.order_status || 'Pending'}`;
    }
    updateStepper(data.order_status || 'Pending');

    const scheduleStr = formatScheduleDateTime(data.delivery_date, data.delivery_time);
    if (trackingEta) trackingEta.textContent = scheduleStr;
    if (trackingSchedule) trackingSchedule.textContent = scheduleStr;

    if (trackingAddress) {
      if (data.address) {
        const addrParts = [
          data.address.full_address,
          data.address.city,
          data.address.postal_code,
        ].filter(Boolean);
        trackingAddress.textContent = addrParts.join(', ');
      } else {
        trackingAddress.textContent = '-';
      }
    }

    activeCourierName = data.delivery?.courier_name || '';
    activeCourierPhone = data.delivery?.courier_phone || '';
    if (trackingCourierName) {
      trackingCourierName.textContent = activeCourierName || 'Awaiting courier assignment';
    }
    if (trackingCourierPhone) {
      trackingCourierPhone.textContent = activeCourierPhone || '-';
    }

    renderTimeline(data);

    if (cancelOrderBtn) {
      cancelOrderBtn.hidden = !(data.db_order_id && data.order_status === 'Pending');
    }
  }

  if (trackingOrderId) {
    trackingOrderId.textContent = `Order #${order.order_code}`;
  }

  void fetchOrderByNumber(order.order_code).then((savedOrder) => {
    if (savedOrder) {
      applyOrderDetails(savedOrder);
    } else if (order.address) {
      applyOrderDetails({
        ...order,
        order_status: order.order_status || 'Pending',
        address: {
          full_address: order.address.street_address,
          city: order.address.city,
          postal_code: order.address.postal_code,
        },
      });
    }
  });

  cancelOrderBtn?.addEventListener('click', async () => {
    if (!order?.db_order_id) return;
    cancelOrderBtn.disabled = true;
    const res = await cancelOrder(order.db_order_id, 'Cancelled by customer');
    if (!res.ok) {
      showToast(res.error || 'Unable to cancel order.');
      cancelOrderBtn.disabled = false;
      return;
    }
    showToast('Order cancelled and item stock restored.');
    const refreshed = await fetchOrderByNumber(order.order_code);
    if (refreshed) applyOrderDetails(refreshed);
  });

  contactCourierBtn?.addEventListener('click', () => {
    if (!activeCourierName) {
      showToast('A courier has not been assigned to this order yet.');
      return;
    }
    showToast(`Courier ${activeCourierName} — Phone: ${activeCourierPhone || 'N/A'}`);
  });

  needHelpBtn?.addEventListener('click', () => {
    showToast('Mojo Kitchen Support Malang — WhatsApp: 0899-0000-0000');
  });
}
