import { formatRp, loadCart, saveCart } from './data/cartStore.js';
import { fetchMenuCatalog } from './data/menuApi.js';
import { saveCartToSupabase } from './data/supabaseStore.js';
import { getVerifiedSessionProfile } from './lib/authGuard.js';
import { escapeHtml, safeImageUrl } from './lib/sanitize.js';
import { initNavbar, syncCartBadge } from './navbar.js';

/* DOM Elements */
const menuGrid = document.getElementById('menuGrid');
const menuEmpty = document.getElementById('menuEmpty');
const menuEmptyTitle = document.getElementById('menuEmptyTitle');
const menuEmptyDesc = document.getElementById('menuEmptyDesc');
const searchForm = document.getElementById('menuSearchForm');
const searchInput = document.getElementById('menuSearchInput');
const categoryTabsBar = document.getElementById('categoryTabsBar');
const resultsCountEl = document.getElementById('menuResultsCount');
const sortToggleBtn = document.getElementById('sortToggleBtn');
const sortLabel = document.getElementById('sortLabel');
const sortMenu = document.getElementById('sortMenu');
const resetAllBtn = document.getElementById('resetAllBtn');
const retryMenuBtn = document.getElementById('retryMenuBtn');
const toastEl = document.getElementById('actionToast');

/* Detail Modal Elements */
const modalBackdrop = document.getElementById('detailModalBackdrop');
const modalClose = document.getElementById('detailModalClose');
const modalImg = document.getElementById('detailModalImg');
const modalCategory = document.getElementById('detailModalCategory');
const modalLeadTag = document.getElementById('detailModalLeadTag');
const modalTitle = document.getElementById('detailModalTitle');
const modalDesc = document.getElementById('detailModalDesc');
const modalMinOrderHint = document.getElementById('modalMinOrderHint');
const modalCapacityHint = document.getElementById('modalCapacityHint');
const modalPrice = document.getElementById('detailModalPrice');
const modalQtyWrap = document.getElementById('modalQtyWrap');
const modalQtyDec = document.getElementById('modalQtyDec');
const modalQtyVal = document.getElementById('modalQtyVal');
const modalQtyInc = document.getElementById('modalQtyInc');
const modalOrderBtn = document.getElementById('detailModalOrderBtn');

/* State */
const urlParams = new URLSearchParams(window.location.search);
let selectedCategory = urlParams.get('category') || 'all';
let categories = [];
let menus = [];
let selectedSort = 'default';
let searchQuery = '';
let activeModalItem = null;
let modalQty = 1;
let lastTriggerEl = null;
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

function syncCategoryUrl() {
  try {
    const url = new URL(window.location.href);
    if (selectedCategory === 'all') {
      url.searchParams.delete('category');
    } else {
      url.searchParams.set('category', selectedCategory);
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    // ignore URL sync errors
  }
}

async function addToCart(item, requestedQty = null) {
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
      const returnTo = encodeURIComponent(`${window.location.pathname}${window.location.search}`);
      window.location.href = `/customer/login.html?error=auth_required&returnTo=${returnTo}`;
    }, 650);
    return;
  }

  const cart = loadCart({ seedIfEmpty: false });
  const minOrder = Math.max(1, Number(item.minimum_order) || 1);
  const maxStock = Number(item.stock) || 9999;
  const qtyToAdd =
    requestedQty !== null
      ? Math.max(minOrder, Math.min(maxStock, Number(requestedQty) || minOrder))
      : minOrder;
  const existing = cart.find((entry) => entry.menu_id === item.menu_id);

  if (existing) {
    if (existing.qty >= maxStock) {
      showToast(`Maximum daily capacity (${maxStock}) reached for "${item.name}".`);
      return;
    }
    const increment = requestedQty !== null ? Math.max(1, Number(requestedQty) || 1) : 1;
    existing.qty = Math.min(maxStock, existing.qty + increment);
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
      qty: Math.min(maxStock, qtyToAdd),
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

function renderCategoryTabs() {
  if (!categoryTabsBar) return;
  const items = [
    { slug: 'all', name: 'All Menu', count: menus.length },
    ...categories.map((c) => ({
      slug: c.slug,
      name: c.name,
      count: menus.filter((m) => m.category_slug === c.slug).length,
    })),
  ];

  categoryTabsBar.innerHTML = items
    .map((entry) => {
      const active = entry.slug === selectedCategory;
      return `
        <button
          type="button"
          class="menu-cat-tab${active ? ' menu-cat-tab--active' : ''}"
          data-category="${escapeHtml(entry.slug)}"
          role="tab"
          aria-selected="${active ? 'true' : 'false'}"
        >
          <span>${escapeHtml(entry.name)}</span>
          <span class="menu-cat-tab__count">${escapeHtml(entry.count)}</span>
        </button>
      `;
    })
    .join('');
}

function renderSkeletonGrid() {
  if (!menuGrid) return;
  menuGrid.innerHTML = Array.from({ length: 6 })
    .map(
      () => `
      <div class="menu-skeleton-card" aria-hidden="true">
        <div class="mk-skeleton menu-skeleton-card__media"></div>
        <div class="menu-skeleton-card__body">
          <div class="mk-skeleton menu-skeleton-card__line"></div>
          <div class="mk-skeleton menu-skeleton-card__line--sm"></div>
          <div class="mk-skeleton menu-skeleton-card__btn"></div>
        </div>
      </div>
    `
    )
    .join('');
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

  categoryTabsBar?.querySelectorAll('.menu-cat-tab').forEach((btn) => {
    const isActive = btn.getAttribute('data-category') === selectedCategory;
    btn.classList.toggle('menu-cat-tab--active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  });

  if (resultsCountEl) {
    resultsCountEl.textContent = `${filtered.length} ${filtered.length === 1 ? 'dish' : 'dishes'}`;
  }

  if (!menuGrid || !menuEmpty) return;

  if (filtered.length === 0) {
    menuGrid.innerHTML = '';
    menuEmpty.hidden = false;
    return;
  }

  menuEmpty.hidden = true;
  menuGrid.innerHTML = filtered
    .map((item) => {
      const isOutOfStock = item.stock !== undefined && item.stock <= 0;
      const isUnpriced = item.price === null || item.price <= 0;
      const isPreOrder = item.category_id === 4;

      const tagHtml = isOutOfStock
        ? '<span class="menu-card__tag menu-card__tag--soldout">Sold Out</span>'
        : isPreOrder
          ? '<span class="menu-card__tag menu-card__tag--preorder">Pre-Order H-2</span>'
          : `<span class="menu-card__tag">${escapeHtml(item.category_name)}</span>`;

      const minMetaHtml =
        item.minimum_order > 1
          ? `<span class="menu-card__min-meta">Min. ${escapeHtml(item.minimum_order)} pax</span>`
          : '';

      const orderButton = isUnpriced
        ? '<button type="button" class="btn-order-now" disabled>Contact for Pricing</button>'
        : isOutOfStock
          ? '<button type="button" class="btn-order-now" disabled>Unavailable</button>'
          : `<button type="button" class="btn-order-now" data-order-id="${escapeHtml(item.menu_id)}">Add to Cart</button>`;

      return `
      <article class="menu-card${isOutOfStock ? ' menu-card--unavailable' : ''}" data-menu-id="${escapeHtml(item.menu_id)}">
        <button type="button" class="menu-card__image-btn" data-detail-id="${escapeHtml(item.menu_id)}" aria-label="View details for ${escapeHtml(item.name)}">
          <div class="menu-card__badges">
            ${tagHtml}
          </div>
          <img src="${escapeHtml(safeImageUrl(item.image_url))}" alt="${escapeHtml(item.name)}" class="menu-card__img" loading="lazy" />
        </button>

        <div class="menu-card__body">
          <div class="menu-card__info">
            <h2 class="menu-card__title">
              <button type="button" class="menu-card__title-btn" data-detail-id="${escapeHtml(item.menu_id)}">${escapeHtml(item.name)}</button>
            </h2>
            <p class="menu-card__desc">${escapeHtml(item.description)}</p>
          </div>

          <div class="menu-card__bottom">
            <div class="menu-card__price-row">
              <span class="menu-card__price">${escapeHtml(item.price_label)}</span>
              ${minMetaHtml}
            </div>
            <div class="menu-card__footer">
              ${orderButton}
              <button type="button" class="btn-card-detail" data-detail-id="${escapeHtml(item.menu_id)}" aria-label="View details for ${escapeHtml(item.name)}">Details</button>
            </div>
          </div>
        </div>
      </article>
    `;
    })
    .join('');
}

function updateModalQtyUi() {
  if (!activeModalItem) return;
  const minOrder = Math.max(1, Number(activeModalItem.minimum_order) || 1);
  const maxStock = Number(activeModalItem.stock) || 9999;
  if (modalQtyVal) modalQtyVal.textContent = String(modalQty);
  if (modalQtyDec) modalQtyDec.disabled = modalQty <= minOrder;
  if (modalQtyInc) modalQtyInc.disabled = modalQty >= maxStock;

  if (
    modalOrderBtn &&
    activeModalItem.price !== null &&
    activeModalItem.price > 0 &&
    activeModalItem.stock > 0
  ) {
    modalOrderBtn.textContent = `Add ${modalQty} to Cart • ${formatRp(
      activeModalItem.price * modalQty
    )}`;
  }
}

function openDetailModal(item, triggerEl = null) {
  activeModalItem = item;
  lastTriggerEl = triggerEl instanceof HTMLElement ? triggerEl : null;

  const minOrder = Math.max(1, Number(item.minimum_order) || 1);
  const maxStock = Number(item.stock) || 9999;
  const unavailable = item.price === null || item.price <= 0 || item.stock <= 0;
  modalQty = Math.min(maxStock, minOrder);

  if (modalImg) {
    modalImg.src = safeImageUrl(item.image_url);
    modalImg.alt = item.name;
  }
  if (modalCategory) modalCategory.textContent = item.category_name;
  if (modalLeadTag) {
    modalLeadTag.textContent =
      item.category_id === 4 ? 'Min. H-2 Special Pre-Order' : 'Min. H-1 Regular Delivery';
  }
  if (modalTitle) modalTitle.textContent = item.name;
  if (modalDesc) modalDesc.textContent = item.description || '';

  if (modalMinOrderHint) {
    if (item.minimum_order > 1) {
      modalMinOrderHint.textContent = `Minimum order: ${item.minimum_order} portions`;
      modalMinOrderHint.hidden = false;
    } else {
      modalMinOrderHint.hidden = true;
    }
  }
  if (modalCapacityHint) {
    modalCapacityHint.textContent =
      item.stock > 0
        ? `Daily made-to-order capacity: up to ${item.stock} portions`
        : 'Currently unavailable for daily production';
  }

  if (modalPrice) modalPrice.textContent = item.price_label;
  if (modalQtyWrap) modalQtyWrap.hidden = unavailable;

  if (modalOrderBtn) {
    modalOrderBtn.disabled = unavailable;
    if (unavailable) {
      modalOrderBtn.textContent =
        item.price === null || item.price <= 0 ? 'Contact for Pricing' : 'Unavailable';
    }
  }

  updateModalQtyUi();
  if (modalBackdrop) modalBackdrop.hidden = false;
  modalClose?.focus();
}

function closeDetailModal() {
  if (!modalBackdrop || modalBackdrop.hidden) return;
  modalBackdrop.hidden = true;
  activeModalItem = null;
  modalQty = 1;
  lastTriggerEl?.focus?.();
  lastTriggerEl = null;
}

menuGrid?.addEventListener('click', (event) => {
  const orderBtn = event.target.closest('[data-order-id]');
  if (orderBtn) {
    const id = Number(orderBtn.getAttribute('data-order-id'));
    const item = menus.find((m) => m.menu_id === id);
    if (item) void addToCart(item);
    return;
  }

  const detailTrigger = event.target.closest('[data-detail-id]');
  if (detailTrigger) {
    const id = Number(detailTrigger.getAttribute('data-detail-id'));
    const item = menus.find((m) => m.menu_id === id);
    if (item) openDetailModal(item, detailTrigger);
  }
});

categoryTabsBar?.addEventListener('click', (event) => {
  const tabBtn = event.target.closest('[data-category]');
  if (!tabBtn) return;
  selectedCategory = tabBtn.getAttribute('data-category') || 'all';
  syncCategoryUrl();
  renderMenus();
});

modalQtyDec?.addEventListener('click', () => {
  if (!activeModalItem) return;
  const minOrder = Math.max(1, Number(activeModalItem.minimum_order) || 1);
  modalQty = Math.max(minOrder, modalQty - 1);
  updateModalQtyUi();
});

modalQtyInc?.addEventListener('click', () => {
  if (!activeModalItem) return;
  const maxStock = Number(activeModalItem.stock) || 9999;
  modalQty = Math.min(maxStock, modalQty + 1);
  updateModalQtyUi();
});

modalClose?.addEventListener('click', closeDetailModal);
modalBackdrop?.addEventListener('click', (e) => {
  if (e.target === modalBackdrop) closeDetailModal();
});
modalOrderBtn?.addEventListener('click', () => {
  if (activeModalItem) {
    void addToCart(activeModalItem, modalQty);
    closeDetailModal();
  }
});

/* Search & Sort Interactions */
searchForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  searchQuery = searchInput?.value || '';
  renderMenus();
});

searchInput?.addEventListener('input', () => {
  searchQuery = searchInput.value;
  renderMenus();
});

sortToggleBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!sortMenu) return;
  const open = sortMenu.hidden;
  sortMenu.hidden = !open;
  sortToggleBtn.setAttribute('aria-expanded', String(open));
});

sortMenu?.addEventListener('click', (e) => {
  const itemBtn = e.target.closest('[data-sort]');
  if (!itemBtn) return;
  selectedSort = itemBtn.getAttribute('data-sort') || 'default';
  sortMenu.querySelectorAll('.toolbar-menu__item').forEach((btn) => {
    const isActive = btn === itemBtn;
    btn.classList.toggle('toolbar-menu__item--active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  });
  if (sortLabel) {
    sortLabel.textContent = `Sort: ${itemBtn.textContent.trim()}`;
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
  if (sortLabel) sortLabel.textContent = 'Sort: Featured';
  sortMenu?.querySelectorAll('.toolbar-menu__item').forEach((btn) => {
    const isActive = btn.getAttribute('data-sort') === 'default';
    btn.classList.toggle('toolbar-menu__item--active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  });
  syncCategoryUrl();
  renderMenus();
});

retryMenuBtn?.addEventListener('click', () => {
  void loadMenuCatalog();
});

document.addEventListener('click', (e) => {
  if (sortMenu && !sortMenu.hidden && !sortMenu.contains(e.target) && !sortToggleBtn?.contains(e.target)) {
    sortMenu.hidden = true;
    sortToggleBtn?.setAttribute('aria-expanded', 'false');
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeDetailModal();
    if (sortMenu) sortMenu.hidden = true;
  }
});

async function loadMenuCatalog() {
  if (menuEmpty) menuEmpty.hidden = true;
  if (resultsCountEl) resultsCountEl.textContent = 'Loading...';
  renderSkeletonGrid();

  try {
    const catalog = await fetchMenuCatalog();
    categories = catalog.categories;
    menus = catalog.menus;

    if (selectedCategory !== 'all' && !categories.some((category) => category.slug === selectedCategory)) {
      selectedCategory = 'all';
      syncCategoryUrl();
    }

    renderCategoryTabs();

    if (menuEmptyTitle) menuEmptyTitle.textContent = 'No matching dishes';
    if (menuEmptyDesc) {
      menuEmptyDesc.textContent = 'No dishes matched your search. Try another keyword or reset filters.';
    }
    if (resetAllBtn) resetAllBtn.hidden = false;
    if (retryMenuBtn) retryMenuBtn.hidden = true;
    renderMenus();
  } catch (error) {
    console.error('Unable to load menu catalog from Supabase:', error);
    if (menuGrid) menuGrid.innerHTML = '';
    if (resultsCountEl) resultsCountEl.textContent = 'Offline';
    if (menuEmpty) menuEmpty.hidden = false;
    if (menuEmptyTitle) menuEmptyTitle.textContent = 'Unable to load menu';
    if (menuEmptyDesc) {
      menuEmptyDesc.textContent = 'We could not connect to the catering catalog right now. Please try again.';
    }
    if (resetAllBtn) resetAllBtn.hidden = true;
    if (retryMenuBtn) retryMenuBtn.hidden = false;
  }
}

void loadMenuCatalog();
