/**
 * Shared Cart & Coupon Store (localStorage-backed)
 * Mirrors PostgreSQL `cart`, `cart_item`, `coupon`, `orders`, `order_item`,
 * `address`, and `payment` structures.
 */

export const CART_STORAGE_KEY = 'mojoCart';
export const COUPON_STORAGE_KEY = 'mojoCoupon';
export const DELIVERY_FEE = 40000;
export const TAX_RATE = 0.1;

export const COUPONS = {
  MOJO10: {
    coupon_id: 1,
    code: 'MOJO10',
    type: 'percent',
    value: 10,
    label: '10% Off (MOJO10)',
  },
  TUMPENG50: {
    coupon_id: 2,
    code: 'TUMPENG50',
    type: 'fixed',
    value: 50000,
    label: 'Rp 50.000 Off (TUMPENG50)',
  },
};

export const DEFAULT_SAMPLE_CART = [
  {
    menu_id: 6,
    name: 'Tumpeng Nusantara',
    description: 'Traditional Indonesian yellow rice platter with assorted side dishes',
    price: 60000,
    qty: 1,
    note: '',
    image_url: '/images/menu-tumpeng-nusantara-78e0a6.png',
    stock: 20,
    minimum_order: 1,
  },
  {
    menu_id: 7,
    name: 'Nasi Kuning Box',
    description:
      'Convenient yellow rice box served with chicken, noodles, egg, and traditional side dishes.',
    price: 35000,
    qty: 5,
    note: '',
    image_url: '/images/menu-nasi-kuning-box.png',
    stock: 100,
    minimum_order: 1,
  },
  {
    menu_id: 14,
    name: 'Tumpeng Nasi Kuning',
    description: 'Fragrant yellow rice served with savory traditional side dishes for festive celebrations.',
    price: 150000,
    qty: 1,
    note: '',
    image_url: '/images/menu-tumpeng-nasi-kuning-7a7c79.png',
    stock: 30,
    minimum_order: 1,
  },
  {
    menu_id: 15,
    name: 'Galantine',
    description: 'Tender seasoned meat served with smooth sauce and vegetables for a hearty heritage dish.',
    price: 50000,
    qty: 2,
    note: '',
    image_url: '/images/menu-galantine-6829a7.png',
    stock: 40,
    minimum_order: 1,
  },
  {
    menu_id: 16,
    name: 'Pastel Tutup',
    description: 'Creamy mashed potato layered over savory filling, baked until golden and comforting.',
    price: 30000,
    qty: 2,
    note: '',
    image_url: '/images/menu-pastel-tutup-1776f1.png',
    stock: 30,
    minimum_order: 1,
  },
];

const FALLBACK_IMAGES = {
  'Tumpeng Nusantara': '/images/menu-tumpeng-nusantara-78e0a6.png',
  'Tumpeng Nusantara Packages': '/images/menu-tumpeng-nusantara-78e0a6.png',
  'Nasi Kuning Box': '/images/menu-nasi-kuning-box.png',
  'Sate Komoh': '/images/menu-sate-komoh-3ab00e.png',
  'Ayam Bumbu Rujak': '/images/menu-ayam-bumbu-rujak-311d77.png',
  'Telur Bali': '/images/menu-telur-bali-36911b.png',
  'Tempe Kentang': '/images/menu-tempe-kentang-614bb8.png',
  'Mie Goreng Jawa': '/images/menu-mie-goreng-jawa-730acd.png',
  'Rempela Ati': '/images/menu-rempela-ati-4aa25d.png',
  'Tumpeng Nasi Kuning': '/images/menu-tumpeng-nasi-kuning-7a7c79.png',
  Galantine: '/images/menu-galantine-6829a7.png',
  'Pastel Tutup': '/images/menu-pastel-tutup-1776f1.png',
};

export function loadCart({ seedIfEmpty = false } = {}) {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) {
      if (seedIfEmpty) {
        saveCart(DEFAULT_SAMPLE_CART);
        return [...DEFAULT_SAMPLE_CART];
      }
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || (parsed.length === 0 && seedIfEmpty)) {
      if (seedIfEmpty) {
        saveCart(DEFAULT_SAMPLE_CART);
        return [...DEFAULT_SAMPLE_CART];
      }
      return [];
    }
    return parsed.map((item) => ({
      menu_id: item.menu_id ?? Date.now(),
      name: item.name || 'Mojo Kitchen Dish',
      description: item.description || 'Authentic Indonesian catering dish prepared fresh.',
      price: Number(item.price) > 0 ? Number(item.price) : 50000,
      qty: Math.max(1, Number(item.qty) || 1),
      note: item.note || '',
      image_url:
        item.image_url ||
        FALLBACK_IMAGES[item.name] ||
        '/images/menu-tumpeng-nusantara-78e0a6.png',
    }));
  } catch {
    return seedIfEmpty ? [...DEFAULT_SAMPLE_CART] : [];
  }
}

export function saveCart(items) {
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
}

export function loadCoupon() {
  try {
    const code = (localStorage.getItem(COUPON_STORAGE_KEY) || '').toUpperCase();
    return COUPONS[code] || null;
  } catch {
    return null;
  }
}

export function saveCoupon(code) {
  if (!code) {
    localStorage.removeItem(COUPON_STORAGE_KEY);
    return;
  }
  localStorage.setItem(COUPON_STORAGE_KEY, code.toUpperCase());
}

export function calculateTotals(items, coupon) {
  const totalItems = items.reduce((sum, item) => sum + item.qty, 0);
  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const deliveryFee = items.length > 0 ? DELIVERY_FEE : 0;
  const tax = Math.round((subtotal + deliveryFee) * TAX_RATE);

  let discount = 0;
  if (coupon && subtotal > 0) {
    const rawValue = Math.max(0, Number(coupon.value) || 0);
    if (coupon.type === 'percent') {
      const clampedPct = Math.min(100, rawValue);
      discount = Math.round((subtotal * clampedPct) / 100);
    } else {
      discount = Math.min(subtotal, Math.round(rawValue));
    }
    discount = Math.max(0, Math.min(subtotal, discount));
  }

  const total = Math.max(0, subtotal + deliveryFee + tax - discount);
  return { totalItems, subtotal, deliveryFee, tax, discount, total };
}

export function formatRp(amount) {
  return `Rp. ${Math.round(amount).toLocaleString('id-ID')}`;
}
