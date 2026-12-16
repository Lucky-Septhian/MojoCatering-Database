/**
 * Accessible Shared Confirmation & Prompt Dialogs (CSP-safe, zero inline handlers)
 */

function createBackdrop({ title, message }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'mk-modal-backdrop';

  const dialog = document.createElement('div');
  dialog.className = 'mk-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');

  const titleId = `mk-dialog-title-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const heading = document.createElement('h2');
  heading.className = 'mk-dialog__title';
  heading.id = titleId;
  heading.textContent = title;
  dialog.setAttribute('aria-labelledby', titleId);

  const desc = document.createElement('p');
  desc.className = 'mk-dialog__desc';
  desc.textContent = message;

  dialog.appendChild(heading);
  dialog.appendChild(desc);
  backdrop.appendChild(dialog);
  return { backdrop, dialog };
}

export function showConfirmDialog({
  title = 'Confirm Action',
  message = 'Are you sure you want to proceed?',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
} = {}) {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const { backdrop, dialog } = createBackdrop({ title, message });

    const actions = document.createElement('div');
    actions.className = 'mk-dialog__actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'mk-btn mk-btn--outline';
    cancelBtn.textContent = cancelLabel;

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = `mk-btn ${tone === 'danger' ? 'mk-btn--crimson' : 'mk-btn--primary'}`;
    confirmBtn.textContent = confirmLabel;

    actions.appendChild(cancelBtn);
    actions.appendChild(confirmBtn);
    dialog.appendChild(actions);

    let settled = false;
    const cleanup = (result) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
      previousFocus?.focus?.();
      resolve(result);
    };

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        cleanup(false);
      }
    };

    cancelBtn.addEventListener('click', () => cleanup(false));
    confirmBtn.addEventListener('click', () => cleanup(true));
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) cleanup(false);
    });
    window.addEventListener('keydown', onKeyDown);

    document.body.appendChild(backdrop);
    confirmBtn.focus();
  });
}

export function showPromptDialog({
  title = 'Provide Details',
  message = '',
  label = 'Reason',
  placeholder = '',
  defaultValue = '',
  confirmLabel = 'Submit',
  cancelLabel = 'Cancel',
} = {}) {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const { backdrop, dialog } = createBackdrop({ title, message });

    const form = document.createElement('form');
    const fieldWrap = document.createElement('div');
    fieldWrap.className = 'mk-field';

    const inputId = `mk-prompt-input-${Date.now()}`;
    const labelEl = document.createElement('label');
    labelEl.className = 'mk-label';
    labelEl.htmlFor = inputId;
    labelEl.textContent = label;

    const input = document.createElement('input');
    input.type = 'text';
    input.id = inputId;
    input.className = 'mk-input';
    input.placeholder = placeholder;
    input.value = defaultValue;

    fieldWrap.appendChild(labelEl);
    fieldWrap.appendChild(input);
    form.appendChild(fieldWrap);

    const actions = document.createElement('div');
    actions.className = 'mk-dialog__actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'mk-btn mk-btn--outline';
    cancelBtn.textContent = cancelLabel;

    const submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.className = 'mk-btn mk-btn--primary';
    submitBtn.textContent = confirmLabel;

    actions.appendChild(cancelBtn);
    actions.appendChild(submitBtn);
    form.appendChild(actions);
    dialog.appendChild(form);

    let settled = false;
    const cleanup = (result) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
      previousFocus?.focus?.();
      resolve(result);
    };

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        cleanup(null);
      }
    };

    cancelBtn.addEventListener('click', () => cleanup(null));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      cleanup(input.value.trim());
    });
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) cleanup(null);
    });
    window.addEventListener('keydown', onKeyDown);

    document.body.appendChild(backdrop);
    input.focus();
    input.select();
  });
}
