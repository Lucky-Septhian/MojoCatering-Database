import { formatRp } from './data/cartStore.js';
import {
  expirePaymentIfOverdue,
  fetchOrderByNumber,
  submitPaymentProof,
  uploadPaymentProof,
} from './data/supabaseStore.js';
import { requireAuth } from './lib/authGuard.js';

const flowPage = document.body.getAttribute('data-flow-page') || '';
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

function getStoredActivePayment() {
  try {
    const stored = JSON.parse(localStorage.getItem('mojoActivePayment') || 'null');
    return stored?.order_code ? stored : null;
  } catch {
    return null;
  }
}

function startCountdownFromExpiry(elementId, expiresAtIso, { onExpire } = {}) {
  const el = document.getElementById(elementId);
  if (!el) return;

  const computeRemaining = () => {
    if (!expiresAtIso) return 0;
    const diffSec = Math.floor((new Date(expiresAtIso).getTime() - Date.now()) / 1000);
    return Math.max(0, diffSec);
  };

  let remaining = computeRemaining();
  let expiredTriggered = false;

  const render = () => {
    const mins = String(Math.floor(remaining / 60)).padStart(2, '0');
    const secs = String(remaining % 60).padStart(2, '0');
    el.textContent = `${mins}:${secs}`;
  };

  render();
  if (remaining <= 0) {
    expiredTriggered = true;
    void onExpire?.();
    return;
  }

  const timerId = window.setInterval(() => {
    remaining = computeRemaining();
    render();
    if (remaining <= 0 && !expiredTriggered) {
      expiredTriggered = true;
      window.clearInterval(timerId);
      void onExpire?.();
    }
  }, 1000);
}

async function initPaymentFlow() {
  const profile = await requireAuth({ allowedRoles: ['customer', 'admin', 'courier'] });
  if (!profile) return;

  const urlOrder = new URLSearchParams(window.location.search).get('order');
  let activePayment = getStoredActivePayment();
  const orderCode = urlOrder || activePayment?.order_code || '';

  if (!orderCode) {
    window.location.replace('/customer/cart.html');
    return;
  }

  const dbOrder = await fetchOrderByNumber(orderCode);
  if (dbOrder) {
    activePayment = {
      ...(activePayment || {}),
      ...dbOrder,
      order_code: dbOrder.order_code,
      totals: dbOrder.totals,
    };
    try {
      localStorage.setItem('mojoActivePayment', JSON.stringify(activePayment));
    } catch {
      // ignore
    }
  } else if (!activePayment || !activePayment.totals) {
    window.location.replace('/customer/cart.html');
    return;
  }

  if (activePayment.payment_status === 'Paid') {
    window.location.replace(
      `/customer/order-success.html?order=${encodeURIComponent(activePayment.order_code)}`
    );
    return;
  }

  /* ==========================================================================
     QRIS Payment Page
     ========================================================================== */
  if (flowPage === 'qris') {
    const orderIdEl = document.getElementById('qrisOrderId');
    const totalAmountEl = document.getElementById('qrisTotalAmount');
    const checkStatusBtn = document.getElementById('checkStatusBtn');

    if (orderIdEl) orderIdEl.textContent = `#${activePayment.order_code}`;
    if (totalAmountEl) totalAmountEl.textContent = formatRp(activePayment.totals?.total || 0);

    const handleExpired = async () => {
      if (activePayment.order_status === 'Cancelled') {
        if (checkStatusBtn) checkStatusBtn.disabled = true;
        showToast('This order was cancelled because the payment deadline expired.');
        return;
      }
      const expRes = await expirePaymentIfOverdue(activePayment.db_payment_id);
      if (expRes?.expired) {
        activePayment.order_status = 'Cancelled';
        activePayment.payment_status = 'Rejected';
        if (checkStatusBtn) checkStatusBtn.disabled = true;
        showToast('Payment window expired. This order has been cancelled.');
      }
    };

    if (activePayment.order_status === 'Cancelled') {
      if (checkStatusBtn) checkStatusBtn.disabled = true;
      showToast('This order has been cancelled.');
    } else if (activePayment.expires_at) {
      startCountdownFromExpiry('countdownTimer', activePayment.expires_at, {
        onExpire: handleExpired,
      });
    } else {
      const timerEl = document.getElementById('countdownTimer');
      if (timerEl) timerEl.textContent = '15:00';
    }

    checkStatusBtn?.addEventListener('click', () => {
      window.location.href = `/customer/approval-qris.html?order=${encodeURIComponent(
        activePayment.order_code
      )}`;
    });
  }

  /* ==========================================================================
     Bank Transfer Pay-Now Page
     ========================================================================== */
  if (flowPage === 'bank') {
    const { totalItems = 0, subtotal = 0, deliveryFee = 0, tax = 0, discount = 0, total = 0 } =
      activePayment.totals || {};

    const setText = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    setText('bankTotalItems', `${totalItems} Item${totalItems === 1 ? '' : 's'}`);
    setText('bankSubtotal', formatRp(subtotal));
    setText('bankDelivery', formatRp(deliveryFee));
    setText('bankTax', formatRp(tax));
    setText('bankDiscount', discount > 0 ? `- ${formatRp(discount)}` : '-');
    setText('bankTotal', formatRp(total));

    const dropzone = document.getElementById('uploadDropzone');
    const fileInput = document.getElementById('receiptFileInput');
    const browseBtn = document.getElementById('browseFilesBtn');
    const statusText = document.getElementById('uploadStatusText');
    const confirmUploadBtn = document.getElementById('confirmUploadBtn');
    let selectedFile = null;

    if (activePayment.payment_status === 'Rejected' && activePayment.rejection_reason && statusText) {
      statusText.textContent = `Previous proof rejected: ${activePayment.rejection_reason}. Please upload a new receipt.`;
    }

    const handleExpired = async () => {
      if (activePayment.proof_image || activePayment.payment_status === 'Rejected') return;
      if (activePayment.order_status === 'Cancelled') {
        if (confirmUploadBtn) confirmUploadBtn.disabled = true;
        showToast('This order was cancelled because the payment deadline expired.');
        return;
      }
      const expRes = await expirePaymentIfOverdue(activePayment.db_payment_id);
      if (expRes?.expired) {
        activePayment.order_status = 'Cancelled';
        if (confirmUploadBtn) confirmUploadBtn.disabled = true;
        showToast('Payment window expired. This order has been cancelled.');
      }
    };

    if (activePayment.order_status === 'Cancelled') {
      if (confirmUploadBtn) confirmUploadBtn.disabled = true;
      showToast('This order has been cancelled.');
    } else if (activePayment.expires_at && activePayment.payment_status !== 'Rejected') {
      startCountdownFromExpiry('countdownTimer', activePayment.expires_at, {
        onExpire: handleExpired,
      });
    } else {
      const timerEl = document.getElementById('countdownTimer');
      if (timerEl) timerEl.textContent = activePayment.payment_status === 'Rejected' ? 'Re-upload' : '15:00';
    }

    const bankCopyBtn = document.getElementById('bankCopyBtn');
    const bankAccountNum = document.getElementById('bankAccountNum');
    bankCopyBtn?.addEventListener('click', async () => {
      const raw = (bankAccountNum?.textContent || '0000-1111-2222-3333').replace(/[\s-]+/g, '');
      try {
        await navigator.clipboard.writeText(raw);
        showToast('Account number copied!');
      } catch {
        showToast(`Account number: ${bankAccountNum?.textContent || '0000-1111-2222-3333'}`);
      }
    });

    const handleFile = (file) => {
      if (!file) return;
      const allowedTypes = ['image/jpeg', 'image/png', 'application/pdf'];
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      if (!allowedTypes.includes(file.type) || !['jpg', 'jpeg', 'png', 'pdf'].includes(ext)) {
        showToast('Invalid file type. Only JPG, PNG, or PDF files are accepted.');
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        showToast('File exceeds 5MB limit. Please choose a smaller receipt.');
        return;
      }
      selectedFile = file;
      if (statusText) {
        statusText.textContent = `Selected: ${file.name}`;
      }
      showToast(`Receipt "${file.name}" ready to upload.`);
    };

    browseBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      fileInput?.click();
    });

    dropzone?.addEventListener('click', () => fileInput?.click());

    dropzone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('upload-dropzone--dragover');
    });

    dropzone?.addEventListener('dragleave', () => {
      dropzone.classList.remove('upload-dropzone--dragover');
    });

    dropzone?.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('upload-dropzone--dragover');
      handleFile(e.dataTransfer?.files?.[0]);
    });

    fileInput?.addEventListener('change', () => {
      handleFile(fileInput.files?.[0]);
    });

    confirmUploadBtn?.addEventListener('click', async () => {
      if (!selectedFile) {
        showToast('Please select a transfer receipt file first.');
        return;
      }

      confirmUploadBtn.disabled = true;
      const uploadRes = await uploadPaymentProof(selectedFile, activePayment.order_code);
      if (!uploadRes.ok || !uploadRes.path) {
        showToast(uploadRes.error || 'Failed to upload payment proof.');
        confirmUploadBtn.disabled = false;
        return;
      }

      const submitRes = await submitPaymentProof(activePayment.db_payment_id, uploadRes.path);
      if (!submitRes.ok) {
        showToast(submitRes.error || 'Unable to save payment proof to your order.');
        confirmUploadBtn.disabled = false;
        return;
      }

      activePayment.proof_image = submitRes.proof_image || uploadRes.path;
      activePayment.payment_status = submitRes.payment_status || 'Pending';
      try {
        localStorage.setItem('mojoActivePayment', JSON.stringify(activePayment));
      } catch {
        // ignore
      }

      window.location.href = `/customer/approval-bank.html?order=${encodeURIComponent(
        activePayment.order_code
      )}`;
    });
  }

  /* ==========================================================================
     Waiting for Approval Pages (QRIS & Bank Transfer)
     ========================================================================== */
  if (flowPage === 'approval-qris' || flowPage === 'approval-bank') {
    const orderIdEl = document.getElementById('approvalOrderId');
    const totalAmountEl = document.getElementById('approvalTotalAmount');
    const refreshStatusBtn = document.getElementById('refreshStatusBtn');
    const headingEl = document.getElementById('approvalHeading');
    const subtitleEl = document.querySelector('.approval-subtitle');

    if (orderIdEl) orderIdEl.textContent = `#${activePayment.order_code}`;
    if (totalAmountEl) totalAmountEl.textContent = formatRp(activePayment.totals?.total || 0);

    let reuploadMode = false;

    const applyStatusUI = (latest) => {
      if (!latest) return;
      if (latest.payment_status === 'Paid') {
        window.location.replace(
          `/customer/order-success.html?order=${encodeURIComponent(latest.order_code)}`
        );
        return true;
      }
      if (latest.order_status === 'Cancelled') {
        if (headingEl) headingEl.textContent = 'Order Cancelled';
        if (subtitleEl) {
          subtitleEl.textContent =
            latest.rejection_reason || 'This order has been cancelled or the payment deadline expired.';
        }
        if (refreshStatusBtn) {
          refreshStatusBtn.textContent = 'Back to Menu';
          refreshStatusBtn.onclick = () => {
            window.location.href = '/customer/menu.html';
          };
        }
        return true;
      }
      if (latest.payment_status === 'Rejected') {
        reuploadMode = true;
        if (headingEl) headingEl.textContent = 'Payment Rejected';
        if (subtitleEl) {
          subtitleEl.textContent =
            latest.rejection_reason ||
            'Your payment proof could not be verified. Please upload a valid payment receipt.';
        }
        if (refreshStatusBtn) {
          refreshStatusBtn.textContent = 'Re-upload Payment Proof';
        }
        return true;
      }
      return false;
    };

    applyStatusUI(activePayment);

    refreshStatusBtn?.addEventListener('click', async () => {
      if (reuploadMode) {
        const target =
          flowPage === 'approval-qris' ? '/customer/payment-qris.html' : '/customer/payment-bank.html';
        window.location.href = `${target}?order=${encodeURIComponent(activePayment.order_code)}`;
        return;
      }

      refreshStatusBtn.disabled = true;
      const latest = await fetchOrderByNumber(activePayment.order_code);
      refreshStatusBtn.disabled = false;

      if (!latest) {
        showToast('Unable to verify payment status right now. Please try again.');
        return;
      }

      if (!applyStatusUI(latest)) {
        showToast('Your payment is still pending admin verification.');
      }
    });
  }
}

void initPaymentFlow();
