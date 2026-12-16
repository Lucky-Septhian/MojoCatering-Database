BEGIN;

-- ============================================================================
-- 007: Break Mutual Cross-Table RLS Recursion (42P17) Using SECURITY DEFINER Helpers
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_order_owner(p_order_id INT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.orders o
    WHERE o.order_id = p_order_id
      AND o.user_id = public.current_app_user_id()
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
    SELECT 1
    FROM public.orders o
    WHERE o.order_id = p_order_id
      AND o.user_id = public.current_app_user_id()
      AND o.order_status = 'Pending'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_assigned_courier_for_order(p_order_id INT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_active_courier()
    AND EXISTS (
      SELECT 1
      FROM public.delivery d
      WHERE d.order_id = p_order_id
        AND d.user_id = public.current_app_user_id()
    );
$$;

CREATE OR REPLACE FUNCTION public.is_courier_customer(p_customer_user_id INT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_active_courier()
    AND EXISTS (
      SELECT 1
      FROM public.orders o
      JOIN public.delivery d ON d.order_id = o.order_id
      WHERE o.user_id = p_customer_user_id
        AND d.user_id = public.current_app_user_id()
    );
$$;

CREATE OR REPLACE FUNCTION public.is_courier_delivery_address(p_address_id INT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_active_courier()
    AND EXISTS (
      SELECT 1
      FROM public.orders o
      JOIN public.delivery d ON d.order_id = o.order_id
      WHERE o.address_id = p_address_id
        AND d.user_id = public.current_app_user_id()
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
    SELECT 1
    FROM public.address a
    WHERE a.address_id = p_address_id
      AND a.user_id = public.current_app_user_id()
      AND a.record_status = 'Active'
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
    SELECT 1
    FROM public.order_item oi
    JOIN public.orders o ON o.order_id = oi.order_id
    WHERE oi.menu_id = p_menu_id
      AND (
        o.user_id = public.current_app_user_id()
        OR EXISTS (
          SELECT 1
          FROM public.delivery d
          WHERE d.order_id = o.order_id
            AND d.user_id = public.current_app_user_id()
        )
      )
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
    SELECT 1
    FROM public.reservation r
    WHERE r.reservation_id = p_reservation_id
      AND r.user_id = public.current_app_user_id()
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

-- Replace cross-table RLS policies with non-recursive SECURITY DEFINER helpers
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

DROP POLICY IF EXISTS "Users can read own payments" ON public.payment;
CREATE POLICY "Users can read own payments"
  ON public.payment
  FOR SELECT
  TO authenticated
  USING (
    (payment.order_id IS NOT NULL AND public.is_order_owner(payment.order_id))
    OR (payment.reservation_id IS NOT NULL AND public.is_reservation_owner(payment.reservation_id))
  );

DROP POLICY IF EXISTS "Authenticated can read menus in own or assigned orders" ON public.menu;
CREATE POLICY "Authenticated can read menus in own or assigned orders"
  ON public.menu
  FOR SELECT
  TO authenticated
  USING (public.can_read_order_menu(menu.menu_id));

COMMIT;
