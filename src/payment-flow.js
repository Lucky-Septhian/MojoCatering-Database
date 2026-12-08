import {
  calculateTotals,
  formatRp,
  loadCart,
  loadCoupon,
  saveCart,
  saveCoupon,
} from './data/cartStore.js';
import { updatePaymentRecord } from './data/supabaseStore.js';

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
    if (stored?.totals) return stored;
  } catch {
    // fallback to live cart calculation
  }
  const cartItems = loadCart({ seedIfEmpty: true });
  const coupon = loadCoupon();
  const totals = calculateTotals(cartItems, coupon);
  return {
    order_code: 'ORD-DEMO-001',
    payment_method: flowPage.includes('bank') ? 'BANK_TRANSFER' : 'QRIS',
    totals,
    items: cartItems,
  };
}

function startCountdown(elementId, initialSeconds = 14 * 60 + 59) {
  const el = document.getElementById(elementId);
  if (!el) return;
  let remaining = initialSeconds;

  const render = () => {
    const mins = String(Math.floor(remaining / 60)).padStart(2, '0');
    const secs = String(remaining % 60).padStart(2, '0');
    el.textContent = `${mins}:${secs}`;
  };

  render();
  const timerId = window.setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      remaining = 0;
      render();
      window.clearInterval(timerId);
      showToast('Payment window expired. Please return to payment methods.');
    } else {
      render();
    }
  }, 1000);
}

const activePayment = getActivePayment();
if (activePayment.storage === 'local') {
  showToast('Order saved on this device only. Sign in to sync with Supabase.');
}

/* ==========================================================================
   QRIS Payment Page
   ========================================================================== */
if (flowPage === 'qris') {
  const orderIdEl = document.getElementById('qrisOrderId');
  const totalAmountEl = document.getElementById('qrisTotalAmount');
  const checkStatusBtn = document.getElementById('checkStatusBtn');

  if (orderIdEl) orderIdEl.textContent = `#${activePayment.order_code}`;
  if (totalAmountEl) totalAmountEl.textContent = formatRp(activePayment.totals.total);

  startCountdown('countdownTimer');

  checkStatusBtn?.addEventListener('click', async () => {
    await updatePaymentRecord(activePayment, { payment_status: 'Pending' });
    saveCart([]);
    saveCoupon('');
    window.location.href = '/customer/approval-qris.html';
  });
}

/* ==========================================================================
   Bank Transfer Pay-Now Page
   ========================================================================== */
if (flowPage === 'bank') {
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

  startCountdown('countdownTimer');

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

  const dropzone = document.getElementById('uploadDropzone');
  const fileInput = document.getElementById('receiptFileInput');
  const browseBtn = document.getElementById('browseFilesBtn');
  const statusText = document.getElementById('uploadStatusText');
  const confirmUploadBtn = document.getElementById('confirmUploadBtn');
  let selectedFile = null;

  const handleFile = (file) => {
    if (!file) return;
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
    await updatePaymentRecord(activePayment, {
      payment_method: 'BANK_TRANSFER',
      proof_image: selectedFile.name,
      receipt_filename: selectedFile.name,
      uploaded_at: new Date().toISOString(),
      payment_status: 'Pending',
    });
    saveCart([]);
    saveCoupon('');
    window.location.href = '/customer/approval-bank.html';
  });
}

/* ==========================================================================
   Waiting for Approval Pages (QRIS & Bank Transfer)
   ========================================================================== */
if (flowPage === 'approval-qris' || flowPage === 'approval-bank') {
  const orderIdEl = document.getElementById('approvalOrderId');
  const totalAmountEl = document.getElementById('approvalTotalAmount');
  const refreshStatusBtn = document.getElementById('refreshStatusBtn');

  if (orderIdEl) orderIdEl.textContent = `#${activePayment.order_code}`;
  if (totalAmountEl) totalAmountEl.textContent = formatRp(activePayment.totals.total);

  refreshStatusBtn?.addEventListener('click', () => {
    window.location.href = '/customer/order-success.html';
  });
}
