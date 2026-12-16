import { formatRp } from './data/cartStore.js';
import {
  expirePaymentIfOverdue,
  fetchOrderByNumber,
  fetchReservationByCode,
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

function setupProofDropzone({ dropzoneId, inputId, browseBtnId, statusTextId, rejectionReason, paymentStatus }) {
  const dropzone = document.getElementById(dropzoneId);
  const fileInput = document.getElementById(inputId);
  const browseBtn = document.getElementById(browseBtnId);
  const statusText = document.getElementById(statusTextId);
  let selectedFile = null;

  if (paymentStatus === 'Rejected' && rejectionReason && statusText) {
    statusText.textContent = `Previous proof rejected: ${rejectionReason}. Please upload a new receipt.`;
  }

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
  dropzone?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput?.click();
    }
  });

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

  return {
    getSelectedFile: () => selectedFile,
  };
}

function revealExpiredActions() {
  const el = document.getElementById('expiredActions');
  if (el) el.hidden = false;
}

async function initPaymentFlow() {
  const profile = await requireAuth({ allowedRoles: ['customer', 'admin', 'courier'] });
  if (!profile) return;

  const params = new URLSearchParams(window.location.search);
  const urlOrder = params.get('order');
  const urlReservation = params.get('reservation');
  let activePayment = getStoredActivePayment();
  const isReservation = Boolean(
    urlReservation || (!urlOrder && activePayment?.is_reservation)
  );
  const code = urlReservation || urlOrder || activePayment?.order_code || '';

  if (!code) {
    window.location.replace(isReservation ? '/customer/reservation.html' : '/customer/cart.html');
    return;
  }

  const dbRecord = isReservation
    ? await fetchReservationByCode(code)
    : await fetchOrderByNumber(code);
  if (dbRecord) {
    activePayment = {
      ...(activePayment || {}),
      ...dbRecord,
      is_reservation: isReservation,
      order_code: dbRecord.order_code,
      totals: dbRecord.totals,
    };
    try {
      localStorage.setItem('mojoActivePayment', JSON.stringify(activePayment));
    } catch {
      // ignore
    }
  } else if (!activePayment || !activePayment.totals) {
    window.location.replace(isReservation ? '/customer/reservation.html' : '/customer/cart.html');
    return;
  }

  const queryParam = isReservation
    ? `reservation=${encodeURIComponent(activePayment.order_code)}`
    : `order=${encodeURIComponent(activePayment.order_code)}`;

  const paidRedirectUrl = isReservation
    ? '/customer/profile-orders.html?tab=reservations&paid=1'
    : `/customer/order-success.html?order=${encodeURIComponent(activePayment.order_code)}`;

  if (isReservation) {
    document.querySelectorAll('a.back-methods-link').forEach((link) => {
      link.href = '/customer/profile-orders.html?tab=reservations';
      const labelSpan = link.querySelector('span:last-child');
      if (labelSpan) labelSpan.textContent = 'View My Reservations';
    });
    document.querySelectorAll('.qris-summary__label, .approval-row__label').forEach((labelEl) => {
      if (labelEl.textContent.trim() === 'Order ID') {
        labelEl.textContent = 'Reservation ID';
      }
    });
  }

  if (activePayment.payment_status === 'Paid') {
    window.location.replace(paidRedirectUrl);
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

    const dropzoneCtrl = setupProofDropzone({
      dropzoneId: 'uploadDropzone',
      inputId: 'receiptFileInput',
      browseBtnId: 'browseFilesBtn',
      statusTextId: 'uploadStatusText',
      rejectionReason: activePayment.rejection_reason,
      paymentStatus: activePayment.payment_status,
    });

    const handleExpired = async () => {
      if (activePayment.proof_image || activePayment.payment_status === 'Rejected') return;
      if (activePayment.order_status === 'Cancelled') {
        if (checkStatusBtn) checkStatusBtn.disabled = true;
        revealExpiredActions();
        showToast('This order was cancelled because the payment deadline expired.');
        return;
      }
      const expRes = await expirePaymentIfOverdue(activePayment.db_payment_id);
      if (expRes?.expired) {
        activePayment.order_status = 'Cancelled';
        activePayment.payment_status = 'Rejected';
        if (checkStatusBtn) checkStatusBtn.disabled = true;
        revealExpiredActions();
        showToast('Payment window expired. This order has been cancelled.');
      }
    };

    if (activePayment.order_status === 'Cancelled') {
      if (checkStatusBtn) checkStatusBtn.disabled = true;
      revealExpiredActions();
      showToast('This order has been cancelled.');
    } else if (activePayment.expires_at && activePayment.payment_status !== 'Rejected') {
      startCountdownFromExpiry('countdownTimer', activePayment.expires_at, {
        onExpire: handleExpired,
      });
    } else {
      const timerEl = document.getElementById('countdownTimer');
      if (timerEl) timerEl.textContent = activePayment.payment_status === 'Rejected' ? 'Re-upload' : '15:00';
    }

    checkStatusBtn?.addEventListener('click', async () => {
      const selectedFile = dropzoneCtrl.getSelectedFile();
      if (activePayment.payment_status === 'Rejected' && !selectedFile) {
        showToast('Please select a new QRIS payment screenshot to upload.');
        return;
      }

      if (selectedFile) {
        checkStatusBtn.disabled = true;
        const uploadRes = await uploadPaymentProof(selectedFile, activePayment.order_code);
        if (!uploadRes.ok || !uploadRes.path) {
          showToast(uploadRes.error || 'Failed to upload QRIS payment proof.');
          checkStatusBtn.disabled = false;
          return;
        }
        const submitRes = await submitPaymentProof(activePayment.db_payment_id, uploadRes.path);
        if (!submitRes.ok) {
          showToast(submitRes.error || 'Unable to save payment proof to your order.');
          checkStatusBtn.disabled = false;
          return;
        }
        activePayment.proof_image = submitRes.proof_image || uploadRes.path;
        activePayment.payment_status = submitRes.payment_status || 'Pending';
        try {
          localStorage.setItem('mojoActivePayment', JSON.stringify(activePayment));
        } catch {
          // ignore
        }
      }

      window.location.href = `/customer/approval-qris.html?${queryParam}`;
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

    const confirmUploadBtn = document.getElementById('confirmUploadBtn');
    const dropzoneCtrl = setupProofDropzone({
      dropzoneId: 'uploadDropzone',
      inputId: 'receiptFileInput',
      browseBtnId: 'browseFilesBtn',
      statusTextId: 'uploadStatusText',
      rejectionReason: activePayment.rejection_reason,
      paymentStatus: activePayment.payment_status,
    });

    const handleExpired = async () => {
      if (activePayment.proof_image || activePayment.payment_status === 'Rejected') return;
      if (activePayment.order_status === 'Cancelled') {
        if (confirmUploadBtn) confirmUploadBtn.disabled = true;
        revealExpiredActions();
        showToast('This order was cancelled because the payment deadline expired.');
        return;
      }
      const expRes = await expirePaymentIfOverdue(activePayment.db_payment_id);
      if (expRes?.expired) {
        activePayment.order_status = 'Cancelled';
        if (confirmUploadBtn) confirmUploadBtn.disabled = true;
        revealExpiredActions();
        showToast('Payment window expired. This order has been cancelled.');
      }
    };

    if (activePayment.order_status === 'Cancelled') {
      if (confirmUploadBtn) confirmUploadBtn.disabled = true;
      revealExpiredActions();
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

    confirmUploadBtn?.addEventListener('click', async () => {
      const selectedFile = dropzoneCtrl.getSelectedFile();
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

      window.location.href = `/customer/approval-bank.html?${queryParam}`;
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
        window.location.replace(paidRedirectUrl);
        return true;
      }
      if (latest.order_status === 'Cancelled') {
        if (headingEl) headingEl.textContent = isReservation ? 'Reservation Cancelled' : 'Order Cancelled';
        if (subtitleEl) {
          subtitleEl.textContent =
            latest.rejection_reason ||
            `This ${isReservation ? 'reservation' : 'order'} has been cancelled or the payment deadline expired.`;
        }
        if (refreshStatusBtn) {
          refreshStatusBtn.textContent = isReservation ? 'Back to Reservation' : 'Back to Menu';
          refreshStatusBtn.onclick = () => {
            window.location.href = isReservation ? '/customer/reservation.html' : '/customer/menu.html';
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
        window.location.href = `${target}?${queryParam}`;
        return;
      }

      refreshStatusBtn.disabled = true;
      const latest = isReservation
        ? await fetchReservationByCode(activePayment.order_code)
        : await fetchOrderByNumber(activePayment.order_code);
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
