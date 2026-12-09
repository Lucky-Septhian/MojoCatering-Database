import { clearLocalAuthState, syncLocalAuthState } from './lib/authGuard.js';
import { supabase } from './lib/supabase.js';

const feedbackEl = document.getElementById('authFeedback');

function showFeedback(message, type = 'success') {
  if (!feedbackEl) return;
  feedbackEl.textContent = message;
  feedbackEl.className = `auth-feedback auth-feedback--${type}`;
}

function getErrorMessage(error) {
  if (error instanceof Error) return error.message;
  return 'An unexpected error occurred. Please try again.';
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validatePasswordStrength(password) {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'Password must contain at least one letter and one number.';
  }
  return '';
}

const registerForm = document.getElementById('registerForm');
registerForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  void (async () => {
    const submitButton = registerForm.querySelector('button[type="submit"]');
    const fullName = registerForm.fullName.value.trim();
    const email = registerForm.email.value.trim();
    const password = registerForm.password.value;
    const confirmPassword = registerForm.confirmPassword.value;
    const agreeTerms = registerForm.agreeTerms.checked;

    if (!fullName || !email || !password || !confirmPassword) {
      showFeedback('Please complete all required fields.', 'error');
      return;
    }
    if (!isValidEmail(email)) {
      showFeedback('Please enter a valid email address.', 'error');
      return;
    }
    const passwordError = validatePasswordStrength(password);
    if (passwordError) {
      showFeedback(passwordError, 'error');
      return;
    }
    if (!supabase) {
      showFeedback('Account service is unavailable. Please try again later.', 'error');
      return;
    }
    if (password !== confirmPassword) {
      showFeedback('Passwords do not match.', 'error');
      return;
    }
    if (!agreeTerms) {
      showFeedback('Please agree to the Terms of Service and Privacy Policy.', 'error');
      return;
    }

    submitButton.disabled = true;
    try {
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName },
          emailRedirectTo: new URL('/customer/login.html', window.location.origin).toString(),
        },
      });

      if (error) {
        showFeedback(error.message, 'error');
        return;
      }

      showFeedback(`Registration started. Check ${email} to confirm your account.`);
    } catch (error) {
      console.error(error);
      showFeedback(getErrorMessage(error), 'error');
    } finally {
      submitButton.disabled = false;
    }
  })();
});

const loginForm = document.getElementById('loginForm');
if (loginForm) {
  const loginParams = new URLSearchParams(window.location.search);
  const errorParam = loginParams.get('error');
  const resetParam = loginParams.get('reset');
  if (errorParam === 'auth_required') {
    showFeedback('Please log in to continue.', 'error');
  } else if (errorParam === 'service_unavailable') {
    showFeedback('Authentication service is unavailable.', 'error');
  } else if (resetParam === 'success') {
    showFeedback('Password updated successfully. Please log in with your new password.');
  }
}

loginForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  void (async () => {
    const submitButton = loginForm.querySelector('button[type="submit"]');
    const email = loginForm.email.value.trim();
    const password = loginForm.password.value;

    if (!email || !password) {
      showFeedback('Please enter your email and password.', 'error');
      return;
    }
    if (!isValidEmail(email)) {
      showFeedback('Please enter a valid email address.', 'error');
      return;
    }
    if (!supabase) {
      showFeedback('Account service is unavailable. Please try again later.', 'error');
      return;
    }

    submitButton.disabled = true;
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        showFeedback(error.message, 'error');
        return;
      }

      const { data: profile, error: profileError } = await supabase
        .from('users')
        .select('user_name, user_role, record_status')
        .eq('auth_user_id', data.user.id)
        .maybeSingle();

      if (profileError) {
        await supabase.auth.signOut().catch(() => {});
        clearLocalAuthState({ clearUserData: true });
        showFeedback(profileError.message, 'error');
        return;
      }
      if (!profile) {
        await supabase.auth.signOut().catch(() => {});
        clearLocalAuthState({ clearUserData: true });
        showFeedback('Your account profile was not found. Please contact support.', 'error');
        return;
      }
      if (profile.record_status !== 'Active') {
        await supabase.auth.signOut().catch(() => {});
        clearLocalAuthState({ clearUserData: true });
        showFeedback('Your account is inactive. Please contact support.', 'error');
        return;
      }

      const role = profile.user_role.toLowerCase();
      const destinations = {
        customer: '/customer/index.html',
        courier: '/courier/dashboard.html',
        admin: '/admin/dashboard.html',
      };
      const destination = destinations[role];
      if (!destination) {
        await supabase.auth.signOut().catch(() => {});
        clearLocalAuthState({ clearUserData: true });
        showFeedback('Your account has an unsupported role. Please contact support.', 'error');
        return;
      }

      clearLocalAuthState({ clearUserData: true });
      syncLocalAuthState(profile);
      window.location.href = destination;
    } catch (error) {
      console.error(error);
      showFeedback(getErrorMessage(error), 'error');
    } finally {
      submitButton.disabled = false;
    }
  })();
});

const forgotForm = document.getElementById('forgotForm');
forgotForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  void (async () => {
    const submitButton = forgotForm.querySelector('button[type="submit"]');
    const email = forgotForm.email.value.trim();

    if (!email) {
      showFeedback('Please enter your email address.', 'error');
      return;
    }
    if (!isValidEmail(email)) {
      showFeedback('Please enter a valid email address.', 'error');
      return;
    }
    if (!supabase) {
      showFeedback('Account service is unavailable. Please try again later.', 'error');
      return;
    }

    if (submitButton) submitButton.disabled = true;
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: new URL('/customer/reset-password.html', window.location.origin).toString(),
      });
      if (error) {
        showFeedback(error.message, 'error');
        return;
      }

      window.location.href = `/customer/forgot-password-sent.html?email=${encodeURIComponent(email)}`;
    } catch (error) {
      console.error(error);
      showFeedback(getErrorMessage(error), 'error');
    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  })();
});

/* Forgot Password Page 2 — display submitted email & countdown timer */
const sentEmailEl = document.getElementById('sentEmailAddress');
const sentParams = new URLSearchParams(window.location.search);
const sentEmail = (sentParams.get('email') || '').trim();
if (sentEmailEl && sentEmail) {
  sentEmailEl.textContent = sentEmail;
}

const resendBtn = document.getElementById('resendBtn');
const resendPrefix = document.getElementById('resendPrefix');
if (resendBtn && resendPrefix) {
  let seconds = 52;
  let timerId = null;

  const startCountdown = () => {
    window.clearInterval(timerId);
    seconds = 52;
    resendBtn.disabled = true;
    resendPrefix.textContent = 'Resend email in ';
    resendBtn.textContent = `${seconds} seconds`;

    timerId = window.setInterval(() => {
      seconds -= 1;
      if (seconds <= 0) {
        window.clearInterval(timerId);
        resendPrefix.textContent = '';
        resendBtn.textContent = 'Resend email';
        resendBtn.disabled = false;
      } else {
        resendBtn.textContent = `${seconds} second${seconds === 1 ? '' : 's'}`;
      }
    }, 1000);
  };

  startCountdown();
  resendBtn.addEventListener('click', () => {
    if (resendBtn.disabled) return;
    void (async () => {
      if (!supabase) {
        showFeedback('Account service is unavailable. Please try again later.', 'error');
        return;
      }
      if (!sentEmail || !isValidEmail(sentEmail)) {
        showFeedback('No valid email address was found. Please request a reset again.', 'error');
        return;
      }

      resendBtn.disabled = true;
      try {
        const { error } = await supabase.auth.resetPasswordForEmail(sentEmail, {
          redirectTo: new URL('/customer/reset-password.html', window.location.origin).toString(),
        });
        if (error) {
          showFeedback(error.message, 'error');
          resendBtn.disabled = false;
          return;
        }
        showFeedback(`A new password reset link has been sent to ${sentEmail}.`);
        startCountdown();
      } catch (error) {
        console.error(error);
        showFeedback(getErrorMessage(error), 'error');
        resendBtn.disabled = false;
      }
    })();
  });
}

/* Reset Password Page — handle PASSWORD_RECOVERY session and update password */
const resetPasswordForm = document.getElementById('resetPasswordForm');
if (resetPasswordForm) {
  let hasRecoverySession = false;
  const searchParams = new URLSearchParams(window.location.search);
  const urlIndicatesRecovery =
    window.location.hash.includes('type=recovery') ||
    searchParams.get('type') === 'recovery' ||
    searchParams.has('code') ||
    searchParams.has('token_hash');

  if (!supabase) {
    showFeedback('Account service is unavailable. Please try again later.', 'error');
  } else {
    supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' || (event === 'SIGNED_IN' && session && urlIndicatesRecovery)) {
        hasRecoverySession = true;
        showFeedback('Recovery link verified. Enter your new password.');
      }
    });

    void supabase.auth.getSession().then(({ data }) => {
      if (data?.session && urlIndicatesRecovery) {
        hasRecoverySession = true;
      } else if (data?.session && !urlIndicatesRecovery && !hasRecoverySession) {
        showFeedback('To change your password while logged in, please use Profile > Security.', 'error');
      } else if (!urlIndicatesRecovery && !hasRecoverySession) {
        showFeedback('Open the password reset link from your email to continue.', 'error');
      }
    });
  }

  resetPasswordForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      const submitButton = resetPasswordForm.querySelector('button[type="submit"]');
      const newPassword = resetPasswordForm.newPassword.value;
      const confirmPassword = resetPasswordForm.confirmPassword.value;

      if (!newPassword || !confirmPassword) {
        showFeedback('Please complete all password fields.', 'error');
        return;
      }
      const passwordError = validatePasswordStrength(newPassword);
      if (passwordError) {
        showFeedback(passwordError, 'error');
        return;
      }
      if (newPassword !== confirmPassword) {
        showFeedback('Passwords do not match.', 'error');
        return;
      }
      if (!supabase) {
        showFeedback('Account service is unavailable. Please try again later.', 'error');
        return;
      }

      if (!hasRecoverySession && urlIndicatesRecovery) {
        const { data } = await supabase.auth.getSession();
        hasRecoverySession = Boolean(data?.session);
      }
      if (!hasRecoverySession) {
        showFeedback('Your password reset link is invalid, expired, or requires Profile > Security.', 'error');
        return;
      }

      if (submitButton) submitButton.disabled = true;
      try {
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        if (error) {
          showFeedback(error.message, 'error');
          return;
        }

        await supabase.auth.signOut().catch(() => {});
        clearLocalAuthState({ clearUserData: true });
        window.location.replace('/customer/login.html?reset=success');
      } catch (error) {
        console.error(error);
        showFeedback(getErrorMessage(error), 'error');
      } finally {
        if (submitButton) submitButton.disabled = false;
      }
    })();
  });
}
