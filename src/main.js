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

goToSlide(0, { resetTimer: true });
