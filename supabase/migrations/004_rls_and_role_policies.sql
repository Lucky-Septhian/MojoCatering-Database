BEGIN;

-- ============================================================================
-- 1. Fix Auth Signup Trigger (handle_new_auth_user)
--    Safely links pre-seeded Customer rows without auth_user_id and never
--    auto-links Admin/Courier rows by email to prevent privilege escalation.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  profile_name TEXT;
  linked_user_id INT;
BEGIN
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

  IF linked_user_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.users (
    user_name,
    email,
    password_hash,
    user_role,
    record_status,
    auth_user_id
  )
  VALUES (
    profile_name,
    NEW.email,
    NULL,
    'Customer',
    'Active',
    NEW.id
  )
  ON CONFLICT (auth_user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 2. SECURITY DEFINER Role & Identity Helpers (Avoid RLS Self-Recursion)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.user_id
  FROM public.users u
  WHERE u.auth_user_id = (SELECT auth.uid())
    AND u.record_status = 'Active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_app_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.user_role::TEXT
  FROM public.users u
  WHERE u.auth_user_id = (SELECT auth.uid())
    AND u.record_status = 'Active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(public.current_app_user_role() = 'Admin', FALSE);
$$;

CREATE OR REPLACE FUNCTION public.is_active_courier()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(public.current_app_user_role() = 'Courier', FALSE);
$$;

REVOKE ALL ON FUNCTION public.current_app_user_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_app_user_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_active_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_active_courier() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_app_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_courier() TO authenticated;

-- Admin-only RPC to modify user role or record_status safely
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

  UPDATE public.users
  SET user_role = p_user_role,
      record_status = p_record_status,
      updated_at = CURRENT_TIMESTAMP
  WHERE user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_user_access(INT, VARCHAR, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_user_access(INT, VARCHAR, VARCHAR) TO authenticated;

-- ============================================================================
-- 3. Sequence Grants
-- ============================================================================
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- ============================================================================
-- 4. RLS Policies for public.users
-- ============================================================================
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.users FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.users TO authenticated;
GRANT UPDATE (user_name, phone) ON TABLE public.users TO authenticated;

DROP POLICY IF EXISTS "Users can read own profile" ON public.users;
CREATE POLICY "Users can read own profile"
  ON public.users
  FOR SELECT
  TO authenticated
  USING (auth_user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Admins can read all users" ON public.users;
CREATE POLICY "Admins can read all users"
  ON public.users
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "Couriers can read assigned order customers" ON public.users;
CREATE POLICY "Couriers can read assigned order customers"
  ON public.users
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_courier()
    AND EXISTS (
      SELECT 1
      FROM public.orders o
      JOIN public.delivery d ON d.order_id = o.order_id
      WHERE o.user_id = users.user_id
        AND d.user_id = public.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS "Users can update own profile" ON public.users;
CREATE POLICY "Users can update own profile"
  ON public.users
  FOR UPDATE
  TO authenticated
  USING (auth_user_id = (SELECT auth.uid()) AND record_status = 'Active')
  WITH CHECK (auth_user_id = (SELECT auth.uid()) AND record_status = 'Active');

-- ============================================================================
-- 5. RLS Policies for category & menu (Public active catalog, Admin full CRUD)
-- ============================================================================
ALTER TABLE public.category ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.category FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.category TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.category TO authenticated;

DROP POLICY IF EXISTS "Public can read active categories" ON public.category;
CREATE POLICY "Public can read active categories"
  ON public.category
  FOR SELECT
  TO anon, authenticated
  USING (record_status = 'Active' OR public.is_active_admin());

DROP POLICY IF EXISTS "Admins can manage categories" ON public.category;
CREATE POLICY "Admins can manage categories"
  ON public.category
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

ALTER TABLE public.menu ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.menu FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.menu TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.menu TO authenticated;

DROP POLICY IF EXISTS "Public can read active menus" ON public.menu;
CREATE POLICY "Public can read active menus"
  ON public.menu
  FOR SELECT
  TO anon, authenticated
  USING (record_status = 'Active' OR public.is_active_admin());

DROP POLICY IF EXISTS "Admins can manage menus" ON public.menu;
CREATE POLICY "Admins can manage menus"
  ON public.menu
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- ============================================================================
-- 6. RLS Policies for address
-- ============================================================================
ALTER TABLE public.address ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.address FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.address TO authenticated;

DROP POLICY IF EXISTS "Users can manage own addresses" ON public.address;
CREATE POLICY "Users can manage own addresses"
  ON public.address
  FOR ALL
  TO authenticated
  USING (user_id = public.current_app_user_id())
  WITH CHECK (user_id = public.current_app_user_id());

DROP POLICY IF EXISTS "Admins can read all addresses" ON public.address;
CREATE POLICY "Admins can read all addresses"
  ON public.address
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "Couriers can read assigned delivery addresses" ON public.address;
CREATE POLICY "Couriers can read assigned delivery addresses"
  ON public.address
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_courier()
    AND EXISTS (
      SELECT 1
      FROM public.orders o
      JOIN public.delivery d ON d.order_id = o.order_id
      WHERE o.address_id = address.address_id
        AND d.user_id = public.current_app_user_id()
    )
  );

-- ============================================================================
-- 7. RLS Policies for coupon
-- ============================================================================
ALTER TABLE public.coupon ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.coupon FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.coupon TO authenticated;

DROP POLICY IF EXISTS "Authenticated users can read active coupons" ON public.coupon;
CREATE POLICY "Authenticated users can read active coupons"
  ON public.coupon
  FOR SELECT
  TO authenticated
  USING (
    (record_status = 'Active' AND CURRENT_TIMESTAMP BETWEEN start_date AND end_date)
    OR public.is_active_admin()
  );

DROP POLICY IF EXISTS "Admins can manage coupons" ON public.coupon;
CREATE POLICY "Admins can manage coupons"
  ON public.coupon
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- ============================================================================
-- 8. RLS Policies for orders & order_item
-- ============================================================================
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.orders FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.orders TO authenticated;

DROP POLICY IF EXISTS "Users can read own orders" ON public.orders;
CREATE POLICY "Users can read own orders"
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (user_id = public.current_app_user_id());

DROP POLICY IF EXISTS "Users can create own pending orders" ON public.orders;
CREATE POLICY "Users can create own pending orders"
  ON public.orders
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = public.current_app_user_id()
    AND order_status = 'Pending'
  );

DROP POLICY IF EXISTS "Couriers can read assigned orders" ON public.orders;
CREATE POLICY "Couriers can read assigned orders"
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_courier()
    AND EXISTS (
      SELECT 1
      FROM public.delivery d
      WHERE d.order_id = orders.order_id
        AND d.user_id = public.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS "Admins can read and update all orders" ON public.orders;
CREATE POLICY "Admins can read and update all orders"
  ON public.orders
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

ALTER TABLE public.order_item ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_item FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.order_item TO authenticated;

DROP POLICY IF EXISTS "Users can read own order items" ON public.order_item;
CREATE POLICY "Users can read own order items"
  ON public.order_item
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.order_id = order_item.order_id
        AND o.user_id = public.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS "Users can insert own order items" ON public.order_item;
CREATE POLICY "Users can insert own order items"
  ON public.order_item
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.order_id = order_item.order_id
        AND o.user_id = public.current_app_user_id()
        AND o.order_status = 'Pending'
    )
  );

DROP POLICY IF EXISTS "Couriers can read assigned order items" ON public.order_item;
CREATE POLICY "Couriers can read assigned order items"
  ON public.order_item
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_courier()
    AND EXISTS (
      SELECT 1
      FROM public.delivery d
      WHERE d.order_id = order_item.order_id
        AND d.user_id = public.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS "Admins can read all order items" ON public.order_item;
CREATE POLICY "Admins can read all order items"
  ON public.order_item
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

-- ============================================================================
-- 9. RLS Policies for payment (Customers cannot self-approve to Paid)
-- ============================================================================
ALTER TABLE public.payment ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payment FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.payment TO authenticated;

DROP POLICY IF EXISTS "Users can read own payments" ON public.payment;
CREATE POLICY "Users can read own payments"
  ON public.payment
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.order_id = payment.order_id
        AND o.user_id = public.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS "Users can create own pending payments" ON public.payment;
CREATE POLICY "Users can create own pending payments"
  ON public.payment
  FOR INSERT
  TO authenticated
  WITH CHECK (
    payment_status = 'Pending'
    AND EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.order_id = payment.order_id
        AND o.user_id = public.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS "Users can attach proof to own pending payments" ON public.payment;
CREATE POLICY "Users can attach proof to own pending payments"
  ON public.payment
  FOR UPDATE
  TO authenticated
  USING (
    payment_status = 'Pending'
    AND EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.order_id = payment.order_id
        AND o.user_id = public.current_app_user_id()
    )
  )
  WITH CHECK (
    payment_status = 'Pending'
    AND EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.order_id = payment.order_id
        AND o.user_id = public.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS "Admins can manage all payments" ON public.payment;
CREATE POLICY "Admins can manage all payments"
  ON public.payment
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- ============================================================================
-- 10. RLS Policies for delivery
-- ============================================================================
ALTER TABLE public.delivery ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.delivery FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.delivery TO authenticated;

DROP POLICY IF EXISTS "Users can read own order deliveries" ON public.delivery;
CREATE POLICY "Users can read own order deliveries"
  ON public.delivery
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.order_id = delivery.order_id
        AND o.user_id = public.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS "Couriers can read own deliveries" ON public.delivery;
CREATE POLICY "Couriers can read own deliveries"
  ON public.delivery
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_courier()
    AND user_id = public.current_app_user_id()
  );

DROP POLICY IF EXISTS "Couriers can update own deliveries" ON public.delivery;
CREATE POLICY "Couriers can update own deliveries"
  ON public.delivery
  FOR UPDATE
  TO authenticated
  USING (
    public.is_active_courier()
    AND user_id = public.current_app_user_id()
  )
  WITH CHECK (
    public.is_active_courier()
    AND user_id = public.current_app_user_id()
  );

DROP POLICY IF EXISTS "Admins can manage all deliveries" ON public.delivery;
CREATE POLICY "Admins can manage all deliveries"
  ON public.delivery
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- ============================================================================
-- 11. RLS Policies for cart & cart_item
-- ============================================================================
ALTER TABLE public.cart ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cart FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.cart TO authenticated;

DROP POLICY IF EXISTS "Users can manage own cart" ON public.cart;
CREATE POLICY "Users can manage own cart"
  ON public.cart
  FOR ALL
  TO authenticated
  USING (user_id = public.current_app_user_id())
  WITH CHECK (user_id = public.current_app_user_id());

DROP POLICY IF EXISTS "Admins can read all carts" ON public.cart;
CREATE POLICY "Admins can read all carts"
  ON public.cart
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

ALTER TABLE public.cart_item ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cart_item FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.cart_item TO authenticated;

DROP POLICY IF EXISTS "Users can manage own cart items" ON public.cart_item;
CREATE POLICY "Users can manage own cart items"
  ON public.cart_item
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.cart c
      WHERE c.cart_id = cart_item.cart_id
        AND c.user_id = public.current_app_user_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.cart c
      WHERE c.cart_id = cart_item.cart_id
        AND c.user_id = public.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS "Admins can read all cart items" ON public.cart_item;
CREATE POLICY "Admins can read all cart items"
  ON public.cart_item
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

-- ============================================================================
-- 12. RLS Policies for review & Safe Public View v_public_reviews
-- ============================================================================
ALTER TABLE public.review ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.review FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.review TO authenticated;

DROP POLICY IF EXISTS "Authenticated users can read reviews" ON public.review;
CREATE POLICY "Authenticated users can read reviews"
  ON public.review
  FOR SELECT
  TO authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "Users can create review for own completed order" ON public.review;
CREATE POLICY "Users can create review for own completed order"
  ON public.review
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.order_id = review.order_id
        AND o.user_id = public.current_app_user_id()
        AND o.order_status = 'Completed'
    )
  );

DROP POLICY IF EXISTS "Users can update own review" ON public.review;
CREATE POLICY "Users can update own review"
  ON public.review
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.order_id = review.order_id
        AND o.user_id = public.current_app_user_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.order_id = review.order_id
        AND o.user_id = public.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS "Admins can manage all reviews" ON public.review;
CREATE POLICY "Admins can manage all reviews"
  ON public.review
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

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
JOIN public.users u ON u.user_id = o.user_id;

REVOKE ALL ON public.v_public_reviews FROM PUBLIC;
GRANT SELECT ON public.v_public_reviews TO anon, authenticated;

-- ============================================================================
-- 13. RLS Policies for reservation
-- ============================================================================
ALTER TABLE public.reservation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reservation FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.reservation TO authenticated;

DROP POLICY IF EXISTS "Users can read own reservations" ON public.reservation;
CREATE POLICY "Users can read own reservations"
  ON public.reservation
  FOR SELECT
  TO authenticated
  USING (user_id = public.current_app_user_id());

DROP POLICY IF EXISTS "Users can create own pending reservations" ON public.reservation;
CREATE POLICY "Users can create own pending reservations"
  ON public.reservation
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = public.current_app_user_id()
    AND reservation_status = 'Pending'
  );

DROP POLICY IF EXISTS "Users can cancel own pending reservations" ON public.reservation;
CREATE POLICY "Users can cancel own pending reservations"
  ON public.reservation
  FOR UPDATE
  TO authenticated
  USING (
    user_id = public.current_app_user_id()
    AND reservation_status = 'Pending'
  )
  WITH CHECK (
    user_id = public.current_app_user_id()
    AND reservation_status = 'Cancelled'
  );

DROP POLICY IF EXISTS "Admins can manage all reservations" ON public.reservation;
CREATE POLICY "Admins can manage all reservations"
  ON public.reservation
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- ============================================================================
-- 14. Lock Down Analytics Views to Security Invoker
-- ============================================================================
ALTER VIEW public.v_ringkasan_pesanan SET (security_invoker = true);
ALTER VIEW public.v_penjualan_menu SET (security_invoker = true);

REVOKE ALL ON public.v_ringkasan_pesanan, public.v_penjualan_menu FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_ringkasan_pesanan, public.v_penjualan_menu TO authenticated;

-- ============================================================================
-- 15. Server-Side Submission Rate Limiting Trigger (Orders & Reservations)
-- ============================================================================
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

  IF TG_TABLE_NAME = 'orders' THEN
    SELECT COUNT(*) INTO recent_count
    FROM public.orders
    WHERE user_id = NEW.user_id
      AND created_at >= (CURRENT_TIMESTAMP - INTERVAL '10 minutes');
  ELSIF TG_TABLE_NAME = 'reservation' THEN
    SELECT COUNT(*) INTO recent_count
    FROM public.reservation
    WHERE user_id = NEW.user_id
      AND created_at >= (CURRENT_TIMESTAMP - INTERVAL '10 minutes');
  ELSE
    recent_count := 0;
  END IF;

  IF recent_count >= 5 THEN
    RAISE EXCEPTION 'Too many requests. Please wait a few minutes before submitting again.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_submission_rate_limit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_orders_rate_limit ON public.orders;
CREATE TRIGGER trg_orders_rate_limit
  BEFORE INSERT ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_submission_rate_limit();

DROP TRIGGER IF EXISTS trg_reservation_rate_limit ON public.reservation;
CREATE TRIGGER trg_reservation_rate_limit
  BEFORE INSERT ON public.reservation
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_submission_rate_limit();

COMMIT;
