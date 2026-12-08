import { fetchMenuCatalog } from './data/menuApi.js';
import { saveCartToSupabase } from './data/supabaseStore.js';
import { initNavbar, syncCartBadge } from './navbar.js';

const track = document.getElementById('carouselTrack');
const pageWrapper = document.getElementById('pageWrapper');
const prevBtn = document.getElementById('prevSlideBtn');
const nextBtn = document.getElementById('nextSlideBtn');
const dots = Array.from(document.querySelectorAll('.carousel-dot'));
const gotoButtons = Array.from(document.querySelectorAll('[data-goto-slide]'));
const addCartButtons = Array.from(document.querySelectorAll('.btn-add-cart'));
const toastEl = document.getElementById('actionToast');

const TOTAL_SLIDES = 4;
const AUTOPLAY_INTERVAL_MS = 5000;
let currentSlide = 0;
let toastTimer = null;
let autoplayTimer = null;
let isCarouselPaused = false;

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

/* ==========================================================================
   4-Slide Homepage Carousel (with Autoplay)
   ========================================================================== */
function stopAutoplay() {
  if (autoplayTimer) {
    window.clearInterval(autoplayTimer);
    autoplayTimer = null;
  }
}

function startAutoplay() {
  stopAutoplay();
  if (isCarouselPaused || document.hidden) return;
  autoplayTimer = window.setInterval(() => {
    goToSlide(currentSlide + 1);
  }, AUTOPLAY_INTERVAL_MS);
}

function goToSlide(index, { resetTimer = false } = {}) {
  currentSlide = ((index % TOTAL_SLIDES) + TOTAL_SLIDES) % TOTAL_SLIDES;

  if (track) {
    track.style.transform = `translateX(-${currentSlide * 100}%)`;
  }

  // Homepage 3 uses a pure white (#FFFFFF) canvas; others use #F9FAFB
  pageWrapper?.classList.toggle('page-wrapper--white', currentSlide === 2);

  dots.forEach((dot, i) => {
    const isActive = i === currentSlide;
    dot.classList.toggle('carousel-dot--active', isActive);
    dot.setAttribute('aria-selected', String(isActive));
  });

  if (resetTimer) {
    startAutoplay();
  }
}

prevBtn?.addEventListener('click', () => goToSlide(currentSlide - 1, { resetTimer: true }));
nextBtn?.addEventListener('click', () => goToSlide(currentSlide + 1, { resetTimer: true }));

gotoButtons.forEach((el) => {
  el.addEventListener('click', (event) => {
    const target = Number(el.getAttribute('data-goto-slide'));
    if (!Number.isNaN(target)) {
      event.preventDefault();
      goToSlide(target, { resetTimer: true });
    }
  });
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowRight') {
    goToSlide(currentSlide + 1, { resetTimer: true });
  } else if (event.key === 'ArrowLeft') {
    goToSlide(currentSlide - 1, { resetTimer: true });
  }
});

const heroEl = document.getElementById('home');
heroEl?.addEventListener('mouseenter', () => {
  isCarouselPaused = true;
  stopAutoplay();
});
heroEl?.addEventListener('mouseleave', () => {
  isCarouselPaused = false;
  startAutoplay();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopAutoplay();
  } else {
    startAutoplay();
  }
});

const HOMEPAGE_FALLBACK_ITEMS = {
  14: {
    menu_id: 14,
    name: 'Tumpeng Nasi Kuning',
    description:
      'Fragrant yellow rice served with savory traditional side dishes for festive celebrations.',
    price: 150000,
    image_url: '/images/menu-tumpeng-nasi-kuning-7a7c79.png',
    stock: 30,
    minimum_order: 1,
  },
  15: {
    menu_id: 15,
    name: 'Galantine',
    description:
      'Tender seasoned meat served with smooth sauce and vegetables for a hearty heritage dish.',
    price: 50000,
    image_url: '/images/menu-galantine-6829a7.png',
    stock: 40,
    minimum_order: 1,
  },
  16: {
    menu_id: 16,
    name: 'Pastel Tutup',
    description:
      'Creamy mashed potato layered over savory filling, baked until golden and comforting.',
    price: 30000,
    image_url: '/images/menu-pastel-tutup-1776f1.png',
    stock: 30,
    minimum_order: 1,
  },
};

let activeCatalogMenus = Object.values(HOMEPAGE_FALLBACK_ITEMS);

void fetchMenuCatalog()
  .then((catalog) => {
    if (Array.isArray(catalog?.menus) && catalog.menus.length > 0) {
      activeCatalogMenus = catalog.menus;
    }
  })
  .catch(() => {
    // keep static fallback items when offline
  });

addCartButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const attrMenuId = Number(btn.getAttribute('data-menu-id'));
    const attrName = (btn.getAttribute('data-item') || 'Menu item').trim();
    const attrPrice = Number(btn.getAttribute('data-price')) || null;

    const matched =
      activeCatalogMenus.find((entry) => entry.menu_id === attrMenuId) ||
      activeCatalogMenus.find((entry) => entry.name.toLowerCase() === attrName.toLowerCase());

    const menuId = matched?.menu_id || (Number.isInteger(attrMenuId) && attrMenuId > 0 ? attrMenuId : null);
    const name = matched?.name || attrName;
    const price = matched ? matched.price : attrPrice;
    const stock = matched && matched.stock !== undefined ? Number(matched.stock) : 99;
    const minOrder = matched ? Math.max(1, Number(matched.minimum_order) || 1) : 1;

    if (!menuId || price === null || price <= 0) {
      showToast('Contact us to confirm the price for this menu.');
      return;
    }
    if (stock <= 0) {
      showToast(`"${name}" is currently out of stock.`);
      return;
    }

    let cart = [];
    try {
      cart = JSON.parse(localStorage.getItem('mojoCart') || '[]');
    } catch {
      cart = [];
    }
    const existing = cart.find(
      (entry) => Number(entry.menu_id) === menuId || entry.name === name
    );
    if (existing) {
      if (existing.qty + 1 > stock) {
        showToast(`Only ${stock} available in stock for "${name}".`);
        return;
      }
      existing.menu_id = menuId;
      existing.price = price;
      existing.stock = stock;
      existing.minimum_order = minOrder;
      existing.qty += 1;
    } else {
      cart.push({
        menu_id: menuId,
        name,
        description: matched?.description || '',
        price,
        image_url: matched?.image_url || '',
        qty: minOrder,
        note: '',
        stock,
        minimum_order: minOrder,
      });
    }
    localStorage.setItem('mojoCart', JSON.stringify(cart));
    void saveCartToSupabase(cart);
    syncCartBadge();
    const total = cart.reduce((sum, entry) => sum + entry.qty, 0);
    showToast(`Added "${name}" to cart (${total} item${total > 1 ? 's' : ''})`);
  });
});

goToSlide(0, { resetTimer: true });
