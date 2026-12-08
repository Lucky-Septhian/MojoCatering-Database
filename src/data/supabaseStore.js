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

export async function createOrderBundle({ orderCode, checkout, paymentMethod, items, totals, couponCode }) {
  const hasExplicitAddress = Boolean(
    checkout?.address?.recipient_name && checkout?.address?.street_address
  );
  const initialCheckout = getDefaultCheckoutDetails({ existing: checkout, paymentMethod });

  const localOrder = {
    order_code: orderCode,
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
      .select('menu_id, menu_name, price');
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
        throw new Error(`Cart item ${item.name} was not found in the Supabase menu catalog.`);
      }
      return {
        menu_id: matchedMenu.menu_id,
        quantity: Number(item.qty),
        price: Number(item.price),
        subtotal: Number(item.price) * Number(item.qty),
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

    const methodLabels = {
      BANK_TRANSFER: 'Bank Transfer',
      QRIS: 'QRIS',
      COD: 'Cash on Delivery',
    };
    const { data: payment, error: paymentError } = await supabase
      .from('payment')
      .insert({
        order_id: order.order_id,
        transaction_id: `TRX-${orderCode}`,
        amount: totals.total,
        payment_method: methodLabels[paymentMethod] || paymentMethod,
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
      .select('order_id, order_number, order_status, total_amount, order_date')
      .eq('order_number', orderNumber)
      .eq('user_id', profile.user_id)
      .maybeSingle();
    if (error) throw error;
    if (!order) return null;

    const { data: payment, error: paymentError } = await supabase
      .from('payment')
      .select('payment_method, payment_status, transaction_id')
      .eq('order_id', order.order_id)
      .maybeSingle();
    if (paymentError) throw paymentError;
    return {
      order_code: order.order_number,
      order_status: order.order_status,
      payment_method: payment?.payment_method || '',
      payment_status: payment?.payment_status || 'Pending',
      total_amount: Number(order.total_amount),
      created_at: order.order_date,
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
      ids.length ? supabase.from('payment').select('payment_id, order_id, payment_method, payment_status').in('order_id', ids) : { data: [], error: null },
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
      if (!order.db_payment_id) throw new Error('Payment record not found for this order.');
      const { error } = await supabase.from('payment').update({ payment_status: value }).eq('payment_id', order.db_payment_id);
      if (error) throw error;
    } else if (field === 'order_status') {
      const { error } = await supabase.from('orders').update({ order_status: value }).eq('order_id', order.db_order_id);
      if (error) throw error;
    } else if (field === 'courier') {
      const { data: courier, error: courierError } = await supabase
        .from('users')
        .select('user_id')
        .eq('user_name', value)
        .eq('user_role', 'Courier')
        .maybeSingle();
      if (courierError) throw courierError;
      if (!courier) throw new Error('Courier profile not found.');
      if (order.db_delivery_id) {
        const { error } = await supabase
          .from('delivery')
          .update({ user_id: courier.user_id })
          .eq('delivery_id', order.db_delivery_id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('delivery').insert({ order_id: order.db_order_id, user_id: courier.user_id });
        if (error) throw error;
      }
    }
    return true;
  } catch (error) {
    reportSupabaseFallback('Admin order update', error);
    return false;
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
