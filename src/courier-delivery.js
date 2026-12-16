import { formatRp } from './data/cartStore.js';
import {
  courierUpdateDeliveryWorkflow,
  fetchCourierJobs,
  uploadDeliveryProof,
} from './data/supabaseStore.js';
import { requireAuth } from './lib/authGuard.js';
import { escapeHtml } from './lib/sanitize.js';

const deliveryPage = document.body.getAttribute('data-delivery-page') || 'start';
const toastEl = document.getElementById('actionToast');
let toastTimer = null;

const ALLOWED_PROOF_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_PROOF_BYTES = 5 * 1024 * 1024;

function showToast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('toast--visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('toast--visible');
  }, 3000);
}

function setBannerError(el, message) {
  if (!el) return;
  if (!message) {
    el.textContent = '';
    el.hidden = true;
    return;
  }
  el.textContent = message;
  el.hidden = false;
}

function normalizePhoneToTel(phone) {
  const cleaned = String(phone || '').replace(/[^\d+]/g, '');
  if (cleaned.replace(/\D/g, '').length < 6) return null;
  return `tel:${cleaned}`;
}

function normalizePhoneToWhatsApp(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 8) return null;
  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  }
  return `https://wa.me/${digits}`;
}

function buildGoogleMapsUrl(address) {
  const query = String(address || '').trim() || 'Kota Malang, Jawa Timur';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function isCodUnpaid(job) {
  return job?.payment_method === 'Cash on Delivery' && job?.payment_status !== 'Paid';
}

function resolveTargetJob(jobs) {
  if (!Array.isArray(jobs) || jobs.length === 0) return null;
  const params = new URLSearchParams(window.location.search);
  const urlOrder = params.get('order');

  if (urlOrder) {
    return jobs.find((j) => j.order_code === urlOrder) || null;
  }

  try {
    const saved = localStorage.getItem('mojoActiveDelivery');
    if (saved) {
      let savedCode = saved;
      if (saved.startsWith('{')) {
        const parsed = JSON.parse(saved);
        savedCode = parsed?.order_code || '';
      }
      const match = jobs.find((j) => j.order_code === savedCode);
      if (match) return match;
    }
  } catch {
    // ignore storage errors
  }

  return jobs.find((j) => j.status === 'In Progress') || jobs.find((j) => j.status === 'Pending') || null;
}

async function initCourierDelivery() {
  const authProfile = await requireAuth({ allowedRoles: ['courier'] });
  if (!authProfile) return;

  const jobs = await fetchCourierJobs();
  if (!jobs) {
    const errEl = document.getElementById('delErrorAlert') || document.getElementById('confirmError');
    setBannerError(errEl, 'Unable to load delivery data from server. Please try again.');
    return;
  }

  let activeDelivery = resolveTargetJob(jobs);
  if (!activeDelivery) {
    showToast('Delivery not found in your active queue.');
    window.setTimeout(() => {
      window.location.replace('/courier/jobs.html');
    }, 600);
    return;
  }

  try {
    localStorage.setItem('mojoActiveDelivery', activeDelivery.order_code);
  } catch {
    // ignore
  }

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val ?? '');
  };

  /* ==========================================================================
     PAGE 1: Delivery Detail & Route Screen
     ========================================================================== */
  if (deliveryPage === 'start') {
    const primaryCta = document.getElementById('delPrimaryCta');
    const errorEl = document.getElementById('delErrorAlert');
    const codAlert = document.getElementById('delCodAlert');
    const instrBox = document.getElementById('delInstructionBox');
    const itemsListEl = document.getElementById('delItemsList');
    const statusBadge = document.getElementById('delStatusBadge');
    const progressFill = document.getElementById('delProgressFill');
    const callLink = document.getElementById('delCallLink');
    const msgLink = document.getElementById('delMsgLink');
    const mapsLink = document.getElementById('delMapsLink');

    function syncDeliveryView(job) {
      setText('delOrderBadge', `ORDER #${job.order_code}`);
      setText('delItemTitle', job.items?.[0] || 'Catering Order');
      setText('delPlacedTime', `Scheduled: ${job.window}`);
      setText('delDestName', job.customer_name);
      setText('delDestAddr', job.address || 'Kota Malang');
      setText('delCustomerName', job.customer_name);
      setText('delCustomerPhone', job.customer_phone || job.customer_email || 'No phone provided');
      setText('delTotalAmount', formatRp(job.total_amount));
      setText(
        'delPaymentSummary',
        `${job.payment_method || 'Standard'} (${job.payment_status || 'Pending'})`
      );
      setText('delEarningAmount', formatRp(job.earning));
      setText('delScheduledWindow', job.window);
      setText('delMapDest', job.address || 'Kota Malang');

      if (statusBadge) {
        statusBadge.textContent = job.status;
        statusBadge.className = 'del-status-pill';
        if (job.status === 'In Progress') statusBadge.classList.add('del-status-pill--progress');
        if (job.status === 'Delivered') statusBadge.classList.add('del-status-pill--delivered');
      }

      if (job.status === 'Delivered') {
        setText('delMapStatusText', 'DELIVERED');
        if (progressFill) progressFill.style.width = '100%';
      } else if (job.status === 'In Progress') {
        setText('delMapStatusText', 'OUT FOR DELIVERY');
        if (progressFill) progressFill.style.width = '65%';
      } else {
        setText('delMapStatusText', 'READY FOR PICKUP');
        if (progressFill) progressFill.style.width = '25%';
      }

      if (codAlert) {
        if (isCodUnpaid(job)) {
          setText('delCodAmount', formatRp(job.total_amount));
          codAlert.hidden = false;
        } else {
          codAlert.hidden = true;
        }
      }

      if (itemsListEl) {
        itemsListEl.innerHTML = job.items?.length
          ? job.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')
          : '<li>Standard catering order</li>';
      }

      if (instrBox) {
        if (job.notes) {
          setText('delInstruction', job.notes);
          instrBox.hidden = false;
        } else {
          instrBox.hidden = true;
        }
      }

      const telHref = normalizePhoneToTel(job.customer_phone);
      if (callLink) {
        if (telHref) {
          callLink.href = telHref;
          callLink.classList.remove('btn-soft-action--disabled');
          callLink.removeAttribute('aria-disabled');
        } else {
          callLink.href = '#';
          callLink.classList.add('btn-soft-action--disabled');
          callLink.setAttribute('aria-disabled', 'true');
        }
      }

      const waHref = normalizePhoneToWhatsApp(job.customer_phone);
      if (msgLink) {
        if (waHref) {
          msgLink.href = waHref;
          msgLink.classList.remove('btn-soft-action--disabled');
          msgLink.removeAttribute('aria-disabled');
        } else {
          msgLink.href = '#';
          msgLink.classList.add('btn-soft-action--disabled');
          msgLink.setAttribute('aria-disabled', 'true');
        }
      }

      if (mapsLink) {
        mapsLink.href = buildGoogleMapsUrl(job.address);
      }

      if (primaryCta) {
        primaryCta.disabled = false;
        if (job.status === 'Pending') {
          primaryCta.textContent = 'Start Delivery (Pick Up)';
        } else if (job.status === 'In Progress') {
          primaryCta.textContent = 'Proceed to Proof of Delivery';
        } else {
          primaryCta.textContent = 'View Completed Deliveries';
        }
      }
    }

    syncDeliveryView(activeDelivery);

    primaryCta?.addEventListener('click', async () => {
      setBannerError(errorEl, '');

      if (activeDelivery.status === 'Pending') {
        primaryCta.disabled = true;
        primaryCta.textContent = 'Starting delivery...';
        const res = await courierUpdateDeliveryWorkflow(activeDelivery, {
          status: 'Out For Delivery',
          notes: activeDelivery.delivery_notes || activeDelivery.notes || '',
        });

        if (!res.ok) {
          setBannerError(errorEl, res.error || 'Unable to start delivery.');
          primaryCta.disabled = false;
          primaryCta.textContent = 'Start Delivery (Pick Up)';
          return;
        }

        activeDelivery = {
          ...activeDelivery,
          status: 'In Progress',
          delivery_status: 'Out For Delivery',
          picked_up_at: res.picked_up_at || new Date().toISOString(),
        };
        syncDeliveryView(activeDelivery);
        showToast('Delivery started! Tap "Proceed to Proof of Delivery" upon arrival.');
        return;
      }

      if (activeDelivery.status === 'In Progress') {
        window.location.href = `/courier/confirm.html?order=${encodeURIComponent(activeDelivery.order_code)}`;
        return;
      }

      window.location.href = '/courier/completed.html';
    });

    // Illustrative Map Zoom / Recenter Controls
    const mapImg = document.getElementById('mapImg');
    let zoom = 1;
    const applyZoom = () => {
      if (mapImg) mapImg.style.transform = `scale(${zoom})`;
    };

    document.getElementById('mapZoomInBtn')?.addEventListener('click', () => {
      zoom = Math.min(1.6, +(zoom + 0.15).toFixed(2));
      applyZoom();
    });
    document.getElementById('mapZoomOutBtn')?.addEventListener('click', () => {
      zoom = Math.max(1, +(zoom - 0.15).toFixed(2));
      applyZoom();
    });
    document.getElementById('mapResetBtn')?.addEventListener('click', () => {
      zoom = 1;
      applyZoom();
      showToast('Map view reset.');
    });
  }

  /* ==========================================================================
     PAGE 2: Confirm Completion Screen
     ========================================================================== */
  if (deliveryPage === 'confirm') {
    const confirmErrorEl = document.getElementById('confirmError');
    const itemsListEl = document.getElementById('confirmItemsList');
    const codCollectBox = document.getElementById('codCollectBox');
    const codCheck = document.getElementById('codCollectedCheck');
    const dropzone = document.getElementById('podDropzone');
    const fileInput = document.getElementById('podFileInput');
    const previewWrap = document.getElementById('podPreviewWrap');
    const previewImg = document.getElementById('podPreviewImg');
    const fileNameEl = document.getElementById('podFileName');
    const removeBtn = document.getElementById('podRemoveBtn');
    const placeholder = document.getElementById('podPlaceholder');
    const notesInput = document.getElementById('podDeliveryNotes');
    const completeBtn = document.getElementById('completeOrderBtn');
    const backLink = document.getElementById('confirmBackLink');

    const deliveryHref = `/courier/delivery.html?order=${encodeURIComponent(activeDelivery.order_code)}`;
    if (backLink) backLink.href = deliveryHref;

    setText('confirmOrderSubtitle', `Finalize delivery for Order #${activeDelivery.order_code}`);
    setText('confirmCustomerName', activeDelivery.customer_name);
    setText('confirmCustomerPhone', activeDelivery.customer_phone || activeDelivery.customer_email || 'No phone');
    setText('confirmDestName', activeDelivery.customer_name);
    setText('confirmDestAddr', activeDelivery.address || 'Kota Malang');
    setText('confirmTotalAmount', formatRp(activeDelivery.total_amount));
    setText(
      'confirmPaymentBadge',
      `${activeDelivery.payment_method || 'Payment'} • ${activeDelivery.payment_status || 'Pending'}`
    );

    if (itemsListEl) {
      itemsListEl.innerHTML = activeDelivery.items?.length
        ? activeDelivery.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')
        : '<li>Standard catering order</li>';
    }

    if (notesInput && activeDelivery.delivery_notes) {
      notesInput.value = activeDelivery.delivery_notes;
    }

    const codRequired = isCodUnpaid(activeDelivery);
    if (codCollectBox) {
      if (codRequired) {
        setText('codCollectAmount', formatRp(activeDelivery.total_amount));
        codCollectBox.hidden = false;
      } else {
        codCollectBox.hidden = true;
      }
    }

    if (activeDelivery.status === 'Delivered') {
      setBannerError(confirmErrorEl, 'This delivery has already been completed.');
      if (completeBtn) completeBtn.disabled = true;
    } else if (activeDelivery.status === 'Pending') {
      setBannerError(
        confirmErrorEl,
        'This delivery has not been picked up yet. Go back and start the delivery first.'
      );
      if (completeBtn) completeBtn.disabled = true;
    }

    let uploadedPhoto = null;
    let previewObjectUrl = null;

    function clearSelectedPhoto() {
      uploadedPhoto = null;
      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
        previewObjectUrl = null;
      }
      if (fileInput) fileInput.value = '';
      if (previewImg) previewImg.removeAttribute('src');
      if (previewWrap) previewWrap.hidden = true;
      if (placeholder) placeholder.hidden = false;
    }

    function handlePhoto(file) {
      setBannerError(confirmErrorEl, '');
      if (!file) return;

      const ext = (file.name.split('.').pop() || '').toLowerCase();
      if (!ALLOWED_PROOF_TYPES.has(file.type) || !['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
        setBannerError(confirmErrorEl, 'Please upload a valid JPG, PNG, or WebP photo.');
        clearSelectedPhoto();
        return;
      }

      if (file.size > MAX_PROOF_BYTES) {
        setBannerError(confirmErrorEl, 'Photo exceeds the 5MB limit. Please choose a smaller photo.');
        clearSelectedPhoto();
        return;
      }

      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = URL.createObjectURL(file);
      uploadedPhoto = file;

      if (previewImg) previewImg.src = previewObjectUrl;
      if (fileNameEl) fileNameEl.textContent = file.name;
      if (previewWrap) previewWrap.hidden = false;
      if (placeholder) placeholder.hidden = true;
      showToast(`Photo "${file.name}" ready to upload.`);
    }

    dropzone?.addEventListener('click', (e) => {
      if (e.target.closest('#podRemoveBtn')) return;
      fileInput?.click();
    });

    dropzone?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput?.click();
      }
    });

    dropzone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('pod-dropzone--dragover');
    });

    dropzone?.addEventListener('dragleave', () => {
      dropzone.classList.remove('pod-dropzone--dragover');
    });

    dropzone?.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('pod-dropzone--dragover');
      handlePhoto(e.dataTransfer?.files?.[0]);
    });

    fileInput?.addEventListener('change', () => handlePhoto(fileInput.files?.[0]));
    removeBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      clearSelectedPhoto();
      fileInput?.click();
    });

    completeBtn?.addEventListener('click', async () => {
      setBannerError(confirmErrorEl, '');

      if (activeDelivery.status !== 'In Progress') {
        setBannerError(confirmErrorEl, 'Only deliveries currently In Progress can be completed.');
        return;
      }

      if (codRequired && !codCheck?.checked) {
        setBannerError(confirmErrorEl, 'Please confirm that you collected the full COD cash payment first.');
        codCheck?.focus();
        return;
      }

      if (!uploadedPhoto) {
        setBannerError(confirmErrorEl, 'Please attach a Proof of Delivery photo before completing.');
        dropzone?.focus();
        return;
      }

      completeBtn.disabled = true;
      const labelSpan = completeBtn.querySelector('span');
      if (labelSpan) labelSpan.textContent = 'Uploading proof photo...';

      const uploadRes = await uploadDeliveryProof(uploadedPhoto, activeDelivery.order_code);
      if (!uploadRes.ok || !uploadRes.path) {
        setBannerError(confirmErrorEl, uploadRes.error || 'Failed to upload proof photo. Please retry.');
        completeBtn.disabled = false;
        if (labelSpan) labelSpan.textContent = 'Complete Delivery';
        return;
      }

      if (labelSpan) labelSpan.textContent = 'Finalizing delivery...';
      const deliveryNotes = String(notesInput?.value || '').trim();
      const rpcRes = await courierUpdateDeliveryWorkflow(activeDelivery, {
        status: 'Delivered',
        proofImage: uploadRes.path,
        notes: deliveryNotes || null,
      });

      if (!rpcRes.ok) {
        setBannerError(confirmErrorEl, rpcRes.error || 'Unable to finalize delivery in database.');
        completeBtn.disabled = false;
        if (labelSpan) labelSpan.textContent = 'Complete Delivery';
        return;
      }

      try {
        localStorage.removeItem('mojoActiveDelivery');
      } catch {
        // ignore
      }

      showToast(
        codRequired
          ? `Order #${activeDelivery.order_code} completed & COD marked Paid!`
          : `Order #${activeDelivery.order_code} completed!`
      );
      window.setTimeout(() => {
        window.location.href = '/courier/completed.html';
      }, 650);
    });
  }
}

void initCourierDelivery();
