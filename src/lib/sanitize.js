const HTML_ENTITIES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const DEFAULT_FALLBACK_IMAGE = '/images/menu-tumpeng-nusantara-78e0a6.png';

/**
 * Escapes HTML special characters to prevent DOM XSS when interpolating into innerHTML.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => HTML_ENTITIES[char]);
}

/**
 * Validates that an image URL is either a safe local `/images/...` path or an `https://` URL.
 * @param {unknown} url
 * @param {string} [fallback]
 * @returns {string}
 */
export function safeImageUrl(url, fallback = DEFAULT_FALLBACK_IMAGE) {
  if (typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (!trimmed || /[\u0000-\u001F\u007F\\]/.test(trimmed)) {
    return fallback;
  }

  if (trimmed.startsWith('/images/')) {
    if (trimmed.includes('..')) return fallback;
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return fallback;
  }

  return fallback;
}

/**
 * Escapes a CSV cell per RFC 4180 and neutralizes spreadsheet formula injection prefixes.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeCsvCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str) || /^[=+\-@]/.test(str.trimStart())) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}
