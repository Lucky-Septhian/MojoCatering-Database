import { COUPONS, loadCart, saveCart } from './cartStore.js';
import { supabase } from '../lib/supabase.js';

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
  console.warn(`${operation} is using local fallback.`, error);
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
    .select('user_id, user_name, email, phone, user_role, record_status')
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
    return { data: localReservation, saved: writeLocalArray('mojoReservations', localReservations), source: 'local' };
  }

  try {
    const rpcRes = await supabase.rpc('create_reservation_atomic', {
      p_reservation_code: reservation.reservation_code,
      p_menu_id: Number(reservation.menu_id),
      p_occasion: reservation.occasion,
      p_event_date: reservation.event_date,
      p_event_time: normalizeTimeForDb(reservation.event_time),
      p_guest_count: Number(reservation.guest_count),
      p_special_notes: reservation.special_notes || null,
    });

    if (rpcRes.error) {
      if (rpcRes.error.code === '42883' || rpcRes.error.code === 'PGRST202') {
        const { data, error } = await supabase
          .from('reservation')
          .insert({
            reservation_code: reservation.reservation_code,
            user_id: profile.user_id,
            menu_id: reservation.menu_id,
            occasion: reservation.occasion,
            event_date: reservation.event_date,
            event_time: normalizeTimeForDb(reservation.event_time),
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
      }
      throw rpcRes.error;
    }

    return { data: rpcRes.data, saved: true, source: 'supabase' };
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

function appendLocalOrder(order) {
  const orders = readLocalArray('mojoOrders');
  orders.push(order);
  return writeLocalArray('mojoOrders', orders);
}

function formatLocalIsoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDefaultDeliverySchedule() {
  const now = new Date();
  const target = new Date(now);
  if (now.getHours() >= 18) {
    target.setDate(target.getDate() + 1);
  }
  return {
    delivery_date: formatLocalIsoDate(target),
    delivery_time: '12:00',
  };
}

function parseCityAndPostal(cityZip = '') {
  const text = String(cityZip || '').trim();
  const postalMatch = text.match(/\b(\d{5})\b/);
  const postal_code = postalMatch ? postalMatch[1] : '65112';
  const cityPart = text.split(',')[0]?.replace(/\b\d{5}\b/g, '').trim();
  return {
    city: cityPart || 'Malang',
    postal_code,
  };
}

export function getDefaultCheckoutDetails({ profile = null, existing = null, paymentMethod = '' } = {}) {
  const savedAddresses = readLocalArray('mojoAddresses');
  const defaultSaved = savedAddresses.find((addr) => addr?.is_default) || savedAddresses[0] || null;
  let localProfile = null;
  try {
    localProfile = JSON.parse(localStorage.getItem('mojoProfile') || 'null');
  } catch {
    localProfile = null;
  }
  const storedUserName = (localStorage.getItem('userName') || '').trim();
  const parsedLocation = parseCityAndPostal(defaultSaved?.city_zip);
  const defaultSchedule = getDefaultDeliverySchedule();
  const existingAddr = existing?.address || {};

  const address = {
    recipient_name:
      (existingAddr.recipient_name || '').trim() ||
      (profile?.user_name || '').trim() ||
      (localProfile?.full_name || '').trim() ||
      storedUserName ||
      'Budi Santoso',
    phone_number:
      (existingAddr.phone_number || '').trim() ||
      (profile?.phone || '').trim() ||
      (localProfile?.phone || '').trim() ||
      '0812-0000-0001',
    street_address:
      (existingAddr.street_address || '').trim() ||
      (defaultSaved?.street || '').trim() ||
      'Jl. Melati No. 10, Blok A',
    city: (existingAddr.city || '').trim() || parsedLocation.city,
    postal_code: (existingAddr.postal_code || '').trim() || parsedLocation.postal_code,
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

export async function createOrderBundle({
  orderCode,
  idempotencyKey = null,
  checkout,
  paymentMethod,
  items,
  totals,
  couponCode,
}) {
  const hasExplicitAddress = Boolean(
    checkout?.address?.recipient_name && checkout?.address?.street_address
  );
  const initialCheckout = getDefaultCheckoutDetails({ existing: checkout, paymentMethod });
  const expiresAtLocal =
    paymentMethod === 'COD' ? null : new Date(Date.now() + 15 * 60 * 1000).toISOString();

  const localOrder = {
    order_code: orderCode,
    idempotency_key: idempotencyKey || null,
    payment_method: paymentMethod,
    coupon_code: couponCode || null,
    address: initialCheckout.address,
    delivery_date: initialCheckout.delivery_date,
    delivery_time: initialCheckout.delivery_time,
    order_notes: initialCheckout.order_notes || '',
    items: items.map((item) => ({
      menu_id: Number(item.menu_id),
      name: item.name,
      unit_price: Number(item.price),
      quantity: Number(item.qty),
      note: item.note || '',
    })),
    totals,
    order_status: 'Pending',
    payment_status: 'Pending',
    expires_at: expiresAtLocal,
    created_at: new Date().toISOString(),
    storage: 'local',
  };

  let profile = null;
  try {
    profile = await getCurrentProfile();
  } catch (error) {
    console.error('Order auth check failed:', error);
    return {
      data: null,
      saved: false,
      error: error instanceof Error ? error.message : 'Unable to verify user session.',
      source: 'supabase',
    };
  }

  if (!profile || !supabase) {
    return { data: localOrder, saved: appendLocalOrder(localOrder), source: 'local' };
  }

  try {
    const resolvedCheckout = getDefaultCheckoutDetails({
      profile,
      existing: checkout,
      paymentMethod,
    });
    const methodLabels = {
      BANK_TRANSFER: 'Bank Transfer',
      QRIS: 'QRIS',
      COD: 'Cash on Delivery',
    };
    const dbMethod = methodLabels[paymentMethod] || paymentMethod;

    const rpcRes = await supabase.rpc('create_order_atomic', {
      p_order_number: orderCode,
      p_idempotency_key: idempotencyKey || null,
      p_payment_method: dbMethod,
      p_delivery_date: resolvedCheckout.delivery_date,
      p_delivery_time: normalizeTimeForDb(resolvedCheckout.delivery_time),
      p_order_notes: resolvedCheckout.order_notes || null,
      p_coupon_code: couponCode || null,
      p_address: resolvedCheckout.address,
      p_items: items.map((item) => ({
        menu_id: Number(item.menu_id),
        quantity: Number(item.qty),
        notes: item.note || null,
      })),
    });

    if (!rpcRes.error && rpcRes.data) {
      const rpcData = rpcRes.data;
      const totalItems = items.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
      return {
        data: {
          ...localOrder,
          order_code: rpcData.order_number || orderCode,
          address: resolvedCheckout.address,
          delivery_date: resolvedCheckout.delivery_date,
          delivery_time: resolvedCheckout.delivery_time,
          user_id: profile.user_id,
          db_order_id: rpcData.order_id,
          db_payment_id: rpcData.payment_id,
          transaction_id: rpcData.transaction_id,
          payment_method: paymentMethod,
          payment_status: rpcData.payment_status || 'Pending',
          order_status: rpcData.order_status || 'Pending',
          expires_at: rpcData.expires_at || expiresAtLocal,
          idempotency_key: idempotencyKey || null,
          reused: Boolean(rpcData.reused),
          totals: {
            totalItems,
            subtotal: Number(rpcData.subtotal),
            deliveryFee: Number(rpcData.delivery_fee),
            tax: Number(rpcData.tax_amount),
            discount: Number(rpcData.discount_amount),
            total: Number(rpcData.total_amount),
          },
          storage: 'supabase',
        },
        saved: true,
        source: 'supabase',
        reused: Boolean(rpcData.reused),
      };
    }

    if (rpcRes.error && rpcRes.error.code !== '42883' && rpcRes.error.code !== 'PGRST202') {
      throw rpcRes.error;
    }

    let couponId = null;
    if (couponCode) {
      const { data: coupon, error: couponError } = await supabase
        .from('coupon')
        .select('coupon_id')
        .eq('coupon_code', couponCode)
        .eq('record_status', 'Active')
        .maybeSingle();
      if (couponError) reportSupabaseFallback('Coupon lookup', couponError);
      couponId = coupon?.coupon_id || null;
    }

    const { data: catalog, error: catalogError } = await supabase
      .from('menu')
      .select('menu_id, menu_name, price, stock, minimum_order')
      .eq('record_status', 'Active');
    if (catalogError) throw catalogError;

    const normalizeMenuName = (name) =>
      String(name || '')
        .trim()
        .toLowerCase()
        .replace(/s$/, '');

    const resolvedItems = items.map((item) => {
      const itemId = Number(item.menu_id);
      const itemNorm = normalizeMenuName(item.name);
      const matchedMenu =
        catalog.find((entry) => entry.menu_id === itemId) ||
        catalog.find((entry) => normalizeMenuName(entry.menu_name) === itemNorm) ||
        catalog.find((entry) => itemNorm.includes(normalizeMenuName(entry.menu_name)));
      if (!matchedMenu) {
        throw new Error(`Cart item ${item.name} is unavailable or not found in the active menu catalog.`);
      }
      if (matchedMenu.price === null) {
        throw new Error(`${matchedMenu.menu_name} requires contacting Mojo Kitchen for pricing.`);
      }
      const quantity = Number(item.qty);
      if (!Number.isInteger(quantity) || quantity < 1) {
        throw new Error(`Invalid quantity for ${matchedMenu.menu_name}.`);
      }
      if (quantity < (Number(matchedMenu.minimum_order) || 1)) {
        throw new Error(`${matchedMenu.menu_name} requires a minimum order of ${matchedMenu.minimum_order}.`);
      }
      if (Number(matchedMenu.stock) < quantity) {
        throw new Error(`Insufficient stock for ${matchedMenu.menu_name}.`);
      }
      const unitPrice = Number(matchedMenu.price);
      return {
        menu_id: matchedMenu.menu_id,
        quantity,
        price: unitPrice,
        subtotal: unitPrice * quantity,
        notes: item.note || null,
      };
    });

    let addressId = null;
    let finalAddress = resolvedCheckout.address;

    if (!hasExplicitAddress) {
      const { data: existingAddress, error: existingAddrError } = await supabase
        .from('address')
        .select('address_id, recipient_name, phone, full_address, city, postal_code')
        .eq('user_id', profile.user_id)
        .order('address_id', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (existingAddrError) reportSupabaseFallback('Default address lookup', existingAddrError);
      if (existingAddress?.address_id) {
        addressId = existingAddress.address_id;
        finalAddress = {
          recipient_name: existingAddress.recipient_name || finalAddress.recipient_name,
          phone_number: existingAddress.phone || finalAddress.phone_number,
          street_address: existingAddress.full_address || finalAddress.street_address,
          city: existingAddress.city || finalAddress.city,
          postal_code: existingAddress.postal_code || finalAddress.postal_code,
        };
      }
    }

    if (!addressId) {
      const { data: insertedAddress, error: addressError } = await supabase
        .from('address')
        .insert({
          user_id: profile.user_id,
          address_label: 'Rumah',
          recipient_name: finalAddress.recipient_name,
          phone: finalAddress.phone_number,
          full_address: finalAddress.street_address,
          city: finalAddress.city,
          postal_code: finalAddress.postal_code,
        })
        .select('address_id')
        .single();
      if (addressError) throw addressError;
      addressId = insertedAddress.address_id;
    }

    const { data: order, error: orderError } = await supabase
      .from('orders')
      .insert({
        order_number: orderCode,
        user_id: profile.user_id,
        address_id: addressId,
        coupon_id: couponId,
        delivery_date: resolvedCheckout.delivery_date,
        delivery_time: normalizeTimeForDb(resolvedCheckout.delivery_time),
        subtotal: totals.subtotal,
        delivery_fee: totals.deliveryFee,
        tax_amount: totals.tax,
        discount_amount: totals.discount,
        total_amount: totals.total,
        order_status: 'Pending',
        order_notes: resolvedCheckout.order_notes || null,
      })
      .select('order_id, order_number')
      .single();
    if (orderError) throw orderError;

    const lineItems = resolvedItems.map((item) => ({
      order_id: order.order_id,
      ...item,
    }));
    const { error: itemError } = await supabase.from('order_item').insert(lineItems);
    if (itemError) throw itemError;

    const { data: payment, error: paymentError } = await supabase
      .from('payment')
      .insert({
        order_id: order.order_id,
        transaction_id: `TRX-${orderCode}`,
        amount: totals.total,
        payment_method: dbMethod,
        payment_status: 'Pending',
      })
      .select('payment_id, transaction_id, payment_status')
      .single();
    if (paymentError) throw paymentError;

    return {
      data: {
        ...localOrder,
        address: finalAddress,
        delivery_date: resolvedCheckout.delivery_date,
        delivery_time: resolvedCheckout.delivery_time,
        user_id: profile.user_id,
        db_order_id: order.order_id,
        db_payment_id: payment.payment_id,
        transaction_id: payment.transaction_id,
        storage: 'supabase',
      },
      saved: true,
      source: 'supabase',
      reused: false,
    };
  } catch (error) {
    console.error('Order save failed in Supabase:', error);
    return {
      data: null,
      saved: false,
      error: error instanceof Error ? error.message : 'Unable to save order to database.',
      source: 'supabase',
    };
  }
}

export async function updatePaymentRecord(activePayment, values) {
  let updated = { ...activePayment, ...values };
  if (supabase && activePayment.db_payment_id) {
    try {
      const profile = await getCurrentProfile();
      if (!profile || profile.user_id !== activePayment.user_id) {
        throw new Error('An authenticated owner session is required to update this payment.');
      }
      const { error } = await supabase
        .from('payment')
        .update({
          proof_image: values.proof_image || null,
          payment_status: values.payment_status || activePayment.payment_status || 'Pending',
        })
        .eq('payment_id', activePayment.db_payment_id);
      if (error) throw error;
      updated = { ...updated, synced: true };
    } catch (error) {
      console.error('Payment update failed in Supabase:', error);
      return {
        ...activePayment,
        synced: false,
        error: error instanceof Error ? error.message : 'Unable to update payment in database.',
      };
    }
  }

  try {
    localStorage.setItem('mojoActivePayment', JSON.stringify(updated));
  } catch (error) {
    console.warn('Unable to update local payment fallback.', error);
  }
  const orders = readLocalArray('mojoOrders');
  const orderIndex = orders.findIndex((order) => order.order_code === updated.order_code);
  if (orderIndex >= 0) {
    orders[orderIndex] = { ...orders[orderIndex], ...updated };
    writeLocalArray('mojoOrders', orders);
  }
  return updated;
}

export async function fetchOrderByNumber(orderNumber) {
  if (!supabase || !orderNumber) return null;
  try {
    const profile = await getCurrentProfile();
    if (!profile) return null;
    const { data: order, error } = await supabase
      .from('orders')
      .select(
        'order_id, order_number, order_status, subtotal, delivery_fee, tax_amount, discount_amount, total_amount, order_date, delivery_date, delivery_time, order_notes, address_id'
      )
      .eq('order_number', orderNumber)
      .eq('user_id', profile.user_id)
      .maybeSingle();
    if (error) throw error;
    if (!order) return null;

    const initialPaymentPromise = supabase
      .from('payment')
      .select('payment_id, payment_method, payment_status, transaction_id, proof_image, expires_at, rejection_reason')
      .eq('order_id', order.order_id)
      .order('payment_id', { ascending: false })
      .limit(1)
      .maybeSingle();

    const addressPromise = order.address_id
      ? supabase
          .from('address')
          .select('recipient_name, phone, full_address, city, postal_code')
          .eq('address_id', order.address_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null });

    const deliveryPromise = supabase
      .from('delivery')
      .select('delivery_id, delivery_status, assigned_at, picked_up_at, delivered_at, user_id')
      .eq('order_id', order.order_id)
      .order('delivery_id', { ascending: false })
      .limit(1)
      .maybeSingle();

    let [paymentRes, addressRes, deliveryRes] = await Promise.all([
      initialPaymentPromise,
      addressPromise,
      deliveryPromise,
    ]);

    if (paymentRes.error?.code === '42703') {
      paymentRes = await supabase
        .from('payment')
        .select('payment_id, payment_method, payment_status, transaction_id, proof_image')
        .eq('order_id', order.order_id)
        .order('payment_id', { ascending: false })
        .limit(1)
        .maybeSingle();
    }

    if (paymentRes.error) throw paymentRes.error;
    if (addressRes.error) throw addressRes.error;
    if (deliveryRes.error) throw deliveryRes.error;

    let courier = null;
    if (deliveryRes.data?.user_id) {
      const { data: courierData } = await supabase
        .from('users')
        .select('user_name, phone')
        .eq('user_id', deliveryRes.data.user_id)
        .maybeSingle();
      courier = courierData || null;
    }

    return {
      db_order_id: order.order_id,
      order_code: order.order_number,
      order_status: order.order_status,
      payment_id: paymentRes.data?.payment_id || null,
      payment_method: paymentRes.data?.payment_method || '',
      payment_status: paymentRes.data?.payment_status || 'Pending',
      transaction_id: paymentRes.data?.transaction_id || '',
      proof_image: paymentRes.data?.proof_image || null,
      expires_at: paymentRes.data?.expires_at || null,
      rejection_reason: paymentRes.data?.rejection_reason || null,
      subtotal: Number(order.subtotal),
      delivery_fee: Number(order.delivery_fee),
      tax_amount: Number(order.tax_amount),
      discount_amount: Number(order.discount_amount),
      total_amount: Number(order.total_amount),
      created_at: order.order_date,
      delivery_date: order.delivery_date,
      delivery_time: order.delivery_time,
      order_notes: order.order_notes || '',
      address: addressRes.data
        ? {
            recipient_name: addressRes.data.recipient_name,
            phone: addressRes.data.phone,
            full_address: addressRes.data.full_address,
            city: addressRes.data.city,
            postal_code: addressRes.data.postal_code,
          }
        : null,
      delivery: deliveryRes.data
        ? {
            delivery_status: deliveryRes.data.delivery_status,
            assigned_at: deliveryRes.data.assigned_at,
            picked_up_at: deliveryRes.data.picked_up_at,
            delivered_at: deliveryRes.data.delivered_at,
            courier_name: courier?.user_name || null,
            courier_phone: courier?.phone || null,
          }
        : null,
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
      .select('order_id, order_number, user_id, address_id, order_date, subtotal, total_amount, order_status')
      .order('order_date', { ascending: false });
    if (error) throw error;
    if (!orders.length) return [];

    const ids = orders.map((order) => order.order_id);
    const userIds = [...new Set(orders.map((order) => order.user_id).filter(Boolean))];
    const addressIds = [...new Set(orders.map((order) => order.address_id).filter(Boolean))];
    const [paymentsResult, itemsResult, deliveriesResult, usersResult, addressesResult] = await Promise.all([
      ids.length ? supabase.from('payment').select('payment_id, order_id, payment_method, payment_status, proof_image').in('order_id', ids) : { data: [], error: null },
      ids.length ? supabase.from('order_item').select('order_id, menu_id, quantity').in('order_id', ids) : { data: [], error: null },
      ids.length ? supabase.from('delivery').select('delivery_id, order_id, user_id, delivery_status').in('order_id', ids) : { data: [], error: null },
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
      const payment = paymentsResult.data.find((item) => item.order_id === order.order_id);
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
        city: addresses.get(order.address_id) || 'Malang',
        order_date: order.order_date,
        menu_summary: menuSummary,
        payment_method: payment?.payment_method || '',
        payment_status: payment?.payment_status || 'Pending',
        proof_image: payment?.proof_image || null,
        order_status: order.order_status,
        courier: couriers.get(delivery?.user_id) || 'Unassigned',
        amount: Number(order.total_amount),
      };
    });
  } catch (error) {
    reportSupabaseFallback('Admin order load', error);
    return null;
  }
}

export async function updateAdminOrder(order, field, value) {
  if (!supabase || !order.db_order_id) return false;
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Admin') {
      throw new Error('An authenticated administrator session is required.');
    }
    if (field === 'payment_status') {
      if (!['Pending', 'Paid', 'Rejected'].includes(value)) {
        throw new Error('Invalid payment status.');
      }
      if (!order.db_payment_id) throw new Error('Payment record not found for this order.');
      const { error } = await supabase.from('payment').update({ payment_status: value }).eq('payment_id', order.db_payment_id);
      if (error) throw error;
      return { ok: true };
    }
    if (field === 'order_status') {
      if (!['Pending', 'Paid', 'Preparing', 'On Delivery', 'Completed', 'Cancelled'].includes(value)) {
        throw new Error('Invalid order status.');
      }
      if (value === 'Cancelled') {
        const rpcRes = await supabase.rpc('cancel_order_atomic', {
          p_order_id: order.db_order_id,
          p_reason: 'Cancelled by administrator',
        });
        if (!rpcRes.error) return { ok: true };
        if (rpcRes.error.code !== '42883' && rpcRes.error.code !== 'PGRST202') throw rpcRes.error;
      }
      const { error } = await supabase.from('orders').update({ order_status: value }).eq('order_id', order.db_order_id);
      if (error) throw error;
      return { ok: true };
    }
    if (field === 'courier') {
      const rawVal = String(value ?? '').trim();
      if (!rawVal || rawVal.toLowerCase() === 'unassigned') {
        if (order.db_delivery_id) {
          const { error } = await supabase.from('delivery').delete().eq('delivery_id', order.db_delivery_id);
          if (error) throw error;
        }
        return { ok: true, delivery_id: null, courier_id: null, courier_name: 'Unassigned' };
      }
      const parsedId = Number(rawVal);
      let courierQuery = supabase
        .from('users')
        .select('user_id, user_name')
        .eq('user_role', 'Courier')
        .eq('record_status', 'Active');
      courierQuery = Number.isInteger(parsedId) && parsedId > 0
        ? courierQuery.eq('user_id', parsedId)
        : courierQuery.eq('user_name', rawVal);
      const { data: courier, error: courierError } = await courierQuery.maybeSingle();
      if (courierError) throw courierError;
      if (!courier) throw new Error('Active courier profile not found.');
      if (order.db_delivery_id) {
        const { error } = await supabase
          .from('delivery')
          .update({ user_id: courier.user_id })
          .eq('delivery_id', order.db_delivery_id);
        if (error) throw error;
        return { ok: true, delivery_id: order.db_delivery_id, courier_id: courier.user_id, courier_name: courier.user_name };
      }
      const { data: insertedDel, error } = await supabase
        .from('delivery')
        .insert({ order_id: order.db_order_id, user_id: courier.user_id })
        .select('delivery_id')
        .single();
      if (error) throw error;
      return { ok: true, delivery_id: insertedDel.delivery_id, courier_id: courier.user_id, courier_name: courier.user_name };
    }
    return { ok: false, error: 'Unsupported admin order update field.' };
  } catch (error) {
    reportSupabaseFallback('Admin order update', error);
    return { ok: false, error: error instanceof Error ? error.message : 'Unable to update order.' };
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
          .select('order_id, order_number, user_id, address_id, delivery_date, delivery_time, order_notes')
          .in('order_id', orderIds)
      : { data: [], error: null };
    if (ordersError) throw ordersError;
    const userIds = [...new Set(orders.map((order) => order.user_id).filter(Boolean))];
    const addressIds = [...new Set(orders.map((order) => order.address_id).filter(Boolean))];
    const [usersResult, addressesResult, itemsResult] = await Promise.all([
      userIds.length ? supabase.from('users').select('user_id, user_name, email, phone').in('user_id', userIds) : { data: [], error: null },
      addressIds.length ? supabase.from('address').select('address_id, recipient_name, phone, full_address, city, postal_code').in('address_id', addressIds) : { data: [], error: null },
      orderIds.length ? supabase.from('order_item').select('order_id, menu_id, quantity').in('order_id', orderIds) : { data: [], error: null },
    ]);
    for (const result of [usersResult, addressesResult, itemsResult]) {
      if (result.error) throw result.error;
    }
    const menuIds = [...new Set(itemsResult.data.map((item) => item.menu_id).filter(Boolean))];
    const { data: menus, error: menuError } = menuIds.length
      ? await supabase.from('menu').select('menu_id, menu_name').in('menu_id', menuIds)
      : { data: [], error: null };
    if (menuError) throw menuError;

    return deliveries.map((delivery) => {
      const order = orders.find((item) => item.order_id === delivery.order_id);
      const user = usersResult.data.find((item) => item.user_id === order?.user_id);
      const address = addressesResult.data.find((item) => item.address_id === order?.address_id);
      const items = itemsResult.data
        .filter((item) => item.order_id === delivery.order_id)
        .map((item) => `${menus.find((menu) => menu.menu_id === item.menu_id)?.menu_name || 'Menu'} × ${item.quantity}`);
      const statusMap = { Pending: 'Pending', 'Out For Delivery': 'In Progress', Delivered: 'Delivered' };
      return {
        db_delivery_id: delivery.delivery_id,
        db_order_id: delivery.order_id,
        courier_user_id: profile.user_id,
        order_code: order?.order_number || '',
        customer_name: address?.recipient_name || user?.user_name || 'Customer',
        customer_email: user?.email || '',
        customer_phone: address?.phone || user?.phone || '',
        address: `${address?.full_address || ''}, ${address?.city || ''} ${address?.postal_code || ''}`.trim(),
        short_address: address?.full_address || '',
        eta_time: order?.delivery_time || '',
        window: `${order?.delivery_time || ''} · ${order?.delivery_date || ''}`,
        priority: false,
        status: statusMap[delivery.delivery_status] || 'Pending',
        delivery_status: delivery.delivery_status,
        picked_up_at: delivery.picked_up_at,
        delivered_at: delivery.delivered_at,
        proof_image: delivery.proof_image,
        items,
        notes: delivery.delivery_notes || order?.order_notes || '',
        delivery_notes: delivery.delivery_notes || '',
        earning: 25000,
        rating: 5,
      };
    });
  } catch (error) {
    reportSupabaseFallback('Courier job load', error);
    return null;
  }
}

export async function updateCourierDelivery(job, { status, proofImage, notes }) {
  if (!supabase || !job.db_delivery_id) return false;
  try {
    const profile = await getCurrentProfile();
    if (
      !profile ||
      profile.user_role !== 'Courier' ||
      profile.user_id !== job.courier_user_id
    ) {
      throw new Error('An authenticated assigned courier session is required.');
    }
    const updates = { delivery_status: status, delivery_notes: notes || null };
    if (status === 'Out For Delivery' && !job.picked_up_at) updates.picked_up_at = new Date().toISOString();
    if (status === 'Delivered') {
      updates.delivered_at = new Date().toISOString();
      updates.proof_image = proofImage || job.proof_image || null;
    }
    const { error } = await supabase
      .from('delivery')
      .update(updates)
      .eq('delivery_id', job.db_delivery_id)
      .eq('user_id', profile.user_id);
    if (error) throw error;
    return true;
  } catch (error) {
    reportSupabaseFallback('Delivery update', error);
    return false;
  }
}

/* ==========================================================================
   Cart Sync, Coupon Validation, Order Cancel, Payment Proofs & Reservations
   ========================================================================== */
async function getOrCreateUserCartId(userId) {
  const { data: existing, error: findErr } = await supabase
    .from('cart')
    .select('cart_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (findErr) throw findErr;
  if (existing?.cart_id) return existing.cart_id;

  const { data: created, error: createErr } = await supabase
    .from('cart')
    .insert({ user_id: userId })
    .select('cart_id')
    .single();
  if (createErr) throw createErr;
  return created.cart_id;
}

export async function syncCartFromSupabase() {
  const localItems = loadCart({ seedIfEmpty: false });
  if (!supabase) return localItems;

  try {
    const profile = await getCurrentProfile();
    if (!profile) return localItems;

    const cartId = await getOrCreateUserCartId(profile.user_id);
    const [dbItemsRes, activeMenusRes] = await Promise.all([
      supabase.from('cart_item').select('cart_item_id, menu_id, quantity, notes').eq('cart_id', cartId),
      supabase
        .from('menu')
        .select('menu_id, menu_name, description, price, image, stock, minimum_order')
        .eq('record_status', 'Active'),
    ]);
    if (dbItemsRes.error) throw dbItemsRes.error;
    if (activeMenusRes.error) throw activeMenusRes.error;

    const menuMap = new Map(
      (activeMenusRes.data || [])
        .filter((m) => m.price !== null && Number(m.price) > 0)
        .map((m) => [m.menu_id, m])
    );

    const mergedMap = new Map();

    for (const dbRow of dbItemsRes.data || []) {
      const menu = menuMap.get(dbRow.menu_id);
      if (!menu || Number(menu.stock) <= 0) continue;
      const minOrder = Math.max(1, Number(menu.minimum_order) || 1);
      const stock = Number(menu.stock);
      const qty = Math.min(stock, Math.max(minOrder, Number(dbRow.quantity) || minOrder));
      mergedMap.set(menu.menu_id, {
        menu_id: menu.menu_id,
        name: menu.menu_name,
        description: menu.description || 'Authentic Indonesian catering dish.',
        price: Number(menu.price),
        qty,
        note: dbRow.notes || '',
        image_url: menu.image || '/images/menu-tumpeng-nusantara-78e0a6.png',
        stock,
        minimum_order: minOrder,
      });
    }

    let hadLocalNewItems = false;
    for (const localItem of localItems) {
      const menu = menuMap.get(Number(localItem.menu_id));
      if (!menu || Number(menu.stock) <= 0) continue;
      if (!mergedMap.has(menu.menu_id)) {
        hadLocalNewItems = true;
        const minOrder = Math.max(1, Number(menu.minimum_order) || 1);
        const stock = Number(menu.stock);
        const qty = Math.min(stock, Math.max(minOrder, Number(localItem.qty) || minOrder));
        mergedMap.set(menu.menu_id, {
          menu_id: menu.menu_id,
          name: menu.menu_name,
          description: menu.description || 'Authentic Indonesian catering dish.',
          price: Number(menu.price),
          qty,
          note: localItem.note || '',
          image_url: menu.image || '/images/menu-tumpeng-nusantara-78e0a6.png',
          stock,
          minimum_order: minOrder,
        });
      }
    }

    const merged = Array.from(mergedMap.values());
    saveCart(merged);
    if (hadLocalNewItems) {
      await saveCartToSupabase(merged);
    }
    return merged;
  } catch (error) {
    console.warn('Unable to sync cart from Supabase:', error);
    return localItems;
  }
}

export async function saveCartToSupabase(items) {
  if (!supabase) return { ok: false, synced: false };
  try {
    const profile = await getCurrentProfile();
    if (!profile) return { ok: false, synced: false };

    const cartId = await getOrCreateUserCartId(profile.user_id);
    const { error: delErr } = await supabase.from('cart_item').delete().eq('cart_id', cartId);
    if (delErr) throw delErr;

    const validRows = (Array.isArray(items) ? items : [])
      .map((item) => ({
        cart_id: cartId,
        menu_id: Number(item.menu_id),
        quantity: Math.max(1, Math.floor(Number(item.qty) || 1)),
        notes: item.note ? String(item.note).trim() : null,
      }))
      .filter((row) => Number.isInteger(row.menu_id) && row.menu_id > 0);

    if (validRows.length > 0) {
      const { error: insErr } = await supabase.from('cart_item').insert(validRows);
      if (insErr) throw insErr;
    }

    return { ok: true, synced: true };
  } catch (error) {
    console.warn('Unable to save cart to Supabase:', error);
    return { ok: false, synced: false, error: error instanceof Error ? error.message : 'Cart sync failed.' };
  }
}

export async function validateCouponCode(code, subtotal) {
  const cleanCode = String(code || '').trim().toUpperCase();
  const numericSubtotal = Math.max(0, Number(subtotal) || 0);
  if (!cleanCode) {
    return { valid: false, coupon: null, message: 'Please enter a promo code.' };
  }

  if (supabase) {
    try {
      const rpcRes = await supabase.rpc('validate_coupon', {
        p_code: cleanCode,
        p_subtotal: numericSubtotal,
      });

      if (!rpcRes.error && rpcRes.data) {
        const res = rpcRes.data;
        if (!res.valid) {
          return { valid: false, coupon: null, message: res.message || 'Invalid promo code.' };
        }
        return {
          valid: true,
          coupon: {
            coupon_id: res.coupon_id,
            code: res.coupon_code,
            type: res.discount_type === 'Percentage' ? 'percent' : 'fixed',
            value: Number(res.discount_value),
            minimum_purchase: Number(res.minimum_purchase || 0),
            label: res.label || res.coupon_code,
          },
          message: res.message || `Promo code ${res.coupon_code} applied!`,
        };
      }

      if (rpcRes.error && rpcRes.error.code !== '42883' && rpcRes.error.code !== 'PGRST202') {
        throw rpcRes.error;
      }

      const { data: coupon, error: queryError } = await supabase
        .from('coupon')
        .select('coupon_id, coupon_code, coupon_name, discount_type, discount_value, minimum_purchase, start_date, end_date, record_status')
        .ilike('coupon_code', cleanCode)
        .maybeSingle();

      if (!queryError && coupon) {
        const now = Date.now();
        const start = new Date(coupon.start_date).getTime();
        const end = new Date(coupon.end_date).getTime();
        if (coupon.record_status !== 'Active' || now < start || now > end) {
          return { valid: false, coupon: null, message: 'This promo code is inactive or expired.' };
        }
        if (numericSubtotal < Number(coupon.minimum_purchase || 0)) {
          return {
            valid: false,
            coupon: null,
            message: `Minimum purchase of Rp ${Number(coupon.minimum_purchase).toLocaleString('id-ID')} is required for ${coupon.coupon_code}.`,
          };
        }
        const type = coupon.discount_type === 'Percentage' ? 'percent' : 'fixed';
        const val = Number(coupon.discount_value);
        const label =
          type === 'percent'
            ? `${val}% Off (${coupon.coupon_code})`
            : `Rp ${val.toLocaleString('id-ID')} Off (${coupon.coupon_code})`;
        return {
          valid: true,
          coupon: {
            coupon_id: coupon.coupon_id,
            code: coupon.coupon_code,
            type,
            value: val,
            minimum_purchase: Number(coupon.minimum_purchase || 0),
            label,
          },
          message: `Promo code ${coupon.coupon_code} applied!`,
        };
      }
    } catch (error) {
      console.warn('Supabase coupon validation failed, checking local fallback:', error);
    }
  }

  const fallback = COUPONS[cleanCode];
  if (!fallback) {
    return { valid: false, coupon: null, message: 'Invalid promo code. Try MOJO10 or TUMPENG50.' };
  }
  const minPurchase = Number(fallback.minimum_purchase || 0);
  if (numericSubtotal < minPurchase) {
    return {
      valid: false,
      coupon: null,
      message: `Minimum purchase of Rp ${minPurchase.toLocaleString('id-ID')} is required for ${fallback.code}.`,
    };
  }
  return {
    valid: true,
    coupon: { ...fallback },
    message: `Promo code ${fallback.code} applied!`,
  };
}

export async function cancelOrder(orderId, reason = null) {
  if (!supabase || !orderId) {
    return { ok: false, error: 'Database order ID is unavailable.' };
  }
  try {
    const rpcRes = await supabase.rpc('cancel_order_atomic', {
      p_order_id: Number(orderId),
      p_reason: reason || null,
    });
    if (rpcRes.error) {
      if (rpcRes.error.code === '42883' || rpcRes.error.code === 'PGRST202') {
        const { error } = await supabase
          .from('orders')
          .update({ order_status: 'Cancelled' })
          .eq('order_id', Number(orderId));
        if (error) throw error;
        return { ok: true, error: null };
      }
      throw rpcRes.error;
    }
    return { ok: true, data: rpcRes.data, error: null };
  } catch (error) {
    console.error('Cancel order failed:', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to cancel order.',
    };
  }
}

export async function uploadPaymentProof(file, orderCode) {
  if (!supabase) return { ok: false, path: null, error: 'Database connection is unavailable.' };
  if (!file) return { ok: false, path: null, error: 'Please select a receipt file.' };

  const allowedTypes = ['image/jpeg', 'image/png', 'application/pdf'];
  const allowedExts = ['jpg', 'jpeg', 'png', 'pdf'];
  const ext = String(file.name || '').split('.').pop()?.toLowerCase() || '';

  if (!allowedTypes.includes(file.type) || !allowedExts.includes(ext)) {
    return { ok: false, path: null, error: 'Unsupported file type. Please upload JPG, PNG, or PDF.' };
  }
  if (file.size > 5 * 1024 * 1024) {
    return { ok: false, path: null, error: 'File exceeds 5MB limit. Please choose a smaller receipt.' };
  }

  try {
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData?.user) {
      return { ok: false, path: null, error: 'Please sign in to upload your payment receipt.' };
    }

    const safeOrder = String(orderCode || 'ORD').replace(/[^A-Za-z0-9_-]/g, '');
    const storagePath = `${userData.user.id}/${safeOrder}-${Date.now()}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from('payment-proofs')
      .upload(storagePath, file, { contentType: file.type, upsert: false });
    if (uploadError) throw uploadError;

    return { ok: true, path: storagePath, error: null };
  } catch (error) {
    console.error('Payment proof upload failed:', error);
    return {
      ok: false,
      path: null,
      error: error instanceof Error ? error.message : 'Unable to upload payment proof.',
    };
  }
}

export async function getPaymentProofSignedUrl(proofPath) {
  if (!supabase || !proofPath) {
    return { ok: false, url: null, error: 'Payment proof path is unavailable.' };
  }
  if (/^https?:\/\//i.test(proofPath)) {
    return { ok: true, url: proofPath, error: null };
  }
  if (!proofPath.includes('/')) {
    return {
      ok: false,
      url: null,
      error: `Legacy filename only ("${proofPath}") — file was not uploaded to Storage.`,
    };
  }
  try {
    const { data, error } = await supabase.storage
      .from('payment-proofs')
      .createSignedUrl(proofPath, 300);
    if (error) throw error;
    return { ok: true, url: data?.signedUrl || null, error: null };
  } catch (error) {
    console.error('Create signed proof URL failed:', error);
    return {
      ok: false,
      url: null,
      error: error instanceof Error ? error.message : 'Unable to open payment proof.',
    };
  }
}

export async function fetchUserReservations() {
  if (!supabase) return { ok: false, data: [], error: 'Database connection is unavailable.' };
  try {
    const profile = await getCurrentProfile();
    if (!profile) return { ok: false, data: [], error: 'Authentication required.' };

    const { data: reservations, error } = await supabase
      .from('reservation')
      .select(
        'reservation_id, reservation_code, menu_id, occasion, event_date, event_time, guest_count, total_amount, special_notes, reservation_status, created_at'
      )
      .eq('user_id', profile.user_id)
      .order('event_date', { ascending: true })
      .order('event_time', { ascending: true });
    if (error) throw error;
    if (!reservations || reservations.length === 0) return { ok: true, data: [], error: null };

    const menuIds = [...new Set(reservations.map((r) => r.menu_id).filter(Boolean))];
    const { data: menus, error: menusError } = menuIds.length
      ? await supabase.from('menu').select('menu_id, menu_name').in('menu_id', menuIds)
      : { data: [], error: null };
    if (menusError) throw menusError;
    const menuMap = new Map((menus || []).map((m) => [m.menu_id, m.menu_name]));

    return {
      ok: true,
      data: reservations.map((r) => ({
        ...r,
        package_name: menuMap.get(r.menu_id) || 'Catering Package',
        total_amount: Number(r.total_amount),
      })),
      error: null,
    };
  } catch (error) {
    console.error('Fetch user reservations failed:', error);
    return {
      ok: false,
      data: [],
      error: error instanceof Error ? error.message : 'Unable to load reservations.',
    };
  }
}

export async function cancelReservation(reservationId) {
  if (!supabase || !reservationId) {
    return { ok: false, error: 'Reservation ID is unavailable.' };
  }
  try {
    const rpcRes = await supabase.rpc('cancel_reservation_atomic', {
      p_reservation_id: Number(reservationId),
    });
    if (rpcRes.error) {
      if (rpcRes.error.code === '42883' || rpcRes.error.code === 'PGRST202') {
        const { error } = await supabase
          .from('reservation')
          .update({ reservation_status: 'Cancelled' })
          .eq('reservation_id', Number(reservationId));
        if (error) throw error;
        return { ok: true, error: null };
      }
      throw rpcRes.error;
    }
    return { ok: true, data: rpcRes.data, error: null };
  } catch (error) {
    console.error('Cancel reservation failed:', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to cancel reservation.',
    };
  }
}

export async function fetchAdminReservations() {
  if (!supabase) return { ok: false, data: [], error: 'Database connection is unavailable.' };
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Admin') {
      return { ok: false, data: [], error: 'Administrator privileges required.' };
    }

    const { data: reservations, error } = await supabase
      .from('reservation')
      .select(
        'reservation_id, reservation_code, user_id, menu_id, occasion, event_date, event_time, guest_count, total_amount, special_notes, reservation_status, created_at'
      )
      .order('event_date', { ascending: false })
      .order('event_time', { ascending: false });
    if (error) throw error;
    if (!reservations || reservations.length === 0) return { ok: true, data: [], error: null };

    const userIds = [...new Set(reservations.map((r) => r.user_id).filter(Boolean))];
    const menuIds = [...new Set(reservations.map((r) => r.menu_id).filter(Boolean))];
    const [usersRes, menusRes] = await Promise.all([
      userIds.length
        ? supabase.from('users').select('user_id, user_name, email, phone').in('user_id', userIds)
        : { data: [], error: null },
      menuIds.length
        ? supabase.from('menu').select('menu_id, menu_name').in('menu_id', menuIds)
        : { data: [], error: null },
    ]);
    if (usersRes.error) throw usersRes.error;
    if (menusRes.error) throw menusRes.error;

    const userMap = new Map((usersRes.data || []).map((u) => [u.user_id, u]));
    const menuMap = new Map((menusRes.data || []).map((m) => [m.menu_id, m.menu_name]));

    return {
      ok: true,
      data: reservations.map((r) => {
        const customer = userMap.get(r.user_id);
        return {
          ...r,
          customer_name: customer?.user_name || 'Customer',
          customer_email: customer?.email || '',
          customer_phone: customer?.phone || '',
          package_name: menuMap.get(r.menu_id) || 'Catering Package',
          total_amount: Number(r.total_amount),
        };
      }),
      error: null,
    };
  } catch (error) {
    console.error('Fetch admin reservations failed:', error);
    return {
      ok: false,
      data: [],
      error: error instanceof Error ? error.message : 'Unable to load reservations.',
    };
  }
}

export async function updateAdminReservationStatus(reservationId, nextStatus) {
  if (!supabase || !reservationId) {
    return { ok: false, error: 'Reservation ID is unavailable.' };
  }
  if (!['Pending', 'Confirmed', 'Completed', 'Cancelled'].includes(nextStatus)) {
    return { ok: false, error: 'Invalid reservation status.' };
  }
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.user_role !== 'Admin') {
      return { ok: false, error: 'Administrator privileges required.' };
    }
    const { error } = await supabase
      .from('reservation')
      .update({ reservation_status: nextStatus })
      .eq('reservation_id', Number(reservationId));
    if (error) throw error;
    return { ok: true, error: null };
  } catch (error) {
    console.error('Update reservation status failed:', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to update reservation status.',
    };
  }
}
