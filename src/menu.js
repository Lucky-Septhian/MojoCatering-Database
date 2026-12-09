import { fetchMenuCatalog } from './data/menuApi.js';
import { loadCart, saveCart } from './data/cartStore.js';
import { saveCartToSupabase } from './data/supabaseStore.js';
import { getVerifiedSessionProfile } from './lib/authGuard.js';
import { escapeHtml, safeImageUrl } from './lib/sanitize.js';
import { initNavbar, syncCartBadge } from './navbar.js';

/* DOM Elements */
const menuGrid = document.getElementById('menuGrid');
const menuEmpty = document.getElementById('menuEmpty');
const searchForm = document.getElementById('menuSearchForm');
const searchInput = document.getElementById('menuSearchInput');
const activeCategoryLabel = document.getElementById('activeCategoryLabel');
const clearCategoryBtn = document.getElementById('clearCategoryBtn');
const categoryToggleBtn = document.getElementById('categoryToggleBtn');
const categoryMenu = document.getElementById('categoryMenu');
const sortToggleBtn = document.getElementById('sortToggleBtn');
const sortLabel = document.getElementById('sortLabel');
const sortMenu = document.getElementById('sortMenu');
const resetAllBtn = document.getElementById('resetAllBtn');
const toastEl = document.getElementById('actionToast');
const menuEmptyMessage = menuEmpty?.querySelector('p');

/* Detail Modal Elements */
const modalBackdrop = document.getElementById('detailModalBackdrop');
const modalClose = document.getElementById('detailModalClose');
const modalImg = document.getElementById('detailModalImg');
const modalCategory = document.getElementById('detailModalCategory');
const modalTitle = document.getElementById('detailModalTitle');
const modalDesc = document.getElementById('detailModalDesc');
const modalPrice = document.getElementById('detailModalPrice');
const modalOrderBtn = document.getElementById('detailModalOrderBtn');

/* State */
const urlParams = new URLSearchParams(window.location.search);
let selectedCategory = urlParams.get('category') || 'all';
let categories = [];
let menus = [];
let selectedSort = 'default';
let searchQuery = '';
let activeModalItem = null;
let toastTimer = null;

function showToast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('toast--visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('toast--visible');
  }, 2600);
}

initNavbar({ onToast: showToast });

async function addToCart(item) {
  if (item.price === null || item.price <= 0) {
    showToast('Contact us to confirm the price for this menu.');
    return;
  }
  if (item.stock !== undefined && item.stock <= 0) {
    showToast(`Sorry, "${item.name}" is currently unavailable.`);
    return;
  }

  const profile = await getVerifiedSessionProfile();
  if (!profile) {
    showToast('Please log in to add items to your cart.');
    window.setTimeout(() => {
      window.location.href = '/customer/login.html?error=auth_required';
    }, 650);
    return;
  }

  const cart = loadCart({ seedIfEmpty: false });
  const minOrder = Math.max(1, Number(item.minimum_order) || 1);
  const maxStock = Number(item.stock) || 9999;
  const existing = cart.find((entry) => entry.menu_id === item.menu_id);
  if (existing) {
    if (existing.qty >= maxStock) {
      showToast(`Maximum daily capacity (${maxStock}) reached for "${item.name}".`);
      return;
    }
    existing.qty += 1;
    existing.stock = maxStock;
    existing.minimum_order = minOrder;
    existing.category_id = item.category_id;
  } else {
    cart.push({
      menu_id: item.menu_id,
      category_id: item.category_id,
      name: item.name,
      description: item.description || '',
      price: item.price,
      price_label: item.price_label,
      image_url: item.image_url,
      qty: Math.min(maxStock, minOrder),
      note: '',
      stock: maxStock,
      minimum_order: minOrder,
    });
  }
  saveCart(cart);
  void saveCartToSupabase(cart);
  syncCartBadge();
  const total = cart.reduce((sum, entry) => sum + entry.qty, 0);
  showToast(`Added "${item.name}" to cart (${total} item${total > 1 ? 's' : ''})`);
}

/* Render Menu Grid */
function getCategoryLabel(slug) {
  if (slug === 'all') return 'All';
  return categories.find((c) => c.slug === slug)?.name || 'All';
}

function renderMenus() {
  const q = searchQuery.trim().toLowerCase();

  let filtered = menus.filter((item) => {
    const matchCategory =
      selectedCategory === 'all' || item.category_slug === selectedCategory;
    const matchQuery =
      !q ||
      item.name.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.category_name.toLowerCase().includes(q);
    return matchCategory && matchQuery;
  });

  if (selectedSort === 'name-asc') {
    filtered = [...filtered].sort((a, b) => a.name.localeCompare(b.name));
  } else if (selectedSort === 'price-asc') {
    filtered = [...filtered].sort(
      (a, b) => (a.price ?? Number.MAX_SAFE_INTEGER) - (b.price ?? Number.MAX_SAFE_INTEGER)
    );
  } else if (selectedSort === 'price-desc') {
    filtered = [...filtered].sort((a, b) => (b.price ?? -1) - (a.price ?? -1));
  }

  if (activeCategoryLabel) {
    activeCategoryLabel.textContent = getCategoryLabel(selectedCategory);
  }

  categoryMenu?.querySelectorAll('.toolbar-menu__item').forEach((btn) => {
    btn.classList.toggle(
      'toolbar-menu__item--active',
      btn.getAttribute('data-category') === selectedCategory
    );
  });

  if (!menuGrid || !menuEmpty) return;

  if (filtered.length === 0) {
    menuGrid.innerHTML = '';
    menuEmpty.hidden = false;
    return;
  }

  menuEmpty.hidden = true;
  menuGrid.innerHTML = filtered
    .map(
      (item) => {
        const isOutOfStock = item.stock !== undefined && item.stock <= 0;
        const isUnpriced = item.price === null || item.price <= 0;
        const orderButton = isUnpriced
          ? '<button type="button" class="btn-order-now" disabled>Contact for Pricing</button>'
          : isOutOfStock
            ? '<button type="button" class="btn-order-now" disabled>Unavailable</button>'
            : `<button type="button" class="btn-order-now" data-order-id="${escapeHtml(item.menu_id)}">Order Now</button>`;
        const minOrderLine =
          item.minimum_order > 1
            ? `<p style="font-size:12px;color:#6b7280;margin:4px 0 0;">Min. order: ${escapeHtml(item.minimum_order)} portions</p>`
            : '';
        return `
      <article class="menu-card" data-menu-id="${escapeHtml(item.menu_id)}">
        <button type="button" class="menu-card__image-btn" data-detail-id="${escapeHtml(item.menu_id)}" aria-label="View details for ${escapeHtml(item.name)}">
          <img src="${escapeHtml(safeImageUrl(item.image_url))}" alt="${escapeHtml(item.name)}" class="menu-card__img" loading="lazy" />
        </button>
        <div class="menu-card__info">
          <h2 class="menu-card__title" data-detail-id="${escapeHtml(item.menu_id)}">${escapeHtml(item.name)}</h2>
          <hr class="menu-card__divider" />
          <p class="menu-card__desc">${escapeHtml(item.description)}</p>
          ${minOrderLine}
        </div>
        <div class="menu-card__footer">
          <span class="menu-card__price">${escapeHtml(item.price_label)}</span>
          ${orderButton}
        </div>
      </article>
    `;
      }
    )
    .join('');
}

/* Detail Modal */
function openDetailModal(item) {
  activeModalItem = item;
  if (modalImg) {
    modalImg.src = safeImageUrl(item.image_url);
    modalImg.alt = item.name;
  }
  if (modalCategory) modalCategory.textContent = item.category_name;
  if (modalTitle) modalTitle.textContent = item.name;
  if (modalDesc) {
    modalDesc.textContent =
      item.minimum_order > 1
        ? `${item.description} (Min. order: ${item.minimum_order} portions)`
        : item.description;
  }
  if (modalPrice) modalPrice.textContent = item.price_label;
  if (modalOrderBtn) {
    const unavailable = item.price === null || item.price <= 0 || item.stock <= 0;
    modalOrderBtn.disabled = unavailable;
    modalOrderBtn.textContent =
      item.price === null || item.price <= 0
        ? 'Contact for Pricing'
        : item.stock <= 0
          ? 'Unavailable'
          : 'Order Now';
  }
  if (modalBackdrop) modalBackdrop.hidden = false;
}

function closeDetailModal() {
  if (modalBackdrop) modalBackdrop.hidden = true;
  activeModalItem = null;
  if (modalOrderBtn) {
    modalOrderBtn.disabled = false;
    modalOrderBtn.textContent = 'Order Now';
  }
}

menuGrid?.addEventListener('click', (event) => {
  const orderBtn = event.target.closest('[data-order-id]');
  if (orderBtn) {
    const id = Number(orderBtn.getAttribute('data-order-id'));
    const item = menus.find((m) => m.menu_id === id);
    if (item) addToCart(item);
    return;
  }

  const detailTrigger = event.target.closest('[data-detail-id]');
  if (detailTrigger) {
    const id = Number(detailTrigger.getAttribute('data-detail-id'));
    const item = menus.find((m) => m.menu_id === id);
    if (item) openDetailModal(item);
  }
});

modalClose?.addEventListener('click', closeDetailModal);
modalBackdrop?.addEventListener('click', (e) => {
  if (e.target === modalBackdrop) closeDetailModal();
});
modalOrderBtn?.addEventListener('click', () => {
  if (activeModalItem) {
    addToCart(activeModalItem);
    closeDetailModal();
  }
});

/* Search, Filter & Sort Interactions */
searchForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  searchQuery = searchInput?.value || '';
  renderMenus();
});

searchInput?.addEventListener('input', () => {
  searchQuery = searchInput.value;
  renderMenus();
});

clearCategoryBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  selectedCategory = 'all';
  renderMenus();
});

categoryToggleBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!categoryMenu) return;
  const open = categoryMenu.hidden;
  categoryMenu.hidden = !open;
  if (sortMenu) sortMenu.hidden = true;
  categoryToggleBtn.setAttribute('aria-expanded', String(open));
});

categoryMenu?.addEventListener('click', (e) => {
  const itemBtn = e.target.closest('[data-category]');
  if (!itemBtn) return;
  selectedCategory = itemBtn.getAttribute('data-category') || 'all';
  categoryMenu.hidden = true;
  categoryToggleBtn?.setAttribute('aria-expanded', 'false');
  renderMenus();
});

sortToggleBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!sortMenu) return;
  const open = sortMenu.hidden;
  sortMenu.hidden = !open;
  if (categoryMenu) categoryMenu.hidden = true;
  sortToggleBtn.setAttribute('aria-expanded', String(open));
});

sortMenu?.addEventListener('click', (e) => {
  const itemBtn = e.target.closest('[data-sort]');
  if (!itemBtn) return;
  selectedSort = itemBtn.getAttribute('data-sort') || 'default';
  sortMenu.querySelectorAll('.toolbar-menu__item').forEach((btn) => {
    btn.classList.toggle('toolbar-menu__item--active', btn === itemBtn);
  });
  if (sortLabel) {
    sortLabel.textContent = selectedSort === 'default' ? 'Sort By' : itemBtn.textContent.trim();
  }
  sortMenu.hidden = true;
  sortToggleBtn?.setAttribute('aria-expanded', 'false');
  renderMenus();
});

resetAllBtn?.addEventListener('click', () => {
  selectedCategory = 'all';
  selectedSort = 'default';
  searchQuery = '';
  if (searchInput) searchInput.value = '';
  if (sortLabel) sortLabel.textContent = 'Sort By';
  renderMenus();
});

document.addEventListener('click', (e) => {
  if (categoryMenu && !categoryMenu.hidden && !categoryMenu.contains(e.target) && !categoryToggleBtn?.contains(e.target)) {
    categoryMenu.hidden = true;
    categoryToggleBtn?.setAttribute('aria-expanded', 'false');
  }
  if (sortMenu && !sortMenu.hidden && !sortMenu.contains(e.target) && !sortToggleBtn?.contains(e.target)) {
    sortMenu.hidden = true;
    sortToggleBtn?.setAttribute('aria-expanded', 'false');
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeDetailModal();
    if (categoryMenu) categoryMenu.hidden = true;
    if (sortMenu) sortMenu.hidden = true;
  }
});

async function loadMenuCatalog() {
  if (menuGrid) menuGrid.innerHTML = '';
  if (menuEmpty) menuEmpty.hidden = false;
  if (menuEmptyMessage) menuEmptyMessage.textContent = 'Loading menu...';
  if (resetAllBtn) resetAllBtn.hidden = true;

  try {
    const catalog = await fetchMenuCatalog();
    categories = catalog.categories;
    menus = catalog.menus;

    if (selectedCategory !== 'all' && !categories.some((category) => category.slug === selectedCategory)) {
      selectedCategory = 'all';
    }

    if (menuEmptyMessage) {
      menuEmptyMessage.textContent = 'No dishes matched your search. Try another keyword or reset filters.';
    }
    if (resetAllBtn) resetAllBtn.hidden = false;
    renderMenus();
  } catch (error) {
    console.error('Unable to load menu catalog from Supabase:', error);
    if (menuGrid) menuGrid.innerHTML = '';
    if (menuEmpty) menuEmpty.hidden = false;
    if (menuEmptyMessage) {
      menuEmptyMessage.textContent = 'Unable to load the menu right now. Please try again later.';
    }
    if (resetAllBtn) resetAllBtn.hidden = true;
  }
}

void loadMenuCatalog();
