import {
  clearLocalAuthState,
  getVerifiedSessionProfile,
  signOutUser,
} from './lib/authGuard.js';
import { supabase } from './lib/supabase.js';

/**
 * Shared Navigation Bar controller (Guest / Logged-in state, Profile dropdown,
 * Logout, and Cart badge synced via localStorage across all pages.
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

export function getSafeUserName(fallback = 'Budi Santoso') {
  const storedName = (localStorage.getItem('userName') || '').trim();
  return storedName || fallback;
}

export function initNavbar({ onToast, onCartClick } = {}) {
  const guestNavActions = document.getElementById('guestNavActions');
  const userNavActions = document.getElementById('userNavActions');
  const navbarUserName = document.getElementById('navbarUserName');
  const dropdownUserName = document.getElementById('dropdownUserName');
  const profileMenuBtn = document.getElementById('profileMenuBtn');
  const profileDropdown = document.getElementById('profileDropdown');
  const logoutBtn = document.getElementById('logoutBtn');
  const navCartBtn = document.getElementById('navCartBtn');

  // Inject "My Profile" link into every page's profile dropdown automatically
  if (profileDropdown && logoutBtn && !profileDropdown.querySelector('.profile-dropdown__profile')) {
    const profileLink = document.createElement('a');
    profileLink.href = '/customer/profile.html';
    profileLink.className = 'profile-dropdown__profile';
    profileLink.setAttribute('role', 'menuitem');
    profileLink.textContent = 'My Profile';
    profileLink.style.cssText =
      'display:block;width:100%;padding:9px 12px;margin-bottom:6px;border-radius:8px;background:#f3f4f6;color:#111827;font-family:Inter,sans-serif;font-weight:600;font-size:14px;text-decoration:none;text-align:left;';
    profileDropdown.insertBefore(profileLink, logoutBtn);
  }

  function closeDropdown() {
    if (profileDropdown) profileDropdown.hidden = true;
    profileMenuBtn?.setAttribute('aria-expanded', 'false');
  }

  function syncAuthNavbar() {
    const isLoggedIn = localStorage.getItem('isLoggedIn') === 'true';
    const storedName = getSafeUserName('Budi Santoso');
    if (guestNavActions) guestNavActions.hidden = isLoggedIn;
    if (userNavActions) userNavActions.hidden = !isLoggedIn;
    if (navbarUserName) navbarUserName.textContent = storedName;
    if (dropdownUserName) dropdownUserName.textContent = storedName;

    if (!isLoggedIn) {
      closeDropdown();
    }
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
    }
  });

  logoutBtn?.addEventListener('click', async () => {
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
