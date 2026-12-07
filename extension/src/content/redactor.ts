import { detect, type Category, type Detection, type DetectOptions, type NerProvider } from '@/engine';
import { EMPTY_STATS, type Stats } from '@/shared/messages';
import { ATTR, ATTR_SCRUBBED, ATTR_SHIELD, MASK_TAG, REDACTED, TEXT_ATTRS, injectStyle } from './dom';

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'TITLE', 'META', MASK_TAG.toUpperCase()]);
/** Below this many chars of parent text, blur the whole parent instead of splitting text nodes. */
const MARK_MAX_PARENT_TEXT = 160;

export interface RedactorConfig {
  detect: DetectOptions;
  shields: string[];
  ner?: NerProvider;
}

/**
 * Live DOM redactor.
 *
 * React-safety strategy: wherever possible we only toggle an *attribute* on the parent
 * element (never touching framework-owned text nodes). We only split text nodes into
 * `<veil-mask>` spans for long mixed-content blocks (logs, code, prose) where blurring the
 * whole parent would hide too much.
 *
 * Zero-flash: runs at `document_start`; MutationObserver callbacks are microtasks that fire
 * before the next paint, so nodes are blurred before they are ever rendered.
 */
export class Redactor {
  private roots = new Set<Document | ShadowRoot>();
  private seen = new WeakMap<Text, string>();
  /** Per element: attribute → original value + the redacted value we wrote. */
  private scrubbed = new WeakMap<Element, Map<string, { orig: string; written: string }>>();
  private observer = new MutationObserver((m) => this.onMutations(m));
  private running = false;
  private nerCache = new Map<string, Detection[]>();
  private nerQueue: Array<() => void> = [];
  private nerActive = 0;
  onChange?: (stats: Stats) => void;
  private changeTimer = 0;

  constructor(private config: RedactorConfig) {}

  start() {
    if (this.running) return;
    this.running = true;
    document.addEventListener('input', this.onInput, true);
    document.addEventListener('change', this.onInput, true);
    this.attachRoot(document);
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    clearTimeout(this.changeTimer);
    this.observer.disconnect();
    document.removeEventListener('input', this.onInput, true);
    document.removeEventListener('change', this.onInput, true);
    for (const root of this.roots) this.clear(root);
    this.roots.clear();
    this.seen = new WeakMap();
    this.emit();
  }

  /** Apply new settings: clear and re-scan everything. */
  configure(config: RedactorConfig) {
    this.config = config;
    if (!this.running) return;
    this.stop();
    this.start();
  }

  /** Full re-pass over every root (catches text the parser extended without a mutation record). */
  rescan() {
    if (!this.running) return;
    for (const root of this.roots) {
      this.scan(root);
      this.applyShields(root);
    }
    this.emit();
  }

  stats(): Stats {
    const s: Stats = { ...EMPTY_STATS };
    for (const root of this.roots) {
      for (const attr of [ATTR, ATTR_SCRUBBED]) {
        root.querySelectorAll(`[${attr}]`).forEach((el) => {
          const c = el.getAttribute(attr) as Category;
          if (c in s) s[c]++;
        });
      }
      s.shields += root.querySelectorAll(`[${ATTR_SHIELD}]`).length;
    }
    s.total = s.secrets + s.pii + s.financial + s.custom + s.shields;
    return s;
  }

  // ── roots & scanning ────────────────────────────────────────────────

  private attachRoot(root: Document | ShadowRoot) {
    if (this.roots.has(root)) return;
    this.roots.add(root);
    injectStyle(root);
    this.observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: TEXT_ATTRS,
    });
    this.scan(root);
    this.applyShields(root);
  }

  private scan(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) return this.processText(node as Text);
    if (node instanceof Element) {
      if (SKIP_TAGS.has(node.tagName)) return;
      this.processElement(node);
    }
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) =>
        n instanceof Element && SKIP_TAGS.has(n.tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    const texts: Text[] = [];
    let n: Node | null;
    while ((n = walker.nextNode())) {
      if (n.nodeType === Node.TEXT_NODE) texts.push(n as Text); // collect first: wrapping mutates the tree
      else this.processElement(n as Element);
    }
    texts.forEach((t) => this.processText(t));
  }

  private processElement(el: Element) {
    if (el.shadowRoot) this.attachRoot(el.shadowRoot);
    this.processAttrs(el);
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) this.processField(el);
  }

  private onMutations(records: MutationRecord[]) {
    if (!this.running) return;
    const touchedRoots = new Set<Document | ShadowRoot>();
    for (const r of records) {
      touchedRoots.add(r.target.getRootNode() as Document | ShadowRoot);
      if (r.type === 'attributes') {
        this.processAttrs(r.target as Element);
      } else if (r.type === 'characterData') {
        this.processText(r.target as Text);
      } else {
        r.addedNodes.forEach((n) => n.isConnected && this.scan(n));
        if (r.target instanceof Element && r.target.hasAttribute(ATTR)) this.reevaluateMark(r.target);
      }
    }
    touchedRoots.forEach((root) => this.roots.has(root) && this.applyShields(root));
    this.emit();
  }

  // ── text ────────────────────────────────────────────────────────────

  private processText(t: Text) {
    const value = t.data;
    if (this.seen.get(t) === value) return;
    this.seen.set(t, value);
    const parent = t.parentElement;
    if (!parent || SKIP_TAGS.has(parent.tagName)) return;

    const dets = value.trim() ? detect(value, this.config.detect) : [];
    if (!dets.length) {
      if (parent.hasAttribute(ATTR)) this.reevaluateMark(parent);
      const trimmed = value.trim();
      if (this.config.ner && this.config.detect.categories?.pii !== false && trimmed.length >= 25 && /\s/.test(trimmed)) {
        this.enqueueNer(t, value);
      }
      return;
    }
    if (this.shouldMarkParent(parent, value, dets)) parent.setAttribute(ATTR, dets[0]!.category);
    else this.wrap(t, dets);
  }

  private enqueueNer(t: Text, snapshot: string) {
    const cached = this.nerCache.get(snapshot);
    if (cached) {
      this.applyNer(t, snapshot, cached);
      return;
    }
    const run = async () => {
      this.nerActive++;
      try {
        if (!this.running || !t.isConnected || t.data !== snapshot) return;
        const dets = await this.config.ner!.detect(snapshot);
        if (this.nerCache.size > 500) this.nerCache.clear();
        this.nerCache.set(snapshot, dets);
        this.applyNer(t, snapshot, dets);
      } finally {
        this.nerActive--;
        this.nerQueue.shift()?.();
      }
    };
    if (this.nerActive < 2) run();
    else if (this.nerQueue.length < 40) this.nerQueue.push(run);
  }

  private applyNer(t: Text, snapshot: string, dets: Detection[]) {
    if (!this.running || !t.isConnected || t.data !== snapshot || !dets.length) return;
    const parent = t.parentElement;
    if (!parent) return;
    if (this.shouldMarkParent(parent, snapshot, dets)) parent.setAttribute(ATTR, dets[0]!.category);
    else this.wrap(t, dets);
    this.emit();
  }

  private shouldMarkParent(parent: Element, value: string, dets: Detection[]) {
    if (parent instanceof SVGElement || (parent as HTMLElement).isContentEditable) return true;
    const covered = dets.reduce((n, d) => n + d.end - d.start, 0);
    if (covered / value.trim().length >= 0.6) return true;
    return (parent.textContent?.length ?? 0) <= MARK_MAX_PARENT_TEXT;
  }

  private wrap(t: Text, dets: Detection[]) {
    const frag = document.createDocumentFragment();
    const value = t.data;
    let i = 0;
    const plain = (s: string) => {
      if (!s) return;
      const node = document.createTextNode(s);
      this.seen.set(node, s); // already scanned
      frag.appendChild(node);
    };
    for (const d of dets) {
      plain(value.slice(i, d.start));
      const mask = document.createElement(MASK_TAG);
      mask.setAttribute(ATTR, d.category);
      mask.textContent = value.slice(d.start, d.end);
      frag.appendChild(mask);
      i = d.end;
    }
    plain(value.slice(i));
    t.replaceWith(frag);
  }

  /** Un-blur a marked parent if none of its direct text still matches. */
  private reevaluateMark(el: Element) {
    for (const n of el.childNodes) {
      if (n.nodeType === Node.TEXT_NODE && detect((n as Text).data, this.config.detect).length) return;
    }
    el.removeAttribute(ATTR);
  }

  // ── tooltip / label attributes ─────────────────────────────────────

  /** Tooltips live in attributes (native `title`, CSS `content: attr(...)`) — blur can't reach them, so rewrite. */
  private processAttrs(el: Element) {
    let map = this.scrubbed.get(el);
    for (const name of TEXT_ATTRS) {
      const value = el.getAttribute(name);
      const prev = map?.get(name);
      if (value === null) {
        prev && map!.delete(name);
        continue;
      }
      if (prev && value === prev.written) continue; // our own write
      const dets = detect(value, this.config.detect);
      if (!dets.length) {
        prev && map!.delete(name); // page replaced it with something safe
        continue;
      }
      let out = '';
      let i = 0;
      for (const d of dets) {
        out += value.slice(i, d.start) + REDACTED;
        i = d.end;
      }
      out += value.slice(i);
      if (!map) this.scrubbed.set(el, (map = new Map()));
      map.set(name, { orig: value, written: out });
      el.setAttribute(name, out);
      el.setAttribute(ATTR_SCRUBBED, dets[0]!.category);
    }
    if (map && !map.size) el.removeAttribute(ATTR_SCRUBBED);
  }

  // ── form fields ─────────────────────────────────────────────────────

  private onInput = (e: Event) => {
    const el = e.composedPath()[0];
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      this.processField(el);
      this.emit();
    }
  };

  private processField(el: HTMLInputElement | HTMLTextAreaElement) {
    if (el instanceof HTMLInputElement && (el.type === 'password' || el.type === 'hidden')) return;
    const det = el.value ? detect(el.value, this.config.detect)[0] : undefined;
    if (det) el.setAttribute(ATTR, det.category);
    else el.removeAttribute(ATTR);
  }

  // ── shields ─────────────────────────────────────────────────────────

  private applyShields(root: Document | ShadowRoot) {
    for (const sel of this.config.shields) {
      try {
        root.querySelectorAll(sel).forEach((el) => el.hasAttribute(ATTR_SHIELD) || el.setAttribute(ATTR_SHIELD, ''));
      } catch {
        /* invalid selector — ignore */
      }
    }
  }

  // ── teardown ────────────────────────────────────────────────────────

  private clear(root: Document | ShadowRoot) {
    root.querySelectorAll(MASK_TAG).forEach((m) => m.replaceWith(document.createTextNode(m.textContent ?? '')));
    root.querySelectorAll(`[${ATTR}]`).forEach((el) => el.removeAttribute(ATTR));
    root.querySelectorAll(`[${ATTR_SHIELD}]`).forEach((el) => el.removeAttribute(ATTR_SHIELD));
    root.querySelectorAll(`[${ATTR_SCRUBBED}]`).forEach((el) => {
      this.scrubbed.get(el)?.forEach(({ orig, written }, name) => {
        if (el.getAttribute(name) === written) el.setAttribute(name, orig);
      });
      el.removeAttribute(ATTR_SCRUBBED);
    });
    this.scrubbed = new WeakMap();
  }

  private emit() {
    if (!this.onChange) return;
    clearTimeout(this.changeTimer);
    this.changeTimer = window.setTimeout(() => this.onChange?.(this.stats()), 250);
  }
}
