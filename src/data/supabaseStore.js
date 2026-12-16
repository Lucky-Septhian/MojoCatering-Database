import { supabase } from '../lib/supabase.js';
import { safeImageUrl } from '../lib/sanitize.js';
import { loadCart, saveCart } from './cartStore.js';

function readLocalArray(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(value) ? value : [];
  } catch (error) {
    console.warn(`Unable to read local ${key} fallback.`, error);
    return [];
  }
}

function writeLocalArray(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn(`Unable to save local ${key} fallback.`, error);
    return false;
  }
}

function reportSupabaseFallback(operation, error) {
  console.warn(`${operation} failed:`, error);
}

function resolveMenuImageUrl(image) {
  if (typeof image !== 'string' || !image.trim()) {
    return '/images/menu-tumpeng-nusantara-78e0a6.png';
  }
  const trimmed = image.trim().replace(/\\/g, '/');
  if (trimmed.startsWith('https://') || trimmed.startsWith('/images/')) {
    return safeImageUrl(trimmed, '/images/menu-tumpeng-nusantara-78e0a6.png');
  }
  const filename = trimmed.split('/').pop();
  return filename
    ? safeImageUrl(`/images/${encodeURIComponent(filename)}`, '/images/menu-tumpeng-nusantara-78e0a6.png')
    : '/images/menu-tumpeng-nusantara-78e0a6.png';
}

export async function getCurrentProfile() {
  if (!supabase) return null;

  const { data: sessionResult, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !sessionResult?.session) return null;

  const { data: userResult, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!userResult.user) return null;

  const { data, error } = await supabase
    .from('users')
    .select('user_id, user_name, email, phone, user_role, record_status, created_at')
    .eq('auth_user_id', userResult.user.id)
    .maybeSingle();
  if (error) throw error;
  if (!data || data.record_status !== 'Active') return null;
  return data;
}

export async function saveReservation(reservation) {
  const localReservations = readLocalArray('mojoReservations');
  const localReservation = { ...reservation, user_id: null, storage: 'local' };

  let profile = null;
  try {
    profile = await getCurrentProfile();
  } catch (error) {
    reportSupabaseFallback('Reservation auth check', error);
    return {
      data: null,
      saved: false,
      error: error instanceof Error ? error.message : 'Unable to verify user session.',
      source: 'supabase',
    };
  }

  if (!profile || !supabase) {
    localReservations.push(localReservation);
    return {
      data: localReservation,
      saved: writeLocalArray('mojoReservations', localReservations),
      source: 'local',
    };
  }

  try {
    const { data, error } = await supabase
      .from('reservation')
      .insert({
        reservation_code: reservation.reservation_code,
        user_id: profile.user_id,
        menu_id: reservation.menu_id,
        occasion: reservation.occasion,
        event_date: reservation.event_date,
        event_time: reservation.event_time,
        guest_count: reservation.guest_count,
        subtotal: reservation.subtotal,
        tax_amount: reservation.tax_amount,
        total_amount: reservation.total_amount,
        special_notes: reservation.special_notes,
        reservation_status: 'Pending',
      })
      .select('reservation_id, reservation_code, reservation_status')
      .single();
    if (error) throw error;
    return { data, saved: true, source: 'supabase' };
  } catch (error) {
    console.error('Reservation save failed in Supabase:', error);
    return {
      data: null,
      saved: false,
      error: error instanceof Error ? error.message : 'Unable to save reservation to database.',
      source: 'supabase',
    };
  }
}

export function formatLocalIsoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDefaultDeliverySchedule(minLeadDays = 1) {
  const now = new Date();
  const target = new Date(now);
  target.setDate(target.getDate() + Math.max(1, Number(minLeadDays) || 1));
  return {
    delivery_date: formatLocalIsoDate(target),
    delivery_time: '12:00',
  };
}

export async function fetchUserAddresses() {
  if (!supabase) return [];
  try {
    const profile = await getCurrentProfile();
    if (!profile) return [];
    const { data, error } = await supabase
      .from('address')
      .select('address_id, address_label, recipient_name, phone, full_address, city, district, postal_code, is_default')
      .eq('user_id', profile.user_id)
      .eq('record_status', 'Active')
      .order('is_default', { ascending: false })
      .order('address_id', { ascending: true });
    if (error) throw error;
    return data || [];
  } catch (error) {
    reportSupabaseFallback('User address fetch', error);
    return [];
  }
}

export function getDefaultCheckoutDetails({ profile = null, existing = null, paymentMethod = '', savedAddresses = null, minLeadDays = 1 } = {}) {
  const list = Array.isArray(savedAddresses) ? savedAddresses : [];
  const defaultSaved = list.find((addr) => addr?.is_default) || list[0] || null;
  const defaultSchedule = getDefaultDeliverySchedule(minLeadDays);
  const existingAddr = existing?.address || {};

  const address = {
    address_id: existingAddr.address_id ?? defaultSaved?.address_id ?? null,
    recipient_name:
      (existingAddr.recipient_name || '').trim() ||
      (defaultSaved?.recipient_name || '').trim() ||
      (profile?.user_name || '').trim() ||
      '',
    phone_number:
      (existingAddr.phone_number || '').trim() ||
      (defaultSaved?.phone || '').trim() ||
      (profile?.phone || '').trim() ||
      '',
    street_address:
      (existingAddr.street_address || '').trim() ||
      (defaultSaved?.full_address || '').trim() ||
      '',
    district:
      (existingAddr.district || '').trim() ||
      (defaultSaved?.district || '').trim() ||
      '',
    city:
      (existingAddr.city || '').trim() ||
      (defaultSaved?.city || '').trim() ||
      'Kota Malang',
    postal_code:
      (existingAddr.postal_code || '').trim() ||
      (defaultSaved?.postal_code || '').trim() ||
      '',
  };

  return {
    address,
    delivery_date: (existing?.delivery_date || '').trim() || defaultSchedule.delivery_date,
    delivery_time: (existing?.delivery_time || '').trim() || defaultSchedule.delivery_time,
    order_notes: (existing?.order_notes || '').trim(),
    payment_method: paymentMethod || existing?.payment_method || '',
  };
}

function normalizeTimeForDb(timeStr) {
  const value = String(timeStr || '12:00').trim();
  if (/^\d{2}:\d{2}:\d{2}$/.test(value)) return value;
  if (/^\d{2}:\d{2}$/.test(value)) return `${value}:00`;
  return '12:00:00';
}

export async function syncCartFromSupabase() {
  const localItems = loadCart({ seedIfEmpty: false });
  if (!supabase) return localItems;

  try {
    const profile = await getCurrentProfile();
    if (!profile) return localItems;

    let { data: cart, error: cartErr } = await supabase
      .from('cart')
      .select('cart_id')
      .eq('user_id', profile.user_id)
      .maybeSingle();
    if (cartErr) throw cartErr;

    if (!cart) {
      const { data: created, error: createErr } = await supabase
        .from('cart')
        .upsert({ user_id: profile.user_id }, { onConflict: 'user_id' })
        .select('cart_id')
        .single();
      if (createErr) throw createErr;
      cart = created;
    }

    const [{ data: dbItems, error: dbItemsErr }, { data: menuRows, error: menuErr }] = await Promise.all([
      supabase
        .from('cart_item')
        .select('cart_item_id, menu_id, quantity, notes')
        .eq('cart_id', cart.cart_id)
        .order('cart_item_id', { ascending: true }),
      supabase
        .from('menu')
        .select('menu_id, category_id, menu_name, description, price, image, stock, minimum_order, record_status')
        .eq('record_status', 'Active'),
    ]);
    if (dbItemsErr) throw dbItemsErr;
    if (menuErr) throw menuErr;

    const menuMap = new Map((menuRows || []).map((m) => [Number(m.menu_id), m]));

    // Prefer persisted DB cart items when present; otherwise push valid local items up once
    let sourceRows = dbItems || [];
    if (sourceRows.length === 0 && localItems.length > 0) {
      await saveCartToSupabase(localItems);
      return loadCart({ seedIfEmpty: false });
    }

    const hydrated = sourceRows
      .map((row) => {
        const menu = menuMap.get(Number(row.menu_id));
        if (!menu || menu.price === null || Number(menu.price) <= 0 || Number(menu.stock) <= 0) {
          return null;
        }
        const minOrder = Math.max(1, Number(menu.minimum_order) || 1);
        const stock = Number(menu.stock);
        const qty = Math.min(stock, Math.max(minOrder, Math.floor(Number(row.quantity) || minOrder)));
        return {
          menu_id: Number(menu.menu_id),
          category_id: Number(menu.category_id),
          name: menu.menu_name,
          description: menu.description || '',
          price: Number(menu.price),
          qty,
          note: row.notes || '',
          image_url: resolveMenuImageUrl(menu.image),
          stock,
          minimum_order: minOrder,
        };
      })
      .filter(Boolean);

    saveCart(hydrated);
    return hydrated;
  } catch (error) {
    reportSupabaseFallback('Cart sync', error);
    return localItems;
  }
}

export async function saveCartToSupabase(items) {
  if (!supabase) return false;
  try {
    const profile = await getCurrentProfile();
    if (!profile) return false;

    const { data: cart, error: cartErr } = await supabase
      .from('cart')
      .upsert({ user_id: profile.user_id }, { onConflict: 'user_id' })
      .select('cart_id')
      .single();
    if (cartErr) throw cartErr;

    const { error: delErr } = await supabase.from('cart_item').delete().eq('cart_id', cart.cart_id);
    if (delErr) throw delErr;

    const validRows = (Array.isArray(items) ? items : [])
      .filter((item) => Number(item?.menu_id) > 0 && Number(item?.qty) > 0 && Number(item?.price) > 0)
      .map((item) => ({
        cart_id: cart.cart_id,
        menu_id: Number(item.menu_id),
        quantity: Math.floor(Number(item.qty)),
        notes: item.note || null,
      }));

    if (validRows.length > 0) {
      const { error: insErr } = await supabase.from('cart_item').insert(validRows);
      if (insErr) throw insErr;
    }

    return true;
  } catch (error) {
    reportSupabaseFallback('Save cart to Supabase', error);
    return false;
  }
}

export async function validateCouponCode(code, subtotal) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode) {
    return { valid: false, error: 'Please enter a promo code.', coupon: null };
  }
  if (!supabase) {
    return { valid: false, error: 'Database connection is unavailable.', coupon: null };
  }

  try {
    const { data, error } = await supabase.rpc('validate_coupon', {
      p_coupon_code: normalizedCode,
      p_subtotal: Number(subtotal) || 0,
    });
    if (error) throw error;
    if (!data?.valid) {
      return { valid: false, error: data?.error || 'Invalid promo code.', coupon: null };
    }

    const isPercent = data.discount_type === 'Percentage';
    const maxCap =
      data.max_discount_amount !== null && data.max_discount_amount !== undefined
        ? Number(data.max_discount_amount)
        : null;
    const label = isPercent
      ? `${Number(data.discount_value)}% Off (${data.coupon_code})`
      : `Rp ${Number(data.discount_value).toLocaleString('id-ID')} Off (${data.coupon_code})`;

    return {
      valid: true,
      error: null,
      coupon: {
        coupon_id: data.coupon_id,
        code: data.coupon_code,
        type: isPercent ? 'percent' : 'fixed',
        value: Number(data.discount_value),
        minimum_purchase: Number(data.minimum_purchase || 0),
        max_discount_amount: maxCap,
        label,
      },
    };
  } catch (error) {
    return {
      valid: false,
      error: error instanceof Error ? error.message : 'Unable to validate promo code.',
      coupon: null,
    };
  }
}

export async function createOrderBundle({
  idempotencyKey = null,
  addressId = null,
  checkout,
  paymentMethod,
  items,
  couponCode = null,
}) {
  if (!supabase) {
    return { data: null, saved: false, error: 'Database connection is unavailable.', source: 'supabase' };
  }

  let profile = null;
  try {
    profile = await getCurrentProfile();
  } catch (error) {
    return {
      data: null,
      saved: false,
      error: error instanceof Error ? error.message : 'Unable to verify user session.',
      source: 'supabase',
    };
  }

  if (!profile) {
    return {
      data: null,
      saved: false,
      error: 'Please log in before placing an order.',
      source: 'supabase',
    };
  }

  const methodLabels = {
    BANK_TRANSFER: 'Bank Transfer',
    QRIS: 'QRIS',
    COD: 'Cash on Delivery',
  };
  const dbMethod = methodLabels[paymentMethod] || paymentMethod;

  const addr = checkout?.address || {};
  const payload =
    addressId || addr.address_id
      ? null
      : {
          recipient_name: addr.recipient_name || '',
          phone: addr.phone_number || addr.phone || '',
          full_address: addr.street_address || addr.full_address || '',
          city: addr.city || '',
          district: addr.district || '',
          postal_code: addr.postal_code || '',
          address_label: addr.address_label || 'Delivery Address',
        };

  try {
    const { data, error } = await supabase.rpc('create_order_atomic', {
      p_idempotency_key: idempotencyKey || null,
      p_address_id: addressId || addr.address_id || null,
      p_address_payload: payload,
      p_delivery_date: checkout?.delivery_date,
      p_delivery_time: normalizeTimeForDb(checkout?.delivery_time),
      p_order_notes: checkout?.order_notes || null,
      p_payment_method: dbMethod,
      p_coupon_code: couponCode || null,
      p_items: (items || []).map((item) => ({
        menu_id: Number(item.menu_id),
        qty: Number(item.qty),
        note: item.note || null,
      })),
    });
    if (error) throw error;

    const totals = {
      totalItems: (items || []).reduce((sum, item) => sum + Number(item.qty || 0), 0),
      subtotal: Number(data.subtotal),
      deliveryFee: Number(data.delivery_fee),
      tax: Number(data.tax_amount),
      discount: Number(data.discount_amount),
      total: Number(data.total_amount),
    };

    return {
      data: {
        order_code: data.order_number,
        db_order_id: data.order_id,
        db_payment_id: data.payment_id,
        transaction_id: data.transaction_id,
        payment_method: paymentMethod,
        db_payment_method: data.payment_method,
        payment_status: data.payment_status,
        order_status: data.order_status,
        expires_at: data.expires_at,
        address: addr,
        delivery_date: checkout?.delivery_date,
        delivery_time: checkout?.delivery_time,
        order_notes: checkout?.order_notes || '',
        coupon_code: couponCode || null,
        items: (items || []).map((item) => ({
          menu_id: Number(item.menu_id),
          name: item.name,
          unit_price: Number(item.price),
          quantity: Number(item.qty),
          note: item.note || '',
        })),
        totals,
        user_id: profile.user_id,
        created_at: new Date().toISOString(),
        storage: 'supabase',
      },
      saved: true,
      source: 'supabase',
    };
  } catch (error) {
    console.error('Order creation failed in Supabase:', error);
    return {
      data: null,
      saved: false,
      error: error instanceof Error ? error.message : 'Unable to save order to database.',
      source: 'supabase',
    };
  }
}

export async function uploadPaymentProof(file, orderCode) {
  if (!supabase || !file) {
    return { ok: false, path: null, error: 'Payment file is required.' };
  }

  const allowedTypes = ['image/jpeg', 'image/png', 'application/pdf'];
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const allowedExts = ['jpg', 'jpeg', 'png', 'pdf'];
  if (!allowedTypes.includes(file.type) || !allowedExts.includes(ext)) {
    return { ok: false, path: null, error: 'Only JPG, PNG, or PDF files are allowed.' };
  }
  if (file.size > 5 * 1024 * 1024) {
    return { ok: false, path: null, error: 'File size exceeds the 5MB limit.' };
  }

  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData?.user) {
      throw new Error('Authentication required to upload payment proof.');
    }

    const safeOrder = String(orderCode || 'order').replace(/[^a-zA-Z0-9_-]/g, '');
    const objectPath = `${userData.user.id}/${safeOrder}-${Date.now()}.${ext}`;
    const { error: uploadErr } = await supabase.storage
      .from('payment-proofs')
      .upload(objectPath, file, {
        cacheControl: '3600',
        upsert: false,
        contentType: file.type,
      });
    if (uploadErr) throw uploadErr;
    return { ok: true, path: objectPath, error: null };
  } catch (error) {
    console.error('Upload payment proof failed:', error);
    return {
      ok: false,
      path: null,
      error: error instanceof Error ? error.message : 'Failed to upload payment proof.',
    };
  }
}

export async function submitPaymentProof(paymentId, proofPath) {
  if (!supabase || !paymentId) {
    return { ok: false, error: 'Payment record ID is unavailable.' };
  }
  try {
    const { data, error } = await supabase.rpc('submit_payment_proof', {
      p_payment_id: Number(paymentId),
      p_proof_image: String(proofPath || '').trim(),
    });
    if (error) throw error;
    return { ok: true, error: null, ...data };
  } catch (error) {
    console.error('Submit payment proof failed:', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to submit payment proof.',
    };
  }
}

export async function updatePaymentRecord(activePayment, values) {
  if (!activePayment?.db_payment_id) {
    return { ...activePayment, synced: false, error: 'Payment record ID is missing.' };
  }
  if (!values?.proof_image) {
    const synced = { ...activePayment, ...values, synced: true };
    try {
      localStorage.setItem('mojoActivePayment', JSON.stringify(synced));
    } catch {
      // ignore
    }
    return synced;
  }

  const res = await submitPaymentProof(activePayment.db_payment_id, values.proof_image);
  if (!res.ok) {
    return { ...activePayment, synced: false, error: res.error };
  }

  const updated = {
    ...activePayment,
    ...values,
    payment_status: res.payment_status || 'Pending',
    proof_image: res.proof_image || values.proof_image,
    synced: true,
  };
  try {
    localStorage.setItem('mojoActivePayment', JSON.stringify(updated));
  } catch {
    // ignore
  }
  return updated;
}

export async function expirePaymentIfOverdue(paymentId) {
  if (!supabase || !paymentId) return { expired: false };
  try {
    const { data, error } = await supabase.rpc('expire_payment_if_overdue', {
      p_payment_id: Number(paymentId),
    });
    if (error) throw error;
    return data || { expired: false };
  } catch (error) {
    reportSupabaseFallback('Expire payment check', error);
    return { expired: false };
  }
}

export async function getPaymentProofSignedUrl(proofPath) {
  if (!supabase || !proofPath) {
    return { ok: false, url: null, error: 'No proof file attached.' };
  }
  try {
    const { data, error } = await supabase.storage
      .from('payment-proofs')
      .createSignedUrl(proofPath, 300);
    if (error) throw error;
    return { ok: true, url: data?.signedUrl || null, error: null };
  } catch (error) {
    return {
      ok: false,
      url: null,
      error: error instanceof Error ? error.message : 'Unable to load proof image.',
    };
  }
}

export async function cancelOrder(orderId, reason = '') {
  if (!supabase || !orderId) {
    return { ok: false, error: 'Order ID is unavailable.' };
  }
  try {
    const { data, error } = await supabase.rpc('cancel_order_atomic', {
      p_order_id: Number(orderId),
      p_reason: reason || null,
    });
    if (error) throw error;
    return { ok: true, error: null, ...data };
  } catch (error) {
    console.error('Cancel order failed:', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to cancel order.',
    };
  }
}

export async function fetchOrderByNumber(orderNumber) {
  if (!supabase || !orderNumber) return null;
  try {
    const profile = await getCurrentProfile();
    if (!profile) return null;

    const { data: order, error } = await supabase
      .from('orders')
      .select(
        'order_id, order_number, address_id, order_date, delivery_date, delivery_time, subtotal, delivery_fee, tax_amount, discount_amount, total_amount, order_status, order_notes'
      )
      .eq('order_number', orderNumber)
      .eq('user_id', profile.user_id)
      .maybeSingle();
    if (error) throw error;
    if (!order) return null;

    const [paymentsRes, itemsRes, addressRes, deliveryRes] = await Promise.all([
      supabase
        .from('payment')
        .select('payment_id, payment_method, payment_status, transaction_id, proof_image, expires_at, rejection_reason, payment_date')
        .eq('order_id', order.order_id)
        .order('payment_id', { ascending: false }),
      supabase
        .from('order_item')
        .select('menu_id, quantity, price, subtotal, notes')
        .eq('order_id', order.order_id),
      order.address_id
        ? supabase
            .from('address')
            .select('recipient_name, phone, full_address, city, district, postal_code')
            .eq('address_id', order.address_id)
            .maybeSingle()
        : { data: null, error: null },
      supabase
        .from('delivery')
        .select('delivery_id, user_id, assigned_at, picked_up_at, delivered_at, delivery_status, delivery_notes')
        .eq('order_id', order.order_id)
        .maybeSingle(),
    ]);

    if (paymentsRes.error) throw paymentsRes.error;
    if (itemsRes.error) throw itemsRes.error;
    if (addressRes.error) throw addressRes.error;
    if (deliveryRes.error) throw deliveryRes.error;

    const payments = paymentsRes.data || [];
    const payment = payments.find((p) => p.payment_status === 'Paid') || payments[0] || null;

    const menuIds = [...new Set((itemsRes.data || []).map((i) => i.menu_id).filter(Boolean))];
    const { data: menuRows } = menuIds.length
      ? await supabase.from('menu').select('menu_id, menu_name').in('menu_id', menuIds)
      : { data: [] };
    const menuMap = new Map((menuRows || []).map((m) => [m.menu_id, m.menu_name]));

    let courier = null;
    if (deliveryRes.data?.user_id) {
      const { data: courierRow } = await supabase
        .from('users')
        .select('user_name, phone')
        .eq('user_id', deliveryRes.data.user_id)
        .maybeSingle();
      if (courierRow) courier = courierRow;
    }

    return {
      db_order_id: order.order_id,
      order_code: order.order_number,
      order_status: order.order_status,
      delivery_date: order.delivery_date,
      delivery_time: order.delivery_time,
      order_notes: order.order_notes || '',
      created_at: order.order_date,
      db_payment_id: payment?.payment_id || null,
      payment_method: payment?.payment_method || '',
      payment_status: payment?.payment_status || 'Pending',
      transaction_id: payment?.transaction_id || '',
      proof_image: payment?.proof_image || null,
      expires_at: payment?.expires_at || null,
      rejection_reason: payment?.rejection_reason || null,
      total_amount: Number(order.total_amount),
      totals: {
        totalItems: (itemsRes.data || []).reduce((sum, i) => sum + Number(i.quantity || 0), 0),
        subtotal: Number(order.subtotal),
        deliveryFee: Number(order.delivery_fee),
        tax: Number(order.tax_amount),
        discount: Number(order.discount_amount),
        total: Number(order.total_amount),
      },
      items: (itemsRes.data || []).map((i) => ({
        menu_id: i.menu_id,
        name: menuMap.get(i.menu_id) || 'Menu Item',
        quantity: Number(i.quantity),
        unit_price: Number(i.price),
        note: i.notes || '',
      })),
      address: addressRes.data
        ? {
            recipient_name: addressRes.data.recipient_name,
            phone_number: addressRes.data.phone,
            street_address: addressRes.data.full_address,
            city: addressRes.data.city,
            district: addressRes.data.district,
            postal_code: addressRes.data.postal_code,
          }
        : null,
      delivery: deliveryRes.data || null,
      courier,
    };
  } catch (error) {
    reportSupabaseFallback('Order lookup', error);
    return null;
  }
}

export async function fetchAdminOrders() {
  if (!supabase) return null;
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Admin') return null;

    const { data: orders, error } = await supabase
      .from('orders')
      .select('order_id, order_number, user_id, address_id, order_date, delivery_date, delivery_time, subtotal, total_amount, order_status')
      .order('order_date', { ascending: false });
    if (error) throw error;
    if (!orders.length) return [];

    const ids = orders.map((order) => order.order_id);
    const userIds = [...new Set(orders.map((order) => order.user_id).filter(Boolean))];
    const addressIds = [...new Set(orders.map((order) => order.address_id).filter(Boolean))];
    const [paymentsResult, itemsResult, deliveriesResult, usersResult, addressesResult] = await Promise.all([
      ids.length
        ? supabase
            .from('payment')
            .select('payment_id, order_id, payment_method, payment_status, proof_image, rejection_reason')
            .in('order_id', ids)
            .order('payment_id', { ascending: false })
        : { data: [], error: null },
      ids.length ? supabase.from('order_item').select('order_id, menu_id, quantity').in('order_id', ids) : { data: [], error: null },
      ids.length
        ? supabase.from('delivery').select('delivery_id, order_id, user_id, delivery_status').in('order_id', ids)
        : { data: [], error: null },
      userIds.length ? supabase.from('users').select('user_id, user_name').in('user_id', userIds) : { data: [], error: null },
      addressIds.length ? supabase.from('address').select('address_id, city').in('address_id', addressIds) : { data: [], error: null },
    ]);
    for (const result of [paymentsResult, itemsResult, deliveriesResult, usersResult, addressesResult]) {
      if (result.error) throw result.error;
    }

    const menuIds = [...new Set(itemsResult.data.map((item) => item.menu_id).filter(Boolean))];
    const courierIds = [...new Set(deliveriesResult.data.map((delivery) => delivery.user_id).filter(Boolean))];
    const [menusResult, couriersResult] = await Promise.all([
      menuIds.length ? supabase.from('menu').select('menu_id, menu_name').in('menu_id', menuIds) : { data: [], error: null },
      courierIds.length ? supabase.from('users').select('user_id, user_name').in('user_id', courierIds) : { data: [], error: null },
    ]);
    if (menusResult.error) throw menusResult.error;
    if (couriersResult.error) throw couriersResult.error;

    const users = new Map(usersResult.data.map((user) => [user.user_id, user.user_name]));
    const addresses = new Map(addressesResult.data.map((address) => [address.address_id, address.city]));
    const menus = new Map(menusResult.data.map((menu) => [menu.menu_id, menu.menu_name]));
    const couriers = new Map(couriersResult.data.map((user) => [user.user_id, user.user_name]));

    return orders.map((order) => {
      const orderPayments = (paymentsResult.data || []).filter((item) => item.order_id === order.order_id);
      const payment = orderPayments.find((item) => item.payment_status === 'Paid') || orderPayments[0];
      const delivery = deliveriesResult.data.find((item) => item.order_id === order.order_id);
      const menuSummary = itemsResult.data
        .filter((item) => item.order_id === order.order_id)
        .map((item) => `${menus.get(item.menu_id) || 'Menu'} × ${item.quantity}`)
        .join(', ');
      return {
        order_id: `#${order.order_number}`,
        db_order_id: order.order_id,
        db_payment_id: payment?.payment_id || null,
        db_delivery_id: delivery?.delivery_id || null,
        db_courier_id: delivery?.user_id || null,
        customer_name: users.get(order.user_id) || 'Customer',
        city: addresses.get(order.address_id) || 'Kota Malang',
        order_date: order.order_date,
        delivery_date: order.delivery_date,
        delivery_time: order.delivery_time,
        menu_summary: menuSummary,
        payment_method: payment?.payment_method || '',
        payment_status: payment?.payment_status || 'Pending',
        proof_image: payment?.proof_image || null,
        rejection_reason: payment?.rejection_reason || null,
        order_status: order.order_status,
        delivery_status: delivery?.delivery_status || null,
        courier: couriers.get(delivery?.user_id) || 'Unassigned',
        amount: Number(order.total_amount),
      };
    });
  } catch (error) {
    reportSupabaseFallback('Admin order load', error);
    return null;
  }
}

export async function fetchActiveCouriers() {
  if (!supabase) return [];
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Admin') return [];
    const { data, error } = await supabase
      .from('users')
      .select('user_id, user_name, phone')
      .eq('user_role', 'Courier')
      .eq('record_status', 'Active')
      .order('user_name', { ascending: true });
    if (error) throw error;
    return data || [];
  } catch (error) {
    reportSupabaseFallback('Courier directory load', error);
    return [];
  }
}

export async function updateAdminOrder(order, field, value, reason = null) {
  if (!supabase || !order?.db_order_id) {
    return { ok: false, error: 'Supabase order record is unavailable.' };
  }
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Admin') {
      return { ok: false, error: 'Administrator privileges are required.' };
    }

    const { data, error } = await supabase.rpc('admin_update_order_workflow', {
      p_order_id: Number(order.db_order_id),
      p_field: String(field),
      p_value: value === null || value === undefined ? null : String(value),
      p_reason: reason || null,
    });
    if (error) throw error;

    return {
      ok: true,
      error: null,
      order_status: data?.order_status || order.order_status,
      payment_status: data?.payment_status || order.payment_status,
      delivery_id: data?.delivery_id ?? null,
      courier_id: data?.courier_id ?? null,
      courier_name: data?.courier_name || null,
    };
  } catch (error) {
    reportSupabaseFallback('Admin order update', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to update order in database.',
    };
  }
}

export async function fetchAdminCategories() {
  if (!supabase) return [];
  try {
    const { data, error } = await supabase
      .from('category')
      .select('category_id, category_name, record_status')
      .order('category_id', { ascending: true });
    if (error) throw error;
    return data || [];
  } catch (error) {
    reportSupabaseFallback('Admin categories load', error);
    return [];
  }
}

export async function fetchAdminMenus() {
  if (!supabase) return null;
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Admin') return null;

    const [{ data: categories, error: catErr }, { data: menus, error: menuErr }] = await Promise.all([
      supabase.from('category').select('category_id, category_name').order('category_id', { ascending: true }),
      supabase
        .from('menu')
        .select('menu_id, category_id, menu_name, description, price, price_label, image, stock, minimum_order, record_status')
        .order('menu_id', { ascending: true }),
    ]);
    if (catErr) throw catErr;
    if (menuErr) throw menuErr;

    const catMap = new Map((categories || []).map((c) => [c.category_id, c.category_name]));
    return (menus || []).map((m) => ({
      menu_id: Number(m.menu_id),
      category_id: Number(m.category_id),
      category_name: catMap.get(m.category_id) || 'Menu',
      name: m.menu_name,
      description: m.description || '',
      price: m.price === null ? null : Number(m.price),
      price_label: m.price_label || '',
      image_url: resolveMenuImageUrl(m.image),
      stock: Number(m.stock ?? 0),
      minimum_order: Math.max(1, Number(m.minimum_order ?? 1)),
      record_status: m.record_status || 'Active',
    }));
  } catch (error) {
    reportSupabaseFallback('Admin menu load', error);
    return null;
  }
}

export async function saveAdminMenuItem(payload) {
  if (!supabase) {
    return { ok: false, error: 'Database connection is unavailable.' };
  }
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Admin') {
      return { ok: false, error: 'Administrator privileges are required.' };
    }

    const menuName = String(payload.name || '').trim();
    if (!menuName) return { ok: false, error: 'Menu name is required.' };

    const priceVal =
      payload.price === null || payload.price === '' || payload.price === undefined
        ? null
        : Number(payload.price);
    if (priceVal !== null && (!Number.isFinite(priceVal) || priceVal < 0)) {
      return { ok: false, error: 'Price must be a valid non-negative number.' };
    }

    const stockVal = Math.max(0, Math.floor(Number(payload.stock) || 0));
    const minOrderVal = Math.max(1, Math.floor(Number(payload.minimum_order) || 1));
    const categoryId = Number(payload.category_id) || 1;
    const statusVal = payload.record_status === 'Inactive' ? 'Inactive' : 'Active';
    const priceLabel =
      String(payload.price_label || '').trim() ||
      (priceVal === null ? 'Contact for Pricing' : `Rp${priceVal.toLocaleString('id-ID')}`);
    const imageVal = String(payload.image_url || '').trim() || '/images/menu-tumpeng-nusantara-78e0a6.png';

    const rowData = {
      category_id: categoryId,
      menu_name: menuName,
      description: String(payload.description || '').trim() || null,
      price: priceVal,
      price_label: priceLabel,
      image: imageVal,
      stock: stockVal,
      minimum_order: minOrderVal,
      record_status: statusVal,
    };

    if (payload.menu_id) {
      const { error } = await supabase
        .from('menu')
        .update(rowData)
        .eq('menu_id', Number(payload.menu_id));
      if (error) throw error;
    } else {
      const { error } = await supabase.from('menu').insert(rowData);
      if (error) throw error;
    }

    return { ok: true, error: null };
  } catch (error) {
    console.error('Save admin menu item failed:', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to save menu item.',
    };
  }
}

export async function toggleAdminMenuStatus(menuId, nextStatus) {
  if (!supabase || !menuId) {
    return { ok: false, error: 'Menu ID is unavailable.' };
  }
  const statusVal = nextStatus === 'Active' ? 'Active' : 'Inactive';
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Admin') {
      return { ok: false, error: 'Administrator privileges are required.' };
    }
    const { error } = await supabase
      .from('menu')
      .update({ record_status: statusVal })
      .eq('menu_id', Number(menuId));
    if (error) throw error;
    return { ok: true, error: null };
  } catch (error) {
    console.error('Toggle admin menu status failed:', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to update menu status.',
    };
  }
}

export async function fetchSalesReports() {
  if (!supabase) return null;
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Admin') return null;
    const [summaryResult, menuResult] = await Promise.all([
      supabase.from('v_ringkasan_pesanan').select('*'),
      supabase.from('v_penjualan_menu').select('*').order('total_porsi', { ascending: false }),
    ]);
    if (summaryResult.error || menuResult.error) throw summaryResult.error || menuResult.error;
    return { summary: summaryResult.data, menus: menuResult.data };
  } catch (error) {
    reportSupabaseFallback('Sales report load', error);
    return null;
  }
}

export async function fetchReviews() {
  if (!supabase) return null;
  try {
    const { data: publicReviews, error: publicError } = await supabase
      .from('v_public_reviews')
      .select('review_id, customer_name, menu_ordered, rating, comment, created_at')
      .order('created_at', { ascending: false })
      .limit(50);

    if (!publicError && Array.isArray(publicReviews)) {
      return publicReviews.map((review) => ({
        review_id: review.review_id,
        customer_name: review.customer_name || 'Mojo Kitchen Customer',
        menu_ordered: review.menu_ordered || '',
        rating: review.rating,
        comment: review.comment || '',
        avatar_url: `/images/avatar-review-${((review.review_id - 1) % 6) + 1}.svg`,
        created_at: review.created_at,
      }));
    }

    const profile = await getCurrentProfile();
    if (!profile) return null;
    const { data: reviews, error } = await supabase
      .from('review')
      .select('review_id, order_id, rating, review_comment, created_at')
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    if (!reviews.length) return [];

    const orderIds = reviews.map((review) => review.order_id).filter(Boolean);
    const { data: orders, error: ordersError } = orderIds.length
      ? await supabase.from('orders').select('order_id, user_id').in('order_id', orderIds)
      : { data: [], error: null };
    if (ordersError) throw ordersError;
    const customerIds = [...new Set(orders.map((order) => order.user_id).filter(Boolean))];
    const [usersResult, itemsResult] = await Promise.all([
      customerIds.length ? supabase.from('users').select('user_id, user_name').in('user_id', customerIds) : { data: [], error: null },
      orderIds.length ? supabase.from('order_item').select('order_id, menu_id').in('order_id', orderIds) : { data: [], error: null },
    ]);
    if (usersResult.error) throw usersResult.error;
    if (itemsResult.error) throw itemsResult.error;
    const menuIds = [...new Set(itemsResult.data.map((item) => item.menu_id).filter(Boolean))];
    const { data: menus, error: menusError } = menuIds.length
      ? await supabase.from('menu').select('menu_id, menu_name').in('menu_id', menuIds)
      : { data: [], error: null };
    if (menusError) throw menusError;

    return reviews.map((review) => {
      const order = orders.find((item) => item.order_id === review.order_id);
      const orderedMenu = itemsResult.data.find((item) => item.order_id === review.order_id);
      return {
        review_id: review.review_id,
        customer_name: usersResult.data.find((user) => user.user_id === order?.user_id)?.user_name || 'Mojo Kitchen Customer',
        menu_ordered: menus.find((menu) => menu.menu_id === orderedMenu?.menu_id)?.menu_name || '',
        rating: review.rating,
        comment: review.review_comment || '',
        avatar_url: `/images/avatar-review-${((review.review_id - 1) % 6) + 1}.svg`,
        created_at: review.created_at,
      };
    });
  } catch (error) {
    reportSupabaseFallback('Review load', error);
    return null;
  }
}

export async function fetchCourierJobs() {
  if (!supabase) return null;
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Courier') return null;

    const { data: deliveries, error } = await supabase
      .from('delivery')
      .select('delivery_id, order_id, assigned_at, picked_up_at, delivered_at, delivery_status, proof_image, delivery_notes')
      .eq('user_id', profile.user_id)
      .order('assigned_at', { ascending: false });
    if (error) throw error;
    if (!deliveries.length) return [];

    const orderIds = deliveries.map((delivery) => delivery.order_id).filter(Boolean);
    const { data: orders, error: ordersError } = orderIds.length
      ? await supabase
          .from('orders')
          .select('order_id, order_number, user_id, address_id, delivery_date, delivery_time, delivery_fee, total_amount, order_status, order_notes')
          .in('order_id', orderIds)
      : { data: [], error: null };
    if (ordersError) throw ordersError;

    const userIds = [...new Set(orders.map((order) => order.user_id).filter(Boolean))];
    const addressIds = [...new Set(orders.map((order) => order.address_id).filter(Boolean))];
    const [usersResult, addressesResult, itemsResult, paymentsResult] = await Promise.all([
      userIds.length ? supabase.from('users').select('user_id, user_name, email, phone').in('user_id', userIds) : { data: [], error: null },
      addressIds.length ? supabase.from('address').select('address_id, recipient_name, phone, full_address, city, postal_code').in('address_id', addressIds) : { data: [], error: null },
      orderIds.length ? supabase.from('order_item').select('order_id, menu_id, quantity').in('order_id', orderIds) : { data: [], error: null },
      orderIds.length
        ? supabase.from('payment').select('order_id, payment_method, payment_status').in('order_id', orderIds).order('payment_id', { ascending: false })
        : { data: [], error: null },
    ]);
    for (const result of [usersResult, addressesResult, itemsResult, paymentsResult]) {
      if (result.error) throw result.error;
    }

    const menuIds = [...new Set(itemsResult.data.map((item) => item.menu_id).filter(Boolean))];
    const { data: menus, error: menuError } = menuIds.length
      ? await supabase.from('menu').select('menu_id, menu_name').in('menu_id', menuIds)
      : { data: [], error: null };
    if (menuError) throw menuError;

    return deliveries
      .map((delivery) => {
        const order = orders.find((item) => item.order_id === delivery.order_id);
        if (!order || order.order_status === 'Cancelled') return null;

        const orderPayments = (paymentsResult.data || []).filter((p) => p.order_id === delivery.order_id);
        const payment = orderPayments.find((p) => p.payment_status === 'Paid') || orderPayments[0];
        if (payment && payment.payment_method !== 'Cash on Delivery' && payment.payment_status !== 'Paid') {
          return null;
        }

        const user = usersResult.data.find((item) => item.user_id === order.user_id);
        const address = addressesResult.data.find((item) => item.address_id === order.address_id);
        const items = itemsResult.data
          .filter((item) => item.order_id === delivery.order_id)
          .map((item) => `${menus.find((menu) => menu.menu_id === item.menu_id)?.menu_name || 'Menu'} × ${item.quantity}`);
        const statusMap = { Pending: 'Pending', 'Out For Delivery': 'In Progress', Delivered: 'Delivered' };
        return {
          db_delivery_id: delivery.delivery_id,
          db_order_id: delivery.order_id,
          courier_user_id: profile.user_id,
          order_code: order.order_number || '',
          order_status: order.order_status,
          payment_method: payment?.payment_method || '',
          payment_status: payment?.payment_status || 'Pending',
          total_amount: Number(order.total_amount || 0),
          customer_name: address?.recipient_name || user?.user_name || 'Customer',
          customer_email: user?.email || '',
          customer_phone: address?.phone || user?.phone || '',
          address: [address?.full_address, address?.city, address?.postal_code].filter(Boolean).join(', '),
          short_address: address?.full_address || '',
          delivery_date: order.delivery_date || '',
          delivery_time: order.delivery_time || '',
          eta_time: order.delivery_time || '',
          window: [order.delivery_date, order.delivery_time].filter(Boolean).join(' · ') || 'Scheduled',
          priority: false,
          status: statusMap[delivery.delivery_status] || 'Pending',
          delivery_status: delivery.delivery_status,
          picked_up_at: delivery.picked_up_at,
          delivered_at: delivery.delivered_at,
          proof_image: delivery.proof_image,
          items,
          notes: delivery.delivery_notes || order.order_notes || '',
          delivery_notes: delivery.delivery_notes || '',
          earning: Number(order.delivery_fee ?? 0),
        };
      })
      .filter(Boolean);
  } catch (error) {
    reportSupabaseFallback('Courier job load', error);
    return null;
  }
}

export async function courierUpdateDeliveryWorkflow(job, { status, proofImage = null, notes = null }) {
  if (!supabase || !job?.db_delivery_id) {
    return { ok: false, error: 'Delivery record ID is unavailable.' };
  }
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Courier' || profile.user_id !== job.courier_user_id) {
      return { ok: false, error: 'An authenticated assigned courier session is required.' };
    }

    const { data, error } = await supabase.rpc('courier_update_delivery_status', {
      p_delivery_id: Number(job.db_delivery_id),
      p_next_status: String(status),
      p_proof_image: proofImage || null,
      p_notes: notes || null,
    });
    if (error) throw error;
    return {
      ok: true,
      error: null,
      delivery_status: data?.delivery_status || status,
      order_status: data?.order_status,
      payment_status: data?.payment_status,
      picked_up_at: data?.picked_up_at || null,
      delivered_at: data?.delivered_at || null,
    };
  } catch (error) {
    reportSupabaseFallback('Delivery workflow update', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to update delivery status.',
    };
  }
}

export async function updateCourierDelivery(job, opts) {
  const res = await courierUpdateDeliveryWorkflow(job, opts);
  return Boolean(res.ok);
}

export async function uploadDeliveryProof(file, orderCode) {
  if (!supabase || !file) {
    return { ok: false, path: null, error: 'Proof of delivery photo is required.' };
  }

  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const allowedExts = ['jpg', 'jpeg', 'png', 'webp'];
  if (!allowedTypes.includes(file.type) || !allowedExts.includes(ext)) {
    return { ok: false, path: null, error: 'Only JPG, PNG, or WebP images are allowed.' };
  }
  if (file.size > 5 * 1024 * 1024) {
    return { ok: false, path: null, error: 'Photo size exceeds the 5MB limit.' };
  }

  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData?.user) {
      throw new Error('Authentication required to upload delivery proof.');
    }

    const safeOrder = String(orderCode || 'delivery').replace(/[^a-zA-Z0-9_-]/g, '');
    const objectPath = `${userData.user.id}/${safeOrder}-${Date.now()}.${ext}`;
    const { error: uploadErr } = await supabase.storage
      .from('delivery-proofs')
      .upload(objectPath, file, {
        cacheControl: '3600',
        upsert: false,
        contentType: file.type,
      });
    if (uploadErr) throw uploadErr;
    return { ok: true, path: objectPath, error: null };
  } catch (error) {
    console.error('Upload delivery proof failed:', error);
    return {
      ok: false,
      path: null,
      error: error instanceof Error ? error.message : 'Failed to upload proof of delivery photo.',
    };
  }
}

export async function getDeliveryProofSignedUrl(proofPath) {
  if (!supabase || !proofPath) {
    return { ok: false, url: null, error: 'No proof photo attached.' };
  }
  try {
    const { data, error } = await supabase.storage
      .from('delivery-proofs')
      .createSignedUrl(proofPath, 300);
    if (error) throw error;
    return { ok: true, url: data?.signedUrl || null, error: null };
  } catch (error) {
    return {
      ok: false,
      url: null,
      error: error instanceof Error ? error.message : 'Unable to load proof photo.',
    };
  }
}

export async function createReservationAtomic({
  menu_id,
  occasion,
  event_date,
  event_time,
  guest_count,
  special_notes = '',
  payment_method = 'QRIS',
}) {
  if (!supabase) {
    return { ok: false, data: null, error: 'Database connection is unavailable.' };
  }
  const dbMethod = payment_method === 'BANK_TRANSFER' ? 'Bank Transfer' : 'QRIS';
  try {
    const profile = await getCurrentProfile();
    if (!profile) {
      return { ok: false, data: null, error: 'Please sign in before booking a reservation.' };
    }
    const { data, error } = await supabase.rpc('create_reservation_atomic', {
      p_menu_id: Number(menu_id),
      p_occasion: String(occasion || '').trim(),
      p_event_date: event_date,
      p_event_time: normalizeTimeForDb(event_time),
      p_guest_count: Number(guest_count),
      p_special_notes: String(special_notes || '').trim() || null,
      p_payment_method: dbMethod,
    });
    if (error) throw error;

    return {
      ok: true,
      error: null,
      data: {
        is_reservation: true,
        db_reservation_id: data.reservation_id,
        order_code: data.reservation_code,
        order_status: data.reservation_status || 'Pending',
        db_payment_id: data.payment_id,
        transaction_id: data.transaction_id,
        payment_method: payment_method === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : 'QRIS',
        db_payment_method: data.payment_method || dbMethod,
        payment_status: data.payment_status || 'Pending',
        expires_at: data.expires_at,
        totals: {
          totalItems: Number(guest_count),
          subtotal: Number(data.subtotal),
          deliveryFee: 0,
          tax: Number(data.tax_amount),
          discount: 0,
          total: Number(data.total_amount),
        },
      },
    };
  } catch (error) {
    console.error('Create reservation failed:', error);
    return {
      ok: false,
      data: null,
      error: error instanceof Error ? error.message : 'Unable to submit reservation.',
    };
  }
}

export async function fetchReservationByCode(reservationCode) {
  if (!supabase || !reservationCode) return null;
  try {
    const profile = await getCurrentProfile();
    if (!profile) return null;

    const { data: resRow, error } = await supabase
      .from('reservation')
      .select(
        'reservation_id, reservation_code, user_id, menu_id, occasion, event_date, event_time, guest_count, subtotal, tax_amount, total_amount, special_notes, reservation_status, created_at'
      )
      .eq('reservation_code', reservationCode)
      .eq('user_id', profile.user_id)
      .maybeSingle();
    if (error) throw error;
    if (!resRow) return null;

    const [paymentsRes, menuRes] = await Promise.all([
      supabase
        .from('payment')
        .select('payment_id, payment_method, payment_status, transaction_id, proof_image, expires_at, rejection_reason, payment_date')
        .eq('reservation_id', resRow.reservation_id)
        .order('payment_id', { ascending: false }),
      resRow.menu_id
        ? supabase.from('menu').select('menu_name').eq('menu_id', resRow.menu_id).maybeSingle()
        : { data: null, error: null },
    ]);
    if (paymentsRes.error) throw paymentsRes.error;
    if (menuRes.error) throw menuRes.error;

    const payments = paymentsRes.data || [];
    const payment = payments.find((p) => p.payment_status === 'Paid') || payments[0] || null;
    const rawMethod = payment?.payment_method || 'QRIS';
    const uiMethod = rawMethod === 'Bank Transfer' ? 'BANK_TRANSFER' : 'QRIS';

    return {
      is_reservation: true,
      db_reservation_id: resRow.reservation_id,
      order_code: resRow.reservation_code,
      order_status: resRow.reservation_status,
      package_name: menuRes.data?.menu_name || 'Catering Package',
      event_date: resRow.event_date,
      event_time: resRow.event_time,
      guest_count: Number(resRow.guest_count),
      occasion: resRow.occasion,
      db_payment_id: payment?.payment_id || null,
      payment_method: uiMethod,
      db_payment_method: rawMethod,
      payment_status: payment?.payment_status || 'Pending',
      transaction_id: payment?.transaction_id || '',
      proof_image: payment?.proof_image || null,
      expires_at: payment?.expires_at || null,
      rejection_reason: payment?.rejection_reason || null,
      totals: {
        totalItems: Number(resRow.guest_count),
        subtotal: Number(resRow.subtotal),
        deliveryFee: 0,
        tax: Number(resRow.tax_amount),
        discount: 0,
        total: Number(resRow.total_amount),
      },
    };
  } catch (error) {
    reportSupabaseFallback('Reservation lookup', error);
    return null;
  }
}

export async function cancelReservation(reservationId) {
  if (!supabase || !reservationId) {
    return { ok: false, error: 'Reservation ID is unavailable.' };
  }
  try {
    const { data, error } = await supabase.rpc('cancel_reservation_atomic', {
      p_reservation_id: Number(reservationId),
    });
    if (error) throw error;
    return { ok: true, error: null, ...data };
  } catch (error) {
    console.error('Cancel reservation failed:', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to cancel reservation.',
    };
  }
}

export async function fetchCustomerReservations() {
  if (!supabase) return [];
  try {
    const profile = await getCurrentProfile();
    if (!profile) return [];

    const { data: rows, error } = await supabase
      .from('reservation')
      .select(
        'reservation_id, reservation_code, menu_id, occasion, event_date, event_time, guest_count, total_amount, special_notes, reservation_status, created_at'
      )
      .eq('user_id', profile.user_id)
      .order('created_at', { ascending: false });
    if (error) throw error;
    if (!rows?.length) return [];

    const resIds = rows.map((r) => r.reservation_id);
    const menuIds = [...new Set(rows.map((r) => r.menu_id).filter(Boolean))];
    const [menusRes, paymentsRes] = await Promise.all([
      menuIds.length ? supabase.from('menu').select('menu_id, menu_name').in('menu_id', menuIds) : { data: [], error: null },
      resIds.length
        ? supabase
            .from('payment')
            .select('payment_id, reservation_id, payment_method, payment_status, proof_image, rejection_reason')
            .in('reservation_id', resIds)
            .order('payment_id', { ascending: false })
        : { data: [], error: null },
    ]);
    if (menusRes.error) throw menusRes.error;
    if (paymentsRes.error) throw paymentsRes.error;

    const menuMap = new Map((menusRes.data || []).map((m) => [m.menu_id, m.menu_name]));
    return rows.map((r) => {
      const resPayments = (paymentsRes.data || []).filter((p) => p.reservation_id === r.reservation_id);
      const payment = resPayments.find((p) => p.payment_status === 'Paid') || resPayments[0] || null;
      return {
        reservation_id: r.reservation_id,
        reservation_code: r.reservation_code,
        package_name: menuMap.get(r.menu_id) || 'Catering Package',
        occasion: r.occasion,
        event_date: r.event_date,
        event_time: r.event_time,
        guest_count: Number(r.guest_count),
        total_amount: Number(r.total_amount),
        special_notes: r.special_notes || '',
        reservation_status: r.reservation_status,
        payment_id: payment?.payment_id || null,
        payment_method: payment?.payment_method || 'QRIS',
        payment_status: payment?.payment_status || 'Pending',
        proof_image: payment?.proof_image || null,
        rejection_reason: payment?.rejection_reason || null,
        created_at: r.created_at,
      };
    });
  } catch (error) {
    reportSupabaseFallback('Customer reservations fetch', error);
    return [];
  }
}

export async function fetchCustomerOrders() {
  if (!supabase) return [];
  try {
    const profile = await getCurrentProfile();
    if (!profile) return [];

    const { data: orders, error } = await supabase
      .from('orders')
      .select('order_id, order_number, order_date, delivery_date, delivery_time, total_amount, order_status')
      .eq('user_id', profile.user_id)
      .order('order_date', { ascending: false });
    if (error) throw error;
    if (!orders?.length) return [];

    const orderIds = orders.map((o) => o.order_id);
    const [itemsRes, paymentsRes, reviewsRes] = await Promise.all([
      supabase.from('order_item').select('order_id, menu_id, quantity, price, notes').in('order_id', orderIds),
      supabase
        .from('payment')
        .select('payment_id, order_id, payment_method, payment_status, rejection_reason')
        .in('order_id', orderIds)
        .order('payment_id', { ascending: false }),
      supabase.from('review').select('order_id, rating, review_comment, created_at').in('order_id', orderIds),
    ]);
    if (itemsRes.error) throw itemsRes.error;
    if (paymentsRes.error) throw paymentsRes.error;
    if (reviewsRes.error) throw reviewsRes.error;

    const menuIds = [...new Set((itemsRes.data || []).map((i) => i.menu_id).filter(Boolean))];
    const { data: menuRows, error: menuErr } = menuIds.length
      ? await supabase.from('menu').select('menu_id, menu_name').in('menu_id', menuIds)
      : { data: [], error: null };
    if (menuErr) throw menuErr;

    const menuMap = new Map((menuRows || []).map((m) => [m.menu_id, m.menu_name]));
    const reviewMap = new Map((reviewsRes.data || []).map((rv) => [rv.order_id, rv]));

    return orders.map((order) => {
      const items = (itemsRes.data || [])
        .filter((i) => i.order_id === order.order_id)
        .map((i) => ({
          menu_id: Number(i.menu_id),
          name: menuMap.get(i.menu_id) || 'Menu Item',
          quantity: Number(i.quantity),
          unit_price: Number(i.price),
          note: i.notes || '',
        }));
      const orderPayments = (paymentsRes.data || []).filter((p) => p.order_id === order.order_id);
      const payment = orderPayments.find((p) => p.payment_status === 'Paid') || orderPayments[0] || null;
      const review = reviewMap.get(order.order_id) || null;
      return {
        db_order_id: order.order_id,
        order_code: order.order_number,
        order_date: order.order_date,
        delivery_date: order.delivery_date,
        delivery_time: order.delivery_time,
        order_status: order.order_status,
        total_amount: Number(order.total_amount),
        payment_id: payment?.payment_id || null,
        payment_method: payment?.payment_method || '',
        payment_status: payment?.payment_status || 'Pending',
        rejection_reason: payment?.rejection_reason || null,
        items,
        items_summary: items.map((i) => `${i.name} (${i.quantity})`).join(', ') || 'Catering Order',
        review: review
          ? {
              rating: Number(review.rating),
              review_comment: review.review_comment || '',
              created_at: review.created_at,
            }
          : null,
      };
    });
  } catch (error) {
    reportSupabaseFallback('Customer orders fetch', error);
    return [];
  }
}

export async function updateUserProfile({ user_name, phone }) {
  if (!supabase) {
    return { ok: false, error: 'Database connection is unavailable.', profile: null };
  }
  const cleanName = String(user_name || '').trim();
  const cleanPhone = String(phone || '').trim();
  if (cleanName.length < 2) {
    return { ok: false, error: 'Full name must be at least 2 characters.', profile: null };
  }
  if (cleanPhone) {
    const digits = cleanPhone.replace(/\D/g, '').length;
    if (digits < 9 || digits > 15) {
      return { ok: false, error: 'Phone number must be between 9 and 15 digits.', profile: null };
    }
  }

  try {
    const current = await getCurrentProfile();
    if (!current) {
      return { ok: false, error: 'Please log in to update your profile.', profile: null };
    }
    const { data, error } = await supabase
      .from('users')
      .update({
        user_name: cleanName,
        phone: cleanPhone || null,
      })
      .eq('user_id', current.user_id)
      .select('user_id, user_name, email, phone, user_role, record_status, created_at')
      .single();
    if (error) throw error;
    return { ok: true, error: null, profile: data };
  } catch (error) {
    console.error('Update user profile failed:', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to update profile.',
      profile: null,
    };
  }
}

export async function createUserAddress({
  address_label,
  recipient_name,
  phone,
  full_address,
  district = '',
  city,
  postal_code,
  is_default = false,
}) {
  if (!supabase) {
    return { ok: false, error: 'Database connection is unavailable.', address: null };
  }
  const cleanLabel = String(address_label || '').trim() || 'Home';
  const cleanRecipient = String(recipient_name || '').trim();
  const cleanPhone = String(phone || '').trim();
  const cleanStreet = String(full_address || '').trim();
  const cleanDistrict = String(district || '').trim();
  const cleanCity = String(city || '').trim();
  const cleanPostal = String(postal_code || '').trim();

  if (cleanRecipient.length < 2) {
    return { ok: false, error: 'Please enter a valid recipient name.', address: null };
  }
  const digits = cleanPhone.replace(/\D/g, '').length;
  if (digits < 9 || digits > 15) {
    return { ok: false, error: 'Please enter a valid phone / WhatsApp number (9–15 digits).', address: null };
  }
  if (cleanStreet.length < 6) {
    return { ok: false, error: 'Please enter a complete street address.', address: null };
  }
  if (!cleanCity.toLowerCase().includes('malang')) {
    return { ok: false, error: 'Delivery service is currently available for Kota Malang only.', address: null };
  }
  if (!/^\d{5}$/.test(cleanPostal)) {
    return { ok: false, error: 'Please enter a valid 5-digit postal code (e.g. 65112).', address: null };
  }

  try {
    const profile = await getCurrentProfile();
    if (!profile) {
      return { ok: false, error: 'Please log in to manage addresses.', address: null };
    }
    const existing = await fetchUserAddresses();
    const shouldBeDefault = Boolean(is_default) || existing.length === 0;
    if (shouldBeDefault && existing.length > 0) {
      const { error: resetErr } = await supabase
        .from('address')
        .update({ is_default: false })
        .eq('user_id', profile.user_id)
        .eq('record_status', 'Active');
      if (resetErr) throw resetErr;
    }

    const { data, error } = await supabase
      .from('address')
      .insert({
        user_id: profile.user_id,
        address_label: cleanLabel,
        recipient_name: cleanRecipient,
        phone: cleanPhone,
        full_address: cleanStreet,
        district: cleanDistrict || null,
        city: cleanCity,
        postal_code: cleanPostal,
        is_default: shouldBeDefault,
        record_status: 'Active',
      })
      .select('address_id, address_label, recipient_name, phone, full_address, city, district, postal_code, is_default')
      .single();
    if (error) throw error;
    return { ok: true, error: null, address: data };
  } catch (error) {
    console.error('Create user address failed:', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to save address.',
      address: null,
    };
  }
}

export async function setDefaultUserAddress(addressId) {
  if (!supabase || !addressId) {
    return { ok: false, error: 'Address ID is unavailable.' };
  }
  try {
    const profile = await getCurrentProfile();
    if (!profile) return { ok: false, error: 'Please log in first.' };

    const { error: unsetErr } = await supabase
      .from('address')
      .update({ is_default: false })
      .eq('user_id', profile.user_id)
      .eq('record_status', 'Active');
    if (unsetErr) throw unsetErr;

    const { error: setErr } = await supabase
      .from('address')
      .update({ is_default: true })
      .eq('user_id', profile.user_id)
      .eq('address_id', Number(addressId))
      .eq('record_status', 'Active');
    if (setErr) throw setErr;
    return { ok: true, error: null };
  } catch (error) {
    console.error('Set default address failed:', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to update default address.',
    };
  }
}

export async function deleteUserAddress(addressId) {
  if (!supabase || !addressId) {
    return { ok: false, error: 'Address ID is unavailable.' };
  }
  try {
    const profile = await getCurrentProfile();
    if (!profile) return { ok: false, error: 'Please log in first.' };

    const { error } = await supabase
      .from('address')
      .update({ record_status: 'Inactive', is_default: false })
      .eq('user_id', profile.user_id)
      .eq('address_id', Number(addressId));
    if (error) throw error;

    const remaining = await fetchUserAddresses();
    if (remaining.length > 0 && !remaining.some((a) => a.is_default)) {
      await setDefaultUserAddress(remaining[0].address_id);
    }
    return { ok: true, error: null };
  } catch (error) {
    console.error('Delete user address failed:', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to delete address.',
    };
  }
}

export async function submitOrderReview(orderId, rating, comment) {
  if (!supabase || !orderId) {
    return { ok: false, error: 'Order ID is unavailable.', review: null };
  }
  const numericRating = Math.floor(Number(rating));
  const cleanComment = String(comment || '').trim();
  if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
    return { ok: false, error: 'Please select a star rating from 1 to 5.', review: null };
  }
  if (cleanComment.length < 5) {
    return { ok: false, error: 'Please write a review of at least 5 characters.', review: null };
  }

  try {
    const profile = await getCurrentProfile();
    if (!profile) {
      return { ok: false, error: 'Please log in to submit a review.', review: null };
    }
    const { data, error } = await supabase
      .from('review')
      .insert({
        order_id: Number(orderId),
        rating: numericRating,
        review_comment: cleanComment,
      })
      .select('review_id, order_id, rating, review_comment, created_at')
      .single();
    if (error) throw error;
    return { ok: true, error: null, review: data };
  } catch (error) {
    console.error('Submit review failed:', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to submit review.',
      review: null,
    };
  }
}

export async function fetchAdminReservations() {
  if (!supabase) return null;
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Admin') return null;

    const { data: rows, error } = await supabase
      .from('reservation')
      .select(
        'reservation_id, reservation_code, user_id, menu_id, occasion, event_date, event_time, guest_count, total_amount, special_notes, reservation_status, created_at'
      )
      .order('created_at', { ascending: false });
    if (error) throw error;
    if (!rows?.length) return [];

    const resIds = rows.map((r) => r.reservation_id);
    const userIds = [...new Set(rows.map((r) => r.user_id).filter(Boolean))];
    const menuIds = [...new Set(rows.map((r) => r.menu_id).filter(Boolean))];

    const [usersRes, menusRes, paymentsRes] = await Promise.all([
      userIds.length
        ? supabase.from('users').select('user_id, user_name, phone').in('user_id', userIds)
        : { data: [], error: null },
      menuIds.length
        ? supabase.from('menu').select('menu_id, menu_name').in('menu_id', menuIds)
        : { data: [], error: null },
      resIds.length
        ? supabase
            .from('payment')
            .select('payment_id, reservation_id, payment_method, payment_status, proof_image, rejection_reason')
            .in('reservation_id', resIds)
            .order('payment_id', { ascending: false })
        : { data: [], error: null },
    ]);
    for (const res of [usersRes, menusRes, paymentsRes]) {
      if (res.error) throw res.error;
    }

    const userMap = new Map((usersRes.data || []).map((u) => [u.user_id, u]));
    const menuMap = new Map((menusRes.data || []).map((m) => [m.menu_id, m.menu_name]));

    return rows.map((r) => {
      const user = userMap.get(r.user_id);
      const resPayments = (paymentsRes.data || []).filter((p) => p.reservation_id === r.reservation_id);
      const payment = resPayments.find((p) => p.payment_status === 'Paid') || resPayments[0] || null;
      return {
        reservation_id: r.reservation_id,
        reservation_code: r.reservation_code,
        customer_name: user?.user_name || 'Customer',
        customer_phone: user?.phone || '',
        package_name: menuMap.get(r.menu_id) || 'Catering Package',
        occasion: r.occasion,
        event_date: r.event_date,
        event_time: r.event_time,
        guest_count: Number(r.guest_count),
        total_amount: Number(r.total_amount),
        special_notes: r.special_notes || '',
        reservation_status: r.reservation_status,
        payment_id: payment?.payment_id || null,
        payment_method: payment?.payment_method || 'QRIS',
        payment_status: payment?.payment_status || 'Pending',
        proof_image: payment?.proof_image || null,
        rejection_reason: payment?.rejection_reason || null,
        created_at: r.created_at,
      };
    });
  } catch (error) {
    reportSupabaseFallback('Admin reservation load', error);
    return null;
  }
}

export async function updateAdminReservation(reservation, field, value, reason = null) {
  if (!supabase || !reservation?.reservation_id) {
    return { ok: false, error: 'Reservation record ID is unavailable.' };
  }
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Admin') {
      return { ok: false, error: 'Administrator privileges are required.' };
    }

    if (field === 'payment_status') {
      if (value === 'Refunded') {
        const { error: cancelErr } = await supabase.rpc('cancel_reservation_atomic', {
          p_reservation_id: Number(reservation.reservation_id),
        });
        if (cancelErr) throw cancelErr;
        return {
          ok: true,
          error: null,
          reservation_status: 'Cancelled',
          payment_status: 'Refunded',
        };
      }

      if (!reservation.payment_id) {
        return { ok: false, error: 'No payment record found for this reservation.' };
      }

      if (!['Pending', 'Paid', 'Rejected'].includes(value)) {
        return { ok: false, error: `Unsupported payment status transition: ${value}` };
      }

      if (reservation.reservation_status === 'Cancelled' && value === 'Paid') {
        return { ok: false, error: 'Cannot mark a cancelled reservation as Paid.' };
      }

      if (
        (reservation.payment_status === 'Pending' && !['Paid', 'Rejected', 'Pending'].includes(value)) ||
        (reservation.payment_status === 'Rejected' && !['Paid', 'Rejected'].includes(value)) ||
        (reservation.payment_status === 'Paid' && value !== 'Paid')
      ) {
        return {
          ok: false,
          error: `Invalid payment transition from ${reservation.payment_status} to ${value}.`,
        };
      }

      const nextReason =
        value === 'Rejected'
          ? String(reason || '').trim() || 'Payment proof rejected by admin.'
          : null;

      const { error: payErr } = await supabase
        .from('payment')
        .update({
          payment_status: value,
          rejection_reason: nextReason,
        })
        .eq('payment_id', Number(reservation.payment_id));
      if (payErr) throw payErr;

      const { data: refreshed, error: refErr } = await supabase
        .from('reservation')
        .select('reservation_status')
        .eq('reservation_id', Number(reservation.reservation_id))
        .single();
      if (refErr) throw refErr;

      return {
        ok: true,
        error: null,
        reservation_status: refreshed?.reservation_status || reservation.reservation_status,
        payment_status: value,
      };
    }

    if (field === 'reservation_status') {
      if (value === 'Cancelled') {
        const { error: cancelErr } = await supabase.rpc('cancel_reservation_atomic', {
          p_reservation_id: Number(reservation.reservation_id),
        });
        if (cancelErr) throw cancelErr;
        return {
          ok: true,
          error: null,
          reservation_status: 'Cancelled',
          payment_status: reservation.payment_status === 'Paid' ? 'Refunded' : 'Rejected',
        };
      }

      if (['Completed', 'Cancelled'].includes(reservation.reservation_status)) {
        return {
          ok: false,
          error: `Reservations in status "${reservation.reservation_status}" cannot be modified.`,
        };
      }

      if ((value === 'Confirmed' || value === 'Completed') && reservation.payment_status !== 'Paid') {
        return {
          ok: false,
          error: 'Reservation payment must be verified Paid before confirming or completing.',
        };
      }

      const { error: updErr } = await supabase
        .from('reservation')
        .update({ reservation_status: String(value) })
        .eq('reservation_id', Number(reservation.reservation_id));
      if (updErr) throw updErr;

      return {
        ok: true,
        error: null,
        reservation_status: String(value),
        payment_status: reservation.payment_status,
      };
    }

    return { ok: false, error: `Unsupported reservation field: ${field}` };
  } catch (error) {
    reportSupabaseFallback('Admin reservation update', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to update reservation.',
    };
  }
}

export async function fetchAdminUsers() {
  if (!supabase) return null;
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Admin') return null;

    const { data, error } = await supabase
      .from('users')
      .select('user_id, user_name, email, phone, user_role, record_status, created_at')
      .order('user_id', { ascending: true });
    if (error) throw error;
    return data || [];
  } catch (error) {
    reportSupabaseFallback('Admin users load', error);
    return null;
  }
}

export async function updateAdminUserAccess(userId, userRole, recordStatus) {
  if (!supabase || !userId) {
    return { ok: false, error: 'User ID is unavailable.' };
  }
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Admin') {
      return { ok: false, error: 'Administrator privileges are required.' };
    }
    const { error } = await supabase.rpc('admin_update_user_access', {
      p_user_id: Number(userId),
      p_user_role: String(userRole),
      p_record_status: String(recordStatus),
    });
    if (error) throw error;
    return { ok: true, error: null };
  } catch (error) {
    reportSupabaseFallback('Admin user access update', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to update user access.',
    };
  }
}

export async function fetchAdminCoupons() {
  if (!supabase) return null;
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Admin') return null;

    const { data, error } = await supabase
      .from('coupon')
      .select(
        'coupon_id, coupon_code, coupon_name, discount_type, discount_value, minimum_purchase, max_discount_amount, usage_limit, start_date, end_date, record_status'
      )
      .order('coupon_id', { ascending: true });
    if (error) throw error;
    return data || [];
  } catch (error) {
    reportSupabaseFallback('Admin coupons load', error);
    return null;
  }
}
