import type { AgentToolName } from '@/shared/types';
import { isAutomatable } from '@/lib/page';
import {
  clickElement,
  focusElement,
  locateElement,
  scrollPage,
  selectOption,
  setAgentIndicator,
  snapshotPage,
  typeIntoElement,
  type PageSnapshot,
} from './injected';

/**
 * Browser tools the agent can call. Input is driven through the Chrome
 * DevTools Protocol (chrome.debugger) so clicks and keystrokes are *trusted*
 * events — the same as a real user's — which sites with bot-hostile handlers
 * accept. If the debugger can't attach (DevTools already open, restricted
 * page), tools fall back to script-dispatched events.
 */

export interface ToolSpec {
  name: AgentToolName;
  description: string;
  params: string;
  /** Changes page state or navigates — needs user approval unless auto-approved. */
  sideEffect: boolean;
}

export const TOOLS: ToolSpec[] = [
  { name: 'read_page', description: 'Re-read the current page: URL, title, visible text and numbered interactive elements.', params: '{}', sideEffect: false },
  { name: 'click', description: 'Click element [index] from the latest page snapshot.', params: '{"index": number}', sideEffect: true },
  { name: 'type', description: 'Type text into input [index]. Replaces existing text unless append is true. Set submit to press Enter afterwards.', params: '{"index": number, "text": string, "submit"?: boolean, "append"?: boolean}', sideEffect: true },
  { name: 'select_option', description: 'Choose an option (by visible text or value) in dropdown [index].', params: '{"index": number, "value": string}', sideEffect: true },
  { name: 'press_key', description: 'Press a key in the focused element: Enter, Escape, Tab, Backspace, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, PageDown, PageUp.', params: '{"key": string}', sideEffect: true },
  { name: 'scroll', description: 'Scroll the page up or down by a number of screens (default 1).', params: '{"direction": "up" | "down", "screens"?: number}', sideEffect: false },
  { name: 'navigate', description: 'Open an http(s) URL in the current tab.', params: '{"url": string}', sideEffect: true },
  { name: 'go_back', description: 'Go back to the previous page in this tab.', params: '{}', sideEffect: true },
  { name: 'new_tab', description: 'Open an http(s) URL in a new tab and continue working there.', params: '{"url": string}', sideEffect: true },
  { name: 'wait', description: 'Wait for the page to update (1–5 seconds).', params: '{"seconds": number}', sideEffect: false },
];

export const TOOL_BY_NAME = Object.fromEntries(TOOLS.map((t) => [t.name, t])) as Record<AgentToolName, ToolSpec>;

const KEYS: Record<string, { code: string; keyCode: number; text?: string }> = {
  Enter: { code: 'Enter', keyCode: 13, text: '\r' },
  Escape: { code: 'Escape', keyCode: 27 },
  Tab: { code: 'Tab', keyCode: 9 },
  Backspace: { code: 'Backspace', keyCode: 8 },
  ArrowUp: { code: 'ArrowUp', keyCode: 38 },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
  ArrowRight: { code: 'ArrowRight', keyCode: 39 },
  PageDown: { code: 'PageDown', keyCode: 34 },
  PageUp: { code: 'PageUp', keyCode: 33 },
};

const SNAPSHOT_ELEMENTS = 110;
const SNAPSHOT_TEXT = 3500;

async function inject<A extends unknown[], R>(tabId: number, func: (...args: A) => R, args: A): Promise<R> {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, world: 'ISOLATED', func, args });
  return res?.result as R;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Resolves once the tab has finished loading (or after `timeoutMs`). */
async function waitForLoad(tabId: number, timeoutMs = 15_000): Promise<void> {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || tab.status === 'complete') return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(done, timeoutMs);
    function done() {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }
    function listener(id: number, info: chrome.tabs.OnUpdatedInfo) {
      if (id === tabId && info.status === 'complete') done();
    }
    chrome.tabs.onUpdated.addListener(listener);
  });
}

/** After an action, give the page a moment; if it started navigating, wait for the load. */
async function settle(tabId: number): Promise<void> {
  await sleep(450);
  await waitForLoad(tabId);
  await sleep(250);
}

function safeHttpUrl(raw: string): string | null {
  const v = raw.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export function formatSnapshot(s: PageSnapshot): string {
  const lines = [
    `URL: ${s.url}`,
    `Title: ${s.title}`,
    `Scroll: ${s.scrollY}/${Math.max(0, s.scrollHeight - s.viewportHeight)}px`,
    '',
    'Interactive elements:',
  ];
  for (const e of s.elements) {
    let line = `[${e.i}] ${e.tag}`;
    if (e.type) line += `[type=${e.type}]`;
    if (e.role) line += ` role=${e.role}`;
    if (e.label) line += ` "${e.label}"`;
    if (e.value) line += ` value="${e.value}"`;
    if (e.checked !== undefined) line += e.checked ? ' (checked)' : ' (unchecked)';
    if (e.href) line += ` → ${e.href}`;
    if (e.disabled) line += ' (disabled)';
    if (!e.inView) line += ' (off-screen)';
    lines.push(line);
  }
  if (!s.elements.length) lines.push('(none found)');
  lines.push('', '<page_text untrusted="true">', s.text || '(empty)', '</page_text>');
  return lines.join('\n');
}

/** Holds per-run browser state: which tab is driven and whether CDP is attached. */
export class BrowserSession {
  private attached = false;

  constructor(public tabId: number) {}

  async start(): Promise<void> {
    await this.attach();
    await this.indicator(true);
  }

  async stop(): Promise<void> {
    await this.indicator(false);
    if (this.attached) {
      await chrome.debugger.detach({ tabId: this.tabId }).catch(() => undefined);
      this.attached = false;
    }
  }

  private async attach(): Promise<void> {
    try {
      await chrome.debugger.attach({ tabId: this.tabId }, '1.3');
      this.attached = true;
    } catch {
      this.attached = false; // Script fallback.
    }
  }

  private async indicator(on: boolean): Promise<void> {
    const tab = await chrome.tabs.get(this.tabId).catch(() => null);
    if (!tab || !isAutomatable(tab.url)) return;
    await inject(this.tabId, setAgentIndicator, [on, 'IgniteAI is working on this tab']).catch(() => undefined);
  }

  private async cdp(method: string, params: Record<string, unknown>): Promise<void> {
    await chrome.debugger.sendCommand({ tabId: this.tabId }, method, params);
  }

  private async ensureAutomatable(): Promise<string | null> {
    const tab = await chrome.tabs.get(this.tabId);
    return isAutomatable(tab.url) ? null : `This page (${tab.url || 'new tab'}) can't be automated. Navigate to a website first.`;
  }

  async snapshot(): Promise<string> {
    const blocked = await this.ensureAutomatable();
    if (blocked) return blocked;
    const snap = await inject(this.tabId, snapshotPage, [SNAPSHOT_ELEMENTS, SNAPSHOT_TEXT]);
    // The indicator is removed by full navigations; put it back.
    await this.indicator(true);
    return formatSnapshot(snap);
  }

  private async key(name: string): Promise<string | null> {
    const k = KEYS[name];
    if (!k) return `Unsupported key "${name}".`;
    if (!this.attached) return 'Key presses need debugger access, which is unavailable on this page.';
    const base = { key: name, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode };
    await this.cdp('Input.dispatchKeyEvent', { type: k.text ? 'keyDown' : 'rawKeyDown', ...base, text: k.text });
    await this.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    return null;
  }

  /** Executes one tool call and returns the observation text for the model. */
  async run(tool: AgentToolName, input: Record<string, unknown>): Promise<string> {
    const idx = Number(input.index);
    switch (tool) {
      case 'read_page':
        return this.snapshot();

      case 'click': {
        const blocked = await this.ensureAutomatable();
        if (blocked) return blocked;
        const pos = await inject(this.tabId, locateElement, [idx]);
        if ('error' in pos) return pos.error;
        await sleep(120);
        if (this.attached) {
          await this.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pos.x, y: pos.y });
          await this.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: pos.x, y: pos.y, button: 'left', clickCount: 1 });
          await this.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pos.x, y: pos.y, button: 'left', clickCount: 1 });
        } else {
          const r = await inject(this.tabId, clickElement, [idx]);
          if ('error' in r) return r.error;
        }
        await settle(this.tabId);
        return `Clicked [${idx}].\n\n${await this.snapshot()}`;
      }

      case 'type': {
        const blocked = await this.ensureAutomatable();
        if (blocked) return blocked;
        const text = String(input.text ?? '');
        const clear = input.append !== true;
        if (this.attached) {
          const f = await inject(this.tabId, focusElement, [idx, clear]);
          if ('error' in f) return f.error;
          await this.cdp('Input.insertText', { text });
        } else {
          const r = await inject(this.tabId, typeIntoElement, [idx, text, clear]);
          if ('error' in r) return r.error;
        }
        if (input.submit === true) {
          const err = await this.key('Enter');
          if (err) return err;
          await settle(this.tabId);
        } else {
          await sleep(300);
        }
        return `Typed into [${idx}]${input.submit ? ' and pressed Enter' : ''}.\n\n${await this.snapshot()}`;
      }

      case 'select_option': {
        const r = await inject(this.tabId, selectOption, [idx, String(input.value ?? '')]);
        if ('error' in r) return r.error;
        await settle(this.tabId);
        return `Selected "${r.selected}" in [${idx}].\n\n${await this.snapshot()}`;
      }

      case 'press_key': {
        const err = await this.key(String(input.key ?? ''));
        if (err) return err;
        await settle(this.tabId);
        return `Pressed ${String(input.key)}.\n\n${await this.snapshot()}`;
      }

      case 'scroll': {
        const blocked = await this.ensureAutomatable();
        if (blocked) return blocked;
        const dir = input.direction === 'up' ? 'up' : 'down';
        const screens = Math.min(Math.max(Number(input.screens) || 1, 0.5), 5);
        const r = await inject(this.tabId, scrollPage, [dir, screens]);
        await sleep(350);
        return `Scrolled ${dir}${r.atEnd ? ' (reached the end)' : ''}.\n\n${await this.snapshot()}`;
      }

      case 'navigate': {
        const url = safeHttpUrl(String(input.url ?? ''));
        if (!url) return 'Only http(s) URLs can be opened.';
        await chrome.tabs.update(this.tabId, { url });
        await sleep(300);
        await waitForLoad(this.tabId, 20_000);
        await this.reattach();
        return `Opened ${url}.\n\n${await this.snapshot()}`;
      }

      case 'go_back': {
        await chrome.tabs.goBack(this.tabId).catch(() => undefined);
        await settle(this.tabId);
        return `Went back.\n\n${await this.snapshot()}`;
      }

      case 'new_tab': {
        const url = safeHttpUrl(String(input.url ?? ''));
        if (!url) return 'Only http(s) URLs can be opened.';
        await this.stop();
        const tab = await chrome.tabs.create({ url, active: true });
        if (tab.id === undefined) return 'Could not open a new tab.';
        this.tabId = tab.id;
        await waitForLoad(this.tabId, 20_000);
        await this.start();
        return `Opened ${url} in a new tab.\n\n${await this.snapshot()}`;
      }

      case 'wait': {
        const s = Math.min(Math.max(Number(input.seconds) || 1, 1), 5);
        await sleep(s * 1000);
        return `Waited ${s}s.\n\n${await this.snapshot()}`;
      }
    }
  }

  /** Cross-origin navigations can drop the CDP session; re-attach if so. */
  private async reattach(): Promise<void> {
    if (!this.attached) return;
    const targets = await chrome.debugger.getTargets();
    const ours = targets.find((t) => t.tabId === this.tabId);
    if (!ours?.attached) {
      this.attached = false;
      await this.attach();
    }
  }
}
