import { reviews } from './data/reviewData.js';
import { fetchReviews } from './data/supabaseStore.js';
import { escapeHtml, safeImageUrl } from './lib/sanitize.js';
import { initNavbar } from './navbar.js';

const reviewsGrid = document.getElementById('reviewsGrid');
const summaryAvgEl = document.getElementById('reviewsSummaryAvg');
const summaryCountEl = document.getElementById('reviewsSummaryCount');
const toastEl = document.getElementById('actionToast');

let toastTimer = null;
let visibleReviews = reviews;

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

function renderStars(count) {
  const safeRating = Math.max(0, Math.min(5, Math.round(Number(count) || 0)));
  return Array.from({ length: 5 }, (_, idx) =>
    `<span class="review-card__star" aria-hidden="true">${idx < safeRating ? '&#9733;' : '&#9734;'}</span>`
  ).join('');
}

function updateSummaryStats() {
  if (!visibleReviews.length) return;
  const avg =
    visibleReviews.reduce((sum, item) => sum + (Number(item.rating) || 5), 0) /
    visibleReviews.length;
  if (summaryAvgEl) summaryAvgEl.textContent = avg.toFixed(1);
  if (summaryCountEl) {
    summaryCountEl.textContent = `Based on ${visibleReviews.length} verified customer ${
      visibleReviews.length === 1 ? 'review' : 'reviews'
    }`;
  }
}

function renderReviews() {
  if (!reviewsGrid) return;
  updateSummaryStats();

  reviewsGrid.innerHTML = visibleReviews
    .map((item) => {
      const safeId = escapeHtml(String(item.review_id));
      const safeAvatar = escapeHtml(safeImageUrl(item.avatar_url, '/images/icon-account.svg'));
      const safeName = escapeHtml(item.customer_name);
      const dishTag = item.menu_ordered
        ? `<span class="review-card__dish-tag" title="${escapeHtml(item.menu_ordered)}">${escapeHtml(item.menu_ordered)}</span>`
        : '<span class="review-card__dish-tag">Catering Order</span>';
      const safeRating = escapeHtml(String(item.rating));

      return `
      <article class="review-card" data-review-id="${safeId}">
        <div class="review-card__top">
          <div class="review-card__stars" aria-label="${safeRating} out of 5 stars">
            ${renderStars(item.rating)}
          </div>
          ${dishTag}
        </div>

        <p class="review-card__comment">&ldquo;${escapeHtml(item.comment)}&rdquo;</p>

        <div class="review-card__author">
          <img
            src="${safeAvatar}"
            alt="${safeName}"
            class="review-card__avatar"
            width="44"
            height="44"
            loading="lazy"
          />
          <div>
            <h3 class="review-card__name">${safeName}</h3>
            <span class="review-card__verified">Verified Mojo Kitchen Customer</span>
          </div>
        </div>
      </article>
    `;
    })
    .join('');
}

renderReviews();
void fetchReviews().then((data) => {
  if (data) {
    visibleReviews = data.length ? data : reviews;
    renderReviews();
  }
});
