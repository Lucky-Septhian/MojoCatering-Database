import { supabase } from '../lib/supabase.js';
import { safeImageUrl } from '../lib/sanitize.js';

const CATEGORY_SLUGS = {
  Packages: 'packages',
  'Main Dishes': 'main-dishes',
  'Side Dishes': 'side-dishes',
  'Special Pre-Order': 'pre-order',
};

const FALLBACK_IMAGE = '/images/menu-tumpeng-nusantara-78e0a6.png';

function resolveMenuImage(image) {
  if (typeof image !== 'string' || !image.trim()) return FALLBACK_IMAGE;
  const trimmed = image.trim().replace(/\\/g, '/');
  if (trimmed.startsWith('https://')) {
    return safeImageUrl(trimmed, FALLBACK_IMAGE);
  }
  if (trimmed.startsWith('/images/')) {
    return safeImageUrl(trimmed, FALLBACK_IMAGE);
  }
  const filename = trimmed.split('/').pop();
  return filename ? safeImageUrl(`/images/${encodeURIComponent(filename)}`, FALLBACK_IMAGE) : FALLBACK_IMAGE;
}

export async function fetchMenuCatalog() {
  if (!supabase) {
    throw new Error('Supabase belum dikonfigurasi.');
  }

  const [categoriesResult, initialMenusResult] = await Promise.all([
    supabase.from('category').select('category_id, category_name').eq('record_status', 'Active'),
    supabase
      .from('menu')
      .select('menu_id, category_id, menu_name, description, price, price_label, image, stock, minimum_order')
      .eq('record_status', 'Active')
      .order('menu_id'),
  ]);

  if (categoriesResult.error) throw categoriesResult.error;

  const menusResult =
    initialMenusResult.error?.code === '42703'
      ? await supabase
          .from('menu')
          .select('menu_id, category_id, menu_name, description, price, image, stock, minimum_order')
          .eq('record_status', 'Active')
          .order('menu_id')
      : initialMenusResult;
  if (menusResult.error) throw menusResult.error;

  const categoryById = new Map(
    (categoriesResult.data || []).map((category) => [
      category.category_id,
      {
        category_id: category.category_id,
        name: category.category_name,
        slug:
          CATEGORY_SLUGS[category.category_name] ||
          category.category_name.toLowerCase().replace(/\s+/g, '-'),
      },
    ])
  );

  const menus = (menusResult.data || []).map((item) => {
    const category = categoryById.get(item.category_id) || {
      category_id: item.category_id,
      name: 'Menu',
      slug: 'menu',
    };
    const numericPrice = item.price === null || item.price === undefined ? null : Number(item.price);

    return {
      menu_id: Number(item.menu_id),
      category_id: Number(item.category_id),
      category_slug: category.slug,
      category_name: category.name,
      name: item.menu_name,
      description: item.description || '',
      price: numericPrice,
      price_label:
        item.price_label ||
        (numericPrice === null
          ? 'Contact for Pricing'
          : `Rp${numericPrice.toLocaleString('id-ID')}`),
      image_url: resolveMenuImage(item.image),
      stock: Number(item.stock ?? 0),
      minimum_order: Math.max(1, Number(item.minimum_order ?? 1)),
    };
  });

  return { categories: Array.from(categoryById.values()), menus };
}
