import { useCallback, useRef, useState } from 'react';
import { loadThread, sendChat } from '@/lib/engine';
import type { ChatMessageView, ChatRequest, ThreadSummary } from '@/shared/types';

export interface ChatState {
  thread: ThreadSummary | null;
  messages: ChatMessageView[];
  status: string | null;
  streaming: boolean;
  error: string | null;
  loading: boolean;
}

const PENDING = 'pending-assistant';

/** Thread state + streaming send, shared by the new tab and the assistant panel. */
export function useChat(onThreadCreated?: (t: ThreadSummary) => void) {
  const [state, setState] = useState<ChatState>({
    thread: null,
    messages: [],
    status: null,
    streaming: false,
    error: null,
    loading: false,
  });
  const abortRef = useRef<AbortController | null>(null);
  const threadRef = useRef<ThreadSummary | null>(null);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    threadRef.current = null;
    setState({ thread: null, messages: [], status: null, streaming: false, error: null, loading: false });
  }, []);

  const open = useCallback(async (t: ThreadSummary) => {
    abortRef.current?.abort();
    threadRef.current = t;
    setState((s) => ({ ...s, thread: t, messages: [], loading: true, error: null, status: null, streaming: false }));
    try {
      const view = await loadThread(t.source, t.id);
      threadRef.current = view?.summary ?? t;
      setState((s) => ({ ...s, thread: view?.summary ?? t, messages: view?.messages ?? [], loading: false }));
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: err instanceof Error ? err.message : 'Could not open this chat.' }));
    }
  }, []);

  const send = useCallback(
    async (req: Omit<ChatRequest, 'thread'>) => {
      if (!req.message.trim()) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const now = new Date().toISOString();
      const userMsg: ChatMessageView = {
        id: crypto.randomUUID(),
        role: 'user',
        content: req.message.trim(),
        page: req.page ? { url: req.page.url, title: req.page.title } : undefined,
        createdAt: now,
      };
      const assistant: ChatMessageView = { id: PENDING, role: 'assistant', content: '', createdAt: now };
      setState((s) => ({
        ...s,
        messages: [...s.messages, userMsg, assistant],
        streaming: true,
        error: null,
        status: 'Starting',
      }));

      const patchPending = (fn: (m: ChatMessageView) => ChatMessageView) =>
        setState((s) => ({ ...s, messages: s.messages.map((m) => (m.id === PENDING ? fn(m) : m)) }));

      try {
        const current = threadRef.current;
        await sendChat(
          { ...req, thread: current ? { id: current.id, source: current.source } : undefined },
          (e) => {
            switch (e.type) {
              case 'thread':
                threadRef.current = e.thread;
                setState((s) => ({ ...s, thread: e.thread }));
                onThreadCreated?.(e.thread);
                break;
              case 'status':
                setState((s) => ({ ...s, status: e.text }));
                break;
              case 'sources':
                setState((s) => ({
                  ...s,
                  messages: s.messages.map((m) =>
                    m.id === PENDING || m.id === userMsg.id ? { ...m, sources: e.sources } : m
                  ),
                }));
                break;
              case 'token':
                setState((s) => ({
                  ...s,
                  status: null,
                  messages: s.messages.map((m) => (m.id === PENDING ? { ...m, content: m.content + e.text } : m)),
                }));
                break;
              case 'done':
                patchPending((m) => ({ ...m, provider: e.provider, model: e.model }));
                break;
              case 'error':
                setState((s) => ({ ...s, error: e.error }));
                break;
            }
          },
          controller.signal
        );
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setState((s) => ({ ...s, error: err instanceof Error ? err.message : String(err) }));
        }
      } finally {
        setState((s) => ({
          ...s,
          streaming: false,
          status: null,
          // Drop an empty placeholder (failed before any token); otherwise give it a stable id.
          messages: s.messages
            .filter((m) => !(m.id === PENDING && !m.content))
            .map((m) => (m.id === PENDING ? { ...m, id: crypto.randomUUID() } : m)),
        }));
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [onThreadCreated]
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  return { ...state, send, stop, open, reset };
}
