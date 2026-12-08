import { STORAGE_KEYS } from '@/shared/defaults';
import { getAccount, getSettings } from '@/lib/storage';
import { refreshAccount, normalizeStudioUrl } from '@/lib/studio';
import { pullFromAccount } from '@/lib/sync';
import { installNetRules } from '@/lib/netrules';
import { mirrorAccountToToolbar } from '@/lib/toolbar';
import type { AccountState } from '@/shared/types';

/**
 * Service worker: lightweight glue only. Chats and the agent run in the new
 * tab / side panel pages themselves (they hold host permissions and the
 * agent's lifetime should match the visible assistant). This worker keeps the
 * account state fresh, schedules preference sync, and routes entry points
 * (toolbar button, context menu, omnibox keyword) into the UI.
 */

const SYNC_ALARM = 'ignite-sync';
const MENU = {
  ask: 'ignite-ask-selection',
  summarize: 'ignite-summarize-page',
  agent: 'ignite-agent-page',
} as const;

async function refreshAndPull(): Promise<void> {
  const account = await refreshAccount();
  if (account.signedIn) await pullFromAccount();
}

function setupMenus(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU.ask, title: 'Ask IgniteAI about “%s”', contexts: ['selection'] });
    chrome.contextMenus.create({ id: MENU.summarize, title: 'Summarize this page with IgniteAI', contexts: ['page'] });
    chrome.contextMenus.create({ id: MENU.agent, title: 'Let IgniteAI do something on this page…', contexts: ['page'] });
  });
}

const ONBOARDED_KEY = 'onboarding';

/**
 * First run: IgniteAI's own onboarding replaces Chromium's welcome (the browser
 * build disables Chromium's sign-in intro). Shown once per profile, in the
 * first window, as the active tab.
 */
async function maybeOnboard(): Promise<void> {
  const done = (await chrome.storage.local.get(ONBOARDED_KEY))[ONBOARDED_KEY] as { at?: number } | undefined;
  if (done?.at) return;
  const url = chrome.runtime.getURL('onboarding.html');
  const [existing] = await chrome.tabs.query({ url });
  if (existing?.id) {
    await chrome.tabs.update(existing.id, { active: true });
    return;
  }
  const [blank] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  // Reuse the start-up new tab instead of stacking another tab next to it.
  if (blank?.id && (!blank.url || /^(chrome|edge):\/\/newtab|newtab\.html/.test(blank.url))) {
    await chrome.tabs.update(blank.id, { url });
  } else {
    await chrome.tabs.create({ url, active: true });
  }
}

async function prepare(): Promise<void> {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  await installNetRules((await getSettings()).studioUrl);
}

/**
 * Chromium resets the profile's account slot at every start when no Google
 * account is signed in, so the IgniteAI account is put back on the toolbar
 * avatar each time the browser starts (and whenever the account changes).
 */
async function showAccountOnToolbar(): Promise<void> {
  await mirrorAccountToToolbar(await getAccount(), true);
}

// The service worker can start for any event: make sure the network rules exist.
void prepare();

chrome.runtime.onInstalled.addListener(() => {
  setupMenus();
  void chrome.alarms.create(SYNC_ALARM, { periodInMinutes: 15 });
  void prepare().then(() => maybeOnboard());
  void showAccountOnToolbar();
  void refreshAndPull();
});

chrome.runtime.onStartup.addListener(() => {
  void prepare().then(() => maybeOnboard());
  void showAccountOnToolbar();
  void refreshAndPull();
});

chrome.storage.onChanged.addListener((changes, area) => {
  const next = changes[STORAGE_KEYS.settings]?.newValue as { studioUrl?: string } | undefined;
  const prev = changes[STORAGE_KEYS.settings]?.oldValue as { studioUrl?: string } | undefined;
  if (area === 'local' && next?.studioUrl && next.studioUrl !== prev?.studioUrl) void installNetRules(next.studioUrl);
  const account = changes[STORAGE_KEYS.account];
  if (area === 'local' && account) void mirrorAccountToToolbar(account.newValue as AccountState | undefined);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SYNC_ALARM) void refreshAndPull();
});

// Signing in or out on the studio website (any tab) flips the session cookie;
// pick that up immediately so the browser account follows.
let cookieTimer: ReturnType<typeof setTimeout> | null = null;
chrome.cookies.onChanged.addListener(async ({ cookie }) => {
  if (!/next-auth\.session-token/.test(cookie.name)) return;
  const { studioUrl } = await getSettings();
  let host = '';
  try {
    host = new URL(normalizeStudioUrl(studioUrl)).hostname;
  } catch {
    return;
  }
  const domain = cookie.domain.replace(/^\./, '');
  if (host !== domain && !host.endsWith(`.${domain}`)) return;
  if (cookieTimer) clearTimeout(cookieTimer);
  cookieTimer = setTimeout(() => void refreshAndPull(), 400);
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.windowId) return;
  // Opening the panel must happen synchronously inside the user gesture.
  const opening = chrome.sidePanel.open({ windowId: tab.windowId });
  const pending =
    info.menuItemId === MENU.ask
      ? { mode: 'ask', text: `Explain this: “${info.selectionText ?? ''}”`, includePage: true }
      : info.menuItemId === MENU.summarize
        ? { mode: 'ask', text: 'Summarize this page in a few bullet points.', includePage: true, autoSend: true }
        : { mode: 'agent', text: '', includePage: false };
  await chrome.storage.session.set({ [STORAGE_KEYS.pendingPrompt]: { ...pending, at: Date.now() } });
  await opening.catch(() => undefined);
});

// Omnibox: type "ai", press Space/Tab, then a question.
chrome.omnibox.setDefaultSuggestion({ description: 'Ask IgniteAI: %s' });
chrome.omnibox.onInputEntered.addListener((text, disposition) => {
  const url = chrome.runtime.getURL(`newtab.html?q=${encodeURIComponent(text)}`);
  if (disposition === 'currentTab') void chrome.tabs.update({ url });
  else void chrome.tabs.create({ url, active: disposition === 'newForegroundTab' });
});

chrome.commands.onCommand.addListener((command) => {
  if (command === 'new-chat') void chrome.tabs.create({ url: chrome.runtime.getURL('newtab.html') });
});
