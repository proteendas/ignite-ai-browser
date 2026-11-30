import { useCallback, useRef, useState } from 'react';
import { loadThread, rateAnswer, sendChat } from '@/lib/engine';
import { traceSignal } from '@/lib/studio';
import type { ChatMessageView, ChatRequest, ThreadSummary } from '@/shared/types';

export interface ChatState {
  thread: ThreadSummary | null;
  messages: ChatMessageView[];
  status: string | null;
  streaming: boolean;
  error: string | null;
  loading: boolean;
  /** Progress steps of the current answer (Searching → Reading → Writing). */
  trail: string[];
}

const PENDING = 'pending-assistant';
const EMPTY: ChatState = { thread: null, messages: [], status: null, streaming: false, error: null, loading: false, trail: [] };

/** Thread state + streaming send, shared by the new tab and the assistant panel. */
export function useChat(onThreadCreated?: (t: ThreadSummary) => void) {
  const [state, setState] = useState<ChatState>(EMPTY);
  const abortRef = useRef<AbortController | null>(null);
  const threadRef = useRef<ThreadSummary | null>(null);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    threadRef.current = null;
    setState(EMPTY);
  }, []);

  const open = useCallback(async (t: ThreadSummary) => {
    abortRef.current?.abort();
    threadRef.current = t;
    setState({ ...EMPTY, thread: t, loading: true });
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
        tabs: req.pages?.map((p) => ({ url: p.url, title: p.title })),
        attachments: req.attachments?.map((a) => ({ name: a.name })),
        createdAt: now,
      };
      const answerId = crypto.randomUUID();
      setState((s) => ({
        ...s,
        messages: [...s.messages, userMsg, { id: PENDING, role: 'assistant', content: '', createdAt: now }],
        streaming: true,
        error: null,
        status: 'Starting',
        trail: [],
      }));

      const patch = (id: string, fn: (m: ChatMessageView) => ChatMessageView) =>
        setState((s) => ({ ...s, messages: s.messages.map((m) => (m.id === id ? fn(m) : m)) }));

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
                setState((s) => ({ ...s, status: e.text, trail: s.trail.includes(e.text) ? s.trail : [...s.trail, e.text] }));
                break;
              case 'sources':
                setState((s) => ({
                  ...s,
                  messages: s.messages.map((m) => (m.id === PENDING || m.id === userMsg.id ? { ...m, sources: e.sources } : m)),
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
                // The answer is complete; related questions may still be on the way.
                setState((s) => ({
                  ...s,
                  streaming: false,
                  status: null,
                  messages: s.messages.map((m) =>
                    m.id === PENDING ? { ...m, id: answerId, provider: e.provider, model: e.model, traceId: e.traceId } : m
                  ),
                }));
                break;
              case 'related':
                patch(answerId, (m) => ({ ...m, related: e.questions }));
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
          messages: s.messages
            .filter((m) => !(m.id === PENDING && !m.content))
            .map((m) => (m.id === PENDING ? { ...m, id: answerId } : m)),
        }));
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [onThreadCreated]
  );

  /** Re-answer the last question with the same options. */
  const rewrite = useCallback(
    async (opts: Omit<ChatRequest, 'thread' | 'message' | 'rewrite'>) => {
      const msgs = state.messages;
      const lastUserIdx = msgs.map((m) => m.role).lastIndexOf('user');
      if (lastUserIdx < 0) return;
      const question = msgs[lastUserIdx];
      const prevAnswer = msgs[lastUserIdx + 1];
      if (prevAnswer?.traceId) void traceSignal(prevAnswer.traceId, 'regenerated');
      setState((s) => ({ ...s, messages: s.messages.slice(0, lastUserIdx) }));
      await send({ ...opts, message: question.content, rewrite: true });
    },
    [state.messages, send]
  );

  const rate = useCallback(
    async (message: ChatMessageView, rating: -1 | 1) => {
      const thread = threadRef.current;
      const next = message.rating === rating ? 0 : rating;
      setState((s) => ({ ...s, messages: s.messages.map((m) => (m.id === message.id ? { ...m, rating: next } : m)) }));
      if (thread) await rateAnswer(thread, message, next).catch(() => undefined);
    },
    []
  );

  const copied = useCallback((message: ChatMessageView) => {
    if (message.traceId) void traceSignal(message.traceId, 'copied');
  }, []);

  const stop = useCallback(() => abortRef.current?.abort(), []);

  return { ...state, send, stop, open, reset, rewrite, rate, copied };
}
