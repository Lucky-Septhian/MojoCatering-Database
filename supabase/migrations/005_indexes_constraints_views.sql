BEGIN;

-- ============================================================================
-- 1. Foreign Key & Filter Indexes
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_menu_category_id ON public.menu (category_id);
CREATE INDEX IF NOT EXISTS idx_menu_record_status ON public.menu (record_status);

CREATE INDEX IF NOT EXISTS idx_address_user_id ON public.address (user_id);

CREATE INDEX IF NOT EXISTS idx_orders_user_id ON public.orders (user_id);
CREATE INDEX IF NOT EXISTS idx_orders_address_id ON public.orders (address_id);
CREATE INDEX IF NOT EXISTS idx_orders_coupon_id ON public.orders (coupon_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders (order_status);
CREATE INDEX IF NOT EXISTS idx_orders_date ON public.orders (order_date DESC);

CREATE INDEX IF NOT EXISTS idx_order_item_order_id ON public.order_item (order_id);
CREATE INDEX IF NOT EXISTS idx_order_item_menu_id ON public.order_item (menu_id);

CREATE INDEX IF NOT EXISTS idx_payment_order_id ON public.payment (order_id);
CREATE INDEX IF NOT EXISTS idx_payment_status ON public.payment (payment_status);

CREATE INDEX IF NOT EXISTS idx_delivery_order_id ON public.delivery (order_id);
CREATE INDEX IF NOT EXISTS idx_delivery_user_id ON public.delivery (user_id);

CREATE INDEX IF NOT EXISTS idx_cart_item_cart_id ON public.cart_item (cart_id);
CREATE INDEX IF NOT EXISTS idx_cart_item_menu_id ON public.cart_item (menu_id);

CREATE INDEX IF NOT EXISTS idx_reservation_user_id ON public.reservation (user_id);
CREATE INDEX IF NOT EXISTS idx_reservation_menu_id ON public.reservation (menu_id);
CREATE INDEX IF NOT EXISTS idx_reservation_event_date ON public.reservation (event_date);

-- ============================================================================
-- 2. Integrity Unique Constraints (Safe Deduplication First)
-- ============================================================================
-- Consolidate duplicate (cart_id, menu_id) rows in cart_item before creating unique index
WITH aggregated AS (
  SELECT MIN(cart_item_id) AS keep_id, SUM(quantity) AS total_qty
  FROM public.cart_item
  GROUP BY cart_id, menu_id
  HAVING COUNT(*) > 1
)
UPDATE public.cart_item ci
SET quantity = a.total_qty
FROM aggregated a
WHERE ci.cart_item_id = a.keep_id;

DELETE FROM public.cart_item ci
USING public.cart_item dup
WHERE ci.cart_id = dup.cart_id
  AND ci.menu_id = dup.menu_id
  AND ci.cart_item_id > dup.cart_item_id;

CREATE UNIQUE INDEX IF NOT EXISTS uq_cart_item_cart_menu
  ON public.cart_item (cart_id, menu_id);

-- Keep only the most recent delivery row per order_id before creating unique index
DELETE FROM public.delivery d
USING public.delivery newer
WHERE d.order_id = newer.order_id
  AND d.delivery_id < newer.delivery_id;

CREATE UNIQUE INDEX IF NOT EXISTS uq_delivery_order_id
  ON public.delivery (order_id);

-- Allow at most one Paid payment per order
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_one_paid_per_order
  ON public.payment (order_id)
  WHERE payment_status = 'Paid';

-- ============================================================================
-- 3. Check Constraint Preventing Discount Exceeding Gross Order Total
-- ============================================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'orders_discount_lte_gross_check'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_discount_lte_gross_check
      CHECK (discount_amount <= subtotal + delivery_fee + tax_amount);
  END IF;
END;
$$;

-- ============================================================================
-- 4. Automatic updated_at Trigger Function & Table Triggers
-- ============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_updated_at ON public.users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_category_updated_at ON public.category;
CREATE TRIGGER trg_category_updated_at
  BEFORE UPDATE ON public.category
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_menu_updated_at ON public.menu;
CREATE TRIGGER trg_menu_updated_at
  BEFORE UPDATE ON public.menu
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_cart_updated_at ON public.cart;
CREATE TRIGGER trg_cart_updated_at
  BEFORE UPDATE ON public.cart
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_review_updated_at ON public.review;
CREATE TRIGGER trg_review_updated_at
  BEFORE UPDATE ON public.review
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_reservation_updated_at ON public.reservation;
CREATE TRIGGER trg_reservation_updated_at
  BEFORE UPDATE ON public.reservation
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 5. Recreate Analytics Views Without Fan-Out & Excluding Cancelled Orders
-- ============================================================================
CREATE OR REPLACE VIEW public.v_ringkasan_pesanan
WITH (security_invoker = true) AS
SELECT
  o.order_number,
  o.order_date,
  u.user_name AS nama_pelanggan,
  o.order_status,
  o.subtotal,
  o.delivery_fee,
  o.tax_amount,
  o.discount_amount,
  o.total_amount,
  p.payment_method,
  p.payment_status,
  d.delivery_status
FROM public.orders o
JOIN public.users u ON u.user_id = o.user_id
LEFT JOIN LATERAL (
  SELECT pay.payment_method, pay.payment_status
  FROM public.payment pay
  WHERE pay.order_id = o.order_id
  ORDER BY (pay.payment_status = 'Paid') DESC, pay.payment_date DESC, pay.payment_id DESC
  LIMIT 1
) p ON TRUE
LEFT JOIN LATERAL (
  SELECT del.delivery_status
  FROM public.delivery del
  WHERE del.order_id = o.order_id
  ORDER BY del.assigned_at DESC, del.delivery_id DESC
  LIMIT 1
) d ON TRUE;

CREATE OR REPLACE VIEW public.v_penjualan_menu
WITH (security_invoker = true) AS
SELECT
  m.menu_id,
  m.menu_name,
  c.category_name,
  COALESCE(SUM(oi.quantity), 0) AS total_porsi,
  COALESCE(SUM(oi.subtotal), 0) AS total_pendapatan
FROM public.menu m
JOIN public.category c ON c.category_id = m.category_id
LEFT JOIN (
  public.order_item oi
  JOIN public.orders o
    ON o.order_id = oi.order_id
   AND o.order_status <> 'Cancelled'
   AND EXISTS (
     SELECT 1
     FROM public.payment p
     WHERE p.order_id = o.order_id
       AND p.payment_status = 'Paid'
   )
) ON oi.menu_id = m.menu_id
GROUP BY m.menu_id, m.menu_name, c.category_name;

REVOKE ALL ON public.v_ringkasan_pesanan, public.v_penjualan_menu FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_ringkasan_pesanan, public.v_penjualan_menu TO authenticated;

COMMIT;
