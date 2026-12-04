/**
 * Anti-flash cloak: hide the page from the first byte until the redactor has done a full
 * pass over the parsed DOM. Prevents unblurred secrets from painting during page load.
 */
const CLOAK_ID = 'veil-cloak';
const MAX_CLOAK_MS = 1500; // never leave a slow page blank longer than this

export function cloak() {
  if (document.getElementById(CLOAK_ID)) return;
  const style = document.createElement('style');
  style.id = CLOAK_ID;
  style.textContent = 'html { visibility: hidden !important; }';
  (document.head ?? document.documentElement).appendChild(style);
  setTimeout(uncloak, MAX_CLOAK_MS);
}

export function uncloak() {
  document.getElementById(CLOAK_ID)?.remove();
}

/** Resolves once the HTML is fully parsed. */
export const domReady = () =>
  document.readyState !== 'loading'
    ? Promise.resolve()
    : new Promise<void>((r) => document.addEventListener('DOMContentLoaded', () => r(), { once: true }));
