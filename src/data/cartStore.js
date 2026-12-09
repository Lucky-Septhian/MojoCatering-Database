/**
 * Shared Cart & Coupon Store (localStorage cache synced with Supabase `cart` / `cart_item`)
 */

export const CART_STORAGE_KEY = 'mojoCart';
export const COUPON_STORAGE_KEY = 'mojoCoupon';
export const COUPON_OBJ_STORAGE_KEY = 'mojoCouponData';
export const DELIVERY_FEE = 20000;
export const FREE_DELIVERY_THRESHOLD = 500000;
export const TAX_RATE = 0.1;
export const COD_MAX_AMOUNT = 300000;

export const COUPONS = {
  MOJO10: {
    coupon_id: 1,
    code: 'MOJO10',
    type: 'percent',
    value: 10,
    minimum_purchase: 100000,
    max_discount_amount: 100000,
    label: '10% Off (MOJO10)',
  },
  TUMPENG50: {
    coupon_id: 2,
    code: 'TUMPENG50',
    type: 'fixed',
    value: 50000,
    minimum_purchase: 400000,
    max_discount_amount: null,
    label: 'Rp 50.000 Off (TUMPENG50)',
  },
  HEMAT25K: {
    coupon_id: 3,
    code: 'HEMAT25K',
    type: 'fixed',
    value: 25000,
    minimum_purchase: 150000,
    max_discount_amount: null,
    label: 'Rp 25.000 Off (HEMAT25K)',
  },
  PROMO15: {
    coupon_id: 4,
    code: 'PROMO15',
    type: 'percent',
    value: 15,
    minimum_purchase: 250000,
    max_discount_amount: 100000,
    label: '15% Off (PROMO15)',
  },
};

export const DEFAULT_SAMPLE_CART = [
  {
    menu_id: 6,
    category_id: 1,
    name: 'Tumpeng Nusantara',
    description: 'Traditional Indonesian yellow rice platter with assorted side dishes',
    price: 60000,
    qty: 10,
    note: '',
    image_url: '/images/menu-tumpeng-nusantara-78e0a6.png',
    stock: 100,
    minimum_order: 10,
  },
  {
    menu_id: 7,
    category_id: 1,
    name: 'Nasi Kuning Box',
    description:
      'Convenient yellow rice box served with chicken, noodles, egg, and traditional side dishes.',
    price: 35000,
    qty: 10,
    note: '',
    image_url: '/images/menu-nasi-kuning-box.png',
    stock: 150,
    minimum_order: 10,
  },
  {
    menu_id: 14,
    category_id: 4,
    name: 'Tumpeng Nasi Kuning',
    description:
      'Fragrant yellow rice served with savory traditional side dishes for festive celebrations.',
    price: 150000,
    qty: 1,
    note: '',
    image_url: '/images/menu-tumpeng-nasi-kuning-7a7c79.png',
    stock: 30,
    minimum_order: 1,
  },
  {
    menu_id: 15,
    category_id: 4,
    name: 'Galantine',
    description:
      'Tender seasoned meat served with smooth sauce and vegetables for a hearty heritage dish.',
    price: 50000,
    qty: 2,
    note: '',
    image_url: '/images/menu-galantine-6829a7.png',
    stock: 40,
    minimum_order: 1,
  },
  {
    menu_id: 16,
    category_id: 4,
    name: 'Pastel Tutup',
    description:
      'Creamy mashed potato layered over savory filling, baked until golden and comforting.',
    price: 30000,
    qty: 2,
    note: '',
    image_url: '/images/menu-pastel-tutup-1776f1.png',
    stock: 30,
    minimum_order: 1,
  },
];

const FALLBACK_IMAGES = {
  'Mini Tumpeng Personal': '/images/pkg-mini-tumpeng-50e57d.png',
  'Tumpeng Nusantara': '/images/menu-tumpeng-nusantara-78e0a6.png',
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

    return parsed
      .filter((item) => {
        const price = Number(item?.price);
        const menuId = Number(item?.menu_id);
        return item && Number.isFinite(menuId) && menuId > 0 && Number.isFinite(price) && price > 0;
      })
      .map((item) => {
        const minOrder = Math.max(1, Number(item.minimum_order) || 1);
        const stock =
          item.stock !== undefined && item.stock !== null && Number.isFinite(Number(item.stock))
            ? Number(item.stock)
            : null;
        return {
          menu_id: Number(item.menu_id),
          category_id:
            item.category_id !== undefined && item.category_id !== null && Number.isFinite(Number(item.category_id))
              ? Number(item.category_id)
              : null,
          name: item.name || 'Mojo Kitchen Dish',
          description: item.description || 'Authentic Indonesian catering dish prepared fresh.',
          price: Number(item.price),
          qty: Math.max(minOrder, Math.floor(Number(item.qty) || minOrder)),
          note: item.note || '',
          image_url:
            item.image_url ||
            FALLBACK_IMAGES[item.name] ||
            '/images/menu-tumpeng-nusantara-78e0a6.png',
          stock,
          minimum_order: minOrder,
        };
      });
  } catch {
    return seedIfEmpty ? [...DEFAULT_SAMPLE_CART] : [];
  }
}

export function saveCart(items) {
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
}

export function loadCoupon() {
  try {
    const rawObj = localStorage.getItem(COUPON_OBJ_STORAGE_KEY);
    if (rawObj) {
      const parsed = JSON.parse(rawObj);
      if (parsed && parsed.code && Number(parsed.value) > 0) {
        const maxDiscount =
          parsed.max_discount_amount !== undefined &&
          parsed.max_discount_amount !== null &&
          Number.isFinite(Number(parsed.max_discount_amount))
            ? Number(parsed.max_discount_amount)
            : null;
        return {
          coupon_id: parsed.coupon_id ?? null,
          code: String(parsed.code).toUpperCase(),
          type: parsed.type === 'percent' ? 'percent' : 'fixed',
          value: Number(parsed.value),
          minimum_purchase: Math.max(0, Number(parsed.minimum_purchase) || 0),
          max_discount_amount: maxDiscount,
          label: parsed.label || String(parsed.code).toUpperCase(),
        };
      }
    }
    const code = (localStorage.getItem(COUPON_STORAGE_KEY) || '').toUpperCase();
    return COUPONS[code] || null;
  } catch {
    return null;
  }
}

export function saveCoupon(couponOrCode) {
  if (!couponOrCode) {
    localStorage.removeItem(COUPON_STORAGE_KEY);
    localStorage.removeItem(COUPON_OBJ_STORAGE_KEY);
    return;
  }
  if (typeof couponOrCode === 'string') {
    const code = couponOrCode.trim().toUpperCase();
    if (!code) {
      localStorage.removeItem(COUPON_STORAGE_KEY);
      localStorage.removeItem(COUPON_OBJ_STORAGE_KEY);
      return;
    }
    localStorage.setItem(COUPON_STORAGE_KEY, code);
    if (COUPONS[code]) {
      localStorage.setItem(COUPON_OBJ_STORAGE_KEY, JSON.stringify(COUPONS[code]));
    } else {
      localStorage.removeItem(COUPON_OBJ_STORAGE_KEY);
    }
    return;
  }
  const code = String(couponOrCode.code || couponOrCode.coupon_code || '').trim().toUpperCase();
  if (!code) {
    localStorage.removeItem(COUPON_STORAGE_KEY);
    localStorage.removeItem(COUPON_OBJ_STORAGE_KEY);
    return;
  }
  const maxDiscount =
    couponOrCode.max_discount_amount !== undefined &&
    couponOrCode.max_discount_amount !== null &&
    Number.isFinite(Number(couponOrCode.max_discount_amount))
      ? Number(couponOrCode.max_discount_amount)
      : null;

  const normalized = {
    coupon_id: couponOrCode.coupon_id ?? null,
    code,
    type:
      couponOrCode.type === 'percent' || couponOrCode.discount_type === 'Percentage'
        ? 'percent'
        : 'fixed',
    value: Number(couponOrCode.value ?? couponOrCode.discount_value ?? 0),
    minimum_purchase: Math.max(0, Number(couponOrCode.minimum_purchase) || 0),
    max_discount_amount: maxDiscount,
    label: couponOrCode.label || code,
  };
  localStorage.setItem(COUPON_STORAGE_KEY, code);
  localStorage.setItem(COUPON_OBJ_STORAGE_KEY, JSON.stringify(normalized));
}

/**
 * Confirmed pricing rules:
 * - deliveryFee: Rp 0 if subtotal > Rp 500.000, else Rp 20.000 (when cart non-empty)
 * - discount: applied only if subtotal >= coupon.minimum_purchase, capped by max_discount_amount & subtotal
 * - tax: 10% of (subtotal - discount)
 * - total: subtotal + deliveryFee + tax - discount
 */
export function calculateTotals(items, coupon) {
  const totalItems = items.reduce((sum, item) => sum + item.qty, 0);
  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const deliveryFee =
    items.length === 0 ? 0 : subtotal > FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE;

  let discount = 0;
  const minPurchase = Math.max(0, Number(coupon?.minimum_purchase) || 0);
  if (coupon && subtotal > 0 && subtotal >= minPurchase) {
    const rawValue = Math.max(0, Number(coupon.value) || 0);
    if (coupon.type === 'percent') {
      const clampedPct = Math.min(100, rawValue);
      discount = Math.round((subtotal * clampedPct) / 100);
      const maxCap = Number(coupon.max_discount_amount);
      if (Number.isFinite(maxCap) && maxCap > 0) {
        discount = Math.min(discount, Math.round(maxCap));
      }
    } else {
      discount = Math.min(subtotal, Math.round(rawValue));
    }
    discount = Math.max(0, Math.min(subtotal, discount));
  }

  const tax = Math.round(Math.max(0, subtotal - discount) * TAX_RATE);
  const total = Math.max(0, subtotal + deliveryFee + tax - discount);
  return { totalItems, subtotal, deliveryFee, tax, discount, total };
}

export function formatRp(amount) {
  return `Rp. ${Math.round(amount).toLocaleString('id-ID')}`;
}
