/** Build a reasonably stable selector, relative to the element's root (document or shadow root). */
export function cssPath(el: Element): string {
  const parts: string[] = [];
  let cur: Element | null = el;
  while (cur && cur.nodeType === Node.ELEMENT_NODE && cur !== document.documentElement) {
    if (cur.id && !/\d{3,}|:/.test(cur.id)) {
      parts.unshift(`#${CSS.escape(cur.id)}`);
      break;
    }
    let seg = cur.localName;
    const parent: Element | null = cur.parentElement;
    if (parent) {
      const same = Array.from(parent.children).filter((c) => c.localName === cur!.localName);
      if (same.length > 1) seg += `:nth-of-type(${same.indexOf(cur) + 1})`;
    }
    parts.unshift(seg);
    cur = parent;
  }
  return parts.join(' > ');
}

/**
 * Click-to-Shield picker. Highlights the hovered element; click persists it, Esc cancels.
 * Resolves with the chosen selector, or null if cancelled.
 */
export function pickElement(): Promise<string | null> {
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.style.cssText =
      'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #7c5cff;' +
      'background:rgba(124,92,255,.15);border-radius:4px;transition:all 60ms ease-out;';
    const tip = document.createElement('div');
    tip.textContent = 'Click an element to shield it, or press Esc to cancel';
    tip.style.cssText =
      'position:fixed;z-index:2147483647;top:12px;left:50%;transform:translateX(-50%);pointer-events:none;' +
      'font:600 12px system-ui;color:#fff;background:#1a1530;padding:6px 10px;border-radius:6px;';
    document.documentElement.append(box, tip);
    let target: Element | null = null;

    const onMove = (e: MouseEvent) => {
      const t = e.composedPath()[0];
      if (!(t instanceof Element)) return;
      target = t;
      const r = t.getBoundingClientRect();
      Object.assign(box.style, { top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px` });
    };
    const block = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onClick = (e: MouseEvent) => {
      block(e);
      done(target ? cssPath(target) : null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        block(e);
        done(null);
      }
    };
    const done = (sel: string | null) => {
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('mousedown', block, true);
      window.removeEventListener('mouseup', block, true);
      window.removeEventListener('keydown', onKey, true);
      box.remove();
      tip.remove();
      resolve(sel);
    };
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('mousedown', block, true);
    window.addEventListener('mouseup', block, true);
    window.addEventListener('keydown', onKey, true);
  });
}
