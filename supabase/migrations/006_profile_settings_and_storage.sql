BEGIN;

-- ============================================================================
-- 1. Address Default Flag (public.address.is_default)
-- ============================================================================
ALTER TABLE public.address
  ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;

WITH first_addresses AS (
  SELECT DISTINCT ON (user_id) address_id, user_id
  FROM public.address
  ORDER BY user_id, address_id ASC
),
users_with_default AS (
  SELECT DISTINCT user_id
  FROM public.address
  WHERE is_default = TRUE
)
UPDATE public.address a
SET is_default = TRUE
FROM first_addresses fa
WHERE a.address_id = fa.address_id
  AND NOT EXISTS (
    SELECT 1
    FROM users_with_default uwd
    WHERE uwd.user_id = a.user_id
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_address_one_default_per_user
  ON public.address (user_id)
  WHERE is_default = TRUE;

-- ============================================================================
-- 2. Single-Row Store Settings Table (public.store_settings)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.store_settings (
  setting_id   SMALLINT      PRIMARY KEY DEFAULT 1 CHECK (setting_id = 1),
  store_name   VARCHAR(150)  NOT NULL DEFAULT 'Mojo Kitchen Catering',
  service_area VARCHAR(150)  NOT NULL DEFAULT 'Malang, East Java',
  tax_rate     NUMERIC(5,2)  NOT NULL DEFAULT 10.00 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  delivery_fee NUMERIC(12,2) NOT NULL DEFAULT 40000.00 CHECK (delivery_fee >= 0),
  updated_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO public.store_settings (setting_id, store_name, service_area, tax_rate, delivery_fee)
VALUES (1, 'Mojo Kitchen Catering', 'Malang, East Java', 10.00, 40000.00)
ON CONFLICT (setting_id) DO NOTHING;

DROP TRIGGER IF EXISTS trg_store_settings_updated_at ON public.store_settings;
CREATE TRIGGER trg_store_settings_updated_at
  BEFORE UPDATE ON public.store_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.store_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.store_settings TO anon, authenticated;
GRANT INSERT, UPDATE ON TABLE public.store_settings TO authenticated;

DROP POLICY IF EXISTS "Public can read store settings" ON public.store_settings;
CREATE POLICY "Public can read store settings"
  ON public.store_settings
  FOR SELECT
  TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "Admins can manage store settings" ON public.store_settings;
CREATE POLICY "Admins can manage store settings"
  ON public.store_settings
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- ============================================================================
-- 3. Optional Supabase Storage Bucket & Policies for Menu Images
-- ============================================================================
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'menu-images',
      'menu-images',
      TRUE,
      5242880,
      ARRAY['image/jpeg', 'image/png', 'image/webp']
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;
END;
$$;

DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Public can view menu images" ON storage.objects;
    CREATE POLICY "Public can view menu images"
      ON storage.objects
      FOR SELECT
      TO anon, authenticated
      USING (bucket_id = 'menu-images');

    DROP POLICY IF EXISTS "Admins can upload menu images" ON storage.objects;
    CREATE POLICY "Admins can upload menu images"
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (bucket_id = 'menu-images' AND public.is_active_admin());

    DROP POLICY IF EXISTS "Admins can update menu images" ON storage.objects;
    CREATE POLICY "Admins can update menu images"
      ON storage.objects
      FOR UPDATE
      TO authenticated
      USING (bucket_id = 'menu-images' AND public.is_active_admin())
      WITH CHECK (bucket_id = 'menu-images' AND public.is_active_admin());

    DROP POLICY IF EXISTS "Admins can delete menu images" ON storage.objects;
    CREATE POLICY "Admins can delete menu images"
      ON storage.objects
      FOR DELETE
      TO authenticated
      USING (bucket_id = 'menu-images' AND public.is_active_admin());
  END IF;
END;
$$;

COMMIT;
