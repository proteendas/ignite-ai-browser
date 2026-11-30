import { useEffect, useState } from 'react';

export interface ActiveTabInfo {
  id: number;
  url: string;
  title: string;
  windowId: number;
}

/** Tracks the active tab of the window this side panel belongs to. */
export function useActiveTab(): ActiveTabInfo | null {
  const [tab, setTab] = useState<ActiveTabInfo | null>(null);

  useEffect(() => {
    let windowId: number | undefined;
    const update = async () => {
      if (windowId === undefined) windowId = (await chrome.windows.getCurrent()).id;
      const [t] = await chrome.tabs.query({ active: true, windowId });
      if (t?.id !== undefined) setTab({ id: t.id, url: t.url ?? '', title: t.title ?? '', windowId: t.windowId });
    };
    void update();
    const onActivated = (info: { windowId: number }) => {
      if (info.windowId === windowId) void update();
    };
    const onUpdated = (_id: number, change: { url?: string; title?: string; status?: string }, t: chrome.tabs.Tab) => {
      if (t.active && t.windowId === windowId && (change.url || change.title || change.status)) void update();
    };
    chrome.tabs.onActivated.addListener(onActivated);
    chrome.tabs.onUpdated.addListener(onUpdated);
    return () => {
      chrome.tabs.onActivated.removeListener(onActivated);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, []);

  return tab;
}
