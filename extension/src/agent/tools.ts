import type { AgentToolName, PickedFile } from '@/shared/types';
import { isAutomatable } from '@/lib/page';
import {
  actOnElement,
  iframeBoxes,
  locateElement,
  pageHasText,
  scrollPage,
  setAgentIndicator,
  snapshotFrame,
  type FrameSnapshot,
  type Point,
  type SnapshotElement,
} from './injected';

/**
 * Browser tools the agent can call. Input goes through the Chrome DevTools
 * Protocol (chrome.debugger), so clicks, keystrokes, hovers and drags are
 * *trusted* events — the same as a real user's. Snapshots cover every frame
 * (including cross-origin iframes) and open shadow roots, merged into one
 * numbered element list. If the debugger can't attach, tools fall back to
 * script-dispatched events.
 */

export interface ToolSpec {
  name: AgentToolName;
  description: string;
  params: string;
  /** Changes page state, navigates or closes something — needs user approval unless auto-approved. */
  sideEffect: boolean;
  /** Always asks, even if auto-approved (the user must supply something, e.g. a file). */
  alwaysAsk?: boolean;
}

export const TOOLS: ToolSpec[] = [
  { name: 'read_page', description: 'Re-read the current tab: URL, title, visible text and numbered interactive elements (all frames).', params: '{}', sideEffect: false },
  { name: 'click', description: 'Click element [index].', params: '{"index": number}', sideEffect: true },
  { name: 'type', description: 'Type text into input [index]. Replaces existing text unless append is true. Set submit to press Enter afterwards.', params: '{"index": number, "text": string, "submit"?: boolean, "append"?: boolean}', sideEffect: true },
  { name: 'select_option', description: 'Choose an option (by visible text or value) in dropdown [index].', params: '{"index": number, "value": string}', sideEffect: true },
  { name: 'press_key', description: 'Press a key in the focused element: Enter, Escape, Tab, Backspace, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, PageDown, PageUp.', params: '{"key": string}', sideEffect: true },
  { name: 'hover', description: 'Move the mouse over element [index] (opens hover menus and tooltips).', params: '{"index": number}', sideEffect: false },
  { name: 'drag', description: 'Drag element [from] and drop it on element [to] (sliders, sortable lists, kanban cards).', params: '{"from": number, "to": number}', sideEffect: true },
  { name: 'upload_file', description: 'Ask the user to pick a file and attach it to file input [index]. The user chooses the file.', params: '{"index": number, "purpose": string}', sideEffect: true, alwaysAsk: true },
  { name: 'wait_for', description: 'Wait until text appears on the page (up to 30 seconds).', params: '{"text": string, "seconds"?: number}', sideEffect: false },
  { name: 'scroll', description: 'Scroll the page up or down by a number of screens (default 1).', params: '{"direction": "up" | "down", "screens"?: number}', sideEffect: false },
  { name: 'navigate', description: 'Open an http(s) URL in the current tab.', params: '{"url": string}', sideEffect: true },
  { name: 'go_back', description: 'Go back to the previous page in this tab.', params: '{}', sideEffect: true },
  { name: 'new_tab', description: 'Open an http(s) URL in a new tab and continue working there.', params: '{"url": string}', sideEffect: true },
  { name: 'list_tabs', description: 'List open tabs in this window with their ids, titles and URLs.', params: '{}', sideEffect: false },
  { name: 'read_tab', description: 'Read another tab’s text without switching to it (to compare pages).', params: '{"tabId": number}', sideEffect: false },
  { name: 'switch_tab', description: 'Switch to tab [tabId] and continue working there.', params: '{"tabId": number}', sideEffect: true },
  { name: 'close_tab', description: 'Close tab [tabId] (not the one you are working in).', params: '{"tabId": number}', sideEffect: true },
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

const TOP_ELEMENTS = 100;
const FRAME_ELEMENTS = 40;
const SNAPSHOT_TEXT = 3500;
const FRAME_TEXT = 800;

type ElementRef = { frameId: number; local: number; label: string };

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function inject<A extends unknown[], R>(tabId: number, frameId: number, func: (...args: A) => R, args: A): Promise<R> {
  const [res] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, world: 'ISOLATED', func, args });
  return res?.result as R;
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
    function listener(id: number, info: { status?: string }) {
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

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function describeElement(e: SnapshotElement, globalIndex: number, frameLabel?: string): string {
  let line = `[${globalIndex}] ${e.tag}`;
  if (e.type) line += `[type=${e.type}]`;
  if (e.role) line += ` role=${e.role}`;
  if (e.label) line += ` "${e.label}"`;
  if (e.value) line += ` value="${e.value}"`;
  if (e.checked !== undefined) line += e.checked ? ' (checked)' : ' (unchecked)';
  if (e.href) line += ` → ${e.href}`;
  if (e.disabled) line += ' (disabled)';
  if (!e.inView) line += ' (off-screen)';
  if (frameLabel) line += ` (in frame: ${frameLabel})`;
  return line;
}

/** Holds per-run browser state: the driven tab, CDP attachment and the element map. */
export class BrowserSession {
  private attached = false;
  private refs = new Map<number, ElementRef>();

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

  /** Moves the session to another tab (switch_tab / new_tab). */
  private async retarget(tabId: number): Promise<void> {
    await this.stop();
    this.tabId = tabId;
    this.refs.clear();
    await waitForLoad(tabId, 20_000);
    await this.start();
  }

  private async indicator(on: boolean): Promise<void> {
    const tab = await chrome.tabs.get(this.tabId).catch(() => null);
    if (!tab || !isAutomatable(tab.url)) return;
    await inject(this.tabId, 0, setAgentIndicator, [on, 'IgniteAI is working on this tab']).catch(() => undefined);
  }

  private async cdp(method: string, params: Record<string, unknown>): Promise<void> {
    await chrome.debugger.sendCommand({ tabId: this.tabId }, method, params);
  }

  private async blockedReason(tabId = this.tabId): Promise<string | null> {
    const tab = await chrome.tabs.get(tabId);
    return isAutomatable(tab.url) ? null : `This page (${tab.url || 'new tab'}) can't be automated. Navigate to a website first.`;
  }

  /** Snapshots every frame, assigns global indexes, and formats the result for the model. */
  async snapshot(): Promise<string> {
    const blocked = await this.blockedReason();
    if (blocked) return blocked;
    const results = await chrome.scripting.executeScript({
      target: { tabId: this.tabId, allFrames: true },
      world: 'ISOLATED',
      func: snapshotFrame,
      args: [TOP_ELEMENTS, SNAPSHOT_TEXT],
    });
    await this.indicator(true);
    const frames = results
      .filter((r) => r.result)
      .map((r) => ({ frameId: r.frameId, snap: r.result as FrameSnapshot }))
      .sort((a, b) => a.frameId - b.frameId);
    const top = frames.find((f) => f.frameId === 0)?.snap;
    if (!top) return 'Could not read this page.';

    this.refs.clear();
    const lines = [
      `Tab ${this.tabId}`,
      `URL: ${top.url}`,
      `Title: ${top.title}`,
      `Scroll: ${top.scrollY}/${Math.max(0, top.scrollHeight - top.viewportHeight)}px`,
      '',
      'Interactive elements:',
    ];
    let n = 0;
    const frameTexts: string[] = [];
    for (const { frameId, snap } of frames) {
      const budget = frameId === 0 ? TOP_ELEMENTS : FRAME_ELEMENTS;
      const label = frameId === 0 ? undefined : hostOf(snap.url);
      for (const e of snap.elements.slice(0, budget)) {
        this.refs.set(n, { frameId, local: e.i, label: e.label || e.tag });
        lines.push(describeElement(e, n, label));
        n++;
      }
      if (frameId !== 0 && snap.text) frameTexts.push(`[frame ${label}] ${snap.text.slice(0, FRAME_TEXT)}`);
    }
    if (!n) lines.push('(none found)');
    lines.push('', '<page_text untrusted="true">', top.text || '(empty)', ...frameTexts, '</page_text>');
    return lines.join('\n');
  }

  /** Human-readable names for a step's targets (element labels, tab titles), for the step list. */
  async describeTargets(tool: AgentToolName, input: Record<string, unknown>): Promise<{ target?: string; target2?: string }> {
    const label = (i: unknown) => {
      const r = this.refs.get(Number(i));
      return r ? r.label.slice(0, 60) : undefined;
    };
    if (tool === 'drag') return { target: label(input.from), target2: label(input.to) };
    if (['read_tab', 'switch_tab', 'close_tab'].includes(tool)) {
      const tab = await chrome.tabs.get(Number(input.tabId)).catch(() => null);
      return { target: tab?.title?.slice(0, 60) };
    }
    return input.index !== undefined ? { target: label(input.index) } : {};
  }

  private ref(index: unknown): ElementRef | string {
    const r = this.refs.get(Number(index));
    return r ?? `No element [${String(index)}] in the latest snapshot — read the page again.`;
  }

  /** Element centre in top-level viewport coordinates (maps iframe-local points through the iframe's box). */
  private async pointOf(ref: ElementRef): Promise<Point | string> {
    const local = await inject(this.tabId, ref.frameId, locateElement, [ref.local]);
    if ('error' in local) return local.error;
    if (ref.frameId === 0) return local;
    const frames = await chrome.webNavigation.getAllFrames({ tabId: this.tabId });
    const frame = frames?.find((f) => f.frameId === ref.frameId);
    if (!frame || frame.parentFrameId !== 0) return 'nested-frame';
    const boxes = await inject(this.tabId, 0, iframeBoxes, []);
    const box = boxes.find((b) => b.src === frame.url) ?? boxes.find((b) => frame.url.startsWith(b.src.split('#')[0]));
    if (!box) return 'nested-frame';
    return { x: box.x + local.x, y: box.y + local.y };
  }

  private async mouse(type: 'mouseMoved' | 'mousePressed' | 'mouseReleased', p: Point, buttons = 0): Promise<void> {
    await this.cdp('Input.dispatchMouseEvent', {
      type,
      x: p.x,
      y: p.y,
      button: type === 'mouseMoved' && !buttons ? 'none' : 'left',
      buttons,
      clickCount: type === 'mouseMoved' ? 0 : 1,
    });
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

  private async act(ref: ElementRef, action: Parameters<typeof actOnElement>[1], payload = '', file?: PickedFile) {
    return inject(this.tabId, ref.frameId, actOnElement, [ref.local, action, file ? file.data : payload, file?.name ?? '', file?.type ?? '']);
  }

  private async tabList(): Promise<string> {
    const current = await chrome.tabs.get(this.tabId);
    const tabs = await chrome.tabs.query({ windowId: current.windowId });
    return tabs
      .map((t) => `[${t.id}] ${t.title || '(untitled)'} — ${t.url || ''}${t.id === this.tabId ? ' (you are here)' : ''}${t.active ? ' (visible)' : ''}`)
      .join('\n');
  }

  /** Executes one tool call and returns the observation text for the model. */
  async run(tool: AgentToolName, input: Record<string, unknown>, file?: PickedFile): Promise<string> {
    const needsPage = !['navigate', 'go_back', 'new_tab', 'list_tabs', 'read_tab', 'switch_tab', 'close_tab', 'wait'].includes(tool);
    if (needsPage) {
      const blocked = await this.blockedReason();
      if (blocked) return blocked;
    }

    switch (tool) {
      case 'read_page':
        return this.snapshot();

      case 'click': {
        const ref = this.ref(input.index);
        if (typeof ref === 'string') return ref;
        const p = this.attached ? await this.pointOf(ref) : 'no-debugger';
        if (typeof p === 'string') {
          if (p !== 'nested-frame' && p !== 'no-debugger') return p;
          const r = await this.act(ref, 'click');
          if ('error' in r) return r.error;
        } else {
          await sleep(120);
          await this.mouse('mouseMoved', p);
          await this.mouse('mousePressed', p, 1);
          await this.mouse('mouseReleased', p);
        }
        await settle(this.tabId);
        return `Clicked [${String(input.index)}].\n\n${await this.snapshot()}`;
      }

      case 'type': {
        const ref = this.ref(input.index);
        if (typeof ref === 'string') return ref;
        const text = String(input.text ?? '');
        const append = input.append === true;
        if (this.attached) {
          const f = await this.act(ref, append ? 'focus' : 'clear-focus');
          if ('error' in f) return f.error;
          await this.cdp('Input.insertText', { text });
        } else {
          const r = await this.act(ref, append ? 'append' : 'type', text);
          if ('error' in r) return r.error;
        }
        if (input.submit === true) {
          const err = await this.key('Enter');
          if (err) return err;
          await settle(this.tabId);
        } else {
          await sleep(300);
        }
        return `Typed into [${String(input.index)}]${input.submit ? ' and pressed Enter' : ''}.\n\n${await this.snapshot()}`;
      }

      case 'select_option': {
        const ref = this.ref(input.index);
        if (typeof ref === 'string') return ref;
        const r = await this.act(ref, 'select', String(input.value ?? ''));
        if ('error' in r) return r.error;
        await settle(this.tabId);
        return `Selected "${r.detail}" in [${String(input.index)}].\n\n${await this.snapshot()}`;
      }

      case 'press_key': {
        const err = await this.key(String(input.key ?? ''));
        if (err) return err;
        await settle(this.tabId);
        return `Pressed ${String(input.key)}.\n\n${await this.snapshot()}`;
      }

      case 'hover': {
        const ref = this.ref(input.index);
        if (typeof ref === 'string') return ref;
        if (!this.attached) return 'Hover needs debugger access, which is unavailable on this page.';
        const p = await this.pointOf(ref);
        if (typeof p === 'string') return p === 'nested-frame' ? 'Can’t hover inside a nested frame.' : p;
        await this.mouse('mouseMoved', { x: p.x - 4, y: p.y - 4 });
        await this.mouse('mouseMoved', p);
        await sleep(500);
        return `Hovering over [${String(input.index)}].\n\n${await this.snapshot()}`;
      }

      case 'drag': {
        const from = this.ref(input.from);
        const to = this.ref(input.to);
        if (typeof from === 'string') return from;
        if (typeof to === 'string') return to;
        if (!this.attached) return 'Dragging needs debugger access, which is unavailable on this page.';
        const a = await this.pointOf(from);
        if (typeof a === 'string') return a === 'nested-frame' ? 'Can’t drag inside a nested frame.' : a;
        const b = await this.pointOf(to);
        if (typeof b === 'string') return b === 'nested-frame' ? 'Can’t drag inside a nested frame.' : b;
        // locating the target may have scrolled; re-measure the source.
        const a2 = await this.pointOf(from);
        const start = typeof a2 === 'string' ? a : a2;
        await this.mouse('mouseMoved', start);
        await this.mouse('mousePressed', start, 1);
        for (let i = 1; i <= 10; i++) {
          await this.mouse('mouseMoved', { x: start.x + ((b.x - start.x) * i) / 10, y: start.y + ((b.y - start.y) * i) / 10 }, 1);
          await sleep(30);
        }
        await this.mouse('mouseReleased', b);
        await settle(this.tabId);
        return `Dragged [${String(input.from)}] onto [${String(input.to)}]. (Mouse-driven drag; some HTML5 drag-and-drop widgets may not respond.)\n\n${await this.snapshot()}`;
      }

      case 'upload_file': {
        const ref = this.ref(input.index);
        if (typeof ref === 'string') return ref;
        if (!file) return 'The user did not choose a file, so nothing was uploaded.';
        const r = await this.act(ref, 'file', '', file);
        if ('error' in r) return r.error;
        await settle(this.tabId);
        return `Attached "${file.name}" to [${String(input.index)}].\n\n${await this.snapshot()}`;
      }

      case 'wait_for': {
        const text = String(input.text ?? '').trim();
        if (!text) return 'wait_for needs some text to look for.';
        const deadline = Date.now() + Math.min(Math.max(Number(input.seconds) || 10, 1), 30) * 1000;
        while (Date.now() < deadline) {
          const results = await chrome.scripting
            .executeScript({ target: { tabId: this.tabId, allFrames: true }, world: 'ISOLATED', func: pageHasText, args: [text] })
            .catch(() => []);
          if (results.some((r) => r.result === true)) return `"${text}" appeared.\n\n${await this.snapshot()}`;
          await sleep(500);
        }
        return `"${text}" did not appear in time.\n\n${await this.snapshot()}`;
      }

      case 'scroll': {
        const dir = input.direction === 'up' ? 'up' : 'down';
        const screens = Math.min(Math.max(Number(input.screens) || 1, 0.5), 5);
        const r = await inject(this.tabId, 0, scrollPage, [dir, screens]);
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
        const tab = await chrome.tabs.create({ url, active: true });
        if (tab.id === undefined) return 'Could not open a new tab.';
        await this.retarget(tab.id);
        return `Opened ${url} in a new tab.\n\n${await this.snapshot()}`;
      }

      case 'list_tabs':
        return `Open tabs:\n${await this.tabList()}`;

      case 'read_tab': {
        const tabId = Number(input.tabId);
        const tab = await chrome.tabs.get(tabId).catch(() => null);
        if (!tab) return `No tab ${String(input.tabId)}. Use list_tabs.`;
        const blocked = await this.blockedReason(tabId);
        if (blocked) return blocked;
        const [res] = await chrome.scripting.executeScript({
          target: { tabId },
          world: 'ISOLATED',
          func: snapshotFrame,
          args: [0, SNAPSHOT_TEXT],
        });
        const snap = res?.result as FrameSnapshot | undefined;
        if (!snap) return `Could not read tab ${tabId}.`;
        return `Tab ${tabId} (read-only — switch_tab to interact)\nURL: ${snap.url}\nTitle: ${snap.title}\n\n<page_text untrusted="true">\n${snap.text}\n</page_text>`;
      }

      case 'switch_tab': {
        const tabId = Number(input.tabId);
        const tab = await chrome.tabs.get(tabId).catch(() => null);
        if (!tab) return `No tab ${String(input.tabId)}. Use list_tabs.`;
        await chrome.tabs.update(tabId, { active: true });
        await this.retarget(tabId);
        return `Switched to tab ${tabId}.\n\n${await this.snapshot()}`;
      }

      case 'close_tab': {
        const tabId = Number(input.tabId);
        if (tabId === this.tabId) return 'You can’t close the tab you are working in. Switch to another tab first.';
        const tab = await chrome.tabs.get(tabId).catch(() => null);
        if (!tab) return `No tab ${String(input.tabId)}.`;
        await chrome.tabs.remove(tabId);
        return `Closed tab ${tabId} (${tab.title}).\n\nOpen tabs:\n${await this.tabList()}`;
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
