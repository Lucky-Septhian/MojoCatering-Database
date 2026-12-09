import { formatRp } from './data/cartStore.js';
import { cancelOrder, fetchOrderByNumber } from './data/supabaseStore.js';
import { requireAuth } from './lib/authGuard.js';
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
    const headingEl = document.getElementById('orderSuccessHeading');
    const subtitleEl = document.getElementById('orderSuccessSubtitle');
    const trackOrderLink = document.getElementById('trackOrderLink');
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
      if (order.order_status === 'Cancelled') {
        headingEl.textContent = 'Order Cancelled';
        subtitleEl.textContent =
          order.rejection_reason || 'This order has been cancelled.';
      } else if (order.payment_status === 'Rejected') {
        headingEl.textContent = 'Payment Rejected';
        subtitleEl.textContent =
          order.rejection_reason || 'Your payment proof was rejected. Please upload a valid receipt.';
      } else if (order.payment_status === 'Paid') {
        headingEl.textContent = 'Thank You for Your Order!';
        subtitleEl.textContent =
          'Your payment was verified and your catering order is officially confirmed.';
      } else if (methodLabel === 'Cash on Delivery') {
        headingEl.textContent = 'Order Received (COD)!';
        subtitleEl.textContent =
          'Your Cash on Delivery order has been placed. Please prepare exact cash upon delivery.';
      } else {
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
    initNavbar({ onToast: showToast });

    const trackingOrderId = document.getElementById('trackingOrderId');
    const contactCourierBtn = document.getElementById('contactCourierBtn');
    const needHelpBtn = document.getElementById('needHelpBtn');
    const cancelOrderBtn = document.getElementById('cancelOrderBtn');

    if (trackingOrderId) {
      trackingOrderId.textContent = `Order #${order.order_code} · ${order.order_status || 'Pending'}`;
    }

    if (cancelOrderBtn) {
      cancelOrderBtn.hidden = !(
        order.db_order_id &&
        order.order_status === 'Pending' &&
        order.payment_status !== 'Paid'
      );
      cancelOrderBtn.addEventListener('click', async () => {
        if (!window.confirm('Cancel this pending order?')) return;
        cancelOrderBtn.disabled = true;
        const res = await cancelOrder(order.db_order_id, 'Cancelled by customer');
        if (!res.ok) {
          cancelOrderBtn.disabled = false;
          showToast(res.error || 'Unable to cancel order.');
          return;
        }
        order.order_status = 'Cancelled';
        if (trackingOrderId) trackingOrderId.textContent = `Order #${order.order_code} · Cancelled`;
        cancelOrderBtn.hidden = true;
        showToast('Order cancelled.');
      });
    }

    contactCourierBtn?.addEventListener('click', () => {
      if (order.courier?.user_name) {
        showToast(`Courier ${order.courier.user_name} (${order.courier.phone || 'Contact Admin'})`);
      } else {
        showToast('No courier assigned to this order yet.');
      }
    });

    needHelpBtn?.addEventListener('click', () => {
      showToast('Mojo Kitchen Support Malang — please contact admin.');
    });
  }
}

void initOrderPage();
