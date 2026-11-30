import { useEffect, useRef, useState } from 'react';
import { runAgent, type AgentEvent, type AgentStep, type ApprovalDecision } from '@/agent/loop';
import { TOOL_BY_NAME } from '@/agent/tools';
import { directCandidates } from '@/lib/llm';
import { isAutomatable } from '@/lib/page';
import { getSettings } from '@/lib/storage';
import { updateSettings } from '@/lib/sync';
import { faviconUrl, hostOf } from '@/lib/websearch';
import type { AgentToolName, ProviderId, Settings } from '@/shared/types';
import { openSettings } from '@/ui/components/Account';
import { Button } from '@/ui/components/controls';
import { Logo, Spinner } from '@/ui/components/Glass';
import { Markdown } from '@/ui/components/Messages';
import type { ActiveTabInfo } from './useActiveTab';

const TOOL_ICON: Record<AgentToolName, string> = {
  read_page: 'bi-eye',
  click: 'bi-cursor',
  type: 'bi-keyboard',
  select_option: 'bi-ui-radios',
  press_key: 'bi-arrow-return-left',
  scroll: 'bi-arrow-down-up',
  navigate: 'bi-box-arrow-up-right',
  go_back: 'bi-arrow-left',
  new_tab: 'bi-window-plus',
  wait: 'bi-hourglass-split',
};

function describe(step: AgentStep): string {
  const i = step.input;
  switch (step.tool) {
    case 'click':
      return `Click element [${String(i.index)}]`;
    case 'type':
      return `Type “${String(i.text ?? '')}” into [${String(i.index)}]${i.submit ? ' and submit' : ''}`;
    case 'select_option':
      return `Choose “${String(i.value ?? '')}” in [${String(i.index)}]`;
    case 'press_key':
      return `Press ${String(i.key ?? '')}`;
    case 'scroll':
      return `Scroll ${String(i.direction ?? 'down')}`;
    case 'navigate':
      return `Open ${String(i.url ?? '')}`;
    case 'new_tab':
      return `Open ${String(i.url ?? '')} in a new tab`;
    case 'go_back':
      return 'Go back';
    case 'wait':
      return `Wait ${String(i.seconds ?? 1)}s`;
    case 'read_page':
      return 'Read the page';
  }
}

const EXAMPLES = [
  'Find the pricing page and summarize the plans in a table',
  'Search this site for “getting started” and open the first result',
  'Fill the search box with “liquid glass UI” and submit',
];

type Phase = 'idle' | 'running' | 'done';

export function AgentView({
  tab,
  settings,
  keys,
  seed,
}: {
  tab: ActiveTabInfo | null;
  settings: Settings;
  keys: Partial<Record<ProviderId, string>>;
  seed: string;
}) {
  const [task, setTask] = useState(seed);
  const [phase, setPhase] = useState<Phase>('idle');
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [thinking, setThinking] = useState<number | null>(null);
  const [final, setFinal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [engineLabel, setEngineLabel] = useState<string | null>(null);
  const [always, setAlways] = useState(false);
  const approvalRef = useRef<((d: ApprovalDecision) => void) | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => setTask(seed), [seed]);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [steps, final, thinking]);

  // Probe for a usable direct engine (keyed provider, or a local runtime that is actually up).
  const [hasDirectEngine, setHasDirectEngine] = useState(true);
  useEffect(() => {
    void directCandidates(settings).then((c) => setHasDirectEngine(c.length > 0));
  }, [settings, keys]);
  const awaiting = steps.find((s) => s.status === 'awaiting');

  const start = async () => {
    if (!tab || !task.trim()) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('running');
    setSteps([]);
    setFinal(null);
    setError(null);
    setEngineLabel(null);
    const onEvent = (e: AgentEvent) => {
      switch (e.type) {
        case 'started':
          setEngineLabel(`${e.provider}${e.model ? ` · ${e.model}` : ''}`);
          break;
        case 'thinking':
          setThinking(e.step);
          break;
        case 'step':
          setThinking(null);
          setSteps((prev) => {
            const idx = prev.findIndex((s) => s.id === e.step.id);
            if (idx === -1) return [...prev, e.step];
            const next = prev.slice();
            next[idx] = e.step;
            return next;
          });
          break;
        case 'final':
          setFinal(e.text);
          break;
        case 'error':
          setError(e.error);
          break;
        case 'stopped':
          setError('Stopped.');
          break;
      }
    };
    await runAgent({
      task: task.trim(),
      tabId: tab.id,
      settings: await getSettings(),
      onEvent,
      signal: controller.signal,
      requestApproval: () =>
        new Promise<ApprovalDecision>((resolve) => {
          setAlways(false);
          approvalRef.current = resolve;
          controller.signal.addEventListener('abort', () => resolve({ approved: false }), { once: true });
        }),
      onAlwaysAllow: (tool) =>
        void getSettings().then((s) => updateSettings({ agent: { autoApprove: { ...s.agent.autoApprove, [tool]: true } } })),
    });
    setThinking(null);
    setPhase('done');
    abortRef.current = null;
  };

  const decide = (approved: boolean) => {
    approvalRef.current?.({ approved, always: approved && always });
    approvalRef.current = null;
  };

  const blocked = !isAutomatable(tab?.url);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {phase === 'idle' ? (
          <div className="flex h-full flex-col justify-center pb-6">
            <Logo size={40} className="mb-4" />
            <h2 className="font-display text-[22px] font-bold leading-tight tracking-[-0.02em] text-content">
              Tell me what to do.
              <br />
              <span className="text-content-muted">I’ll work in this tab.</span>
            </h2>
            <p className="mt-3 text-[12.5px] leading-relaxed text-content-muted">
              I click, type and navigate like you would. Anything that changes a page asks for your approval first — you
              can always stop me.
            </p>
            {!hasDirectEngine && (
              <div className="glass mt-5 rounded-2xl p-3.5">
                <div className="relative z-[2] text-[12.5px] text-content">
                  <div className="mb-1 font-semibold">Agent mode needs an API key or a local model</div>
                  <div className="mb-3 text-content-muted">
                    Your IgniteAI account keys stay on the server, so the agent runs on a key or model configured in this
                    browser.
                  </div>
                  <Button size="sm" variant="primary" onClick={() => openSettings('engine')}>Set up AI engine</Button>
                </div>
              </div>
            )}
            <div className="mt-5 grid gap-2">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  onClick={() => setTask(ex)}
                  className="liquid-press focus-ignite glass-chip rounded-2xl px-3.5 py-2.5 text-left text-[12.5px] text-content/90"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5 pt-3">
            <div className="glass-chip rounded-2xl px-3.5 py-2.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-content-muted">Task</div>
              <div className="mt-0.5 text-[13.5px] font-medium text-content">{task}</div>
              {engineLabel && <div className="mt-1 truncate text-[11px] text-content-muted">{engineLabel}</div>}
            </div>

            {steps.map((s) => (
              <div
                key={s.id}
                className={`animate-fade-up rounded-2xl px-3.5 py-3 ${s.status === 'awaiting' ? 'glass glass-refract' : 'glass-chip'}`}
              >
                <div className="relative z-[2]">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11.5px] ${
                        s.status === 'failed' || s.status === 'rejected'
                          ? 'bg-content/10 text-content-muted'
                          : s.status === 'awaiting'
                            ? 'bg-ignite text-white'
                            : 'bg-ignite/15 text-ignite-light'
                      }`}
                    >
                      {s.status === 'running' ? <Spinner /> : <i className={`bi ${TOOL_ICON[s.tool]}`} aria-hidden="true" />}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-content">{describe(s)}</span>
                    <span className="text-[10.5px] uppercase tracking-wider text-content-muted">
                      {s.status === 'done' ? <i className="bi bi-check2 text-success" aria-label="Done" /> : s.status === 'awaiting' ? 'Approve?' : s.status}
                    </span>
                  </div>
                  {s.thought && <p className="mt-1.5 pl-8 text-[12px] leading-relaxed text-content-muted">{s.thought}</p>}
                  {s.status === 'awaiting' && (
                    <div className="mt-3 pl-8">
                      {TOOL_BY_NAME[s.tool].sideEffect && (
                        <label className="mb-2.5 flex cursor-pointer items-center gap-2 text-[11.5px] text-content-muted">
                          <input
                            type="checkbox"
                            checked={always}
                            onChange={(e) => setAlways(e.target.checked)}
                            className="accent-[rgb(var(--c-ignite))]"
                          />
                          Always allow “{s.tool.replace('_', ' ')}”
                        </label>
                      )}
                      <div className="flex gap-2">
                        <Button size="sm" variant="primary" icon="bi-check-lg" onClick={() => decide(true)} autoFocus>
                          Approve
                        </Button>
                        <Button size="sm" icon="bi-x-lg" onClick={() => decide(false)}>
                          Reject
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {thinking !== null && phase === 'running' && !awaiting && (
              <div className="flex items-center gap-2 px-1 py-1 text-[12.5px] text-content-muted">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ignite opacity-60" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-ignite" />
                </span>
                {thinking === 1 ? 'Reading the page and planning' : `Thinking about step ${thinking}`}…
              </div>
            )}

            {final && (
              <div className="glass animate-fade-up rounded-2xl px-4 py-3.5">
                <div className="relative z-[2]">
                  <div className="mb-1.5 flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-content-muted">
                    <Logo size={14} /> Result
                  </div>
                  <Markdown text={final} />
                </div>
              </div>
            )}
            {error && (
              <div className="flex items-start gap-2.5 rounded-2xl bg-ignite/10 px-3.5 py-3 text-[12.5px] text-content" role="alert">
                <i className="bi bi-exclamation-octagon mt-0.5 text-ignite-light" aria-hidden="true" />
                <div className="min-w-0 flex-1">{error}</div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="shrink-0 px-3 pb-3">
        <div className="glass glass-refract rounded-[22px] p-2.5">
          <div className="relative z-[2]">
            {tab && (
              <div className="mb-1 ml-1 inline-flex max-w-full items-center gap-1.5 rounded-full px-1 py-0.5 text-[11.5px] text-content-muted">
                {blocked ? <i className="bi bi-slash-circle" aria-hidden="true" /> : <img src={faviconUrl(tab.url, 16)} alt="" className="h-3.5 w-3.5" />}
                <span className="truncate">{blocked ? 'Open a website to let the agent work on it' : `Working in: ${tab.title || hostOf(tab.url)}`}</span>
              </div>
            )}
            <textarea
              rows={2}
              value={task}
              onChange={(e) => setTask(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && phase !== 'running') {
                  e.preventDefault();
                  void start();
                }
              }}
              placeholder="Describe a task, e.g. “compare the three plans on this page”"
              aria-label="Agent task"
              disabled={phase === 'running'}
              className="block w-full resize-none bg-transparent px-2.5 py-1.5 text-[14px] text-content outline-none placeholder:text-content-muted/80 disabled:opacity-60"
            />
            <div className="mt-1 flex items-center justify-end gap-2">
              {phase === 'done' && (
                <Button size="sm" variant="ghost" icon="bi-arrow-counterclockwise" onClick={() => setPhase('idle')}>
                  New task
                </Button>
              )}
              {phase === 'running' ? (
                <Button size="sm" icon="bi-stop-fill" onClick={() => abortRef.current?.abort()}>
                  Stop
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="primary"
                  icon="bi-play-fill"
                  disabled={!task.trim() || !tab || !hasDirectEngine}
                  onClick={() => void start()}
                >
                  Run
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
