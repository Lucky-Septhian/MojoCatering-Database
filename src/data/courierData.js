/**
 * Courier Portal Data Store (localStorage-backed)
 * Mirrors PostgreSQL `delivery` & `orders` tables for the Courier role.
 */

export const COURIER_JOBS_KEY = 'mojoCourierJobs';

export const DEFAULT_COURIER_JOBS = [
  {
    order_code: 'ORD-DEMO-001',
    customer_name: 'Budi Santoso',
    customer_email: 'budi.santoso@example.com',
    customer_phone: '0812-0000-0001',
    address: 'Jl. Melati No. 10, Blok A, Malang 65112',
    short_address: 'Jl. Melati No. 10, Malang',
    eta_time: '09.00',
    window: '08.30 - 09.15 · 2026-03-08',
    priority: true,
    status: 'Pending',
    items: ['Tumpeng Nusantara Packages × 1', 'Nasi Kuning Box × 5', 'Sate Komoh × 2'],
    notes: 'Please call upon arrival at the main security gate.',
    earning: 25000,
    rating: 5,
  },
  {
    order_code: 'ORD-DEMO-002',
    customer_name: 'Siti Rahma',
    customer_email: 'siti.rahma@example.com',
    customer_phone: '0812-0000-0002',
    address: 'Jl. Anggrek No. 25, Kav. 3, Malang 65141',
    short_address: 'Jl. Anggrek No. 25, Malang',
    eta_time: '11.00',
    window: '12.43 - 13.20 · 2026-03-08',
    priority: false,
    status: 'In Progress',
    items: ['Tumpeng Nasi Kuning × 1', 'Ayam Bumbu Rujak × 4', 'Pastel Tutup × 3'],
    notes: 'Keep tumpeng flat during transport. Extra sambal packed separately.',
    earning: 25000,
    rating: 5,
  },
  {
    order_code: 'ORD-DEMO-003',
    customer_name: 'Dimas Pratama',
    customer_email: 'dimas.pratama@example.com',
    customer_phone: '0812-0000-0003',
    address: 'Jl. Kenanga No. 18, Blok C, Malang 65142',
    short_address: 'Jl. Kenanga No. 18, Malang',
    eta_time: '11.00',
    window: '10.45 - 11.15 · 2026-03-08',
    priority: false,
    status: 'In Progress',
    items: ['Mini Tumpeng Personal × 10', 'Galantine × 4'],
    notes: 'Deliver directly to reception desk.',
    earning: 25000,
    rating: 4.8,
  },
  {
    order_code: 'ORD-DEMO-004',
    customer_name: 'Citra Lestari',
    customer_email: 'citra.lestari@example.com',
    customer_phone: '0812-0000-0004',
    address: 'Jl. Cempaka No. 42, Malang 65115',
    short_address: 'Jl. Cempaka No. 42, Malang',
    eta_time: '13.00',
    window: '12.30 - 13.00 · 2026-03-08',
    priority: false,
    status: 'Delivered',
    items: ['Nasi Kuning Box × 20', 'Telur Bali × 10'],
    notes: 'Delivered on time to event coordinator.',
    earning: 25000,
    rating: 5,
  },
  {
    order_code: 'ORD-DEMO-005',
    customer_name: 'Nadia Putri',
    customer_email: 'nadia.putri@example.com',
    customer_phone: '0812-0000-0005',
    address: 'Jl. Dahlia No. 7, Kav. 2, Malang 65118',
    short_address: 'Jl. Dahlia No. 7, Malang',
    eta_time: '14.30',
    window: '14.00 - 14.30 · 2026-03-08',
    priority: false,
    status: 'Delivered',
    items: ['Tumpeng Nusantara Packages × 1', 'Pastel Tutup × 5'],
    notes: 'Left with family host.',
    earning: 25000,
    rating: 4.9,
  },
];

function sanitizeCourierJobs(jobs) {
  return jobs.map((job, index) => {
    const template = DEFAULT_COURIER_JOBS[index % DEFAULT_COURIER_JOBS.length];
    if (job.db_delivery_id) {
      return {
        ...template,
        ...job,
        items: Array.isArray(job.items) ? job.items : [],
      };
    }
    return {
      ...job,
      order_code: `ORD-DEMO-${String(index + 1).padStart(3, '0')}`,
      customer_name: template.customer_name,
      customer_email: template.customer_email,
      customer_phone: template.customer_phone,
      address: template.address,
      short_address: template.short_address,
    };
  });
}

export function loadCourierJobs() {
  try {
    const raw = JSON.parse(localStorage.getItem(COURIER_JOBS_KEY) || 'null');
    if (Array.isArray(raw)) {
      if (raw.length === 0) return [];
      const demoJobs = sanitizeCourierJobs(raw);
      saveCourierJobs(demoJobs);
      return demoJobs;
    }
  } catch {
    // ignore
  }
  saveCourierJobs(DEFAULT_COURIER_JOBS);
  return [...DEFAULT_COURIER_JOBS];
}

export function saveCourierJobs(jobs) {
  try {
    localStorage.setItem(COURIER_JOBS_KEY, JSON.stringify(jobs));
  } catch (error) {
    console.warn('Unable to save courier jobs locally.', error);
  }
}
