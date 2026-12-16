import {
  clearLocalAuthState,
  getVerifiedSessionProfile,
  signOutUser,
} from './lib/authGuard.js';
import { escapeHtml } from './lib/sanitize.js';
import { supabase } from './lib/supabase.js';
import { mountCustomerFooter } from './ui/footer.js';

/**
 * Shared Navigation Bar & Mobile Drawer Controller
 * Handles Guest / Logged-in state, Role-aware dropdown links, Logout,
 * Cart badge sync, Accessibility skip-link, and Customer Footer.
 */

export function getCartCount() {
  try {
    const cart = JSON.parse(localStorage.getItem('mojoCart') || '[]');
    return cart.reduce((sum, entry) => sum + (Number(entry.qty) || 0), 0);
  } catch {
    return 0;
  }
}

export function syncCartBadge() {
  const badge = document.getElementById('navCartBadge');
  if (!badge) return;

  const total = getCartCount();
  badge.textContent = String(total);
  badge.hidden = total === 0;
}

export function getSafeUserName(fallback = 'Account') {
  const storedName = (localStorage.getItem('userName') || '').trim();
  return storedName || fallback;
}

function getSafeUserRole() {
  return (localStorage.getItem('userRole') || '').trim().toLowerCase();
}

function injectSkipLink() {
  if (typeof document === 'undefined' || document.querySelector('.skip-link')) return;
  const mainTarget =
    document.querySelector('main') || document.querySelector('.page-wrapper');
  if (!mainTarget) return;
  if (!mainTarget.id) mainTarget.id = 'mainContent';
  if (!mainTarget.hasAttribute('tabindex')) mainTarget.setAttribute('tabindex', '-1');

  const skip = document.createElement('a');
  skip.className = 'skip-link';
  skip.href = `#${mainTarget.id}`;
  skip.textContent = 'Skip to main content';
  document.body.insertBefore(skip, document.body.firstChild);
}

function normalizeNavLinks(navbarEl) {
  if (!navbarEl) return [];
  const navList = navbarEl.querySelector('.nav-links');
  if (navList) {
    navList.querySelectorAll('a[href="/customer/reviews.html"]').forEach((el) => {
      el.closest('li')?.remove();
    });
  }

  const path = window.location.pathname || '';
  const links = Array.from(navbarEl.querySelectorAll('.nav-link'));
  links.forEach((link) => {
    const href = link.getAttribute('href') || '';
    if (
      (path.includes('/customer/index') && (href === '#home' || href.includes('/customer/index'))) ||
      ((path.includes('/customer/about') || path.includes('/customer/reviews')) &&
        href.includes('/customer/about')) ||
      (path.includes('/customer/menu') && href.includes('/customer/menu')) ||
      (path.includes('/customer/reservation') && href.includes('/customer/reservation'))
    ) {
      link.classList.add('nav-link--active');
      link.setAttribute('aria-current', 'page');
    }
  });

  return links.map((l) => ({
    label: l.textContent.trim(),
    href: l.getAttribute('href') || '/customer/index.html',
    active: l.classList.contains('nav-link--active'),
  }));
}

function renderDropdownLinks(profileDropdown, logoutBtn) {
  if (!profileDropdown || !logoutBtn) return;
  profileDropdown.querySelectorAll('[data-injected-nav="true"]').forEach((el) => el.remove());

  const role = getSafeUserRole();
  const items = [];
  if (role === 'admin') {
    items.push({ label: 'Admin Dashboard', href: '/admin/dashboard.html' });
  } else if (role === 'courier') {
    items.push({ label: 'Courier Portal', href: '/courier/dashboard.html' });
  }
  items.push({ label: 'My Profile', href: '/customer/profile.html' });
  if (role !== 'admin' && role !== 'courier') {
    items.push({ label: 'My Orders', href: '/customer/profile-orders.html' });
    items.push({ label: 'Saved Addresses', href: '/customer/profile-addresses.html' });
  }

  items.forEach((item) => {
    const link = document.createElement('a');
    link.href = item.href;
    link.className = 'profile-dropdown__item';
    link.setAttribute('role', 'menuitem');
    link.setAttribute('data-injected-nav', 'true');
    link.textContent = item.label;
    profileDropdown.insertBefore(link, logoutBtn);
  });
}

function createMobileDrawer(navbarEl, navItems, onLogout) {
  if (!navbarEl) return { syncDrawerAuth: () => {} };

  let toggleBtn = document.getElementById('mobileMenuBtn');
  if (!toggleBtn) {
    toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.id = 'mobileMenuBtn';
    toggleBtn.className = 'nav-mobile-toggle';
    toggleBtn.setAttribute('aria-label', 'Open navigation menu');
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.setAttribute('aria-controls', 'mobileNavDrawer');
    toggleBtn.innerHTML =
      '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    navbarEl.insertBefore(toggleBtn, navbarEl.firstChild);
  }

  let backdrop = document.getElementById('mobileNavBackdrop');
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'mobileNavBackdrop';
    backdrop.className = 'mk-drawer-backdrop';
    backdrop.hidden = true;
    backdrop.innerHTML = `
      <aside class="mk-drawer" id="mobileNavDrawer" role="dialog" aria-modal="true" aria-label="Mobile navigation">
        <div class="mk-drawer__header">
          <span class="mk-drawer__brand">Mojo Kitchen</span>
          <button type="button" class="mk-drawer__close" id="mobileDrawerCloseBtn" aria-label="Close menu">&times;</button>
        </div>
        <nav class="mk-drawer__nav" id="mobileDrawerLinks" aria-label="Mobile links">
          ${navItems
            .map(
              (item) =>
                `<a href="${escapeHtml(item.href)}" class="mk-drawer__link ${
                  item.active ? 'mk-drawer__link--active' : ''
                }">${escapeHtml(item.label)}</a>`
            )
            .join('')}
        </nav>
        <div class="mk-drawer__footer" id="mobileDrawerFooter"></div>
      </aside>
    `;
    document.body.appendChild(backdrop);
  }

  const closeBtn = backdrop.querySelector('#mobileDrawerCloseBtn');
  const footerEl = backdrop.querySelector('#mobileDrawerFooter');

  function openDrawer() {
    backdrop.hidden = false;
    toggleBtn.setAttribute('aria-expanded', 'true');
    closeBtn?.focus();
  }

  function closeDrawer() {
    if (backdrop.hidden) return;
    backdrop.hidden = true;
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.focus();
  }

  function syncDrawerAuth() {
    if (!footerEl) return;
    const isLoggedIn = localStorage.getItem('isLoggedIn') === 'true';
    const userName = getSafeUserName('Account');
    const role = getSafeUserRole();

    if (!isLoggedIn) {
      footerEl.innerHTML = `
        <a href="/customer/login.html" class="mk-btn mk-btn--turmeric">Log In</a>
        <a href="/customer/register.html" class="mk-btn mk-btn--outline">Create Account</a>
      `;
      return;
    }

    const portalLink =
      role === 'admin'
        ? '<a href="/admin/dashboard.html" class="mk-drawer__link">Admin Dashboard</a>'
        : role === 'courier'
          ? '<a href="/courier/dashboard.html" class="mk-drawer__link">Courier Portal</a>'
          : '<a href="/customer/profile-orders.html" class="mk-drawer__link">My Orders</a>';

    footerEl.innerHTML = `
      <p style="margin:0 0 6px;font-size:13px;color:var(--ink-secondary);">Signed in as <strong style="color:var(--ink-primary);">${escapeHtml(userName)}</strong></p>
      ${portalLink}
      <a href="/customer/profile.html" class="mk-drawer__link">My Profile</a>
      <button type="button" class="mk-btn mk-btn--danger" id="mobileDrawerLogoutBtn">Logout</button>
    `;
    footerEl.querySelector('#mobileDrawerLogoutBtn')?.addEventListener('click', () => {
      closeDrawer();
      void onLogout();
    });
  }

  toggleBtn.addEventListener('click', openDrawer);
  closeBtn?.addEventListener('click', closeDrawer);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) closeDrawer();
  });
  backdrop.querySelector('#mobileDrawerLinks')?.addEventListener('click', (event) => {
    if (event.target.closest('a')) closeDrawer();
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !backdrop.hidden) {
      closeDrawer();
    }
  });

  syncDrawerAuth();
  return { syncDrawerAuth };
}

export function initNavbar({ onToast, onCartClick, withFooter = true } = {}) {
  injectSkipLink();

  const navbarEl = document.querySelector('.navbar');
  const guestNavActions = document.getElementById('guestNavActions');
  const userNavActions = document.getElementById('userNavActions');
  const navbarUserName = document.getElementById('navbarUserName');
  const dropdownUserName = document.getElementById('dropdownUserName');
  const profileMenuBtn = document.getElementById('profileMenuBtn');
  const profileDropdown = document.getElementById('profileDropdown');
  const logoutBtn = document.getElementById('logoutBtn');
  const navCartBtn = document.getElementById('navCartBtn');

  // Avoid duplicate screen-reader announcement alongside user name
  const triggerAvatar = profileMenuBtn?.querySelector('img');
  if (triggerAvatar) triggerAvatar.alt = '';

  const navItems = normalizeNavLinks(navbarEl);

  function closeDropdown() {
    if (profileDropdown) profileDropdown.hidden = true;
    profileMenuBtn?.setAttribute('aria-expanded', 'false');
  }

  async function handleLogout() {
    try {
      const path = window.location.pathname || '';
      const isProtectedCustomerPage =
        path.includes('/customer/profile') ||
        path.includes('/customer/cart') ||
        path.includes('/customer/checkout') ||
        path.includes('/customer/payment') ||
        path.includes('/customer/approval') ||
        path.includes('/customer/order-') ||
        path.includes('/customer/reservation');
      const { ok, error } = await signOutUser({
        redirectTo: isProtectedCustomerPage ? '/customer/index.html' : null,
      });
      if (!ok) {
        onToast?.(`Unable to log out: ${error?.message || 'Unknown error'}`);
        return;
      }

      closeDropdown();
      syncAuthNavbar();
      onToast?.('You have been logged out.');
    } catch (error) {
      console.error(error);
      onToast?.(error instanceof Error ? error.message : 'Unable to log out.');
    }
  }

  const { syncDrawerAuth } = createMobileDrawer(navbarEl, navItems, handleLogout);

  function syncAuthNavbar() {
    const isLoggedIn = localStorage.getItem('isLoggedIn') === 'true';
    const storedName = getSafeUserName('Account');
    if (guestNavActions) guestNavActions.hidden = isLoggedIn;
    if (userNavActions) userNavActions.hidden = !isLoggedIn;
    if (navbarUserName) navbarUserName.textContent = storedName;
    if (dropdownUserName) dropdownUserName.textContent = storedName;

    if (isLoggedIn) {
      renderDropdownLinks(profileDropdown, logoutBtn);
    } else {
      closeDropdown();
    }
    syncDrawerAuth();
    syncCartBadge();
  }

  profileMenuBtn?.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!profileDropdown) return;
    const willOpen = profileDropdown.hidden;
    profileDropdown.hidden = !willOpen;
    profileMenuBtn.setAttribute('aria-expanded', String(willOpen));
  });

  document.addEventListener('click', (event) => {
    if (
      profileDropdown &&
      !profileDropdown.hidden &&
      !profileDropdown.contains(event.target) &&
      !profileMenuBtn?.contains(event.target)
    ) {
      closeDropdown();
    }
  });

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && profileDropdown && !profileDropdown.hidden) {
      closeDropdown();
      profileMenuBtn?.focus();
    }
  });

  logoutBtn?.addEventListener('click', () => {
    void handleLogout();
  });

  navCartBtn?.addEventListener('click', () => {
    if (onCartClick) {
      onCartClick(getCartCount());
      return;
    }
    window.location.href = '/customer/cart.html';
  });

  window.addEventListener('storage', syncAuthNavbar);
  window.addEventListener('pageshow', syncAuthNavbar);

  syncAuthNavbar();

  if (withFooter) {
    mountCustomerFooter();
  }

  if (supabase) {
    void getVerifiedSessionProfile().then((profile) => {
      if (!profile && localStorage.getItem('isLoggedIn') === 'true') {
        clearLocalAuthState({ clearUserData: true });
      }
      syncAuthNavbar();
    });

    supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        clearLocalAuthState({ clearUserData: true });
        syncAuthNavbar();
      } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        void getVerifiedSessionProfile().then(() => syncAuthNavbar());
      }
    });
  }

  return { syncAuthNavbar, syncCartBadge };
}
