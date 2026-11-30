import type { AgentWorkflow } from '@/shared/types';
import { onStorageKey } from './storage';

/** Saved agent tasks ("workflows"), kept on this device in chrome.storage.local. */

export const WORKFLOWS_KEY = 'agentWorkflows';

export async function listWorkflows(): Promise<AgentWorkflow[]> {
  const raw = (await chrome.storage.local.get(WORKFLOWS_KEY))[WORKFLOWS_KEY] as AgentWorkflow[] | undefined;
  return (raw ?? []).sort((a, b) => (b.lastRunAt ?? b.createdAt).localeCompare(a.lastRunAt ?? a.createdAt));
}

async function write(list: AgentWorkflow[]): Promise<void> {
  await chrome.storage.local.set({ [WORKFLOWS_KEY]: list });
}

export async function saveWorkflow(w: Omit<AgentWorkflow, 'id' | 'createdAt'>): Promise<AgentWorkflow> {
  const workflow: AgentWorkflow = { ...w, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  await write([workflow, ...(await listWorkflows())]);
  return workflow;
}

export async function touchWorkflow(id: string): Promise<void> {
  await write((await listWorkflows()).map((w) => (w.id === id ? { ...w, lastRunAt: new Date().toISOString() } : w)));
}

export async function deleteWorkflow(id: string): Promise<void> {
  await write((await listWorkflows()).filter((w) => w.id !== id));
}

export function onWorkflowsChanged(cb: () => void): () => void {
  return onStorageKey(WORKFLOWS_KEY, cb);
}
