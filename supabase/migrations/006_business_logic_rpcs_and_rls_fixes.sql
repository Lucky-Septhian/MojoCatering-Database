BEGIN;

-- ============================================================================
-- 006: Mojo Kitchen Phase 1 Business Logic Fixes (Schema, RLS, Atomic RPCs)
-- ============================================================================

-- 1. Menu Catalog Alignment (Reactivate Mini Tumpeng Personal + Fixed Pricing
--    + Daily Made-to-Order Capacity (`stock`) & Mandatory `minimum_order`)
-- ============================================================================
UPDATE public.menu
SET category_id   = 1,
    menu_name     = 'Mini Tumpeng Personal',
    description   = 'Individual traditional yellow rice platter served with complete heritage side dishes.',
    price         = 85000.00,
    price_label   = 'Start From Rp85.000/Person',
    image         = '/images/pkg-mini-tumpeng-50e57d.png',
    stock         = 50,
    minimum_order = 5,
    record_status = 'Active',
    updated_at    = CURRENT_TIMESTAMP
WHERE menu_id = 3;

INSERT INTO public.menu (
  menu_id, category_id, menu_name, description, price, price_label, image, stock, minimum_order, record_status
)
VALUES
  (3, 1, 'Mini Tumpeng Personal', 'Individual traditional yellow rice platter served with complete heritage side dishes.', 85000.00, 'Start From Rp85.000/Person', '/images/pkg-mini-tumpeng-50e57d.png', 50, 5, 'Active')
ON CONFLICT (menu_id) DO UPDATE
SET category_id   = EXCLUDED.category_id,
    menu_name     = EXCLUDED.menu_name,
    description   = EXCLUDED.description,
    price         = EXCLUDED.price,
    price_label   = EXCLUDED.price_label,
    image         = EXCLUDED.image,
    stock         = EXCLUDED.stock,
    minimum_order = EXCLUDED.minimum_order,
    record_status = EXCLUDED.record_status,
    updated_at    = CURRENT_TIMESTAMP;

UPDATE public.menu SET price = 60000.00,  price_label = 'Start From Rp60.000/Person', stock = 100, minimum_order = 10, record_status = 'Active', updated_at = CURRENT_TIMESTAMP WHERE menu_id = 6;
UPDATE public.menu SET price = 35000.00,  price_label = 'Start From Rp35.000/Person', stock = 150, minimum_order = 10, record_status = 'Active', updated_at = CURRENT_TIMESTAMP WHERE menu_id = 7;
UPDATE public.menu SET price = 25000.00,  price_label = 'Rp25.000',                   stock = 50,  minimum_order = 5,  record_status = 'Active', updated_at = CURRENT_TIMESTAMP WHERE menu_id = 8;
UPDATE public.menu SET price = 30000.00,  price_label = 'Rp30.000',                   stock = 50,  minimum_order = 5,  record_status = 'Active', updated_at = CURRENT_TIMESTAMP WHERE menu_id = 9;
UPDATE public.menu SET price = 15000.00,  price_label = 'Rp15.000',                   stock = 50,  minimum_order = 5,  record_status = 'Active', updated_at = CURRENT_TIMESTAMP WHERE menu_id = 10;
UPDATE public.menu SET price = 15000.00,  price_label = 'Rp15.000',                   stock = 50,  minimum_order = 5,  record_status = 'Active', updated_at = CURRENT_TIMESTAMP WHERE menu_id = 11;
UPDATE public.menu SET price = 20000.00,  price_label = 'Rp20.000',                   stock = 50,  minimum_order = 5,  record_status = 'Active', updated_at = CURRENT_TIMESTAMP WHERE menu_id = 12;
UPDATE public.menu SET price = 20000.00,  price_label = 'Rp20.000',                   stock = 50,  minimum_order = 5,  record_status = 'Active', updated_at = CURRENT_TIMESTAMP WHERE menu_id = 13;
UPDATE public.menu SET price = 150000.00, price_label = 'Start From Rp150.000',       stock = 30,  minimum_order = 1,  record_status = 'Active', updated_at = CURRENT_TIMESTAMP WHERE menu_id = 14;
UPDATE public.menu SET price = 50000.00,  price_label = 'Rp50.000',                   stock = 40,  minimum_order = 1,  record_status = 'Active', updated_at = CURRENT_TIMESTAMP WHERE menu_id = 15;
UPDATE public.menu SET price = 30000.00,  price_label = 'Rp30.000',                   stock = 30,  minimum_order = 1,  record_status = 'Active', updated_at = CURRENT_TIMESTAMP WHERE menu_id = 16;

SELECT setval(
  'public.menu_menu_id_seq',
  GREATEST(COALESCE((SELECT MAX(menu_id) FROM public.menu), 0) + 1, 1),
  false
);

-- ============================================================================
-- 2. Approved Schema Extensions (orders, payment, coupon, address)
-- ============================================================================

-- 2a. Orders idempotency
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(100);

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_user_idempotency
  ON public.orders (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 2b. Payment Refunded status, reservation link, expires_at (TIMESTAMPTZ), rejection_reason
DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.payment'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%payment_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.payment DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.payment
  ALTER COLUMN order_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS reservation_id INT REFERENCES public.reservation(reservation_id),
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.payment'::regclass AND conname = 'payment_payment_status_check'
  ) THEN
    ALTER TABLE public.payment
      ADD CONSTRAINT payment_payment_status_check
      CHECK (payment_status IN ('Pending', 'Paid', 'Rejected', 'Refunded'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.payment'::regclass AND conname = 'payment_target_check'
  ) THEN
    ALTER TABLE public.payment
      ADD CONSTRAINT payment_target_check
      CHECK (
        (order_id IS NOT NULL AND reservation_id IS NULL)
        OR (order_id IS NULL AND reservation_id IS NOT NULL)
      );
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_one_paid_per_reservation
  ON public.payment (reservation_id)
  WHERE reservation_id IS NOT NULL AND payment_status = 'Paid';

DROP TRIGGER IF EXISTS trg_payment_updated_at ON public.payment;
CREATE TRIGGER trg_payment_updated_at
  BEFORE UPDATE ON public.payment
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 2c. Coupon usage_limit & max_discount_amount
ALTER TABLE public.coupon
  ADD COLUMN IF NOT EXISTS usage_limit INT DEFAULT 100,
  ADD COLUMN IF NOT EXISTS max_discount_amount DECIMAL(12,2) DEFAULT 100000.00;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.coupon'::regclass AND conname = 'coupon_usage_limit_check'
  ) THEN
    ALTER TABLE public.coupon
      ADD CONSTRAINT coupon_usage_limit_check CHECK (usage_limit IS NULL OR usage_limit > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.coupon'::regclass AND conname = 'coupon_max_discount_check'
  ) THEN
    ALTER TABLE public.coupon
      ADD CONSTRAINT coupon_max_discount_check CHECK (max_discount_amount IS NULL OR max_discount_amount >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.coupon'::regclass AND conname = 'coupon_pct_max_100_check'
  ) THEN
    ALTER TABLE public.coupon
      ADD CONSTRAINT coupon_pct_max_100_check CHECK (discount_type <> 'Percentage' OR discount_value <= 100);
  END IF;
END $$;

UPDATE public.coupon
SET usage_limit = COALESCE(usage_limit, 100),
    max_discount_amount = CASE
      WHEN discount_type = 'Percentage' THEN COALESCE(max_discount_amount, 100000.00)
      ELSE NULL
    END
WHERE coupon_id BETWEEN 1 AND 5;

-- 2d. Address soft-delete & default flag
ALTER TABLE public.address
  ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS record_status VARCHAR(20) NOT NULL DEFAULT 'Active';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.address'::regclass AND conname = 'address_record_status_check'
  ) THEN
    ALTER TABLE public.address
      ADD CONSTRAINT address_record_status_check CHECK (record_status IN ('Active', 'Inactive'));
  END IF;
END $$;

-- 2e. Private Supabase Storage buckets (payment-proofs, delivery-proofs)
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES
      ('payment-proofs',  'payment-proofs',  FALSE, 5242880, ARRAY['image/jpeg', 'image/png', 'application/pdf']),
      ('delivery-proofs', 'delivery-proofs', FALSE, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
    ON CONFLICT (id) DO UPDATE
      SET public             = EXCLUDED.public,
          file_size_limit    = EXCLUDED.file_size_limit,
          allowed_mime_types = EXCLUDED.allowed_mime_types;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users upload own payment proofs" ON storage.objects;
    CREATE POLICY "Users upload own payment proofs"
      ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'payment-proofs'
        AND (storage.foldername(name))[1] = auth.uid()::text
      );

    DROP POLICY IF EXISTS "Users and admins read payment proofs" ON storage.objects;
    CREATE POLICY "Users and admins read payment proofs"
      ON storage.objects FOR SELECT TO authenticated
      USING (
        bucket_id = 'payment-proofs'
        AND (
          (storage.foldername(name))[1] = auth.uid()::text
          OR public.is_active_admin()
        )
      );

    DROP POLICY IF EXISTS "Couriers upload own delivery proofs" ON storage.objects;
    CREATE POLICY "Couriers upload own delivery proofs"
      ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'delivery-proofs'
        AND public.is_active_courier()
        AND (storage.foldername(name))[1] = auth.uid()::text
      );

    DROP POLICY IF EXISTS "Couriers and admins read delivery proofs" ON storage.objects;
    CREATE POLICY "Couriers and admins read delivery proofs"
      ON storage.objects FOR SELECT TO authenticated
      USING (
        bucket_id = 'delivery-proofs'
        AND (
          (public.is_active_courier() AND (storage.foldername(name))[1] = auth.uid()::text)
          OR public.is_active_admin()
        )
      );
  END IF;
END $$;

-- ============================================================================
-- 3. RLS & Trigger Security Fixes
-- ============================================================================

-- 3a. Auth signup trigger: only link pre-seeded Customer rows once email is confirmed
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  profile_name TEXT;
  linked_user_id INT;
  has_unlinked_seed BOOLEAN;
BEGIN
  profile_name := COALESCE(
    NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(SPLIT_PART(COALESCE(NEW.email, ''), '@', 1), ''),
    'Customer'
  );

  IF NEW.email_confirmed_at IS NOT NULL THEN
    UPDATE public.users
    SET auth_user_id = NEW.id,
        user_name = COALESCE(NULLIF(BTRIM(user_name), ''), profile_name),
        updated_at = CURRENT_TIMESTAMP
    WHERE LOWER(email) = LOWER(NEW.email)
      AND auth_user_id IS NULL
      AND user_role = 'Customer'
    RETURNING user_id INTO linked_user_id;

    IF linked_user_id IS NOT NULL THEN
      RETURN NEW;
    END IF;
  ELSE
    SELECT EXISTS (
      SELECT 1
      FROM public.users
      WHERE LOWER(email) = LOWER(NEW.email)
        AND auth_user_id IS NULL
        AND user_role = 'Customer'
    )
    INTO has_unlinked_seed;

    -- Defer linking until email verification completes to prevent pre-seeded account takeover.
    IF has_unlinked_seed THEN
      RETURN NEW;
    END IF;
  END IF;

  INSERT INTO public.users (
    user_name, email, password_hash, user_role, record_status, auth_user_id
  )
  VALUES (
    profile_name, NEW.email, NULL, 'Customer', 'Active', NEW.id
  )
  ON CONFLICT (auth_user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_confirmed_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  profile_name TEXT;
  linked_user_id INT;
BEGIN
  IF OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL THEN
    profile_name := COALESCE(
      NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
      NULLIF(SPLIT_PART(COALESCE(NEW.email, ''), '@', 1), ''),
      'Customer'
    );

    UPDATE public.users
    SET auth_user_id = NEW.id,
        user_name = COALESCE(NULLIF(BTRIM(user_name), ''), profile_name),
        updated_at = CURRENT_TIMESTAMP
    WHERE LOWER(email) = LOWER(NEW.email)
      AND auth_user_id IS NULL
      AND user_role = 'Customer'
    RETURNING user_id INTO linked_user_id;

    IF linked_user_id IS NULL THEN
      INSERT INTO public.users (
        user_name, email, password_hash, user_role, record_status, auth_user_id
      )
      VALUES (
        profile_name, NEW.email, NULL, 'Customer', 'Active', NEW.id
      )
      ON CONFLICT (auth_user_id) DO NOTHING;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_confirmed_auth_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_confirmed ON auth.users;
CREATE TRIGGER on_auth_user_confirmed
  AFTER UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_confirmed_auth_user();

-- 3b. Fix anon RLS bug on category & menu + non-recursive SECURITY DEFINER RLS helpers
CREATE OR REPLACE FUNCTION public.is_order_owner(p_order_id INT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.order_id = p_order_id AND o.user_id = public.current_app_user_id()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_pending_order_owner(p_order_id INT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.order_id = p_order_id AND o.user_id = public.current_app_user_id() AND o.order_status = 'Pending'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_assigned_courier_for_order(p_order_id INT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_active_courier() AND EXISTS (
    SELECT 1 FROM public.delivery d
    WHERE d.order_id = p_order_id AND d.user_id = public.current_app_user_id()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_courier_customer(p_customer_user_id INT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_active_courier() AND EXISTS (
    SELECT 1 FROM public.orders o JOIN public.delivery d ON d.order_id = o.order_id
    WHERE o.user_id = p_customer_user_id AND d.user_id = public.current_app_user_id()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_courier_delivery_address(p_address_id INT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_active_courier() AND EXISTS (
    SELECT 1 FROM public.orders o JOIN public.delivery d ON d.order_id = o.order_id
    WHERE o.address_id = p_address_id AND d.user_id = public.current_app_user_id()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_user_address(p_address_id INT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.address a
    WHERE a.address_id = p_address_id AND a.user_id = public.current_app_user_id() AND a.record_status = 'Active'
  );
$$;

CREATE OR REPLACE FUNCTION public.can_read_order_menu(p_menu_id INT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.order_item oi JOIN public.orders o ON o.order_id = oi.order_id
    WHERE oi.menu_id = p_menu_id
      AND (o.user_id = public.current_app_user_id() OR EXISTS (
        SELECT 1 FROM public.delivery d WHERE d.order_id = o.order_id AND d.user_id = public.current_app_user_id()
      ))
  );
$$;

CREATE OR REPLACE FUNCTION public.is_reservation_owner(p_reservation_id INT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.reservation r
    WHERE r.reservation_id = p_reservation_id AND r.user_id = public.current_app_user_id()
  );
$$;

REVOKE ALL ON FUNCTION public.is_order_owner(INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_pending_order_owner(INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_assigned_courier_for_order(INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_courier_customer(INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_courier_delivery_address(INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_active_user_address(INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_read_order_menu(INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_reservation_owner(INT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_order_owner(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_pending_order_owner(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_assigned_courier_for_order(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_courier_customer(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_courier_delivery_address(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_user_address(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_order_menu(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_reservation_owner(INT) TO authenticated;

DROP POLICY IF EXISTS "Public can read active categories" ON public.category;
CREATE POLICY "Public can read active categories"
  ON public.category
  FOR SELECT
  TO anon, authenticated
  USING (record_status = 'Active');

DROP POLICY IF EXISTS "Public can read active menus" ON public.menu;
CREATE POLICY "Public can read active menus"
  ON public.menu
  FOR SELECT
  TO anon, authenticated
  USING (record_status = 'Active');

DROP POLICY IF EXISTS "Authenticated can read menus in own or assigned orders" ON public.menu;
CREATE POLICY "Authenticated can read menus in own or assigned orders"
  ON public.menu
  FOR SELECT
  TO authenticated
  USING (public.can_read_order_menu(menu.menu_id));

DROP POLICY IF EXISTS "Couriers can read assigned order customers" ON public.users;
CREATE POLICY "Couriers can read assigned order customers"
  ON public.users
  FOR SELECT
  TO authenticated
  USING (public.is_courier_customer(users.user_id));

DROP POLICY IF EXISTS "Couriers can read assigned delivery addresses" ON public.address;
CREATE POLICY "Couriers can read assigned delivery addresses"
  ON public.address
  FOR SELECT
  TO authenticated
  USING (public.is_courier_delivery_address(address.address_id));

-- 3c. Tighten orders INSERT & non-recursive cross-table SELECT policies
DROP POLICY IF EXISTS "Users can create own pending orders" ON public.orders;
CREATE POLICY "Users can create own pending orders"
  ON public.orders
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = public.current_app_user_id()
    AND order_status = 'Pending'
    AND public.is_active_user_address(address_id)
  );

DROP POLICY IF EXISTS "Couriers can read assigned orders" ON public.orders;
CREATE POLICY "Couriers can read assigned orders"
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (public.is_assigned_courier_for_order(orders.order_id));

DROP POLICY IF EXISTS "Users can read own order items" ON public.order_item;
CREATE POLICY "Users can read own order items"
  ON public.order_item
  FOR SELECT
  TO authenticated
  USING (public.is_order_owner(order_item.order_id));

DROP POLICY IF EXISTS "Users can insert own order items" ON public.order_item;
CREATE POLICY "Users can insert own order items"
  ON public.order_item
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_pending_order_owner(order_item.order_id));

DROP POLICY IF EXISTS "Couriers can read assigned order items" ON public.order_item;
CREATE POLICY "Couriers can read assigned order items"
  ON public.order_item
  FOR SELECT
  TO authenticated
  USING (public.is_assigned_courier_for_order(order_item.order_id));

DROP POLICY IF EXISTS "Users can read own order deliveries" ON public.delivery;
CREATE POLICY "Users can read own order deliveries"
  ON public.delivery
  FOR SELECT
  TO authenticated
  USING (public.is_order_owner(delivery.order_id));

-- 3d. Update payment SELECT policy to include reservation payments; remove raw client UPDATE bypasses
DROP POLICY IF EXISTS "Users can read own payments" ON public.payment;
CREATE POLICY "Users can read own payments"
  ON public.payment
  FOR SELECT
  TO authenticated
  USING (
    (payment.order_id IS NOT NULL AND public.is_order_owner(payment.order_id))
    OR (payment.reservation_id IS NOT NULL AND public.is_reservation_owner(payment.reservation_id))
  );

DROP POLICY IF EXISTS "Users can create own pending payments" ON public.payment;
DROP POLICY IF EXISTS "Users can attach proof to own pending payments" ON public.payment;

-- 3e. Restrict direct delivery/reservation/review client mutations (handled via RPCs + immutable reviews)
DROP POLICY IF EXISTS "Couriers can update own deliveries" ON public.delivery;
DROP POLICY IF EXISTS "Users can cancel own pending reservations" ON public.reservation;
DROP POLICY IF EXISTS "Users can update own review" ON public.review;

-- 3f. Filter public reviews view to Completed orders only
CREATE OR REPLACE VIEW public.v_public_reviews AS
SELECT
  r.review_id,
  u.user_name AS customer_name,
  COALESCE(
    (
      SELECT m.menu_name
      FROM public.order_item oi
      JOIN public.menu m ON m.menu_id = oi.menu_id
      WHERE oi.order_id = r.order_id
      ORDER BY oi.order_item_id ASC
      LIMIT 1
    ),
    ''
  ) AS menu_ordered,
  r.rating,
  r.review_comment AS comment,
  r.created_at
FROM public.review r
JOIN public.orders o ON o.order_id = r.order_id
JOIN public.users u ON u.user_id = o.user_id
WHERE o.order_status = 'Completed';

REVOKE ALL ON public.v_public_reviews FROM PUBLIC;
GRANT SELECT ON public.v_public_reviews TO anon, authenticated;

-- 3g. Rate limit bypass fix: force server-side created_at
CREATE OR REPLACE FUNCTION public.enforce_submission_rate_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  recent_count INT;
BEGIN
  IF public.is_active_admin() THEN
    RETURN NEW;
  END IF;

  NEW.created_at := CURRENT_TIMESTAMP;

  IF TG_TABLE_NAME = 'orders' THEN
    SELECT COUNT(*) INTO recent_count
    FROM public.orders
    WHERE user_id = NEW.user_id
      AND created_at >= CURRENT_TIMESTAMP - INTERVAL '10 minutes';

    IF recent_count >= 5 THEN
      RAISE EXCEPTION 'Too many orders submitted in a short period. Please wait a few minutes before ordering again.'
        USING ERRCODE = 'P0001';
    END IF;
  ELSIF TG_TABLE_NAME = 'reservation' THEN
    SELECT COUNT(*) INTO recent_count
    FROM public.reservation
    WHERE user_id = NEW.user_id
      AND created_at >= CURRENT_TIMESTAMP - INTERVAL '10 minutes';

    IF recent_count >= 5 THEN
      RAISE EXCEPTION 'Too many reservations submitted in a short period. Please wait a few minutes before reserving again.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 3h. Protect admin_update_user_access from self-lockout / last-admin deactivation
CREATE OR REPLACE FUNCTION public.admin_update_user_access(
  p_user_id INT,
  p_user_role VARCHAR,
  p_record_status VARCHAR
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id INT;
  v_target_role VARCHAR(20);
  v_target_status VARCHAR(20);
  v_remaining_admins INT;
BEGIN
  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'Administrator privileges are required.' USING ERRCODE = '42501';
  END IF;

  IF p_user_role NOT IN ('Customer', 'Courier', 'Admin') THEN
    RAISE EXCEPTION 'Invalid user role.' USING ERRCODE = '22023';
  END IF;

  IF p_record_status NOT IN ('Active', 'Inactive') THEN
    RAISE EXCEPTION 'Invalid record status.' USING ERRCODE = '22023';
  END IF;

  v_actor_id := public.current_app_user_id();
  IF p_user_id = v_actor_id AND (p_user_role <> 'Admin' OR p_record_status <> 'Active') THEN
    RAISE EXCEPTION 'Cannot demote or deactivate your own administrator account.' USING ERRCODE = 'P0001';
  END IF;

  SELECT user_role, record_status
  INTO v_target_role, v_target_status
  FROM public.users
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_target_role = 'Admin' AND v_target_status = 'Active'
     AND (p_user_role <> 'Admin' OR p_record_status <> 'Active') THEN
    SELECT COUNT(*)
    INTO v_remaining_admins
    FROM public.users
    WHERE user_role = 'Admin'
      AND record_status = 'Active'
      AND user_id <> p_user_id;

    IF v_remaining_admins = 0 THEN
      RAISE EXCEPTION 'Cannot remove or deactivate the last active administrator.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.users
  SET user_role = p_user_role,
      record_status = p_record_status,
      updated_at = CURRENT_TIMESTAMP
  WHERE user_id = p_user_id;
END;
$$;

-- ============================================================================
-- 4. Authoritative Server-Side RPCs & Status Sync Trigger
-- ============================================================================

-- 4a. Coupon validation (Active, Date Window, Min Purchase, Global Limit, Max 1/User, Pct Max Cap)
CREATE OR REPLACE FUNCTION public.validate_coupon(
  p_coupon_code TEXT,
  p_subtotal DECIMAL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id INT;
  v_code TEXT;
  v_coupon public.coupon%ROWTYPE;
  v_global_uses INT;
  v_user_uses INT;
  v_discount DECIMAL(12,2);
  v_subtotal DECIMAL(12,2);
BEGIN
  v_user_id := public.current_app_user_id();
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('valid', FALSE, 'error', 'Please log in to apply promo codes.');
  END IF;

  v_code := UPPER(BTRIM(COALESCE(p_coupon_code, '')));
  IF v_code = '' THEN
    RETURN jsonb_build_object('valid', FALSE, 'error', 'Please enter a promo code.');
  END IF;

  v_subtotal := GREATEST(0, COALESCE(p_subtotal, 0));

  SELECT *
  INTO v_coupon
  FROM public.coupon
  WHERE UPPER(coupon_code) = v_code
  LIMIT 1;

  IF NOT FOUND OR v_coupon.record_status <> 'Active' THEN
    RETURN jsonb_build_object('valid', FALSE, 'error', 'Promo code is invalid or inactive.');
  END IF;

  IF CURRENT_TIMESTAMP < v_coupon.start_date OR CURRENT_TIMESTAMP > v_coupon.end_date THEN
    RETURN jsonb_build_object('valid', FALSE, 'error', 'Promo code is outside its valid promotional period.');
  END IF;

  IF v_subtotal < v_coupon.minimum_purchase THEN
    RETURN jsonb_build_object(
      'valid', FALSE,
      'error', format('Minimum order of Rp %s is required for %s.', TO_CHAR(v_coupon.minimum_purchase, 'FM999G999G999'), v_coupon.coupon_code)
    );
  END IF;

  SELECT COUNT(*)
  INTO v_user_uses
  FROM public.orders
  WHERE coupon_id = v_coupon.coupon_id
    AND user_id = v_user_id
    AND order_status <> 'Cancelled';

  IF v_user_uses >= 1 THEN
    RETURN jsonb_build_object('valid', FALSE, 'error', 'You have already used this promo code.');
  END IF;

  IF v_coupon.usage_limit IS NOT NULL THEN
    SELECT COUNT(*)
    INTO v_global_uses
    FROM public.orders
    WHERE coupon_id = v_coupon.coupon_id
      AND order_status <> 'Cancelled';

    IF v_global_uses >= v_coupon.usage_limit THEN
      RETURN jsonb_build_object('valid', FALSE, 'error', 'This promo code has reached its usage limit.');
    END IF;
  END IF;

  IF v_coupon.discount_type = 'Percentage' THEN
    v_discount := ROUND(v_subtotal * LEAST(100, GREATEST(0, v_coupon.discount_value)) / 100.0, 0);
    IF v_coupon.max_discount_amount IS NOT NULL AND v_discount > v_coupon.max_discount_amount THEN
      v_discount := v_coupon.max_discount_amount;
    END IF;
  ELSE
    v_discount := ROUND(GREATEST(0, v_coupon.discount_value), 0);
  END IF;

  v_discount := LEAST(v_subtotal, GREATEST(0, v_discount));

  RETURN jsonb_build_object(
    'valid', TRUE,
    'error', NULL,
    'coupon_id', v_coupon.coupon_id,
    'coupon_code', v_coupon.coupon_code,
    'coupon_name', v_coupon.coupon_name,
    'discount_type', v_coupon.discount_type,
    'discount_value', v_coupon.discount_value,
    'minimum_purchase', v_coupon.minimum_purchase,
    'max_discount_amount', v_coupon.max_discount_amount,
    'discount_amount', v_discount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.validate_coupon(TEXT, DECIMAL) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validate_coupon(TEXT, DECIMAL) TO authenticated;

-- 4b. Atomic Order Creation RPC (Authoritative Prices, Capacity, Lead-Time, Kota Malang, Idempotency)
CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_idempotency_key VARCHAR,
  p_address_id INT,
  p_address_payload JSONB,
  p_delivery_date DATE,
  p_delivery_time TIME,
  p_order_notes TEXT,
  p_payment_method VARCHAR,
  p_coupon_code TEXT,
  p_items JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id INT;
  v_idem TEXT;
  v_existing_order public.orders%ROWTYPE;
  v_existing_payment public.payment%ROWTYPE;
  v_address_id INT;
  v_address_city TEXT;
  v_recipient TEXT;
  v_phone TEXT;
  v_full_address TEXT;
  v_district TEXT;
  v_postal TEXT;
  v_label TEXT;
  v_item JSONB;
  v_menu_id INT;
  v_qty INT;
  v_notes TEXT;
  v_menu RECORD;
  v_booked_today INT;
  v_requires_h2 BOOLEAN := FALSE;
  v_today_wib DATE;
  v_min_date DATE;
  v_subtotal DECIMAL(12,2) := 0;
  v_discount DECIMAL(12,2) := 0;
  v_delivery_fee DECIMAL(12,2) := 0;
  v_tax DECIMAL(12,2) := 0;
  v_total DECIMAL(12,2) := 0;
  v_coupon_id INT := NULL;
  v_coupon_res JSONB;
  v_order_number VARCHAR(30);
  v_order_id INT;
  v_payment_id INT;
  v_transaction_id VARCHAR(100);
  v_expires_at TIMESTAMPTZ := NULL;
  v_cart_id INT;
  v_line_rows JSONB := '[]'::jsonb;
BEGIN
  v_user_id := public.current_app_user_id();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to place an order.' USING ERRCODE = '42501';
  END IF;

  IF p_payment_method NOT IN ('Bank Transfer', 'QRIS', 'Cash on Delivery') THEN
    RAISE EXCEPTION 'Unsupported payment method.' USING ERRCODE = '22023';
  END IF;

  v_idem := NULLIF(BTRIM(COALESCE(p_idempotency_key, '')), '');

  -- Idempotency reuse when user switches payment method on a Pending order
  IF v_idem IS NOT NULL THEN
    SELECT *
    INTO v_existing_order
    FROM public.orders
    WHERE user_id = v_user_id
      AND idempotency_key = v_idem
    LIMIT 1
    FOR UPDATE;

    IF FOUND THEN
      IF v_existing_order.order_status <> 'Pending' THEN
        RAISE EXCEPTION 'This checkout session was already finalized (%).', v_existing_order.order_status USING ERRCODE = 'P0001';
      END IF;

      SELECT *
      INTO v_existing_payment
      FROM public.payment
      WHERE order_id = v_existing_order.order_id
      ORDER BY payment_id DESC
      LIMIT 1
      FOR UPDATE;

      IF p_payment_method = 'Cash on Delivery' AND v_existing_order.total_amount > 300000 THEN
        RAISE EXCEPTION 'Cash on Delivery is only available for orders up to Rp 300.000.' USING ERRCODE = 'P0001';
      END IF;

      IF FOUND AND v_existing_payment.payment_status = 'Pending' AND v_existing_payment.payment_method <> p_payment_method THEN
        IF p_payment_method = 'Cash on Delivery' THEN
          v_expires_at := NULL;
        ELSE
          v_expires_at := CURRENT_TIMESTAMP + INTERVAL '15 minutes';
        END IF;

        UPDATE public.payment
        SET payment_method = p_payment_method,
            expires_at = v_expires_at,
            updated_at = CURRENT_TIMESTAMP
        WHERE payment_id = v_existing_payment.payment_id
        RETURNING * INTO v_existing_payment;
      END IF;

      RETURN jsonb_build_object(
        'reused', TRUE,
        'order_id', v_existing_order.order_id,
        'order_number', v_existing_order.order_number,
        'order_status', v_existing_order.order_status,
        'payment_id', v_existing_payment.payment_id,
        'transaction_id', v_existing_payment.transaction_id,
        'payment_method', v_existing_payment.payment_method,
        'payment_status', v_existing_payment.payment_status,
        'expires_at', v_existing_payment.expires_at,
        'subtotal', v_existing_order.subtotal,
        'delivery_fee', v_existing_order.delivery_fee,
        'tax_amount', v_existing_order.tax_amount,
        'discount_amount', v_existing_order.discount_amount,
        'total_amount', v_existing_order.total_amount
      );
    END IF;
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Your cart is empty.' USING ERRCODE = '22023';
  END IF;

  IF p_delivery_date IS NULL OR p_delivery_time IS NULL THEN
    RAISE EXCEPTION 'Delivery date and time are required.' USING ERRCODE = '22023';
  END IF;

  IF p_delivery_time < TIME '07:00' OR p_delivery_time > TIME '21:00' THEN
    RAISE EXCEPTION 'Delivery time must be between 07:00 and 21:00.' USING ERRCODE = 'P0001';
  END IF;

  -- Address resolution & Kota Malang validation
  IF p_address_id IS NOT NULL THEN
    SELECT address_id, city
    INTO v_address_id, v_address_city
    FROM public.address
    WHERE address_id = p_address_id
      AND user_id = v_user_id
      AND record_status = 'Active';

    IF v_address_id IS NULL THEN
      RAISE EXCEPTION 'Selected delivery address was not found.' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF p_address_payload IS NULL OR jsonb_typeof(p_address_payload) <> 'object' THEN
      RAISE EXCEPTION 'Delivery address details are required.' USING ERRCODE = '22023';
    END IF;

    v_recipient    := BTRIM(COALESCE(p_address_payload ->> 'recipient_name', ''));
    v_phone        := BTRIM(COALESCE(p_address_payload ->> 'phone', ''));
    v_full_address := BTRIM(COALESCE(p_address_payload ->> 'full_address', ''));
    v_address_city := BTRIM(COALESCE(p_address_payload ->> 'city', ''));
    v_district     := NULLIF(BTRIM(COALESCE(p_address_payload ->> 'district', '')), '');
    v_postal       := BTRIM(COALESCE(p_address_payload ->> 'postal_code', ''));
    v_label        := COALESCE(NULLIF(BTRIM(COALESCE(p_address_payload ->> 'address_label', '')), ''), 'Delivery Address');

    IF v_recipient = '' OR v_phone = '' OR v_full_address = '' OR v_address_city = '' OR v_postal = '' THEN
      RAISE EXCEPTION 'Complete recipient name, phone, street address, city, and postal code are required.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF LOWER(v_address_city) NOT LIKE '%malang%' THEN
    RAISE EXCEPTION 'Delivery service is currently available for Kota Malang only.' USING ERRCODE = 'P0001';
  END IF;

  IF p_address_id IS NULL THEN
    SELECT address_id
    INTO v_address_id
    FROM public.address
    WHERE user_id = v_user_id
      AND record_status = 'Active'
      AND LOWER(recipient_name) = LOWER(v_recipient)
      AND LOWER(full_address) = LOWER(v_full_address)
      AND LOWER(city) = LOWER(v_address_city)
      AND postal_code = v_postal
    LIMIT 1;

    IF v_address_id IS NULL THEN
      INSERT INTO public.address (
        user_id, address_label, recipient_name, phone, full_address, city, district, postal_code
      )
      VALUES (
        v_user_id, v_label, v_recipient, v_phone, v_full_address, v_address_city, v_district, v_postal
      )
      RETURNING address_id INTO v_address_id;
    END IF;
  END IF;

  -- Lock & validate all cart items against DB catalog + daily capacity on p_delivery_date
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_menu_id := NULLIF(BTRIM(COALESCE(v_item ->> 'menu_id', '')), '')::INT;
    v_qty     := NULLIF(BTRIM(COALESCE(v_item ->> 'qty', v_item ->> 'quantity', '')), '')::INT;
    v_notes   := NULLIF(BTRIM(COALESCE(v_item ->> 'note', v_item ->> 'notes', '')), '');

    IF v_menu_id IS NULL OR v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Invalid cart item quantity.' USING ERRCODE = '22023';
    END IF;

    SELECT menu_id, category_id, menu_name, price, stock, minimum_order, record_status
    INTO v_menu
    FROM public.menu
    WHERE menu_id = v_menu_id
    FOR UPDATE;

    IF NOT FOUND OR v_menu.record_status <> 'Active' THEN
      RAISE EXCEPTION 'Menu item #% is no longer available.', v_menu_id USING ERRCODE = 'P0001';
    END IF;

    IF v_menu.price IS NULL OR v_menu.price <= 0 THEN
      RAISE EXCEPTION '"%" is not available for direct checkout.', v_menu.menu_name USING ERRCODE = 'P0001';
    END IF;

    IF v_qty < v_menu.minimum_order THEN
      RAISE EXCEPTION '"%" requires a minimum order of % portions.', v_menu.menu_name, v_menu.minimum_order USING ERRCODE = 'P0001';
    END IF;

    -- Made-to-order daily capacity check for p_delivery_date
    SELECT COALESCE(SUM(oi.quantity), 0)
    INTO v_booked_today
    FROM public.order_item oi
    JOIN public.orders o ON o.order_id = oi.order_id
    WHERE oi.menu_id = v_menu.menu_id
      AND o.delivery_date = p_delivery_date
      AND o.order_status <> 'Cancelled';

    IF v_booked_today + v_qty > v_menu.stock THEN
      RAISE EXCEPTION 'Daily capacity reached for "%" on % (remaining: %).',
        v_menu.menu_name, p_delivery_date, GREATEST(0, v_menu.stock - v_booked_today)
        USING ERRCODE = 'P0001';
    END IF;

    IF v_menu.category_id = 4 THEN
      v_requires_h2 := TRUE;
    END IF;

    v_subtotal := v_subtotal + (v_menu.price * v_qty);
    v_line_rows := v_line_rows || jsonb_build_array(
      jsonb_build_object(
        'menu_id', v_menu.menu_id,
        'quantity', v_qty,
        'price', v_menu.price,
        'subtotal', (v_menu.price * v_qty),
        'notes', v_notes
      )
    );
  END LOOP;

  -- Lead time check in Asia/Jakarta (WIB): Special Pre-Order (cat 4) = H-2, regular = H-1
  v_today_wib := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jakarta')::date;
  v_min_date  := v_today_wib + CASE WHEN v_requires_h2 THEN 2 ELSE 1 END;

  IF p_delivery_date < v_min_date THEN
    IF v_requires_h2 THEN
      RAISE EXCEPTION 'Special Pre-Order items require booking at least 2 days in advance (earliest: %).', v_min_date USING ERRCODE = 'P0001';
    ELSE
      RAISE EXCEPTION 'Orders require booking at least 1 day in advance (earliest: %).', v_min_date USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- Authoritative coupon discount
  IF NULLIF(BTRIM(COALESCE(p_coupon_code, '')), '') IS NOT NULL THEN
    v_coupon_res := public.validate_coupon(p_coupon_code, v_subtotal);
    IF NOT COALESCE((v_coupon_res ->> 'valid')::BOOLEAN, FALSE) THEN
      RAISE EXCEPTION '%', COALESCE(v_coupon_res ->> 'error', 'Invalid promo code.') USING ERRCODE = 'P0001';
    END IF;
    v_coupon_id := (v_coupon_res ->> 'coupon_id')::INT;
    v_discount  := (v_coupon_res ->> 'discount_amount')::DECIMAL(12,2);
  END IF;

  -- Confirmed fee & tax formulas:
  -- Delivery Fee: Rp 0 if subtotal > 500,000, else Rp 20,000
  -- Tax: 10% of (subtotal - discount)
  v_delivery_fee := CASE WHEN v_subtotal > 500000 THEN 0.00 ELSE 20000.00 END;
  v_tax          := ROUND(GREATEST(0, v_subtotal - v_discount) * 0.10, 0);
  v_total        := GREATEST(0, v_subtotal + v_delivery_fee + v_tax - v_discount);

  -- COD limit check (max Rp 300,000, Kota Malang already verified)
  IF p_payment_method = 'Cash on Delivery' AND v_total > 300000 THEN
    RAISE EXCEPTION 'Cash on Delivery is limited to orders up to Rp 300.000.' USING ERRCODE = 'P0001';
  END IF;

  v_order_number := 'ORD-' || TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jakarta', 'YYYYMMDDHH24MISS') || '-' || LPAD(((RANDOM() * 899)::INT + 100)::TEXT, 3, '0');
  v_transaction_id := 'TRX-' || v_order_number;

  IF p_payment_method <> 'Cash on Delivery' THEN
    v_expires_at := CURRENT_TIMESTAMP + INTERVAL '15 minutes';
  END IF;

  INSERT INTO public.orders (
    order_number, user_id, address_id, coupon_id,
    delivery_date, delivery_time,
    subtotal, delivery_fee, tax_amount, discount_amount, total_amount,
    order_status, order_notes, idempotency_key
  )
  VALUES (
    v_order_number, v_user_id, v_address_id, v_coupon_id,
    p_delivery_date, p_delivery_time,
    v_subtotal, v_delivery_fee, v_tax, v_discount, v_total,
    'Pending', NULLIF(BTRIM(COALESCE(p_order_notes, '')), ''), v_idem
  )
  RETURNING order_id INTO v_order_id;

  INSERT INTO public.order_item (order_id, menu_id, quantity, price, subtotal, notes)
  SELECT
    v_order_id,
    (elem ->> 'menu_id')::INT,
    (elem ->> 'quantity')::INT,
    (elem ->> 'price')::DECIMAL(12,2),
    (elem ->> 'subtotal')::DECIMAL(12,2),
    NULLIF(elem ->> 'notes', '')
  FROM jsonb_array_elements(v_line_rows) AS elem;

  INSERT INTO public.payment (
    order_id, transaction_id, amount, payment_method, payment_status, expires_at
  )
  VALUES (
    v_order_id, v_transaction_id, v_total, p_payment_method, 'Pending', v_expires_at
  )
  RETURNING payment_id INTO v_payment_id;

  -- Clear user's persistent cart items on successful order creation
  SELECT cart_id INTO v_cart_id FROM public.cart WHERE user_id = v_user_id;
  IF v_cart_id IS NOT NULL THEN
    DELETE FROM public.cart_item WHERE cart_id = v_cart_id;
  END IF;

  RETURN jsonb_build_object(
    'reused', FALSE,
    'order_id', v_order_id,
    'order_number', v_order_number,
    'order_status', 'Pending',
    'payment_id', v_payment_id,
    'transaction_id', v_transaction_id,
    'payment_method', p_payment_method,
    'payment_status', 'Pending',
    'expires_at', v_expires_at,
    'subtotal', v_subtotal,
    'delivery_fee', v_delivery_fee,
    'tax_amount', v_tax,
    'discount_amount', v_discount,
    'total_amount', v_total
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_atomic(VARCHAR, INT, JSONB, DATE, TIME, TEXT, VARCHAR, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(VARCHAR, INT, JSONB, DATE, TIME, TEXT, VARCHAR, TEXT, JSONB) TO authenticated;

-- 4c. Submit or Re-upload Payment Proof (Orders & Reservations)
CREATE OR REPLACE FUNCTION public.submit_payment_proof(
  p_payment_id INT,
  p_proof_image VARCHAR
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id INT;
  v_payment public.payment%ROWTYPE;
  v_owner_id INT;
  v_parent_status TEXT;
  v_proof TEXT;
BEGIN
  v_user_id := public.current_app_user_id();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '42501';
  END IF;

  v_proof := NULLIF(BTRIM(COALESCE(p_proof_image, '')), '');
  IF v_proof IS NULL THEN
    RAISE EXCEPTION 'Payment proof path is required.' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_payment
  FROM public.payment
  WHERE payment_id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_payment.order_id IS NOT NULL THEN
    SELECT user_id, order_status INTO v_owner_id, v_parent_status
    FROM public.orders WHERE order_id = v_payment.order_id FOR UPDATE;
  ELSE
    SELECT user_id, reservation_status INTO v_owner_id, v_parent_status
    FROM public.reservation WHERE reservation_id = v_payment.reservation_id FOR UPDATE;
  END IF;

  IF v_owner_id <> v_user_id THEN
    RAISE EXCEPTION 'You do not have permission to update this payment.' USING ERRCODE = '42501';
  END IF;

  IF v_parent_status <> 'Pending' THEN
    RAISE EXCEPTION 'This transaction is no longer awaiting payment (%).', v_parent_status USING ERRCODE = 'P0001';
  END IF;

  IF v_payment.payment_status NOT IN ('Pending', 'Rejected') THEN
    RAISE EXCEPTION 'Payment cannot be updated from status %.', v_payment.payment_status USING ERRCODE = 'P0001';
  END IF;

  IF v_payment.payment_status = 'Pending'
     AND v_payment.proof_image IS NULL
     AND v_payment.expires_at IS NOT NULL
     AND v_payment.expires_at < CURRENT_TIMESTAMP THEN
    PERFORM public.expire_payment_if_overdue(v_payment.payment_id);
    RAISE EXCEPTION 'Payment window has expired and the order was cancelled.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.payment
  SET proof_image      = v_proof,
      payment_status   = 'Pending',
      rejection_reason = NULL,
      payment_date     = CURRENT_TIMESTAMP,
      updated_at       = CURRENT_TIMESTAMP
  WHERE payment_id = v_payment.payment_id
  RETURNING * INTO v_payment;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'payment_id', v_payment.payment_id,
    'payment_status', v_payment.payment_status,
    'proof_image', v_payment.proof_image
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_payment_proof(INT, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_payment_proof(INT, VARCHAR) TO authenticated;

-- 4d. Auto-Expire Unpaid Non-COD Payment & Release Made-to-Order Capacity
CREATE OR REPLACE FUNCTION public.expire_payment_if_overdue(
  p_payment_id INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id INT;
  v_is_admin BOOLEAN;
  v_payment public.payment%ROWTYPE;
  v_owner_id INT;
BEGIN
  v_user_id  := public.current_app_user_id();
  v_is_admin := public.is_active_admin();

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_payment
  FROM public.payment
  WHERE payment_id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('expired', FALSE, 'error', 'Payment not found.');
  END IF;

  IF v_payment.order_id IS NOT NULL THEN
    SELECT user_id INTO v_owner_id FROM public.orders WHERE order_id = v_payment.order_id FOR UPDATE;
  ELSE
    SELECT user_id INTO v_owner_id FROM public.reservation WHERE reservation_id = v_payment.reservation_id FOR UPDATE;
  END IF;

  IF NOT v_is_admin AND v_owner_id <> v_user_id THEN
    RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501';
  END IF;

  IF v_payment.payment_status = 'Pending'
     AND v_payment.payment_method <> 'Cash on Delivery'
     AND v_payment.proof_image IS NULL
     AND v_payment.expires_at IS NOT NULL
     AND v_payment.expires_at < CURRENT_TIMESTAMP THEN

    UPDATE public.payment
    SET payment_status = 'Rejected',
        rejection_reason = 'Payment time expired (15 minutes).',
        updated_at = CURRENT_TIMESTAMP
    WHERE payment_id = v_payment.payment_id;

    IF v_payment.order_id IS NOT NULL THEN
      UPDATE public.orders
      SET order_status = 'Cancelled',
          updated_at = CURRENT_TIMESTAMP
      WHERE order_id = v_payment.order_id
        AND order_status = 'Pending';
    ELSIF v_payment.reservation_id IS NOT NULL THEN
      UPDATE public.reservation
      SET reservation_status = 'Cancelled',
          updated_at = CURRENT_TIMESTAMP
      WHERE reservation_id = v_payment.reservation_id
        AND reservation_status = 'Pending';
    END IF;

    RETURN jsonb_build_object('expired', TRUE, 'payment_status', 'Rejected', 'cancelled', TRUE);
  END IF;

  RETURN jsonb_build_object('expired', FALSE, 'payment_status', v_payment.payment_status);
END;
$$;

REVOKE ALL ON FUNCTION public.expire_payment_if_overdue(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.expire_payment_if_overdue(INT) TO authenticated;

-- 4e. Atomic Order Cancellation (Customer: Pending only; Admin: Pending/Paid/Preparing + Refunded if Paid)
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
  v_order public.orders%ROWTYPE;
  v_has_paid BOOLEAN := FALSE;
BEGIN
  v_user_id  := public.current_app_user_id();
  v_is_admin := public.is_active_admin();

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT v_is_admin AND v_order.user_id <> v_user_id THEN
    RAISE EXCEPTION 'You can only cancel your own orders.' USING ERRCODE = '42501';
  END IF;

  IF v_order.order_status IN ('On Delivery', 'Completed', 'Cancelled') THEN
    RAISE EXCEPTION 'Orders in status "%" cannot be cancelled.', v_order.order_status USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.payment
    WHERE order_id = p_order_id AND payment_status = 'Paid'
  ) INTO v_has_paid;

  IF NOT v_is_admin THEN
    IF v_order.order_status <> 'Pending' OR v_has_paid THEN
      RAISE EXCEPTION 'Paid or processing orders can only be cancelled by an administrator.' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.orders
  SET order_status = 'Cancelled',
      updated_at = CURRENT_TIMESTAMP
  WHERE order_id = p_order_id;

  IF v_has_paid THEN
    UPDATE public.payment
    SET payment_status = 'Refunded',
        rejection_reason = COALESCE(NULLIF(BTRIM(COALESCE(p_reason, '')), ''), 'Order cancelled by administrator (Refunded).'),
        updated_at = CURRENT_TIMESTAMP
    WHERE order_id = p_order_id
      AND payment_status = 'Paid';
  ELSE
    UPDATE public.payment
    SET payment_status = 'Rejected',
        rejection_reason = COALESCE(NULLIF(BTRIM(COALESCE(p_reason, '')), ''), 'Order cancelled.'),
        updated_at = CURRENT_TIMESTAMP
    WHERE order_id = p_order_id
      AND payment_status = 'Pending';
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'order_id', p_order_id,
    'order_status', 'Cancelled',
    'payment_status', CASE WHEN v_has_paid THEN 'Refunded' ELSE 'Rejected' END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_order_atomic(INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_order_atomic(INT, TEXT) TO authenticated;

-- 4f. Atomic Reservation Creation RPC (H-2, 07:00-16:00, Max 5/Slot, Active Menu Price, Full Payment)
CREATE OR REPLACE FUNCTION public.create_reservation_atomic(
  p_menu_id INT,
  p_occasion VARCHAR,
  p_event_date DATE,
  p_event_time TIME,
  p_guest_count INT,
  p_special_notes TEXT,
  p_payment_method VARCHAR DEFAULT 'QRIS'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id INT;
  v_menu RECORD;
  v_today_wib DATE;
  v_slot_count INT;
  v_subtotal DECIMAL(12,2);
  v_tax DECIMAL(12,2);
  v_total DECIMAL(12,2);
  v_res_code VARCHAR(30);
  v_res_id INT;
  v_payment_id INT;
  v_trx_id VARCHAR(100);
  v_expires_at TIMESTAMPTZ := CURRENT_TIMESTAMP + INTERVAL '15 minutes';
BEGIN
  v_user_id := public.current_app_user_id();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to book a reservation.' USING ERRCODE = '42501';
  END IF;

  IF p_payment_method NOT IN ('Bank Transfer', 'QRIS') THEN
    RAISE EXCEPTION 'Reservations require Bank Transfer or QRIS full payment.' USING ERRCODE = '22023';
  END IF;

  IF p_event_date IS NULL OR p_event_time IS NULL OR NULLIF(BTRIM(COALESCE(p_occasion, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Event date, time, and occasion are required.' USING ERRCODE = '22023';
  END IF;

  IF p_guest_count IS NULL OR p_guest_count < 1 OR p_guest_count > 1000 THEN
    RAISE EXCEPTION 'Guest count must be between 1 and 1000.' USING ERRCODE = '22023';
  END IF;

  v_today_wib := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jakarta')::date;
  IF p_event_date < (v_today_wib + 2) THEN
    RAISE EXCEPTION 'Reservations must be booked at least 2 days in advance (earliest: %).', (v_today_wib + 2) USING ERRCODE = 'P0001';
  END IF;

  IF p_event_time < TIME '07:00' OR p_event_time > TIME '16:00' THEN
    RAISE EXCEPTION 'Reservation event hours must be between 07:00 and 16:00.' USING ERRCODE = 'P0001';
  END IF;

  SELECT menu_id, menu_name, price, minimum_order, record_status
  INTO v_menu
  FROM public.menu
  WHERE menu_id = p_menu_id;

  IF NOT FOUND OR v_menu.record_status <> 'Active' OR v_menu.price IS NULL OR v_menu.price <= 0 THEN
    RAISE EXCEPTION 'Selected catering package is unavailable.' USING ERRCODE = 'P0001';
  END IF;

  IF p_guest_count < v_menu.minimum_order THEN
    RAISE EXCEPTION 'Package "%" requires a minimum of % guests.', v_menu.menu_name, v_menu.minimum_order USING ERRCODE = 'P0001';
  END IF;

  SELECT COUNT(*)
  INTO v_slot_count
  FROM public.reservation
  WHERE event_date = p_event_date
    AND event_time = p_event_time
    AND reservation_status <> 'Cancelled';

  IF v_slot_count >= 5 THEN
    RAISE EXCEPTION 'This date and time slot is fully booked (maximum 5 events per slot).' USING ERRCODE = 'P0001';
  END IF;

  v_subtotal := ROUND(v_menu.price * p_guest_count, 2);
  v_tax      := ROUND(v_subtotal * 0.10, 0);
  v_total    := v_subtotal + v_tax;

  v_res_code := 'RES-' || TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jakarta', 'YYYYMMDDHH24MISS') || '-' || LPAD(((RANDOM() * 899)::INT + 100)::TEXT, 3, '0');
  v_trx_id   := 'TRX-' || v_res_code;

  INSERT INTO public.reservation (
    reservation_code, user_id, menu_id, occasion, event_date, event_time,
    guest_count, subtotal, tax_amount, total_amount, special_notes, reservation_status
  )
  VALUES (
    v_res_code, v_user_id, v_menu.menu_id, BTRIM(p_occasion), p_event_date, p_event_time,
    p_guest_count, v_subtotal, v_tax, v_total, NULLIF(BTRIM(COALESCE(p_special_notes, '')), ''), 'Pending'
  )
  RETURNING reservation_id INTO v_res_id;

  INSERT INTO public.payment (
    order_id, reservation_id, transaction_id, amount, payment_method, payment_status, expires_at
  )
  VALUES (
    NULL, v_res_id, v_trx_id, v_total, p_payment_method, 'Pending', v_expires_at
  )
  RETURNING payment_id INTO v_payment_id;

  RETURN jsonb_build_object(
    'reservation_id', v_res_id,
    'reservation_code', v_res_code,
    'reservation_status', 'Pending',
    'payment_id', v_payment_id,
    'transaction_id', v_trx_id,
    'payment_method', p_payment_method,
    'payment_status', 'Pending',
    'expires_at', v_expires_at,
    'subtotal', v_subtotal,
    'tax_amount', v_tax,
    'total_amount', v_total
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_reservation_atomic(INT, VARCHAR, DATE, TIME, INT, TEXT, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_reservation_atomic(INT, VARCHAR, DATE, TIME, INT, TEXT, VARCHAR) TO authenticated;

-- 4g. Atomic Reservation Cancellation RPC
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
  v_res public.reservation%ROWTYPE;
  v_has_paid BOOLEAN := FALSE;
BEGIN
  v_user_id  := public.current_app_user_id();
  v_is_admin := public.is_active_admin();

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_res
  FROM public.reservation
  WHERE reservation_id = p_reservation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reservation not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT v_is_admin AND v_res.user_id <> v_user_id THEN
    RAISE EXCEPTION 'You can only cancel your own reservations.' USING ERRCODE = '42501';
  END IF;

  IF v_res.reservation_status IN ('Completed', 'Cancelled') THEN
    RAISE EXCEPTION 'Reservation in status "%" cannot be cancelled.', v_res.reservation_status USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.payment
    WHERE reservation_id = p_reservation_id AND payment_status = 'Paid'
  ) INTO v_has_paid;

  IF NOT v_is_admin AND (v_res.reservation_status <> 'Pending' OR v_has_paid) THEN
    RAISE EXCEPTION 'Confirmed or paid reservations require administrator cancellation.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.reservation
  SET reservation_status = 'Cancelled',
      updated_at = CURRENT_TIMESTAMP
  WHERE reservation_id = p_reservation_id;

  IF v_has_paid THEN
    UPDATE public.payment
    SET payment_status = 'Refunded',
        rejection_reason = 'Reservation cancelled by administrator (Refunded).',
        updated_at = CURRENT_TIMESTAMP
    WHERE reservation_id = p_reservation_id
      AND payment_status = 'Paid';
  ELSE
    UPDATE public.payment
    SET payment_status = 'Rejected',
        rejection_reason = 'Reservation cancelled.',
        updated_at = CURRENT_TIMESTAMP
    WHERE reservation_id = p_reservation_id
      AND payment_status = 'Pending';
  END IF;

  RETURN jsonb_build_object('ok', TRUE, 'reservation_id', p_reservation_id, 'reservation_status', 'Cancelled');
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_reservation_atomic(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_reservation_atomic(INT) TO authenticated;

-- 4h. Payment Paid -> Order Paid / Reservation Confirmed Trigger
CREATE OR REPLACE FUNCTION public.sync_order_on_payment_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.payment_status = 'Paid' AND OLD.payment_status IS DISTINCT FROM 'Paid' THEN
    IF NEW.order_id IS NOT NULL THEN
      UPDATE public.orders
      SET order_status = 'Paid',
          updated_at = CURRENT_TIMESTAMP
      WHERE order_id = NEW.order_id
        AND order_status = 'Pending';
    ELSIF NEW.reservation_id IS NOT NULL THEN
      UPDATE public.reservation
      SET reservation_status = 'Confirmed',
          updated_at = CURRENT_TIMESTAMP
      WHERE reservation_id = NEW.reservation_id
        AND reservation_status = 'Pending';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_order_on_payment_change ON public.payment;
CREATE TRIGGER trg_sync_order_on_payment_change
  AFTER UPDATE OF payment_status ON public.payment
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_order_on_payment_change();

-- 4i. Admin Order Workflow RPC (Enforces Payment Rules, One-Way Transitions & Courier Eligibility)
CREATE OR REPLACE FUNCTION public.admin_update_order_workflow(
  p_order_id INT,
  p_field TEXT,
  p_value TEXT,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_payment public.payment%ROWTYPE;
  v_delivery public.delivery%ROWTYPE;
  v_courier public.users%ROWTYPE;
  v_courier_id INT;
BEGIN
  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'Administrator privileges are required.' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT *
  INTO v_payment
  FROM public.payment
  WHERE order_id = p_order_id
  ORDER BY (CASE WHEN payment_status = 'Paid' THEN 0 ELSE 1 END), payment_id DESC
  LIMIT 1
  FOR UPDATE;

  SELECT *
  INTO v_delivery
  FROM public.delivery
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF p_field = 'payment_status' THEN
    IF v_payment.payment_id IS NULL THEN
      RAISE EXCEPTION 'No payment record found for this order.' USING ERRCODE = 'P0002';
    END IF;

    IF p_value NOT IN ('Pending', 'Paid', 'Rejected', 'Refunded') THEN
      RAISE EXCEPTION 'Invalid payment status: %', p_value USING ERRCODE = '22023';
    END IF;

    IF v_order.order_status = 'Cancelled' AND p_value = 'Paid' THEN
      RAISE EXCEPTION 'Cannot mark a cancelled order as Paid.' USING ERRCODE = 'P0001';
    END IF;

    IF v_payment.payment_status = 'Pending' AND p_value NOT IN ('Paid', 'Rejected', 'Pending') THEN
      RAISE EXCEPTION 'Pending payment can only become Paid or Rejected.' USING ERRCODE = 'P0001';
    ELSIF v_payment.payment_status = 'Rejected' AND p_value <> 'Paid' AND p_value <> 'Rejected' THEN
      RAISE EXCEPTION 'Rejected payment can only be approved to Paid or await proof re-upload.' USING ERRCODE = 'P0001';
    ELSIF v_payment.payment_status = 'Paid' AND p_value <> 'Refunded' AND p_value <> 'Paid' THEN
      RAISE EXCEPTION 'Paid payment can only transition to Refunded upon order cancellation.' USING ERRCODE = 'P0001';
    ELSIF v_payment.payment_status = 'Refunded' AND p_value <> 'Refunded' THEN
      RAISE EXCEPTION 'Refunded payments cannot be reverted.' USING ERRCODE = 'P0001';
    END IF;

    IF p_value = 'Refunded' THEN
      RETURN public.cancel_order_atomic(p_order_id, p_reason);
    END IF;

    UPDATE public.payment
    SET payment_status   = p_value,
        rejection_reason = CASE WHEN p_value = 'Rejected' THEN COALESCE(NULLIF(BTRIM(COALESCE(p_reason, '')), ''), 'Payment proof rejected by admin.') ELSE NULL END,
        updated_at       = CURRENT_TIMESTAMP
    WHERE payment_id = v_payment.payment_id
    RETURNING * INTO v_payment;

    -- Refresh v_order in case trigger synced Pending -> Paid
    SELECT * INTO v_order FROM public.orders WHERE order_id = p_order_id;

  ELSIF p_field = 'order_status' THEN
    IF p_value NOT IN ('Pending', 'Paid', 'Preparing', 'On Delivery', 'Completed', 'Cancelled') THEN
      RAISE EXCEPTION 'Invalid order status: %', p_value USING ERRCODE = '22023';
    END IF;

    IF p_value = v_order.order_status THEN
      NULL;
    ELSIF p_value = 'Cancelled' THEN
      RETURN public.cancel_order_atomic(p_order_id, p_reason);
    ELSIF v_order.order_status IN ('Completed', 'Cancelled') THEN
      RAISE EXCEPTION 'Orders in status "%" cannot be changed.', v_order.order_status USING ERRCODE = 'P0001';
    ELSIF p_value = 'Paid' THEN
      IF v_order.order_status <> 'Pending' OR v_payment.payment_status <> 'Paid' THEN
        RAISE EXCEPTION 'Order can only move to Paid once payment is verified as Paid.' USING ERRCODE = 'P0001';
      END IF;
      UPDATE public.orders SET order_status = 'Paid', updated_at = CURRENT_TIMESTAMP WHERE order_id = p_order_id RETURNING * INTO v_order;
    ELSIF p_value = 'Preparing' THEN
      IF v_order.order_status = 'Paid' OR (v_order.order_status = 'Pending' AND v_payment.payment_method = 'Cash on Delivery') THEN
        UPDATE public.orders SET order_status = 'Preparing', updated_at = CURRENT_TIMESTAMP WHERE order_id = p_order_id RETURNING * INTO v_order;
      ELSE
        RAISE EXCEPTION 'Order must be Paid (or Cash on Delivery) before Preparing.' USING ERRCODE = 'P0001';
      END IF;
    ELSIF p_value = 'On Delivery' THEN
      IF v_order.order_status <> 'Preparing' THEN
        RAISE EXCEPTION 'Order must be Preparing before On Delivery.' USING ERRCODE = 'P0001';
      END IF;
      IF v_payment.payment_method <> 'Cash on Delivery' AND v_payment.payment_status <> 'Paid' THEN
        RAISE EXCEPTION 'Non-COD orders must be Paid before delivery.' USING ERRCODE = 'P0001';
      END IF;
      IF v_delivery.delivery_id IS NULL THEN
        RAISE EXCEPTION 'Assign a courier before marking On Delivery.' USING ERRCODE = 'P0001';
      END IF;
      UPDATE public.orders SET order_status = 'On Delivery', updated_at = CURRENT_TIMESTAMP WHERE order_id = p_order_id RETURNING * INTO v_order;
      UPDATE public.delivery
      SET delivery_status = 'Out For Delivery',
          picked_up_at = COALESCE(picked_up_at, GREATEST(assigned_at, CURRENT_TIMESTAMP))
      WHERE delivery_id = v_delivery.delivery_id AND delivery_status = 'Pending'
      RETURNING * INTO v_delivery;
    ELSIF p_value = 'Completed' THEN
      IF v_order.order_status <> 'On Delivery' THEN
        RAISE EXCEPTION 'Order must be On Delivery before Completed.' USING ERRCODE = 'P0001';
      END IF;
      IF v_payment.payment_method = 'Cash on Delivery' AND v_payment.payment_status = 'Pending' THEN
        UPDATE public.payment SET payment_status = 'Paid', updated_at = CURRENT_TIMESTAMP WHERE payment_id = v_payment.payment_id RETURNING * INTO v_payment;
      END IF;
      IF v_delivery.delivery_id IS NOT NULL AND v_delivery.delivery_status <> 'Delivered' THEN
        UPDATE public.delivery
        SET picked_up_at = COALESCE(picked_up_at, GREATEST(assigned_at, CURRENT_TIMESTAMP)),
            delivered_at = GREATEST(COALESCE(picked_up_at, assigned_at), CURRENT_TIMESTAMP),
            delivery_status = 'Delivered'
        WHERE delivery_id = v_delivery.delivery_id
        RETURNING * INTO v_delivery;
      END IF;
      UPDATE public.orders SET order_status = 'Completed', updated_at = CURRENT_TIMESTAMP WHERE order_id = p_order_id RETURNING * INTO v_order;
    ELSE
      RAISE EXCEPTION 'Unsupported status transition from % to %.', v_order.order_status, p_value USING ERRCODE = 'P0001';
    END IF;

  ELSIF p_field = 'courier' THEN
    IF v_order.order_status IN ('Completed', 'Cancelled') THEN
      RAISE EXCEPTION 'Cannot assign courier to a % order.', v_order.order_status USING ERRCODE = 'P0001';
    END IF;

    IF v_delivery.delivery_id IS NOT NULL AND v_delivery.delivery_status <> 'Pending' THEN
      RAISE EXCEPTION 'Cannot reassign courier after pickup (%).', v_delivery.delivery_status USING ERRCODE = 'P0001';
    END IF;

    IF p_value IS NULL OR BTRIM(p_value) = '' OR LOWER(BTRIM(p_value)) = 'unassigned' THEN
      IF v_delivery.delivery_id IS NOT NULL THEN
        DELETE FROM public.delivery WHERE delivery_id = v_delivery.delivery_id;
        v_delivery := NULL;
      END IF;
      RETURN jsonb_build_object(
        'ok', TRUE,
        'order_id', v_order.order_id,
        'order_status', v_order.order_status,
        'payment_status', v_payment.payment_status,
        'delivery_id', NULL,
        'courier_id', NULL,
        'courier_name', 'Unassigned'
      );
    END IF;

    IF v_payment.payment_method <> 'Cash on Delivery' AND v_payment.payment_status <> 'Paid' THEN
      RAISE EXCEPTION 'Courier assignment is blocked until non-COD payment is verified Paid.' USING ERRCODE = 'P0001';
    END IF;

    IF p_value ~ '^\d+$' THEN
      SELECT * INTO v_courier
      FROM public.users
      WHERE user_id = p_value::INT
        AND user_role = 'Courier'
        AND record_status = 'Active';
    ELSE
      SELECT * INTO v_courier
      FROM public.users
      WHERE LOWER(user_name) = LOWER(BTRIM(p_value))
        AND user_role = 'Courier'
        AND record_status = 'Active'
      LIMIT 1;
    END IF;

    IF NOT FOUND OR v_courier.user_id IS NULL THEN
      RAISE EXCEPTION 'Active courier account not found.' USING ERRCODE = 'P0002';
    END IF;

    v_courier_id := v_courier.user_id;

    INSERT INTO public.delivery (order_id, user_id, assigned_at, delivery_status, delivery_notes)
    VALUES (p_order_id, v_courier_id, CURRENT_TIMESTAMP, 'Pending', v_order.order_notes)
    ON CONFLICT (order_id) DO UPDATE
      SET user_id = EXCLUDED.user_id,
          assigned_at = CURRENT_TIMESTAMP
    RETURNING * INTO v_delivery;

    RETURN jsonb_build_object(
      'ok', TRUE,
      'order_id', v_order.order_id,
      'order_status', v_order.order_status,
      'payment_status', v_payment.payment_status,
      'delivery_id', v_delivery.delivery_id,
      'courier_id', v_courier.user_id,
      'courier_name', v_courier.user_name
    );
  ELSE
    RAISE EXCEPTION 'Unsupported workflow field: %', p_field USING ERRCODE = '22023';
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'order_id', v_order.order_id,
    'order_status', v_order.order_status,
    'payment_status', v_payment.payment_status,
    'delivery_id', v_delivery.delivery_id,
    'courier_id', v_delivery.user_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_order_workflow(INT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_order_workflow(INT, TEXT, TEXT, TEXT) TO authenticated;

-- 4j. Courier Delivery Update RPC (Server Timestamps + Syncs Orders Completed + COD Paid)
CREATE OR REPLACE FUNCTION public.courier_update_delivery_status(
  p_delivery_id INT,
  p_next_status TEXT,
  p_proof_image VARCHAR DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_courier_id INT;
  v_delivery public.delivery%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_payment public.payment%ROWTYPE;
  v_now TIMESTAMP := CURRENT_TIMESTAMP;
  v_proof TEXT;
BEGIN
  IF NOT public.is_active_courier() THEN
    RAISE EXCEPTION 'Active courier privileges are required.' USING ERRCODE = '42501';
  END IF;

  v_courier_id := public.current_app_user_id();

  SELECT *
  INTO v_delivery
  FROM public.delivery
  WHERE delivery_id = p_delivery_id
    AND user_id = v_courier_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery assignment not found for your courier account.' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders
  WHERE order_id = v_delivery.order_id
  FOR UPDATE;

  SELECT *
  INTO v_payment
  FROM public.payment
  WHERE order_id = v_delivery.order_id
  ORDER BY (CASE WHEN payment_status = 'Paid' THEN 0 ELSE 1 END), payment_id DESC
  LIMIT 1
  FOR UPDATE;

  IF v_order.order_status IN ('Cancelled', 'Completed') THEN
    RAISE EXCEPTION 'Delivery cannot be updated for a % order.', v_order.order_status USING ERRCODE = 'P0001';
  END IF;

  IF v_payment.payment_method <> 'Cash on Delivery' AND v_payment.payment_status <> 'Paid' THEN
    RAISE EXCEPTION 'Cannot deliver unpaid non-COD order.' USING ERRCODE = 'P0001';
  END IF;

  IF p_next_status = 'Out For Delivery' THEN
    IF v_delivery.delivery_status <> 'Pending' THEN
      RAISE EXCEPTION 'Only Pending deliveries can be started (current: %).', v_delivery.delivery_status USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.delivery
    SET delivery_status = 'Out For Delivery',
        picked_up_at = GREATEST(assigned_at, v_now),
        delivery_notes = COALESCE(NULLIF(BTRIM(COALESCE(p_notes, '')), ''), delivery_notes)
    WHERE delivery_id = v_delivery.delivery_id
    RETURNING * INTO v_delivery;

    UPDATE public.orders
    SET order_status = 'On Delivery',
        updated_at = CURRENT_TIMESTAMP
    WHERE order_id = v_order.order_id
      AND order_status IN ('Paid', 'Preparing', 'Pending')
    RETURNING * INTO v_order;

  ELSIF p_next_status = 'Delivered' THEN
    IF v_delivery.delivery_status <> 'Out For Delivery' THEN
      RAISE EXCEPTION 'Delivery must be Out For Delivery before marking Delivered.' USING ERRCODE = 'P0001';
    END IF;

    v_proof := NULLIF(BTRIM(COALESCE(p_proof_image, '')), '');
    IF v_proof IS NULL THEN
      RAISE EXCEPTION 'Proof of delivery photo is required to complete delivery.' USING ERRCODE = '22023';
    END IF;

    UPDATE public.delivery
    SET delivery_status = 'Delivered',
        picked_up_at = COALESCE(picked_up_at, GREATEST(assigned_at, v_now)),
        delivered_at = GREATEST(COALESCE(picked_up_at, assigned_at), v_now),
        proof_image = v_proof,
        delivery_notes = COALESCE(NULLIF(BTRIM(COALESCE(p_notes, '')), ''), delivery_notes)
    WHERE delivery_id = v_delivery.delivery_id
    RETURNING * INTO v_delivery;

    UPDATE public.orders
    SET order_status = 'Completed',
        updated_at = CURRENT_TIMESTAMP
    WHERE order_id = v_order.order_id
    RETURNING * INTO v_order;

    IF v_payment.payment_method = 'Cash on Delivery' AND v_payment.payment_status = 'Pending' THEN
      UPDATE public.payment
      SET payment_status = 'Paid',
          payment_date = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
      WHERE payment_id = v_payment.payment_id
      RETURNING * INTO v_payment;
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid target delivery status: %', p_next_status USING ERRCODE = '22023';
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'delivery_id', v_delivery.delivery_id,
    'delivery_status', v_delivery.delivery_status,
    'order_status', v_order.order_status,
    'payment_status', v_payment.payment_status,
    'picked_up_at', v_delivery.picked_up_at,
    'delivered_at', v_delivery.delivered_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.courier_update_delivery_status(INT, TEXT, VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.courier_update_delivery_status(INT, TEXT, VARCHAR, TEXT) TO authenticated;

COMMIT;
