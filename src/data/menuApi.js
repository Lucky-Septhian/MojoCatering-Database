import { safeImageUrl } from '../lib/sanitize.js';
import { supabase } from '../lib/supabase.js';

const CATEGORY_SLUGS = {
  Packages: 'packages',
  'Main Dishes': 'main-dishes',
  'Side Dishes': 'side-dishes',
  'Special Pre-Order': 'pre-order',
};

const FALLBACK_IMAGE = '/images/menu-tumpeng-nusantara-78e0a6.png';

function getImageUrl(image) {
  if (typeof image !== 'string' || !image.trim()) return FALLBACK_IMAGE;
  const trimmed = image.trim();
  if (trimmed.startsWith('https://') || trimmed.startsWith('/images/')) {
    return safeImageUrl(trimmed, FALLBACK_IMAGE);
  }
  const filename = trimmed.replace(/\\/g, '/').split('/').pop();
  return filename ? `/images/${encodeURIComponent(filename)}` : FALLBACK_IMAGE;
}

export async function fetchMenuCatalog() {
  if (!supabase) {
    throw new Error('Supabase belum dikonfigurasi.');
  }

  const [categoriesResult, initialMenusResult] = await Promise.all([
    supabase
      .from('category')
      .select('category_id, category_name')
      .eq('record_status', 'Active')
      .order('category_id'),
    supabase
      .from('menu')
      .select('menu_id, category_id, menu_name, description, price, price_label, image, stock, minimum_order')
      .eq('record_status', 'Active')
      .order('menu_id'),
  ]);

  if (categoriesResult.error) throw categoriesResult.error;
  const menusResult = initialMenusResult.error?.code === '42703'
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

  const menus = (menusResult.data || [])
    .map((item) => {
      const category = categoryById.get(item.category_id);
      if (!category) {
        console.warn(`Skipping menu ${item.menu_id}: missing or inactive category ${item.category_id}.`);
        return null;
      }

      const price = item.price === null ? null : Number(item.price);
      const stock = Number(item.stock ?? 0);
      const minimumOrder = Math.max(1, Number(item.minimum_order ?? 1));

      return {
        menu_id: item.menu_id,
        category_id: item.category_id,
        category_slug: category.slug,
        category_name: category.name,
        name: item.menu_name,
        description: item.description || '',
        price,
        price_label:
          item.price_label ||
          (price === null ? 'Contact for Pricing' : `Rp${price.toLocaleString('id-ID')}`),
        image_url: getImageUrl(item.image),
        stock,
        minimum_order: minimumOrder,
        is_available: price === null || stock > 0,
      };
    })
    .filter(Boolean);

  return { categories: Array.from(categoryById.values()), menus };
}
