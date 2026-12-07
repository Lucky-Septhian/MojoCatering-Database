/**
 * Mojo Kitchen Menu Catalog
 * Structured to mirror PostgreSQL `category` and `menu` tables
 * so it can be swapped directly with API responses later.
 */

export const categories = [
  { category_id: 1, slug: 'packages', name: 'Packages' },
  { category_id: 2, slug: 'main-dishes', name: 'Main Dishes' },
  { category_id: 3, slug: 'side-dishes', name: 'Side Dishes' },
  { category_id: 4, slug: 'pre-order', name: 'Special Pre-Order' },
];

export const menus = [
  {
    menu_id: 1,
    category_id: 1,
    category_slug: 'packages',
    category_name: 'Packages',
    name: 'Tumpeng Nusantara',
    description:
      'Traditional Indonesian yellow rice platter with assorted side dishes',
    price: 60000,
    price_label: 'Start From Rp60.000/Person',
    image_url: '/images/menu-tumpeng-nusantara-78e0a6.png',
    is_available: true,
  },
  {
    menu_id: 2,
    category_id: 1,
    category_slug: 'packages',
    category_name: 'Packages',
    name: 'Nasi Kuning Box',
    description:
      'Convenient yellow rice box served with chicken, noodles, egg, and traditional side dishes.',
    price: 35000,
    price_label: 'Start From Rp35.000/Person',
    image_url: '/images/menu-nasi-kuning-box.png',
    is_available: true,
  },
  {
    menu_id: 3,
    category_id: 2,
    category_slug: 'main-dishes',
    category_name: 'Main Dishes',
    name: 'Sate Komoh',
    description:
      'East Java-style beef satay with rich spices and a savory spicy flavor.',
    price: null,
    price_label: 'Contact for Pricing',
    image_url: '/images/menu-sate-komoh-3ab00e.png',
    is_available: true,
  },
  {
    menu_id: 4,
    category_id: 2,
    category_slug: 'main-dishes',
    category_name: 'Main Dishes',
    name: 'Ayam Bumbu Rujak',
    description:
      'Tender chicken cooked in sweet and spicy Indonesian rujak seasoning.',
    price: null,
    price_label: 'Contact for Pricing',
    image_url: '/images/menu-ayam-bumbu-rujak-311d77.png',
    is_available: true,
  },
  {
    menu_id: 5,
    category_id: 3,
    category_slug: 'side-dishes',
    category_name: 'Side Dishes',
    name: 'Telur Bali',
    description: 'Boiled eggs coated in flavorful spicy balado chili sauce.',
    price: null,
    price_label: 'Contact for Pricing',
    image_url: '/images/menu-telur-bali-36911b.png',
    is_available: true,
  },
  {
    menu_id: 6,
    category_id: 3,
    category_slug: 'side-dishes',
    category_name: 'Side Dishes',
    name: 'Tempe Kentang',
    description:
      'Stir-fried tempeh and potatoes with sweet savory seasoning and a hint of spice.',
    price: null,
    price_label: 'Contact for Pricing',
    image_url: '/images/menu-tempe-kentang-614bb8.png',
    is_available: true,
  },
  {
    menu_id: 7,
    category_id: 3,
    category_slug: 'side-dishes',
    category_name: 'Side Dishes',
    name: 'Mie Goreng Jawa',
    description:
      'Savory stir-fried noodles with delicious traditional Indonesian seasoning.',
    price: null,
    price_label: 'Contact for Pricing',
    image_url: '/images/menu-mie-goreng-jawa-730acd.png',
    is_available: true,
  },
  {
    menu_id: 8,
    category_id: 3,
    category_slug: 'side-dishes',
    category_name: 'Side Dishes',
    name: 'Rempela Ati',
    description:
      'Chicken liver and gizzard cooked with rich traditional spices for a savory taste.',
    price: null,
    price_label: 'Contact for Pricing',
    image_url: '/images/menu-rempela-ati-4aa25d.png',
    is_available: true,
  },
  {
    menu_id: 9,
    category_id: 4,
    category_slug: 'pre-order',
    category_name: 'Special Pre-Order',
    name: 'Tumpeng Nasi Kuning',
    description:
      'Fragrant yellow rice served with savory traditional side dishes for festive celebrations.',
    price: 150000,
    price_label: 'Start From Rp150.000',
    image_url: '/images/menu-tumpeng-nasi-kuning-7a7c79.png',
    is_available: true,
  },
  {
    menu_id: 10,
    category_id: 4,
    category_slug: 'pre-order',
    category_name: 'Special Pre-Order',
    name: 'Galantine',
    description:
      'Tender seasoned meat served with smooth sauce and vegetables for a hearty heritage dish.',
    price: 50000,
    price_label: 'Rp50.000',
    image_url: '/images/menu-galantine-6829a7.png',
    is_available: true,
  },
  {
    menu_id: 11,
    category_id: 4,
    category_slug: 'pre-order',
    category_name: 'Special Pre-Order',
    name: 'Pastel Tutup',
    description:
      'Creamy mashed potato layered over savory filling, baked until golden and comforting.',
    price: 30000,
    price_label: 'Rp30.000',
    image_url: '/images/menu-pastel-tutup-1776f1.png',
    is_available: true,
  },
];
