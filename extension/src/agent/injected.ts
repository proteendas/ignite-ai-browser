/**
 * Functions injected into pages with chrome.scripting.executeScript in the
 * ISOLATED world — into the top document and, for snapshots, every frame.
 * Each must be fully self-contained: it is serialized and run in the page, so
 * it cannot reference anything outside its own body. Element lookups walk open
 * shadow roots, so web components are covered too.
 */

export interface SnapshotElement {
  i: number;
  tag: string;
  role: string;
  label: string;
  type?: string;
  value?: string;
  href?: string;
  checked?: boolean;
  disabled?: boolean;
  inView: boolean;
}

export interface FrameSnapshot {
  url: string;
  title: string;
  isTop: boolean;
  scrollY: number;
  scrollHeight: number;
  viewportHeight: number;
  elements: SnapshotElement[];
  text: string;
}

export type Point = { x: number; y: number };

/** Indexes interactive elements (data-ignite-idx), including inside open shadow roots. */
export function snapshotFrame(maxElements: number, maxText: number): FrameSnapshot {
  const ATTR = 'data-ignite-idx';
  const SELECTOR = [
    'a[href]', 'button', 'input:not([type=hidden])', 'textarea', 'select', 'summary', '[role=button]', '[role=link]',
    '[role=tab]', '[role=menuitem]', '[role=option]', '[role=checkbox]', '[role=radio]', '[role=switch]',
    '[role=combobox]', '[role=textbox]', '[role=searchbox]', '[role=slider]', '[contenteditable=""]',
    '[contenteditable=true]', '[onclick]', '[draggable=true]', '[aria-haspopup]', '[tabindex]:not([tabindex="-1"])',
  ].join(',');

  const roots: (Document | ShadowRoot)[] = [];
  const collectRoots = (root: Document | ShadowRoot) => {
    roots.push(root);
    root.querySelectorAll('*').forEach((el) => {
      if (el.shadowRoot) collectRoots(el.shadowRoot);
    });
  };
  collectRoots(document);
  roots.forEach((r) => r.querySelectorAll(`[${ATTR}]`).forEach((e) => e.removeAttribute(ATTR)));

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const isVisible = (el: Element) => {
    // File inputs are often visually hidden behind a styled button; keep them.
    if (el instanceof HTMLInputElement && el.type === 'file') return !el.disabled;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05;
  };
  const inView = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
  };
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const labelOf = (el: Element): string => {
    const aria = el.getAttribute('aria-label');
    if (aria) return clean(aria);
    const rootNode = el.getRootNode() as Document | ShadowRoot;
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const t = by.split(/\s+/).map((id) => rootNode.getElementById?.(id)?.textContent ?? '').join(' ');
      if (clean(t)) return clean(t);
    }
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      const lab = el.id ? rootNode.querySelector?.(`label[for="${CSS.escape(el.id)}"]`) : el.closest('label');
      if (lab && clean(lab.textContent)) return clean(lab.textContent);
      if ('placeholder' in el && el.placeholder) return clean(el.placeholder);
      if (el.name) return clean(el.name);
    }
    const text = clean((el as HTMLElement).innerText || el.textContent);
    if (text) return text;
    const img = el.querySelector('img[alt]');
    return clean(el.getAttribute('title') || img?.getAttribute('alt') || el.getAttribute('name') || '');
  };

  const candidates: Element[] = [];
  for (const root of roots) root.querySelectorAll(SELECTOR).forEach((el) => isVisible(el) && candidates.push(el));
  candidates.sort((a, b) => Number(inView(b)) - Number(inView(a)));

  const elements: SnapshotElement[] = [];
  for (const el of candidates) {
    if (elements.length >= maxElements) break;
    const i = elements.length;
    el.setAttribute(ATTR, String(i));
    const item: SnapshotElement = { i, tag: el.tagName.toLowerCase(), role: el.getAttribute('role') ?? '', label: labelOf(el).slice(0, 90), inView: inView(el) };
    if (el instanceof HTMLInputElement) {
      item.type = el.type;
      if (el.type === 'checkbox' || el.type === 'radio') item.checked = el.checked;
      else if (el.type === 'file') item.value = el.files?.[0]?.name;
      else if (el.type !== 'password') item.value = el.value.slice(0, 60);
    } else if (el instanceof HTMLTextAreaElement) {
      item.value = el.value.slice(0, 60);
    } else if (el instanceof HTMLSelectElement) {
      item.value = el.selectedOptions[0]?.text.slice(0, 60);
    }
    if (el instanceof HTMLAnchorElement) item.href = el.getAttribute('href')?.slice(0, 120) ?? undefined;
    if ((el as HTMLButtonElement).disabled) item.disabled = true;
    if (el.getAttribute('draggable') === 'true') item.role = item.role || 'draggable';
    elements.push(item);
  }

  // Visible text, including open shadow roots.
  const shadowText = roots
    .slice(1)
    .map((r) => clean((r as ShadowRoot).textContent))
    .filter(Boolean)
    .join(' ');
  const main = (document.querySelector('main, article, [role=main]') as HTMLElement | null) ?? document.body;
  return {
    url: location.href,
    title: document.title,
    isTop: window === window.top,
    scrollY: Math.round(window.scrollY),
    scrollHeight: Math.round(document.documentElement.scrollHeight),
    viewportHeight: vh,
    elements,
    text: clean(`${main?.innerText ?? ''} ${shadowText}`).slice(0, maxText),
  };
}

/** Scrolls an element into view, rings it, and returns its centre in this frame's viewport. */
export function locateElement(idx: number): Point | { error: string } {
  const find = (root: Document | ShadowRoot): HTMLElement | null => {
    const hit = root.querySelector(`[data-ignite-idx="${idx}"]`) as HTMLElement | null;
    if (hit) return hit;
    for (const el of Array.from(root.querySelectorAll('*'))) {
      if (el.shadowRoot) {
        const inner = find(el.shadowRoot);
        if (inner) return inner;
      }
    }
    return null;
  };
  const el = find(document);
  if (!el) return { error: `No element [${idx}] on the page any more — read the page again.` };
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' as ScrollBehavior });
  const r = el.getBoundingClientRect();
  const ring = document.createElement('div');
  Object.assign(ring.style, {
    position: 'fixed',
    left: `${r.left - 3}px`,
    top: `${r.top - 3}px`,
    width: `${r.width + 6}px`,
    height: `${r.height + 6}px`,
    borderRadius: '8px',
    border: '2px solid rgba(237,21,21,0.95)',
    boxShadow: '0 0 0 3px rgba(237,21,21,0.18)',
    pointerEvents: 'none',
    zIndex: '2147483647',
    transition: 'opacity 0.4s ease',
  } satisfies Partial<CSSStyleDeclaration>);
  document.documentElement.appendChild(ring);
  setTimeout(() => (ring.style.opacity = '0'), 650);
  setTimeout(() => ring.remove(), 1100);
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** Top document only: where each iframe sits, so frame-local points can be mapped to the page. */
export function iframeBoxes(): { src: string; x: number; y: number }[] {
  return Array.from(document.querySelectorAll('iframe')).map((f) => {
    const r = f.getBoundingClientRect();
    let src = f.src;
    try {
      src = new URL(f.getAttribute('src') ?? '', location.href).toString();
    } catch {
      // keep raw src
    }
    return { src, x: r.left + f.clientLeft, y: r.top + f.clientTop };
  });
}

/** Runs an action on element [idx] (deep lookup). Kept in one function so each injection is self-contained. */
export function actOnElement(
  idx: number,
  action: 'focus' | 'clear-focus' | 'click' | 'type' | 'append' | 'select' | 'file',
  payload: string,
  fileName: string,
  fileType: string
): { ok: true; detail?: string } | { error: string } {
  const find = (root: Document | ShadowRoot): HTMLElement | null => {
    const hit = root.querySelector(`[data-ignite-idx="${idx}"]`) as HTMLElement | null;
    if (hit) return hit;
    for (const el of Array.from(root.querySelectorAll('*'))) {
      if (el.shadowRoot) {
        const inner = find(el.shadowRoot);
        if (inner) return inner;
      }
    }
    return null;
  };
  const el = find(document);
  if (!el) return { error: `No element [${idx}] on the page any more — read the page again.` };
  el.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
  const editable = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el.isContentEditable || el.getAttribute('role') === 'textbox';

  switch (action) {
    case 'focus':
    case 'clear-focus': {
      el.focus();
      if (action === 'clear-focus') {
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.select();
        else if (el.isContentEditable) {
          const range = document.createRange();
          range.selectNodeContents(el);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
        }
      }
      return editable ? { ok: true } : { error: `Element [${idx}] is not a text field.` };
    }
    case 'click':
      el.click();
      return { ok: true };
    case 'type':
    case 'append': {
      el.focus();
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, action === 'append' ? el.value + payload : payload);
        el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
        return { ok: true };
      }
      if (el.isContentEditable) {
        if (action === 'type') el.textContent = '';
        document.execCommand('insertText', false, payload);
        return { ok: true };
      }
      return { error: `Element [${idx}] is not a text field.` };
    }
    case 'select': {
      if (!(el instanceof HTMLSelectElement)) return { error: `Element [${idx}] is not a dropdown.` };
      const want = payload.trim().toLowerCase();
      const opt =
        Array.from(el.options).find((o) => o.value.toLowerCase() === want || o.text.trim().toLowerCase() === want) ??
        Array.from(el.options).find((o) => o.text.trim().toLowerCase().includes(want));
      if (!opt) return { error: `No option "${payload}". Options: ${Array.from(el.options).map((o) => o.text.trim()).slice(0, 20).join(', ')}` };
      el.value = opt.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true, detail: opt.text.trim() };
    }
    case 'file': {
      if (!(el instanceof HTMLInputElement) || el.type !== 'file') return { error: `Element [${idx}] is not a file input.` };
      const bytes = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], fileName, { type: fileType || 'application/octet-stream' }));
      el.files = dt.files;
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      return { ok: true, detail: fileName };
    }
  }
}

export function scrollPage(direction: 'up' | 'down', screens: number): { scrollY: number; atEnd: boolean } {
  const delta = window.innerHeight * 0.85 * screens * (direction === 'down' ? 1 : -1);
  window.scrollBy({ top: delta, behavior: 'instant' as ScrollBehavior });
  const atEnd =
    direction === 'down' ? window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4 : window.scrollY <= 0;
  return { scrollY: Math.round(window.scrollY), atEnd };
}

/** Whether the frame's visible text (incl. open shadow roots) contains `needle`. */
export function pageHasText(needle: string): boolean {
  const parts: string[] = [document.body?.innerText ?? ''];
  const walk = (root: Document | ShadowRoot) =>
    root.querySelectorAll('*').forEach((el) => {
      if (el.shadowRoot) {
        parts.push(el.shadowRoot.textContent ?? '');
        walk(el.shadowRoot);
      }
    });
  walk(document);
  return parts.join(' ').toLowerCase().includes(needle.toLowerCase());
}

/** The frame + badge that tell the user the agent is driving this tab. */
export function setAgentIndicator(on: boolean, label: string): void {
  const ID = 'ignite-agent-indicator';
  document.getElementById(ID)?.remove();
  if (!on) return;
  const root = document.createElement('div');
  root.id = ID;
  Object.assign(root.style, {
    position: 'fixed',
    inset: '0',
    pointerEvents: 'none',
    zIndex: '2147483646',
    boxShadow: 'inset 0 0 0 2px rgba(237,21,21,0.85)',
  } satisfies Partial<CSSStyleDeclaration>);
  const badge = document.createElement('div');
  badge.textContent = label;
  Object.assign(badge.style, {
    position: 'absolute',
    left: '50%',
    bottom: '18px',
    transform: 'translateX(-50%)',
    padding: '8px 14px 8px 30px',
    borderRadius: '999px',
    font: '500 12.5px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
    color: '#fff',
    background: 'radial-gradient(circle at 16px 50%, #ed1515 0 3.5px, transparent 4.5px), rgba(24,24,27,0.72)',
    backdropFilter: 'blur(20px) saturate(180%)',
    border: '1px solid rgba(255,255,255,0.12)',
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12), 0 8px 24px -8px rgba(0,0,0,0.5)',
  } satisfies Partial<CSSStyleDeclaration>);
  root.appendChild(badge);
  document.documentElement.appendChild(root);
}
