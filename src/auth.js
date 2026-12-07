const feedbackEl = document.getElementById('authFeedback');

function showFeedback(message, type = 'success') {
  if (!feedbackEl) return;
  feedbackEl.textContent = message;
  feedbackEl.className = `auth-feedback auth-feedback--${type}`;
}

const registerForm = document.getElementById('registerForm');
registerForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  const fullName = registerForm.fullName.value.trim();
  const email = registerForm.email.value.trim();
  const password = registerForm.password.value;
  const confirmPassword = registerForm.confirmPassword.value;
  const agreeTerms = registerForm.agreeTerms.checked;

  if (!fullName || !email || !password || !confirmPassword) {
    showFeedback('Please complete all required fields.', 'error');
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

  localStorage.setItem('isLoggedIn', 'true');
  localStorage.setItem('userName', fullName);
  try {
    const prevProfile = JSON.parse(localStorage.getItem('mojoProfile') || '{}');
    localStorage.setItem(
      'mojoProfile',
      JSON.stringify({
        phone: '0812-0000-0001',
        ...prevProfile,
        full_name: fullName,
        email,
      })
    );
  } catch {
    // ignore
  }
  window.location.href = '/customer/index.html';
});

const loginForm = document.getElementById('loginForm');
loginForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  const name = loginForm.name.value.trim();
  const email = loginForm.email.value.trim();
  const password = loginForm.password.value;

  if (!name || !email || !password) {
    showFeedback('Please enter your name, email, and password.', 'error');
    return;
  }

  localStorage.setItem('isLoggedIn', 'true');
  localStorage.setItem('userName', name);
  try {
    const prevProfile = JSON.parse(localStorage.getItem('mojoProfile') || '{}');
    localStorage.setItem(
      'mojoProfile',
      JSON.stringify({
        phone: '0812-0000-0001',
        ...prevProfile,
        full_name: name,
        email,
      })
    );
  } catch {
    // ignore
  }
  const lowerEmail = email.toLowerCase();
  if (lowerEmail.includes('admin')) {
    localStorage.setItem('userRole', 'admin');
    window.location.href = '/admin/dashboard.html';
    return;
  }
  if (lowerEmail.includes('courier') || lowerEmail.includes('kurir')) {
    localStorage.setItem('userRole', 'courier');
    window.location.href = '/courier/dashboard.html';
    return;
  }
  localStorage.setItem('userRole', 'customer');
  window.location.href = '/customer/index.html';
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
