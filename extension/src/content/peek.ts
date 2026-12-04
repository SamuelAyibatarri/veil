import { ATTR, ATTR_PEEK, ATTR_SHIELD } from './dom';

/** Hold Alt to temporarily un-blur the veiled element(s) under the cursor. Returns cleanup. */
export function installPeek(): () => void {
  let altDown = false;
  let lastPath: EventTarget[] = [];
  const peeking = new Set<Element>();

  const clear = () => {
    peeking.forEach((el) => el.removeAttribute(ATTR_PEEK));
    peeking.clear();
  };
  const update = () => {
    clear();
    if (!altDown) return;
    for (const t of lastPath) {
      if (t instanceof Element && (t.hasAttribute(ATTR) || t.hasAttribute(ATTR_SHIELD))) {
        t.setAttribute(ATTR_PEEK, '');
        peeking.add(t);
      }
    }
  };

  const onMove = (e: MouseEvent) => {
    lastPath = e.composedPath(); // crosses open shadow roots
    altDown = e.altKey;
    update();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Alt') return;
    altDown = e.type === 'keydown';
    if (altDown) e.preventDefault(); // avoid focusing the browser menu on Windows/Linux
    update();
  };
  const onBlur = () => {
    altDown = false;
    clear();
  };

  window.addEventListener('mousemove', onMove, { capture: true, passive: true });
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
  window.addEventListener('blur', onBlur);
  return () => {
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onKey, true);
    window.removeEventListener('blur', onBlur);
    clear();
  };
}
