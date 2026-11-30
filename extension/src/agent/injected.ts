/**
 * Functions injected into pages with chrome.scripting.executeScript in the
 * ISOLATED world. Each must be fully self-contained: it is serialized and run
 * in the page, so it cannot reference anything outside its own body.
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

export interface PageSnapshot {
  url: string;
  title: string;
  scrollY: number;
  scrollHeight: number;
  viewportHeight: number;
  elements: SnapshotElement[];
  text: string;
}

/** Indexes interactive elements (data-ignite-idx) and returns them with the visible text. */
export function snapshotPage(maxElements: number, maxText: number): PageSnapshot {
  const ATTR = 'data-ignite-idx';
  document.querySelectorAll(`[${ATTR}]`).forEach((e) => e.removeAttribute(ATTR));
  const selector = [
    'a[href]',
    'button',
    'input:not([type=hidden])',
    'textarea',
    'select',
    'summary',
    '[role=button]',
    '[role=link]',
    '[role=tab]',
    '[role=menuitem]',
    '[role=option]',
    '[role=checkbox]',
    '[role=radio]',
    '[role=switch]',
    '[role=combobox]',
    '[role=textbox]',
    '[role=searchbox]',
    '[contenteditable=""]',
    '[contenteditable=true]',
    '[onclick]',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const isVisible = (el: Element) => {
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
    const h = el as HTMLElement;
    const aria = el.getAttribute('aria-label');
    if (aria) return clean(aria);
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const t = by
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ');
      if (clean(t)) return clean(t);
    }
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      const id = el.id;
      const lab = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : el.closest('label');
      if (lab && clean(lab.textContent)) return clean(lab.textContent);
      if ('placeholder' in el && el.placeholder) return clean(el.placeholder);
      if (el.name) return clean(el.name);
    }
    const text = clean(h.innerText || el.textContent);
    if (text) return text;
    const img = el.querySelector('img[alt]');
    return clean(el.getAttribute('title') || img?.getAttribute('alt') || el.getAttribute('name') || '');
  };

  const candidates = Array.from(document.querySelectorAll(selector)).filter(isVisible);
  // In-viewport elements first, then document order.
  candidates.sort((a, b) => Number(inView(b)) - Number(inView(a)));

  const elements: SnapshotElement[] = [];
  for (const el of candidates) {
    if (elements.length >= maxElements) break;
    const i = elements.length;
    el.setAttribute(ATTR, String(i));
    const tag = el.tagName.toLowerCase();
    const item: SnapshotElement = {
      i,
      tag,
      role: el.getAttribute('role') ?? '',
      label: labelOf(el).slice(0, 90),
      inView: inView(el),
    };
    if (el instanceof HTMLInputElement) {
      item.type = el.type;
      if (el.type === 'checkbox' || el.type === 'radio') item.checked = el.checked;
      else if (el.type !== 'password') item.value = el.value.slice(0, 60);
    } else if (el instanceof HTMLTextAreaElement) {
      item.value = el.value.slice(0, 60);
    } else if (el instanceof HTMLSelectElement) {
      item.value = el.selectedOptions[0]?.text.slice(0, 60);
    }
    if (el instanceof HTMLAnchorElement) item.href = el.getAttribute('href')?.slice(0, 120) ?? undefined;
    if ((el as HTMLButtonElement).disabled) item.disabled = true;
    elements.push(item);
  }

  const main = (document.querySelector('main, article, [role=main]') as HTMLElement | null) ?? document.body;
  return {
    url: location.href,
    title: document.title,
    scrollY: Math.round(window.scrollY),
    scrollHeight: Math.round(document.documentElement.scrollHeight),
    viewportHeight: vh,
    elements,
    text: clean(main?.innerText ?? '').slice(0, maxText),
  };
}

/** Scrolls the element into view, rings it, and returns its centre in viewport CSS px. */
export function locateElement(idx: number): { x: number; y: number } | { error: string } {
  const el = document.querySelector(`[data-ignite-idx="${idx}"]`) as HTMLElement | null;
  if (!el) return { error: `No element [${idx}] on the page any more — read the page again.` };
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' as ScrollBehavior });
  const r = el.getBoundingClientRect();
  const ring = document.createElement('div');
  ring.setAttribute('data-ignite-ring', '');
  Object.assign(ring.style, {
    position: 'fixed',
    left: `${r.left - 4}px`,
    top: `${r.top - 4}px`,
    width: `${r.width + 8}px`,
    height: `${r.height + 8}px`,
    borderRadius: '10px',
    border: '2px solid rgba(255,77,77,0.95)',
    boxShadow: '0 0 0 4px rgba(237,21,21,0.25), 0 0 24px rgba(237,21,21,0.55)',
    pointerEvents: 'none',
    zIndex: '2147483647',
    transition: 'opacity 0.4s ease',
  } satisfies Partial<CSSStyleDeclaration>);
  document.documentElement.appendChild(ring);
  setTimeout(() => (ring.style.opacity = '0'), 650);
  setTimeout(() => ring.remove(), 1100);
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** Focuses an editable element and optionally selects its contents so typing replaces them. */
export function focusElement(idx: number, clear: boolean): { ok: true } | { error: string } {
  const el = document.querySelector(`[data-ignite-idx="${idx}"]`) as HTMLElement | null;
  if (!el) return { error: `No element [${idx}] on the page any more — read the page again.` };
  el.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
  el.focus();
  if (clear) {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      el.select();
    } else if (el.isContentEditable) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
  }
  const editable =
    el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el.isContentEditable || el.getAttribute('role') === 'textbox';
  return editable ? { ok: true } : { error: `Element [${idx}] is not a text field.` };
}

/** Fallback typing when the debugger can't attach: native value setter + input events. */
export function typeIntoElement(idx: number, text: string, clear: boolean): { ok: true } | { error: string } {
  const el = document.querySelector(`[data-ignite-idx="${idx}"]`) as HTMLElement | null;
  if (!el) return { error: `No element [${idx}] on the page any more.` };
  el.focus();
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    setter?.call(el, clear ? text : el.value + text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true };
  }
  if (el.isContentEditable) {
    if (clear) el.textContent = '';
    document.execCommand('insertText', false, text);
    return { ok: true };
  }
  return { error: `Element [${idx}] is not a text field.` };
}

/** Fallback click when the debugger can't attach. */
export function clickElement(idx: number): { ok: true } | { error: string } {
  const el = document.querySelector(`[data-ignite-idx="${idx}"]`) as HTMLElement | null;
  if (!el) return { error: `No element [${idx}] on the page any more.` };
  el.click();
  return { ok: true };
}

export function selectOption(idx: number, value: string): { ok: true; selected: string } | { error: string } {
  const el = document.querySelector(`[data-ignite-idx="${idx}"]`);
  if (!(el instanceof HTMLSelectElement)) return { error: `Element [${idx}] is not a dropdown.` };
  const want = value.trim().toLowerCase();
  const opt = Array.from(el.options).find(
    (o) => o.value.toLowerCase() === want || o.text.trim().toLowerCase() === want
  ) ?? Array.from(el.options).find((o) => o.text.trim().toLowerCase().includes(want));
  if (!opt) {
    return { error: `No option "${value}". Options: ${Array.from(el.options).map((o) => o.text.trim()).slice(0, 20).join(', ')}` };
  }
  el.value = opt.value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return { ok: true, selected: opt.text.trim() };
}

export function scrollPage(direction: 'up' | 'down', screens: number): { scrollY: number; atEnd: boolean } {
  const delta = window.innerHeight * 0.85 * screens * (direction === 'down' ? 1 : -1);
  window.scrollBy({ top: delta, behavior: 'instant' as ScrollBehavior });
  const atEnd =
    direction === 'down'
      ? window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4
      : window.scrollY <= 0;
  return { scrollY: Math.round(window.scrollY), atEnd };
}

/** The glowing frame + glass badge that tells the user the agent is driving this tab. */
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
    boxShadow: 'inset 0 0 0 2px rgba(237,21,21,0.55), inset 0 0 60px rgba(237,21,21,0.28)',
    borderRadius: '0',
  } satisfies Partial<CSSStyleDeclaration>);
  const badge = document.createElement('div');
  badge.textContent = label;
  Object.assign(badge.style, {
    position: 'absolute',
    left: '50%',
    bottom: '18px',
    transform: 'translateX(-50%)',
    padding: '9px 16px 9px 34px',
    borderRadius: '999px',
    font: '600 12.5px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
    letterSpacing: '0.01em',
    color: '#fff',
    background:
      'radial-gradient(8px 8px at 18px 50%, #ff4d4d 0 4px, rgba(237,21,21,0.35) 5px, transparent 9px), rgba(18,18,20,0.55)',
    backdropFilter: 'blur(18px) saturate(180%)',
    border: '1px solid rgba(255,255,255,0.18)',
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28), 0 12px 32px -10px rgba(0,0,0,0.6)',
  } satisfies Partial<CSSStyleDeclaration>);
  root.appendChild(badge);
  document.documentElement.appendChild(root);
}
