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
        .select('user_name, user_role')
        .eq('auth_user_id', data.user.id)
        .maybeSingle();

      if (profileError) {
        await supabase.auth.signOut();
        showFeedback(profileError.message, 'error');
        return;
      }
      if (!profile) {
        await supabase.auth.signOut();
        showFeedback('Your account profile was not found. Please contact support.', 'error');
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
        await supabase.auth.signOut();
        showFeedback('Your account has an unsupported role. Please contact support.', 'error');
        return;
      }

      localStorage.setItem('isLoggedIn', 'true');
      localStorage.setItem('userName', profile.user_name);
      localStorage.setItem('userRole', role);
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
  const email = forgotForm.email.value.trim();

  if (!email) {
    showFeedback('Please enter your email address.', 'error');
    return;
  }

  window.location.href = `/customer/forgot-password-sent.html?email=${encodeURIComponent(email)}`;
});

/* Forgot Password Page 2 — display submitted email & countdown timer */
const sentEmailEl = document.getElementById('sentEmailAddress');
if (sentEmailEl) {
  const params = new URLSearchParams(window.location.search);
  const email = params.get('email');
  if (email) {
    sentEmailEl.textContent = email;
  }
}

const resendBtn = document.getElementById('resendBtn');
const resendPrefix = document.getElementById('resendPrefix');
if (resendBtn && resendPrefix) {
  let seconds = 52;
  let timerId = null;

  const startCountdown = () => {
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
    if (!resendBtn.disabled) {
      startCountdown();
    }
  });
}
