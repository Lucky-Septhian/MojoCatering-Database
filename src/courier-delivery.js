import { loadCourierJobs, saveCourierJobs } from './data/courierData.js';
import { requireAuth } from './lib/authGuard.js';
import { updateCourierDelivery } from './data/supabaseStore.js';

const deliveryPage = document.body.getAttribute('data-delivery-page') || 'start';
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

function getActiveDelivery() {
  try {
    const stored = JSON.parse(localStorage.getItem('mojoActiveDelivery') || 'null');
    if (stored?.order_code) {
      const matchingJob = loadCourierJobs().find((job) => job.order_code === stored.order_code);
      const safeDelivery = {
        ...stored,
        ...(matchingJob || {}),
        customer_name: matchingJob?.customer_name || 'Budi Santoso',
        customer_email: matchingJob?.customer_email || 'budi.santoso@example.com',
        customer_phone: matchingJob?.customer_phone || '0812-0000-0001',
        destination_name: 'Rumah Pelanggan (Malang)',
        address: matchingJob?.address || 'Jl. Melati No. 10, Blok A, Malang 65112',
      };
      localStorage.setItem('mojoActiveDelivery', JSON.stringify(safeDelivery));
      return safeDelivery;
    }
  } catch {
    // ignore
  }
  return {
    order_code: 'ORD-DEMO-001',
    customer_name: 'Budi Santoso',
    customer_phone: '0812-0000-0001',
    destination_name: 'Rumah Pelanggan (Malang)',
    address: 'Jl. Melati No. 10, Blok A, Malang 65112',
    items: ['Tumpeng Nusantara Packages'],
    notes: 'Hand over to reception if customer is unavailable. Request signature.',
  };
}

async function initCourierDelivery() {
  const authProfile = await requireAuth({ allowedRoles: ['courier'] });
  if (!authProfile) return;

  const activeDelivery = getActiveDelivery();

/* ==========================================================================
   PAGE 1: Start Delivery Map Screen
   ========================================================================== */
if (deliveryPage === 'start') {
  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el && val) el.textContent = val;
  };

  setText('delOrderBadge', `ORDER #${activeDelivery.order_code}`);
  setText('delItemTitle', activeDelivery.items?.[0] || 'Tumpeng Nusantara Special');
  setText('delCustomerName', activeDelivery.customer_name);
  setText('delDestAddr', activeDelivery.address);
  if (activeDelivery.notes) {
    setText('delInstruction', `"${activeDelivery.notes}"`);
  }

  document.getElementById('delCallBtn')?.addEventListener('click', () => {
    showToast(`Calling ${activeDelivery.customer_name} (${activeDelivery.customer_phone || '0812-0000-0001'})...`);
  });

  document.getElementById('delMsgBtn')?.addEventListener('click', () => {
    showToast(`Opening WhatsApp chat with ${activeDelivery.customer_name}...`);
  });

  // Simple Map Zoom / Recenter Controls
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
    showToast('Map recentered to active route.');
  });
}

/* ==========================================================================
   PAGE 2: Confirm Completion Screen
   ========================================================================== */
if (deliveryPage === 'confirm') {
  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el && val) el.textContent = val;
  };

  setText('confirmOrderSubtitle', `Finalize the delivery for Order #${activeDelivery.order_code}`);
  setText('confirmCustomerName', activeDelivery.customer_name);
  setText('confirmCustomerPhone', activeDelivery.customer_phone || '0812-0000-0001');
  setText('confirmDestAddr', activeDelivery.address);
  setText('confirmItemName', activeDelivery.items?.[0] || 'Tumpeng Nusantara Packages');

  const dropzone = document.getElementById('podDropzone');
  const fileInput = document.getElementById('podFileInput');
  const previewImg = document.getElementById('podPreviewImg');
  const placeholder = document.getElementById('podPlaceholder');
  const completeBtn = document.getElementById('completeOrderBtn');

  let uploadedPhoto = null;

  const handlePhoto = (file) => {
    if (!file) return;
    uploadedPhoto = file;
    const reader = new FileReader();
    reader.onload = () => {
      if (previewImg) {
        previewImg.src = String(reader.result);
        previewImg.hidden = false;
      }
      if (placeholder) placeholder.hidden = true;
      showToast(`Proof photo "${file.name}" attached.`);
    };
    reader.readAsDataURL(file);
  };

  dropzone?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', () => handlePhoto(fileInput.files?.[0]));

  completeBtn?.addEventListener('click', async () => {
    if (!uploadedPhoto) {
      showToast('Please upload a Proof of Delivery photo first.');
      return;
    }

    const jobs = loadCourierJobs();
    const matched = jobs.find((j) => j.order_code === activeDelivery.order_code);
    if (matched) {
      const saved = await updateCourierDelivery(matched, {
        status: 'Delivered',
        proofImage: uploadedPhoto.name,
        notes: matched.delivery_notes || matched.notes || '',
      });
      matched.status = 'Delivered';
      matched.delivery_status = 'Delivered';
      matched.delivered_at = new Date().toISOString();
      matched.proof_image = uploadedPhoto.name;
      saveCourierJobs(jobs);
      try {
        localStorage.setItem('mojoActiveDelivery', JSON.stringify(matched));
      } catch (error) {
        console.warn('Unable to save active delivery locally.', error);
      }
      if (!saved && matched.db_delivery_id) showToast('Completion saved locally; Supabase could not be updated.');
    }

    showToast(`Order #${activeDelivery.order_code} completed!`);
    window.setTimeout(() => {
      window.location.href = '/courier/completed.html';
    }, 650);
  });
}
}

void initCourierDelivery();
