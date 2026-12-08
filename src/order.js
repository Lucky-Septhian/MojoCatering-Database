import { formatRp } from './data/cartStore.js';
import { initNavbar } from './navbar.js';
import { fetchOrderByNumber } from './data/supabaseStore.js';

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
    totals: { totalItems: 16, subtotal: 790000, deliveryFee: 40000, tax: 83000, discount: 0, total: 913000 },
  };
}

let order = getLatestOrder();

/* ==========================================================================
   Order Success Page
   ========================================================================== */
if (orderPage === 'success') {
  const successOrderId = document.getElementById('successOrderId');
  const downloadReceiptBtn = document.getElementById('downloadReceiptBtn');

  if (successOrderId) {
    successOrderId.textContent = `#${order.order_code}`;
  }

  void fetchOrderByNumber(order.order_code).then((savedOrder) => {
    if (!savedOrder) return;
    order = { ...order, ...savedOrder, totals: { ...order.totals, total: savedOrder.total_amount } };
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
      `Total Paid     : ${formatRp(order.totals?.total || 913000)}`,
      `Status         : ${order.payment_status === 'Paid' ? 'PAID / BOOKED' : order.order_status || 'Pending'}`,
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
  const contactCourierBtn = document.getElementById('contactCourierBtn');
  const needHelpBtn = document.getElementById('needHelpBtn');

  if (trackingOrderId) {
    trackingOrderId.textContent = `Order #${order.order_code}`;
  }
  void fetchOrderByNumber(order.order_code).then((savedOrder) => {
    if (savedOrder && trackingOrderId) trackingOrderId.textContent = `Order #${savedOrder.order_code} · ${savedOrder.order_status}`;
  });

  contactCourierBtn?.addEventListener('click', () => {
    showToast('Courier Raka Wijaya — WhatsApp / Call: 0812-0000-0101');
  });

  needHelpBtn?.addEventListener('click', () => {
    showToast('Mojo Kitchen Support Malang — WhatsApp: 0899-0000-0000');
  });
}
