BEGIN;

CREATE SEQUENCE IF NOT EXISTS public.menu_menu_id_seq;

ALTER TABLE public.menu
  ALTER COLUMN menu_id SET DEFAULT nextval('public.menu_menu_id_seq'::regclass),
  ALTER COLUMN price DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS price_label TEXT;

ALTER SEQUENCE public.menu_menu_id_seq OWNED BY public.menu.menu_id;

UPDATE public.menu
SET record_status = 'Inactive',
    updated_at = CURRENT_TIMESTAMP
WHERE menu_id BETWEEN 1 AND 5;

INSERT INTO public.menu (
  menu_id,
  category_id,
  menu_name,
  description,
  price,
  price_label,
  image,
  stock,
  minimum_order,
  record_status
)
VALUES
  (6, 1, 'Tumpeng Nusantara', 'Traditional Indonesian yellow rice platter with assorted side dishes', 60000.00, 'Start From Rp60.000/Person', '/images/menu-tumpeng-nusantara-78e0a6.png', 20, 1, 'Active'),
  (7, 1, 'Nasi Kuning Box', 'Convenient yellow rice box served with chicken, noodles, egg, and traditional side dishes.', 35000.00, 'Start From Rp35.000/Person', '/images/menu-nasi-kuning-box.png', 100, 1, 'Active'),
  (8, 2, 'Sate Komoh', 'East Java-style beef satay with rich spices and a savory spicy flavor.', NULL, 'Contact for Pricing', '/images/menu-sate-komoh-3ab00e.png', 0, 1, 'Active'),
  (9, 2, 'Ayam Bumbu Rujak', 'Tender chicken cooked in sweet and spicy Indonesian rujak seasoning.', NULL, 'Contact for Pricing', '/images/menu-ayam-bumbu-rujak-311d77.png', 0, 1, 'Active'),
  (10, 3, 'Telur Bali', 'Boiled eggs coated in flavorful spicy balado chili sauce.', NULL, 'Contact for Pricing', '/images/menu-telur-bali-36911b.png', 0, 1, 'Active'),
  (11, 3, 'Tempe Kentang', 'Stir-fried tempeh and potatoes with sweet savory seasoning and a hint of spice.', NULL, 'Contact for Pricing', '/images/menu-tempe-kentang-614bb8.png', 0, 1, 'Active'),
  (12, 3, 'Mie Goreng Jawa', 'Savory stir-fried noodles with delicious traditional Indonesian seasoning.', NULL, 'Contact for Pricing', '/images/menu-mie-goreng-jawa-730acd.png', 0, 1, 'Active'),
  (13, 3, 'Rempela Ati', 'Chicken liver and gizzard cooked with rich traditional spices for a savory taste.', NULL, 'Contact for Pricing', '/images/menu-rempela-ati-4aa25d.png', 0, 1, 'Active'),
  (14, 4, 'Tumpeng Nasi Kuning', 'Fragrant yellow rice served with savory traditional side dishes for festive celebrations.', 150000.00, 'Start From Rp150.000', '/images/menu-tumpeng-nasi-kuning-7a7c79.png', 30, 1, 'Active'),
  (15, 4, 'Galantine', 'Tender seasoned meat served with smooth sauce and vegetables for a hearty heritage dish.', 50000.00, 'Rp50.000', '/images/menu-galantine-6829a7.png', 40, 1, 'Active'),
  (16, 4, 'Pastel Tutup', 'Creamy mashed potato layered over savory filling, baked until golden and comforting.', 30000.00, 'Rp30.000', '/images/menu-pastel-tutup-1776f1.png', 30, 1, 'Active')
ON CONFLICT (menu_id) DO UPDATE
SET category_id = EXCLUDED.category_id,
    menu_name = EXCLUDED.menu_name,
    description = EXCLUDED.description,
    price = EXCLUDED.price,
    price_label = EXCLUDED.price_label,
    image = EXCLUDED.image,
    stock = EXCLUDED.stock,
    minimum_order = EXCLUDED.minimum_order,
    record_status = EXCLUDED.record_status,
    updated_at = CURRENT_TIMESTAMP;

SELECT setval(
  'public.menu_menu_id_seq',
  GREATEST(COALESCE((SELECT MAX(menu_id) FROM public.menu), 0) + 1, 1),
  false
);

COMMIT;
