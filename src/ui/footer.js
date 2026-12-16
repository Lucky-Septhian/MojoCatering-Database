/**
 * Shared Customer Site Footer (rendered idempotently across customer navbar pages)
 */

export function mountCustomerFooter({ container = null } = {}) {
  if (typeof document === 'undefined' || document.querySelector('.mk-footer')) return;

  const target =
    container || document.getElementById('pageWrapper') || document.querySelector('.page-wrapper') || document.body;

  const footer = document.createElement('footer');
  footer.className = 'mk-footer';
  footer.setAttribute('aria-label', 'Mojo Kitchen site footer');
  footer.innerHTML = `
    <div class="mk-footer__inner">
      <div>
        <p class="mk-footer__brand">Mojo Kitchen</p>
        <p class="mk-footer__tagline">
          Handcrafted Indonesian heritage catering in Kota Malang since 2010 &mdash; fragrant nasi kuning, ceremonial tumpeng platters, and classic Nusantara dishes made fresh to order.
        </p>
        <a href="/customer/menu.html" class="mk-footer__cta">Order Catering Now &rarr;</a>
      </div>

      <div>
        <h2 class="mk-footer__heading">Explore Menu</h2>
        <ul class="mk-footer__list">
          <li><a href="/customer/menu.html" class="mk-footer__link">Full Menu Catalog</a></li>
          <li><a href="/customer/menu.html?category=packages" class="mk-footer__link">Tumpeng &amp; Packages</a></li>
          <li><a href="/customer/reservation.html" class="mk-footer__link">Event Reservation</a></li>
          <li><a href="/customer/about.html#reviews" class="mk-footer__link">Customer Stories</a></li>
          <li><a href="/customer/about.html" class="mk-footer__link">Our Heritage Story</a></li>
        </ul>
      </div>

      <div>
        <h2 class="mk-footer__heading">My Account</h2>
        <ul class="mk-footer__list">
          <li><a href="/customer/cart.html" class="mk-footer__link">Shopping Cart</a></li>
          <li><a href="/customer/profile-orders.html" class="mk-footer__link">Active Orders</a></li>
          <li><a href="/customer/profile-history.html" class="mk-footer__link">Order History &amp; Reviews</a></li>
          <li><a href="/customer/profile-addresses.html" class="mk-footer__link">Saved Addresses</a></li>
          <li><a href="/customer/profile.html" class="mk-footer__link">Account Settings</a></li>
        </ul>
      </div>

      <div>
        <h2 class="mk-footer__heading">Service Guidelines</h2>
        <p class="mk-footer__meta"><strong>Service Area:</strong> Kota Malang, Jawa Timur</p>
        <p class="mk-footer__meta"><strong>Delivery Fee:</strong> Free above Rp 500.000 (Rp 20.000 flat under)</p>
        <p class="mk-footer__meta"><strong>Lead Time:</strong> Min. H-1 Regular &middot; H-2 Special Pre-Order</p>
        <p class="mk-footer__meta"><strong>Event Bookings:</strong> Min. H-2 (07:00&ndash;16:00 WIB)</p>
      </div>
    </div>

    <div class="mk-footer__bottom">
      <span>&copy; 2026 Mojo Kitchen Catering Co. &middot; Established 2010 in Kota Malang.</span>
      <span>Fresh Made-to-Order Indonesian Catering</span>
    </div>
  `;

  target.appendChild(footer);
}
