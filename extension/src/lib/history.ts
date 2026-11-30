import { idbAll, idbClear, idbDelete, idbGet, idbPut } from './idb';
import type { ChatMessageView, ThreadSummary } from '@/shared/types';

/**
 * On-device chat threads — used when a chat is answered by a direct provider
 * (local AI or a browser-held key). Threads answered by the studio live in the
 * account instead (see lib/studio.ts), so they follow the user across devices.
 */

interface DeviceThread {
  id: string;
  title: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessageView[];
}

export function newId(): string {
  return crypto.randomUUID();
}

export function titleFrom(message: string): string {
  const oneLine = message.replace(/\s+/g, ' ').trim();
  return oneLine.length > 72 ? `${oneLine.slice(0, 69)}…` : oneLine || 'New chat';
}

function summary(t: DeviceThread): ThreadSummary {
  return { id: t.id, source: 'device', title: t.title, updatedAt: t.updatedAt, pinned: t.pinned };
}

export async function listDeviceThreads(): Promise<ThreadSummary[]> {
  return (await idbAll<DeviceThread>('threads')).map(summary);
}

export async function createDeviceThread(title: string): Promise<ThreadSummary> {
  const now = new Date().toISOString();
  const t: DeviceThread = { id: newId(), title, pinned: false, createdAt: now, updatedAt: now, messages: [] };
  await idbPut('threads', t);
  return summary(t);
}

export async function getDeviceThread(id: string): Promise<{ summary: ThreadSummary; messages: ChatMessageView[] } | null> {
  const t = await idbGet<DeviceThread>('threads', id);
  return t ? { summary: summary(t), messages: t.messages } : null;
}

export async function appendDeviceMessages(id: string, messages: ChatMessageView[]): Promise<void> {
  const t = await idbGet<DeviceThread>('threads', id);
  if (!t) return;
  t.messages.push(...messages);
  t.updatedAt = new Date().toISOString();
  await idbPut('threads', t);
}

/** Patches one stored message (rating, related questions…). */
export async function updateDeviceMessage(threadId: string, messageId: string, patch: Partial<ChatMessageView>): Promise<void> {
  const t = await idbGet<DeviceThread>('threads', threadId);
  if (!t) return;
  t.messages = t.messages.map((m) => (m.id === messageId ? { ...m, ...patch } : m));
  await idbPut('threads', t);
}

/** Drops the last question + answer (used by "Rewrite"). */
export async function removeLastExchange(threadId: string): Promise<void> {
  const t = await idbGet<DeviceThread>('threads', threadId);
  if (!t) return;
  const lastUser = t.messages.map((m) => m.role).lastIndexOf('user');
  if (lastUser >= 0) t.messages = t.messages.slice(0, lastUser);
  await idbPut('threads', t);
}

export async function updateDeviceThread(id: string, patch: { title?: string; pinned?: boolean }): Promise<void> {
  const t = await idbGet<DeviceThread>('threads', id);
  if (!t) return;
  if (patch.title !== undefined) t.title = patch.title;
  if (patch.pinned !== undefined) t.pinned = patch.pinned;
  await idbPut('threads', t);
}

export async function deleteDeviceThread(id: string): Promise<void> {
  await idbDelete('threads', id);
}

export async function clearDeviceThreads(): Promise<void> {
  await idbClear('threads');
}
