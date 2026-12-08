BEGIN;

-- ============================================================================
-- 1. Schema Additions for Order Idempotency & Payment Expiration/Rejection
-- ============================================================================
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(100);

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_user_idempotency
  ON public.orders (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.payment
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

-- ============================================================================
-- 2. Private Storage Bucket & Policies for Payment Proofs
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'payment-proofs',
      'payment-proofs',
      FALSE,
      5242880,
      ARRAY['image/jpeg', 'image/png', 'application/pdf']
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;
END;
$$;

DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can upload own payment proofs" ON storage.objects;
    CREATE POLICY "Users can upload own payment proofs"
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'payment-proofs'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::TEXT
      );

    DROP POLICY IF EXISTS "Users can read own payment proofs" ON storage.objects;
    CREATE POLICY "Users can read own payment proofs"
      ON storage.objects
      FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'payment-proofs'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::TEXT
      );

    DROP POLICY IF EXISTS "Admins can read all payment proofs" ON storage.objects;
    CREATE POLICY "Admins can read all payment proofs"
      ON storage.objects
      FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'payment-proofs'
        AND public.is_active_admin()
      );
  END IF;
END;
$$;

-- ============================================================================
-- 3. Authoritative Coupon Validation RPC (validate_coupon)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.validate_coupon(
  p_code TEXT,
  p_subtotal NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code TEXT;
  v_subtotal NUMERIC(12,2);
  v_coupon RECORD;
  v_discount NUMERIC(12,2);
  v_label TEXT;
BEGIN
  v_code := UPPER(BTRIM(COALESCE(p_code, '')));
  v_subtotal := GREATEST(0, COALESCE(p_subtotal, 0));

  IF v_code = '' THEN
    RETURN jsonb_build_object(
      'valid', FALSE,
      'message', 'Please enter a promo code.'
    );
  END IF;

  SELECT
    c.coupon_id,
    c.coupon_code,
    c.coupon_name,
    c.discount_type,
    c.discount_value,
    c.minimum_purchase,
    c.start_date,
    c.end_date,
    c.record_status
  INTO v_coupon
  FROM public.coupon c
  WHERE UPPER(c.coupon_code) = v_code
  LIMIT 1;

  IF NOT FOUND OR v_coupon.record_status <> 'Active' THEN
    RETURN jsonb_build_object(
      'valid', FALSE,
      'message', 'Promo code is invalid or inactive.'
    );
  END IF;

  IF CURRENT_TIMESTAMP < v_coupon.start_date OR CURRENT_TIMESTAMP > v_coupon.end_date THEN
    RETURN jsonb_build_object(
      'valid', FALSE,
      'message', 'This promo code is expired or not yet active.'
    );
  END IF;

  IF v_subtotal < v_coupon.minimum_purchase THEN
    RETURN jsonb_build_object(
      'valid', FALSE,
      'minimum_purchase', v_coupon.minimum_purchase,
      'message', format(
        'Minimum purchase of Rp %s is required for %s.',
        TO_CHAR(v_coupon.minimum_purchase, 'FM999G999G990'),
        v_coupon.coupon_code
      )
    );
  END IF;

  IF v_coupon.discount_type = 'Percentage' THEN
    v_discount := ROUND((v_subtotal * LEAST(100, GREATEST(0, v_coupon.discount_value))) / 100.0, 0);
    v_label := format('%s%% Off (%s)', TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM v_coupon.discount_value::TEXT)), v_coupon.coupon_code);
  ELSE
    v_discount := LEAST(v_subtotal, GREATEST(0, ROUND(v_coupon.discount_value, 0)));
    v_label := format('Rp %s Off (%s)', TO_CHAR(v_coupon.discount_value, 'FM999G999G990'), v_coupon.coupon_code);
  END IF;

  v_discount := GREATEST(0, LEAST(v_subtotal, v_discount));

  RETURN jsonb_build_object(
    'valid', TRUE,
    'coupon_id', v_coupon.coupon_id,
    'coupon_code', v_coupon.coupon_code,
    'coupon_name', v_coupon.coupon_name,
    'discount_type', v_coupon.discount_type,
    'discount_value', v_coupon.discount_value,
    'minimum_purchase', v_coupon.minimum_purchase,
    'discount_amount', v_discount,
    'label', v_label,
    'message', format('Promo code %s applied!', v_coupon.coupon_code)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.validate_coupon(TEXT, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_coupon(TEXT, NUMERIC) TO anon, authenticated;

-- ============================================================================
-- 4. Atomic Order Creation RPC (create_order_atomic)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_order_number VARCHAR,
  p_idempotency_key VARCHAR,
  p_payment_method VARCHAR,
  p_delivery_date DATE,
  p_delivery_time TIME,
  p_order_notes TEXT,
  p_coupon_code VARCHAR,
  p_address JSONB,
  p_items JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id INT;
  v_idem_key VARCHAR(100);
  v_existing_order RECORD;
  v_existing_payment RECORD;
  v_expires_at TIMESTAMP;
  v_recipient_name VARCHAR(100);
  v_phone VARCHAR(20);
  v_full_address TEXT;
  v_city VARCHAR(100);
  v_postal_code VARCHAR(10);
  v_address_id INT;
  v_menu RECORD;
  v_item_rec RECORD;
  v_subtotal NUMERIC(12,2) := 0;
  v_delivery_fee NUMERIC(12,2) := 40000.00;
  v_tax_amount NUMERIC(12,2) := 0;
  v_discount_amount NUMERIC(12,2) := 0;
  v_total_amount NUMERIC(12,2) := 0;
  v_coupon_id INT := NULL;
  v_coupon_res JSONB;
  v_order_id INT;
  v_order_number VARCHAR(30);
  v_payment_id INT;
  v_transaction_id VARCHAR(100);
  v_cart_id INT;
  v_item_count INT := 0;
BEGIN
  v_user_id := public.current_app_user_id();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An active authenticated user account is required.' USING ERRCODE = '42501';
  END IF;

  IF p_payment_method NOT IN ('Bank Transfer', 'QRIS', 'Cash on Delivery') THEN
    RAISE EXCEPTION 'Invalid payment method.' USING ERRCODE = '22023';
  END IF;

  IF p_delivery_date IS NULL OR p_delivery_date < CURRENT_DATE THEN
    RAISE EXCEPTION 'Delivery date cannot be in the past.' USING ERRCODE = '22023';
  END IF;

  IF p_delivery_time IS NULL THEN
    RAISE EXCEPTION 'Delivery time is required.' USING ERRCODE = '22023';
  END IF;

  v_expires_at := CASE
    WHEN p_payment_method = 'Cash on Delivery' THEN NULL
    ELSE CURRENT_TIMESTAMP + INTERVAL '15 minutes'
  END;

  v_idem_key := NULLIF(BTRIM(COALESCE(p_idempotency_key, '')), '');

  -- Idempotency check: reuse existing pending order instead of duplicating
  IF v_idem_key IS NOT NULL THEN
    SELECT o.order_id, o.order_number, o.order_status, o.subtotal, o.delivery_fee,
           o.tax_amount, o.discount_amount, o.total_amount
    INTO v_existing_order
    FROM public.orders o
    WHERE o.user_id = v_user_id
      AND o.idempotency_key = v_idem_key
    FOR UPDATE
    LIMIT 1;

    IF FOUND THEN
      SELECT p.payment_id, p.transaction_id, p.payment_method, p.payment_status, p.expires_at
      INTO v_existing_payment
      FROM public.payment p
      WHERE p.order_id = v_existing_order.order_id
      ORDER BY p.payment_id DESC
      LIMIT 1;

      IF v_existing_order.order_status = 'Pending' AND v_existing_payment.payment_status = 'Pending' THEN
        UPDATE public.payment
        SET payment_method = p_payment_method,
            expires_at = v_expires_at
        WHERE payment_id = v_existing_payment.payment_id
        RETURNING payment_id, transaction_id, payment_method, payment_status, expires_at
        INTO v_existing_payment;
      END IF;

      RETURN jsonb_build_object(
        'order_id', v_existing_order.order_id,
        'order_number', v_existing_order.order_number,
        'payment_id', v_existing_payment.payment_id,
        'transaction_id', v_existing_payment.transaction_id,
        'payment_method', v_existing_payment.payment_method,
        'payment_status', v_existing_payment.payment_status,
        'order_status', v_existing_order.order_status,
        'subtotal', v_existing_order.subtotal,
        'delivery_fee', v_existing_order.delivery_fee,
        'tax_amount', v_existing_order.tax_amount,
        'discount_amount', v_existing_order.discount_amount,
        'total_amount', v_existing_order.total_amount,
        'expires_at', v_existing_payment.expires_at,
        'reused', TRUE
      );
    END IF;
  END IF;

  -- Validate address payload
  v_recipient_name := LEFT(BTRIM(COALESCE(p_address ->> 'recipient_name', '')), 100);
  v_phone := LEFT(BTRIM(COALESCE(p_address ->> 'phone_number', p_address ->> 'phone', '')), 20);
  v_full_address := BTRIM(COALESCE(p_address ->> 'street_address', p_address ->> 'full_address', ''));
  v_city := LEFT(BTRIM(COALESCE(p_address ->> 'city', '')), 100);
  v_postal_code := LEFT(BTRIM(COALESCE(p_address ->> 'postal_code', '')), 10);

  IF v_recipient_name = '' OR v_full_address = '' OR v_city = '' THEN
    RAISE EXCEPTION 'Complete delivery address (recipient, street address, city) is required.' USING ERRCODE = '22023';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Your cart is empty.' USING ERRCODE = '22023';
  END IF;

  -- Lock active menu rows in ascending menu_id order to prevent deadlocks
  FOR v_item_rec IN
    SELECT
      (elem ->> 'menu_id')::INT AS menu_id,
      SUM((elem ->> 'quantity')::INT)::INT AS quantity,
      STRING_AGG(NULLIF(BTRIM(COALESCE(elem ->> 'notes', '')), ''), '; ') AS notes
    FROM jsonb_array_elements(p_items) AS elem
    GROUP BY (elem ->> 'menu_id')::INT
    ORDER BY (elem ->> 'menu_id')::INT ASC
  LOOP
    v_item_count := v_item_count + 1;
    IF v_item_rec.menu_id IS NULL OR v_item_rec.quantity IS NULL OR v_item_rec.quantity <= 0 THEN
      RAISE EXCEPTION 'Each cart item must have a valid menu_id and positive quantity.' USING ERRCODE = '22023';
    END IF;

    SELECT m.menu_id, m.menu_name, m.price, m.stock, m.minimum_order, m.record_status
    INTO v_menu
    FROM public.menu m
    WHERE m.menu_id = v_item_rec.menu_id
    FOR UPDATE;

    IF NOT FOUND OR v_menu.record_status <> 'Active' THEN
      RAISE EXCEPTION 'Menu item #% is unavailable.', v_item_rec.menu_id USING ERRCODE = 'P0001';
    END IF;

    IF v_menu.price IS NULL THEN
      RAISE EXCEPTION '"%" requires contacting Mojo Kitchen for pricing.', v_menu.menu_name USING ERRCODE = 'P0001';
    END IF;

    IF v_item_rec.quantity < v_menu.minimum_order THEN
      RAISE EXCEPTION '"%" requires a minimum order of %.', v_menu.menu_name, v_menu.minimum_order USING ERRCODE = 'P0001';
    END IF;

    IF v_menu.stock < v_item_rec.quantity THEN
      RAISE EXCEPTION 'Insufficient stock for "%". Available: %.', v_menu.menu_name, v_menu.stock USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.menu
    SET stock = stock - v_item_rec.quantity,
        updated_at = CURRENT_TIMESTAMP
    WHERE menu_id = v_menu.menu_id;

    v_subtotal := v_subtotal + (v_menu.price * v_item_rec.quantity);
  END LOOP;

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'Your cart is empty.' USING ERRCODE = '22023';
  END IF;

  v_tax_amount := ROUND((v_subtotal + v_delivery_fee) * 0.10, 0);

  IF NULLIF(BTRIM(COALESCE(p_coupon_code, '')), '') IS NOT NULL THEN
    v_coupon_res := public.validate_coupon(p_coupon_code, v_subtotal);
    IF NOT COALESCE((v_coupon_res ->> 'valid')::BOOLEAN, FALSE) THEN
      RAISE EXCEPTION '%', COALESCE(v_coupon_res ->> 'message', 'Invalid promo code.') USING ERRCODE = 'P0001';
    END IF;
    v_coupon_id := (v_coupon_res ->> 'coupon_id')::INT;
    v_discount_amount := LEAST(v_subtotal, COALESCE((v_coupon_res ->> 'discount_amount')::NUMERIC, 0));
  END IF;

  v_total_amount := GREATEST(0, v_subtotal + v_delivery_fee + v_tax_amount - v_discount_amount);

  INSERT INTO public.address (
    user_id,
    address_label,
    recipient_name,
    phone,
    full_address,
    city,
    postal_code
  )
  VALUES (
    v_user_id,
    'Delivery',
    v_recipient_name,
    NULLIF(v_phone, ''),
    v_full_address,
    v_city,
    NULLIF(v_postal_code, '')
  )
  RETURNING address_id INTO v_address_id;

  v_order_number := LEFT(BTRIM(COALESCE(p_order_number, '')), 30);
  IF v_order_number = '' THEN
    v_order_number := 'ORD-' || TO_CHAR(CURRENT_TIMESTAMP, 'YYYYMMDDHH24MISS');
  END IF;

  INSERT INTO public.orders (
    order_number,
    idempotency_key,
    user_id,
    address_id,
    coupon_id,
    delivery_date,
    delivery_time,
    subtotal,
    delivery_fee,
    tax_amount,
    discount_amount,
    total_amount,
    order_status,
    order_notes
  )
  VALUES (
    v_order_number,
    v_idem_key,
    v_user_id,
    v_address_id,
    v_coupon_id,
    p_delivery_date,
    p_delivery_time,
    v_subtotal,
    v_delivery_fee,
    v_tax_amount,
    v_discount_amount,
    v_total_amount,
    'Pending',
    NULLIF(BTRIM(COALESCE(p_order_notes, '')), '')
  )
  RETURNING order_id, order_number INTO v_order_id, v_order_number;

  INSERT INTO public.order_item (
    order_id,
    menu_id,
    quantity,
    price,
    subtotal,
    notes
  )
  SELECT
    v_order_id,
    agg.menu_id,
    agg.quantity,
    m.price,
    m.price * agg.quantity,
    agg.notes
  FROM (
    SELECT
      (elem ->> 'menu_id')::INT AS menu_id,
      SUM((elem ->> 'quantity')::INT)::INT AS quantity,
      STRING_AGG(NULLIF(BTRIM(COALESCE(elem ->> 'notes', '')), ''), '; ') AS notes
    FROM jsonb_array_elements(p_items) AS elem
    GROUP BY (elem ->> 'menu_id')::INT
  ) agg
  JOIN public.menu m ON m.menu_id = agg.menu_id;

  v_transaction_id := LEFT('TRX-' || v_order_number, 100);

  INSERT INTO public.payment (
    order_id,
    transaction_id,
    amount,
    payment_method,
    payment_status,
    expires_at
  )
  VALUES (
    v_order_id,
    v_transaction_id,
    v_total_amount,
    p_payment_method,
    'Pending',
    v_expires_at
  )
  RETURNING payment_id INTO v_payment_id;

  -- Clear persistent DB cart for user after order creation
  SELECT c.cart_id INTO v_cart_id
  FROM public.cart c
  WHERE c.user_id = v_user_id
  LIMIT 1;

  IF v_cart_id IS NOT NULL THEN
    DELETE FROM public.cart_item WHERE cart_id = v_cart_id;
  END IF;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'payment_id', v_payment_id,
    'transaction_id', v_transaction_id,
    'payment_method', p_payment_method,
    'payment_status', 'Pending',
    'order_status', 'Pending',
    'subtotal', v_subtotal,
    'delivery_fee', v_delivery_fee,
    'tax_amount', v_tax_amount,
    'discount_amount', v_discount_amount,
    'total_amount', v_total_amount,
    'expires_at', v_expires_at,
    'reused', FALSE
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_atomic(VARCHAR, VARCHAR, VARCHAR, DATE, TIME, TEXT, VARCHAR, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(VARCHAR, VARCHAR, VARCHAR, DATE, TIME, TEXT, VARCHAR, JSONB, JSONB) TO authenticated;

-- ============================================================================
-- 5. Atomic Order Cancellation & Restock RPC (cancel_order_atomic)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.cancel_order_atomic(
  p_order_id INT,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id INT;
  v_is_admin BOOLEAN;
  v_order RECORD;
  v_item RECORD;
BEGIN
  v_user_id := public.current_app_user_id();
  v_is_admin := public.is_active_admin();

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT o.order_id, o.user_id, o.order_status
  INTO v_order
  FROM public.orders o
  WHERE o.order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_is_admin THEN
    IF v_order.order_status IN ('Completed', 'Cancelled') THEN
      RAISE EXCEPTION 'Completed or already cancelled orders cannot be cancelled.' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    IF v_order.user_id <> v_user_id THEN
      RAISE EXCEPTION 'You are not authorized to cancel this order.' USING ERRCODE = '42501';
    END IF;
    IF v_order.order_status <> 'Pending' THEN
      RAISE EXCEPTION 'Only pending orders can be cancelled.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.orders
  SET order_status = 'Cancelled',
      updated_at = CURRENT_TIMESTAMP
  WHERE order_id = v_order.order_id;

  UPDATE public.payment
  SET payment_status = 'Rejected',
      rejection_reason = COALESCE(NULLIF(BTRIM(COALESCE(p_reason, '')), ''), rejection_reason, 'Order cancelled')
  WHERE order_id = v_order.order_id
    AND payment_status = 'Pending';

  FOR v_item IN
    SELECT oi.menu_id, oi.quantity
    FROM public.order_item oi
    WHERE oi.order_id = v_order.order_id
    ORDER BY oi.menu_id ASC
  LOOP
    UPDATE public.menu
    SET stock = stock + v_item.quantity,
        updated_at = CURRENT_TIMESTAMP
    WHERE menu_id = v_item.menu_id;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'order_id', v_order.order_id,
    'order_status', 'Cancelled'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_order_atomic(INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_order_atomic(INT, TEXT) TO authenticated;

-- ============================================================================
-- 6. Payment -> Order Status Sync Trigger
-- ============================================================================
CREATE OR REPLACE FUNCTION public.sync_order_on_payment_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.payment_status = 'Paid' AND (OLD.payment_status IS DISTINCT FROM 'Paid') THEN
    UPDATE public.orders
    SET order_status = 'Paid',
        updated_at = CURRENT_TIMESTAMP
    WHERE order_id = NEW.order_id
      AND order_status = 'Pending';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_order_on_payment_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_order_on_payment_change ON public.payment;
CREATE TRIGGER trg_sync_order_on_payment_change
  AFTER UPDATE OF payment_status ON public.payment
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_order_on_payment_change();

-- ============================================================================
-- 7. Atomic Reservation Creation & Cancellation RPCs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_reservation_atomic(
  p_reservation_code VARCHAR,
  p_menu_id INT,
  p_occasion VARCHAR,
  p_event_date DATE,
  p_event_time TIME,
  p_guest_count INT,
  p_special_notes TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id INT;
  v_menu RECORD;
  v_code VARCHAR(30);
  v_occasion VARCHAR(100);
  v_conflict_count INT := 0;
  v_existing_guests INT := 0;
  v_dup_count INT := 0;
  v_subtotal NUMERIC(12,2);
  v_tax NUMERIC(12,2);
  v_total NUMERIC(12,2);
  v_res_id INT;
BEGIN
  v_user_id := public.current_app_user_id();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Please log in to submit a catering reservation.' USING ERRCODE = '42501';
  END IF;

  IF p_event_date IS NULL OR p_event_date < (CURRENT_DATE + 1) THEN
    RAISE EXCEPTION 'Reservations must be scheduled at least 1 day in advance.' USING ERRCODE = '22023';
  END IF;

  IF p_event_time IS NULL OR p_event_time < TIME '07:00:00' OR p_event_time > TIME '21:00:00' THEN
    RAISE EXCEPTION 'Event time must be between 07:00 and 21:00.' USING ERRCODE = '22023';
  END IF;

  IF p_guest_count IS NULL OR p_guest_count < 1 OR p_guest_count > 1000 THEN
    RAISE EXCEPTION 'Guest count must be between 1 and 1,000.' USING ERRCODE = '22023';
  END IF;

  v_occasion := LEFT(BTRIM(COALESCE(p_occasion, '')), 100);
  IF v_occasion = '' THEN
    RAISE EXCEPTION 'Please select an event occasion.' USING ERRCODE = '22023';
  END IF;

  SELECT m.menu_id, m.category_id, m.menu_name, m.price, m.record_status
  INTO v_menu
  FROM public.menu m
  WHERE m.menu_id = p_menu_id;

  IF NOT FOUND OR v_menu.record_status <> 'Active' OR v_menu.price IS NULL THEN
    RAISE EXCEPTION 'The selected catering package is not available for reservation.' USING ERRCODE = 'P0001';
  END IF;

  -- Serialize same-date slot checks
  PERFORM pg_advisory_xact_lock(hashtext('mojo_res_' || p_event_date::TEXT));

  SELECT COUNT(*) INTO v_dup_count
  FROM public.reservation r
  WHERE r.user_id = v_user_id
    AND r.event_date = p_event_date
    AND r.event_time = p_event_time
    AND r.reservation_status IN ('Pending', 'Confirmed');

  IF v_dup_count > 0 THEN
    RAISE EXCEPTION 'You already have an active reservation at this exact date and time.' USING ERRCODE = 'P0001';
  END IF;

  SELECT COUNT(*), COALESCE(SUM(r.guest_count), 0)
  INTO v_conflict_count, v_existing_guests
  FROM public.reservation r
  WHERE r.event_date = p_event_date
    AND r.reservation_status IN ('Pending', 'Confirmed')
    AND ABS(EXTRACT(EPOCH FROM (r.event_time - p_event_time))) < 7200;

  IF v_conflict_count >= 3 THEN
    RAISE EXCEPTION 'This time slot is fully booked. Please select another time or date.' USING ERRCODE = 'P0001';
  END IF;

  IF (v_existing_guests + p_guest_count) > 500 THEN
    RAISE EXCEPTION 'Kitchen guest capacity for this time window is full. Please choose another slot.' USING ERRCODE = 'P0001';
  END IF;

  IF v_menu.category_id = 1 AND v_menu.price <= 100000 THEN
    v_subtotal := v_menu.price * p_guest_count;
  ELSE
    v_subtotal := v_menu.price;
  END IF;

  v_tax := ROUND(v_subtotal * 0.10, 0);
  v_total := v_subtotal + v_tax;

  v_code := LEFT(BTRIM(COALESCE(p_reservation_code, '')), 30);
  IF v_code = '' THEN
    v_code := 'RES-' || TO_CHAR(CURRENT_TIMESTAMP, 'YYYYMMDDHH24MISS');
  END IF;

  INSERT INTO public.reservation (
    reservation_code,
    user_id,
    menu_id,
    occasion,
    event_date,
    event_time,
    guest_count,
    subtotal,
    tax_amount,
    total_amount,
    special_notes,
    reservation_status
  )
  VALUES (
    v_code,
    v_user_id,
    v_menu.menu_id,
    v_occasion,
    p_event_date,
    p_event_time,
    p_guest_count,
    v_subtotal,
    v_tax,
    v_total,
    NULLIF(BTRIM(COALESCE(p_special_notes, '')), ''),
    'Pending'
  )
  RETURNING reservation_id INTO v_res_id;

  RETURN jsonb_build_object(
    'reservation_id', v_res_id,
    'reservation_code', v_code,
    'reservation_status', 'Pending',
    'subtotal', v_subtotal,
    'tax_amount', v_tax,
    'total_amount', v_total
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_reservation_atomic(VARCHAR, INT, VARCHAR, DATE, TIME, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_reservation_atomic(VARCHAR, INT, VARCHAR, DATE, TIME, INT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_reservation_atomic(
  p_reservation_id INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id INT;
  v_is_admin BOOLEAN;
  v_res RECORD;
BEGIN
  v_user_id := public.current_app_user_id();
  v_is_admin := public.is_active_admin();

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT reservation_id, user_id, reservation_status
  INTO v_res
  FROM public.reservation
  WHERE reservation_id = p_reservation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reservation not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_is_admin THEN
    IF v_res.reservation_status IN ('Completed', 'Cancelled') THEN
      RAISE EXCEPTION 'Completed or cancelled reservations cannot be modified.' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    IF v_res.user_id <> v_user_id THEN
      RAISE EXCEPTION 'You are not authorized to cancel this reservation.' USING ERRCODE = '42501';
    END IF;
    IF v_res.reservation_status <> 'Pending' THEN
      RAISE EXCEPTION 'Only pending reservations can be cancelled by customers.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.reservation
  SET reservation_status = 'Cancelled',
      updated_at = CURRENT_TIMESTAMP
  WHERE reservation_id = v_res.reservation_id;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'reservation_id', v_res.reservation_id,
    'reservation_status', 'Cancelled'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_reservation_atomic(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_reservation_atomic(INT) TO authenticated;

COMMIT;
