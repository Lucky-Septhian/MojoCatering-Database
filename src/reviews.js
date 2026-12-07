import { reviews } from './data/reviewData.js';
import { initNavbar } from './navbar.js';

const reviewsGrid = document.getElementById('reviewsGrid');
const toastEl = document.getElementById('actionToast');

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

function renderStars(count) {
  return Array.from({ length: 5 }, (_, idx) =>
    `<span class="review-card__star" aria-hidden="true">${idx < count ? '&#9733;' : '&#9734;'}</span>`
  ).join('');
}

function renderReviews() {
  if (!reviewsGrid) return;

  reviewsGrid.innerHTML = reviews
    .map(
      (item) => `
      <article class="review-card" data-review-id="${item.review_id}">
        <div class="review-card__avatar-wrap">
          <img
            src="${item.avatar_url}"
            alt="${item.customer_name}"
            class="review-card__avatar"
            width="72"
            height="72"
          />
        </div>

        <h2 class="review-card__name">${item.customer_name}</h2>

        <div class="review-card__quote-divider" aria-hidden="true">
          <span class="review-card__line"></span>
          <span class="review-card__quote-badge">&ldquo;</span>
          <span class="review-card__line"></span>
        </div>

        <p class="review-card__comment">&ldquo;${item.comment}&rdquo;</p>

        <div class="review-card__stars" aria-label="${item.rating} out of 5 stars">
          ${renderStars(item.rating)}
        </div>
      </article>
    `
    )
    .join('');
}

renderReviews();
