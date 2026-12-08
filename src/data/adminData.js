import { menus as baseMenus } from './menuData.js';

export const ADMIN_ORDERS_KEY = 'mojoAdminOrders';
export const ADMIN_MENUS_KEY = 'mojoAdminMenus';

export const COURIERS = ['Unassigned', 'Raka Wijaya', 'Bagus Saputra', 'Fajar Nugroho'];

export const DEFAULT_ADMIN_ORDERS = [
  {
    order_id: '#ORD-DEMO-001',
    customer_name: 'Budi Santoso',
    city: 'Malang',
    order_date: '01 Oct | 11:29 am',
    menu_summary: 'Tumpeng Nusantara Package × 1',
    payment_status: 'Paid',
    order_status: 'On Delivery',
    courier: 'Raka Wijaya',
    amount: 500000,
  },
  {
    order_id: '#ORD-DEMO-002',
    customer_name: 'Siti Rahma',
    city: 'Malang',
    order_date: '01 Oct | 11:45 am',
    menu_summary: 'Nasi Kuning Box × 15',
    payment_status: 'Paid',
    order_status: 'Preparing',
    courier: 'Bagus Saputra',
    amount: 525000,
  },
  {
    order_id: '#ORD-DEMO-003',
    customer_name: 'Dimas Pratama',
    city: 'Batu',
    order_date: '01 Oct | 12:10 pm',
    menu_summary: 'Tumpeng Nasi Kuning × 5',
    payment_status: 'Pending',
    order_status: 'Pending',
    courier: 'Unassigned',
    amount: 750000,
  },
  {
    order_id: '#ORD-DEMO-004',
    customer_name: 'Citra Lestari',
    city: 'Malang',
    order_date: '01 Oct | 01:15 pm',
    menu_summary: 'Galantine × 10, Pastel Tutup × 10',
    payment_status: 'Paid',
    order_status: 'Completed',
    courier: 'Raka Wijaya',
    amount: 800000,
  },
  {
    order_id: '#ORD-DEMO-005',
    customer_name: 'Nadia Putri',
    city: 'Malang',
    order_date: '01 Oct | 01:30 pm',
    menu_summary: 'Nasi Kuning Box × 10',
    payment_status: 'Paid',
    order_status: 'Completed',
    courier: 'Fajar Nugroho',
    amount: 350000,
  },
  {
    order_id: '#ORD-DEMO-006',
    customer_name: 'Hendra Kusuma',
    city: 'Surabaya',
    order_date: '01 Oct | 02:05 pm',
    menu_summary: 'Mini Tumpeng Personal × 4',
    payment_status: 'Paid',
    order_status: 'Completed',
    courier: 'Bagus Saputra',
    amount: 340000,
  },
  {
    order_id: '#ORD-DEMO-007',
    customer_name: 'Dewi Anggraini',
    city: 'Malang',
    order_date: '01 Oct | 02:40 pm',
    menu_summary: 'Sate Komoh × 10, Ayam Bumbu Rujak × 5',
    payment_status: 'Pending',
    order_status: 'Preparing',
    courier: 'Unassigned',
    amount: 350000,
  },
];

export const DEFAULT_USERS = [
  { user_id: 1, name: 'Admin Demo', email: 'admin@mojokitchen.com', role: 'Admin', status: 'Active', joined: '2024-01-12' },
  { user_id: 2, name: 'Raka Wijaya', email: 'kurir01@mojokitchen.com', role: 'Courier', status: 'Active', joined: '2024-03-04' },
  { user_id: 3, name: 'Budi Santoso', email: 'budi.santoso@example.com', role: 'Customer', status: 'Active', joined: '2025-02-18' },
  { user_id: 4, name: 'Siti Rahma', email: 'siti.rahma@example.com', role: 'Customer', status: 'Active', joined: '2025-05-09' },
  { user_id: 5, name: 'Bagus Saputra', email: 'kurir02@mojokitchen.com', role: 'Courier', status: 'Active', joined: '2025-06-21' },
  { user_id: 6, name: 'Dimas Pratama', email: 'dimas.pratama@example.com', role: 'Customer', status: 'Active', joined: '2025-08-14' },
];

const DEMO_CUSTOMER_NAMES = [
  'Budi Santoso',
  'Siti Rahma',
  'Dimas Pratama',
  'Citra Lestari',
  'Nadia Putri',
  'Hendra Kusuma',
  'Dewi Anggraini',
];

const DEMO_CITIES = ['Malang', 'Batu', 'Surabaya'];

export function loadAdminOrders() {
  try {
    const raw = JSON.parse(localStorage.getItem(ADMIN_ORDERS_KEY) || 'null');
    if (Array.isArray(raw) && raw.length > 0) {
      const demoOrders = raw.map((order, index) => order.db_order_id
        ? order
        : {
            ...order,
            order_id: `#ORD-DEMO-${String(index + 1).padStart(3, '0')}`,
            customer_name: DEMO_CUSTOMER_NAMES[index % DEMO_CUSTOMER_NAMES.length],
            city: DEMO_CITIES.includes(order.city) ? order.city : DEMO_CITIES[index % DEMO_CITIES.length],
            courier: COURIERS.includes(order.courier) ? order.courier : COURIERS[(index % (COURIERS.length - 1)) + 1],
          });
      saveAdminOrders(demoOrders);
      return demoOrders;
    }
  } catch {
    // ignore
  }
  saveAdminOrders(DEFAULT_ADMIN_ORDERS);
  return [...DEFAULT_ADMIN_ORDERS];
}

export function saveAdminOrders(orders) {
  try {
    localStorage.setItem(ADMIN_ORDERS_KEY, JSON.stringify(orders));
  } catch (error) {
    console.warn('Unable to save admin orders locally.', error);
  }
}

export function loadAdminMenus() {
  try {
    const raw = JSON.parse(localStorage.getItem(ADMIN_MENUS_KEY) || 'null');
    if (Array.isArray(raw) && raw.length > 0) return raw;
  } catch {
    // ignore
  }
  saveAdminMenus(baseMenus);
  return [...baseMenus];
}

export function saveAdminMenus(items) {
  localStorage.setItem(ADMIN_MENUS_KEY, JSON.stringify(items));
}

export function formatRp(amount) {
  return `Rp${Math.round(amount).toLocaleString('id-ID')}`;
}
