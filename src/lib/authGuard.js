import { supabase } from './supabase.js';

export const ROLE_HOME = {
  customer: '/customer/index.html',
  courier: '/courier/dashboard.html',
  admin: '/admin/dashboard.html',
};

const SENSITIVE_LOCAL_KEYS = [
  'userName',
  'userRole',
  'mojoProfile',
  'mojoActivePayment',
  'mojoActiveDelivery',
  'mojoPendingCheckout',
  'mojoCart',
  'mojoCoupon',
  'mojoCouponData',
  'mojoAddresses',
  'mojoOrders',
  'mojoReservations',
  'mojoCourierJobs',
  'mojoAdminOrders',
  'mojoAdminMenus',
];

/**
 * Clears local authentication flags and optionally user-specific cached data.
 * @param {{ clearUserData?: boolean }} [options]
 */
export function clearLocalAuthState({ clearUserData = false } = {}) {
  try {
    localStorage.setItem('isLoggedIn', 'false');
    localStorage.removeItem('userName');
    localStorage.removeItem('userRole');
    if (clearUserData) {
      for (const key of SENSITIVE_LOCAL_KEYS) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Syncs verified user profile metadata into localStorage for navbar display.
 * @param {{ user_name?: string, user_role?: string }} profile
 */
export function syncLocalAuthState(profile) {
  if (!profile) return;
  try {
    localStorage.setItem('isLoggedIn', 'true');
    localStorage.setItem('userName', profile.user_name || '');
    localStorage.setItem('userRole', String(profile.user_role || '').toLowerCase());
  } catch {
    // ignore storage errors
  }
}

/**
 * Verifies the active Supabase session and fetches the corresponding active user profile.
 * Returns null cleanly for guests without throwing AuthSessionMissingError.
 * @returns {Promise<{ user_id: number, user_name: string, email: string, phone: string | null, user_role: string, record_status: string } | null>}
 */
export async function getVerifiedSessionProfile() {
  if (!supabase) return null;

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !sessionData?.session) {
    return null;
  }

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData?.user) {
    return null;
  }

  const { data: profile, error: profileError } = await supabase
    .from('users')
    .select('user_id, user_name, email, phone, user_role, record_status')
    .eq('auth_user_id', userData.user.id)
    .maybeSingle();

  if (profileError || !profile || profile.record_status !== 'Active') {
    await supabase.auth.signOut().catch(() => {});
    clearLocalAuthState({ clearUserData: true });
    return null;
  }

  syncLocalAuthState(profile);
  return profile;
}

/**
 * Protects a page against unauthenticated or unauthorized role access.
 * Hides the document root until verification completes to prevent content flash.
 * @param {{ allowedRoles?: string[], loginUrl?: string }} [options]
 */
export async function requireAuth({ allowedRoles = [], loginUrl = '/customer/login.html' } = {}) {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.style.visibility = 'hidden';
  }

  if (!supabase) {
    clearLocalAuthState({ clearUserData: true });
    window.location.replace(`${loginUrl}?error=service_unavailable`);
    return null;
  }

  const profile = await getVerifiedSessionProfile();
  if (!profile) {
    clearLocalAuthState({ clearUserData: true });
    const returnTarget = `${window.location.pathname || ''}${window.location.search || ''}`;
    const returnParam = returnTarget && !returnTarget.includes('/login.html')
      ? `&returnTo=${encodeURIComponent(returnTarget)}`
      : '';
    window.location.replace(`${loginUrl}?error=auth_required${returnParam}`);
    return null;
  }

  const role = String(profile.user_role || '').toLowerCase();
  const normalizedAllowed = allowedRoles.map((r) => String(r).toLowerCase());
  if (normalizedAllowed.length > 0 && !normalizedAllowed.includes(role)) {
    window.location.replace(ROLE_HOME[role] || loginUrl);
    return null;
  }

  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.style.visibility = '';
  }

  return profile;
}

/**
 * Signs out of Supabase Auth, clears local auth and user data, and optionally redirects.
 * @param {{ redirectTo?: string | null }} [options]
 * @returns {Promise<{ ok: boolean, error: Error | null }>}
 */
export async function signOutUser({ redirectTo = null } = {}) {
  let signOutError = null;
  if (supabase) {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) signOutError = error;
    } catch (err) {
      signOutError = err instanceof Error ? err : new Error('Sign out failed.');
    }
  }

  clearLocalAuthState({ clearUserData: true });

  if (redirectTo) {
    window.location.replace(redirectTo);
  }

  return { ok: !signOutError, error: signOutError };
}
