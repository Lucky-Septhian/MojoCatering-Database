BEGIN;

DO $$
DECLARE
  table_name TEXT;
  column_name TEXT;
  sequence_name TEXT;
  next_id BIGINT;
BEGIN
  FOR table_name, column_name IN
    SELECT * FROM (VALUES
      ('category', 'category_id'),
      ('menu', 'menu_id'),
      ('address', 'address_id'),
      ('coupon', 'coupon_id'),
      ('orders', 'order_id'),
      ('order_item', 'order_item_id'),
      ('payment', 'payment_id'),
      ('delivery', 'delivery_id'),
      ('cart', 'cart_id'),
      ('cart_item', 'cart_item_id'),
      ('review', 'review_id'),
      ('reservation', 'reservation_id')
    ) AS ids(table_name, column_name)
  LOOP
    sequence_name := table_name || '_' || column_name || '_seq';
    EXECUTE format('CREATE SEQUENCE IF NOT EXISTS public.%I', sequence_name);
    EXECUTE format(
      'ALTER TABLE public.%I ALTER COLUMN %I SET DEFAULT nextval(%L::regclass)',
      table_name,
      column_name,
      'public.' || sequence_name
    );
    EXECUTE format('ALTER SEQUENCE public.%I OWNED BY public.%I.%I', sequence_name, table_name, column_name);
    EXECUTE format('SELECT COALESCE(MAX(%I), 0) + 1 FROM public.%I', column_name, table_name)
      INTO next_id;
    PERFORM setval(('public.' || sequence_name)::regclass, next_id, false);
  END LOOP;
END;
$$;

COMMIT;
