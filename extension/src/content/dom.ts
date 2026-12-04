/** Attribute/tag names shared by redactor, peek and picker. */
export const MASK_TAG = 'veil-mask';
export const ATTR = 'data-veil'; // value = category
export const ATTR_SHIELD = 'data-veil-shield';
export const ATTR_PEEK = 'data-veil-peek';
export const ATTR_SCRUBBED = 'data-veil-attr'; // value = category; element had attributes rewritten
export const STYLE_ID = 'veil-style';
export const REDACTED = '••••••';
/** Attributes that surface as tooltips / visible labels. */
export const TEXT_ATTRS = [
  'title',
  'aria-label',
  'aria-description',
  'data-tooltip',
  'data-tip',
  'data-title',
  'data-original-title',
  'data-bs-original-title',
  'data-content',
  'placeholder',
  'alt',
];

export const VEIL_CSS = `
[${ATTR}], [${ATTR_SHIELD}] {
  filter: blur(6px) !important;
  transition: none !important;
}
[${ATTR_SHIELD}] { filter: blur(14px) saturate(0.4) !important; }
${MASK_TAG} { display: inline !important; }
[${ATTR}][${ATTR_PEEK}], [${ATTR_SHIELD}][${ATTR_PEEK}] {
  filter: none !important;
  outline: 1px dashed rgba(124, 92, 255, 0.7) !important;
}
`;

export function injectStyle(root: Document | ShadowRoot) {
  const host = root instanceof Document ? root.documentElement : root;
  if (!host || (root as ParentNode).querySelector?.(`#${STYLE_ID}`)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = VEIL_CSS;
  host.appendChild(style);
}
