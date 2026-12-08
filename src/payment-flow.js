import { formatRp } from './data/cartStore.js';
import {
  cancelOrder,
  fetchOrderByNumber,
  updatePaymentRecord,
  uploadPaymentProof,
} from './data/supabaseStore.js';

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

function getActivePayment() {
  try {
    const stored = JSON.parse(localStorage.getItem('mojoActivePayment') || 'null');
    if (stored?.order_code && stored?.totals) return stored;
  } catch {
    // ignore
  }
  return null;
}

const activePayment = getActivePayment();
if (!activePayment) {
  window.location.replace('/customer/cart.html');
}

function startExpirationCountdown(elementId, paymentRecord, onExpire) {
  const el = document.getElementById(elementId);
  if (!el || !paymentRecord) return;

  const fallbackEnd =
    new Date(paymentRecord.created_at || Date.now()).getTime() + 15 * 60 * 1000;
  const parsedExpires = paymentRecord.expires_at
    ? new Date(paymentRecord.expires_at).getTime()
    : NaN;
  const expiresAtMs = Number.isFinite(parsedExpires) ? parsedExpires : fallbackEnd;

  const computeRemaining = () => Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000));
  let expiredHandled = false;

  const render = () => {
    const remaining = computeRemaining();
    const mins = String(Math.floor(remaining / 60)).padStart(2, '0');
    const secs = String(remaining % 60).padStart(2, '0');
    el.textContent = `${mins}:${secs}`;

    if (remaining <= 0 && !expiredHandled) {
      expiredHandled = true;
      window.clearInterval(timerId);
      onExpire?.();
    }
  };

  const timerId = window.setInterval(render, 1000);
  render();
}

/* ==========================================================================
   QRIS Payment Page
   ========================================================================== */
if (activePayment && flowPage === 'qris') {
  const orderIdEl = document.getElementById('qrisOrderId');
  const totalAmountEl = document.getElementById('qrisTotalAmount');
  const checkStatusBtn = document.getElementById('checkStatusBtn');

  if (orderIdEl) orderIdEl.textContent = `#${activePayment.order_code}`;
  if (totalAmountEl) totalAmountEl.textContent = formatRp(activePayment.totals.total);

  startExpirationCountdown('countdownTimer', activePayment, () => {
    if (checkStatusBtn) checkStatusBtn.disabled = true;
    showToast('Payment window expired. This order has been cancelled.');
    if (activePayment.db_order_id) {
      void cancelOrder(activePayment.db_order_id, 'Payment window expired');
    }
  });

  checkStatusBtn?.addEventListener('click', async () => {
    checkStatusBtn.disabled = true;
    const updated = await updatePaymentRecord(activePayment, { payment_status: 'Pending' });
    if (updated?.synced === false) {
      showToast(updated.error || 'Unable to verify payment record in database.');
      checkStatusBtn.disabled = false;
      return;
    }
    window.location.href = '/customer/approval-qris.html';
  });
}

/* ==========================================================================
   Bank Transfer Pay-Now Page
   ========================================================================== */
if (activePayment && flowPage === 'bank') {
  const { totalItems, subtotal, deliveryFee, tax, discount, total } = activePayment.totals;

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

  startExpirationCountdown('countdownTimer', activePayment, () => {
    if (confirmUploadBtn) confirmUploadBtn.disabled = true;
    if (browseBtn) browseBtn.disabled = true;
    showToast('Payment window expired. This order has been cancelled.');
    if (activePayment.db_order_id) {
      void cancelOrder(activePayment.db_order_id, 'Payment window expired');
    }
  });

  const bankCopyBtn = document.getElementById('bankCopyBtn');
  const bankAccountNum = document.getElementById('bankAccountNum');
  bankCopyBtn?.addEventListener('click', async () => {
    const raw = (bankAccountNum?.textContent || '0000-1111-2222-3333').replace(/[\s-]+/g, '');
    try {
      await navigator.clipboard.writeText(raw);
      showToast('Account number 0000-1111-2222-3333 copied!');
    } catch {
      showToast('Account number: 0000-1111-2222-3333');
    }
  });

  const allowedTypes = ['image/jpeg', 'image/png', 'application/pdf'];
  const allowedExts = ['jpg', 'jpeg', 'png', 'pdf'];

  const handleFile = (file) => {
    if (!file) return;
    const ext = String(file.name || '').split('.').pop()?.toLowerCase() || '';
    if (!allowedTypes.includes(file.type) || !allowedExts.includes(ext)) {
      showToast('Unsupported file type. Please upload JPG, PNG, or PDF.');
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
      showToast('Please upload your transfer receipt first.');
      return;
    }

    confirmUploadBtn.disabled = true;
    try {
      let proofPath = selectedFile.name;
      if (activePayment.storage === 'supabase' || activePayment.db_payment_id) {
        const uploadRes = await uploadPaymentProof(selectedFile, activePayment.order_code);
        if (!uploadRes.ok || !uploadRes.path) {
          showToast(uploadRes.error || 'Unable to upload payment receipt.');
          confirmUploadBtn.disabled = false;
          return;
        }
        proofPath = uploadRes.path;
      }

      const updated = await updatePaymentRecord(activePayment, {
        payment_method: 'BANK_TRANSFER',
        proof_image: proofPath,
        receipt_filename: selectedFile.name,
        uploaded_at: new Date().toISOString(),
        payment_status: 'Pending',
      });

      if (updated?.synced === false) {
        showToast(updated.error || 'Unable to save receipt details to database.');
        confirmUploadBtn.disabled = false;
        return;
      }

      window.location.href = '/customer/approval-bank.html';
    } catch (error) {
      console.error(error);
      showToast(error instanceof Error ? error.message : 'Unable to upload receipt.');
      confirmUploadBtn.disabled = false;
    }
  });
}

/* ==========================================================================
   Waiting for Approval Pages (QRIS & Bank Transfer)
   ========================================================================== */
if (activePayment && (flowPage === 'approval-qris' || flowPage === 'approval-bank')) {
  const orderIdEl = document.getElementById('approvalOrderId');
  const totalAmountEl = document.getElementById('approvalTotalAmount');
  const refreshStatusBtn = document.getElementById('refreshStatusBtn');
  const approvalHeading = document.getElementById('approvalHeading');
  const approvalSubtitle = document.querySelector('.approval-subtitle');

  if (orderIdEl) orderIdEl.textContent = `#${activePayment.order_code}`;
  if (totalAmountEl) totalAmountEl.textContent = formatRp(activePayment.totals.total);

  async function verifyPaymentStatus() {
    if (refreshStatusBtn) refreshStatusBtn.disabled = true;
    try {
      const latest = await fetchOrderByNumber(activePayment.order_code);
      if (!latest) {
        showToast('Unable to verify status in Supabase. Please sign in and try again.');
        return;
      }

      if (latest.payment_status === 'Paid') {
        try {
          localStorage.setItem(
            'mojoActivePayment',
            JSON.stringify({
              ...activePayment,
              order_status: latest.order_status,
              payment_status: 'Paid',
            })
          );
          localStorage.removeItem('mojoPendingCheckout');
        } catch {
          // ignore
        }
        window.location.href = `/customer/order-success.html?order=${encodeURIComponent(latest.order_code)}`;
        return;
      }

      if (latest.payment_status === 'Rejected') {
        if (approvalHeading) approvalHeading.textContent = 'Payment Rejected';
        if (approvalSubtitle) {
          approvalSubtitle.textContent =
            latest.rejection_reason ||
            'Your payment could not be verified. Please return to payment methods to retry.';
        }
        if (refreshStatusBtn) refreshStatusBtn.hidden = true;
        showToast('Payment was rejected. Please retry with a valid payment.');
        return;
      }

      showToast('Payment is still pending admin verification.');
    } finally {
      if (refreshStatusBtn && !refreshStatusBtn.hidden) {
        refreshStatusBtn.disabled = false;
      }
    }
  }

  refreshStatusBtn?.addEventListener('click', () => {
    void verifyPaymentStatus();
  });
}
