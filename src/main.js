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
let currentSlide = 0;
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

/* ==========================================================================
   4-Slide Homepage Carousel
   ========================================================================== */
function goToSlide(index) {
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
}

prevBtn?.addEventListener('click', () => goToSlide(currentSlide - 1));
nextBtn?.addEventListener('click', () => goToSlide(currentSlide + 1));

gotoButtons.forEach((el) => {
  el.addEventListener('click', (event) => {
    const target = Number(el.getAttribute('data-goto-slide'));
    if (!Number.isNaN(target)) {
      event.preventDefault();
      goToSlide(target);
    }
  });
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowRight') {
    goToSlide(currentSlide + 1);
  } else if (event.key === 'ArrowLeft') {
    goToSlide(currentSlide - 1);
  }
});

addCartButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const item = btn.getAttribute('data-item') || 'Menu item';
    const price = Number(btn.getAttribute('data-price')) || null;
    let cart = [];
    try {
      cart = JSON.parse(localStorage.getItem('mojoCart') || '[]');
    } catch {
      cart = [];
    }
    const existing = cart.find((entry) => entry.name === item);
    if (existing) {
      existing.qty += 1;
    } else {
      cart.push({ menu_id: Date.now(), name: item, price, qty: 1 });
    }
    localStorage.setItem('mojoCart', JSON.stringify(cart));
    syncCartBadge();
    const total = cart.reduce((sum, entry) => sum + entry.qty, 0);
    showToast(`Added "${item}" to cart (${total} item${total > 1 ? 's' : ''})`);
  });
});

goToSlide(0);
