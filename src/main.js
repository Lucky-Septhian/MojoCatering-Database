import { loadCart, saveCart } from './data/cartStore.js';
import { fetchMenuCatalog } from './data/menuApi.js';
import { saveCartToSupabase } from './data/supabaseStore.js';
import { getVerifiedSessionProfile } from './lib/authGuard.js';
import { escapeHtml, safeImageUrl } from './lib/sanitize.js';
import { initNavbar, syncCartBadge } from './navbar.js';

const featuredGrid = document.getElementById('featuredMenuGrid');
const toastEl = document.getElementById('actionToast');

let toastTimer = null;

function showToast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('toast--visible', 'mk-toast--visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('toast--visible', 'mk-toast--visible');
  }, 2600);
}

initNavbar({ onToast: showToast });

async function handleAddToCartButton(btn) {
  const profile = await getVerifiedSessionProfile();
  if (!profile) {
    showToast('Please log in to add items to your cart.');
    window.setTimeout(() => {
      window.location.href = `/customer/login.html?error=auth_required&returnTo=${encodeURIComponent(window.location.pathname)}`;
    }, 650);
    return;
  }

  const menuId = Number(btn.getAttribute('data-menu-id'));
  const categoryId = Number(btn.getAttribute('data-category-id')) || 4;
  const minOrder = Math.max(1, Number(btn.getAttribute('data-min-order')) || 1);
  const stock = Number(btn.getAttribute('data-stock')) || 30;
  const item = btn.getAttribute('data-item') || 'Menu item';
  const price = Number(btn.getAttribute('data-price'));
  const imageUrl = btn.getAttribute('data-image') || '';

  if (!menuId || !Number.isFinite(price) || price <= 0 || stock <= 0) {
    showToast('This item cannot be added directly right now.');
    return;
  }

  const cart = loadCart({ seedIfEmpty: false });
  const existing = cart.find((entry) => entry.menu_id === menuId);
  if (existing) {
    if (existing.stock && existing.qty >= existing.stock) {
      showToast(`Maximum daily capacity (${existing.stock}) reached for "${item}".`);
      return;
    }
    existing.qty += 1;
  } else {
    cart.push({
      menu_id: menuId,
      category_id: categoryId,
      name: item,
      description: '',
      price,
      image_url: imageUrl || undefined,
      qty: minOrder,
      note: '',
      stock,
      minimum_order: minOrder,
    });
  }
  saveCart(cart);
  void saveCartToSupabase(cart);
  syncCartBadge();
  const total = cart.reduce((sum, entry) => sum + entry.qty, 0);
  showToast(`Added "${item}" to cart (${total} item${total > 1 ? 's' : ''})`);
}

document.addEventListener('click', (event) => {
  const btn = event.target.closest('.btn-add-cart');
  if (!btn) return;
  void handleAddToCartButton(btn);
});

async function hydrateFeaturedDishes() {
  if (!featuredGrid) return;
  try {
    const { menus } = await fetchMenuCatalog();
    if (!Array.isArray(menus) || menus.length === 0) return;

    const preferredIds = [14, 15, 16, 6, 7];
    const availablePriced = menus.filter((m) => m.price !== null && m.price > 0 && m.stock > 0);
    if (availablePriced.length === 0) return;

    const picked = [];
    for (const id of preferredIds) {
      const match = availablePriced.find((m) => m.menu_id === id);
      if (match && picked.length < 3) picked.push(match);
    }
    for (const item of availablePriced) {
      if (picked.length >= 3) break;
      if (!picked.some((p) => p.menu_id === item.menu_id)) picked.push(item);
    }

    featuredGrid.innerHTML = picked
      .map((item) => {
        const badgeText =
          item.category_id === 4 ? 'PRE-ORDER H-2' : item.category_name.toUpperCase();
        const minLine =
          item.minimum_order > 1
            ? `<p class="lp-dish-card__min">Min. order: ${escapeHtml(item.minimum_order)} portions</p>`
            : '';
        const catHref = `/customer/menu.html?category=${encodeURIComponent(item.category_slug)}`;
        const safeImg = safeImageUrl(item.image_url);

        return `
          <article class="lp-dish-card">
            <a href="${escapeHtml(catHref)}" class="lp-dish-card__media">
              <span class="lp-photo-badge lp-photo-badge--sm">${escapeHtml(badgeText)}</span>
              <img
                src="${escapeHtml(safeImg)}"
                alt="${escapeHtml(item.name)}"
                class="lp-dish-card__img"
                loading="lazy"
              />
            </a>
            <div class="lp-dish-card__body">
              <div class="lp-dish-card__head">
                <h3 class="lp-dish-card__title">${escapeHtml(item.name)}</h3>
                <span class="lp-dish-card__price">${escapeHtml(item.price_label)}</span>
              </div>
              <p class="lp-dish-card__desc">${escapeHtml(item.description)}</p>
              ${minLine}
              <div class="lp-dish-card__actions">
                <button
                  type="button"
                  class="mk-btn mk-btn--turmeric mk-btn--sm btn-add-cart"
                  data-menu-id="${escapeHtml(item.menu_id)}"
                  data-category-id="${escapeHtml(item.category_id)}"
                  data-min-order="${escapeHtml(item.minimum_order)}"
                  data-stock="${escapeHtml(item.stock)}"
                  data-item="${escapeHtml(item.name)}"
                  data-price="${escapeHtml(item.price)}"
                  data-image="${escapeHtml(safeImg)}"
                >
                  Add to Cart
                </button>
                <a href="${escapeHtml(catHref)}" class="mk-ghost-link">Details &rarr;</a>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  } catch {
    // Keep server-rendered fallback cards if catalog fetch is temporarily unreachable
  }
}

void hydrateFeaturedDishes();
