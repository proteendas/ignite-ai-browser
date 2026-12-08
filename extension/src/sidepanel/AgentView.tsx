import { useEffect, useRef, useState } from 'react';
import { runAgent, type AgentEvent, type AgentStep, type ApprovalDecision } from '@/agent/loop';
import { TOOL_BY_NAME } from '@/agent/tools';
import { directCandidates } from '@/lib/llm';
import { isAutomatable } from '@/lib/page';
import { getSettings } from '@/lib/storage';
import { updateSettings } from '@/lib/sync';
import { faviconUrl, hostOf } from '@/lib/websearch';
import { deleteWorkflow, listWorkflows, onWorkflowsChanged, saveWorkflow, touchWorkflow } from '@/lib/workflows';
import type { AgentToolName, AgentWorkflow, PickedFile, Settings } from '@/shared/types';
import { openSettings } from '@/ui/components/Account';
import { Button, IconButton, inputClass } from '@/ui/components/controls';
import { IgniteMark, Spinner } from '@/ui/components/Glass';
import { Markdown } from '@/ui/components/Messages';
import { Icon } from '@/ui/icons';
import type { ActiveTabInfo } from './useActiveTab';

const TOOL_ICON: Record<AgentToolName, string> = {
  read_page: 'eye',
  click: 'cursor',
  type: 'keyboard',
  select_option: 'ui-radios',
  press_key: 'arrow-return-left',
  scroll: 'arrow-down-up',
  hover: 'pointer',
  drag: 'move',
  upload_file: 'paperclip',
  wait_for: 'hourglass-split',
  navigate: 'box-arrow-up-right',
  go_back: 'arrow-left',
  new_tab: 'window-plus',
  list_tabs: 'tabs',
  read_tab: 'eye',
  switch_tab: 'switch',
  close_tab: 'x-lg',
  wait: 'hourglass-split',
};

function describe(step: AgentStep): string {
  const i = step.input;
  const s = (v: unknown) => String(v ?? '');
  const el = (fallback: unknown) =>
    step.target ? `“${step.target}”` : s(fallback) ? `element [${s(fallback)}]` : 'an element';
  switch (step.tool) {
    case 'click':
      return `Click ${el(i.index)}`;
    case 'type':
      return `Type “${s(i.text)}” into ${el(i.index)}${i.submit ? ' and submit' : ''}`;
    case 'select_option':
      return `Choose “${s(i.value)}” in ${el(i.index)}`;
    case 'press_key':
      return `Press ${s(i.key)}`;
    case 'scroll':
      return `Scroll ${s(i.direction || 'down')}`;
    case 'hover':
      return `Hover over ${el(i.index)}`;
    case 'drag':
      return `Drag ${el(i.from)} onto ${step.target2 ? `“${step.target2}”` : `element [${s(i.to)}]`}`;
    case 'upload_file':
      return `Upload a file to ${el(i.index)}`;
    case 'wait_for':
      return `Wait for “${s(i.text)}”`;
    case 'navigate':
      return `Open ${s(i.url)}`;
    case 'new_tab':
      return `Open ${s(i.url)} in a new tab`;
    case 'go_back':
      return 'Go back';
    case 'list_tabs':
      return 'Look at your open tabs';
    case 'read_tab':
      return `Read ${step.target ? `“${step.target}”` : `tab ${s(i.tabId)}`}`;
    case 'switch_tab':
      return `Switch to ${step.target ? `“${step.target}”` : `tab ${s(i.tabId)}`}`;
    case 'close_tab':
      return `Close ${step.target ? `“${step.target}”` : `tab ${s(i.tabId)}`}`;
    case 'wait':
      return `Wait ${s(i.seconds || 1)}s`;
    case 'read_page':
      return 'Read the page';
  }
}

const EXAMPLES = [
  'Find the pricing page and summarize the plans in a table',
  'Compare the products in my open tabs and recommend one',
  'Fill the search box with “liquid glass UI” and submit',
];

type Phase = 'idle' | 'running' | 'done';

function readFile(file: File): Promise<PickedFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, type: file.type, data: String(reader.result).split(',')[1] ?? '' });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function ApprovalCard({
  step,
  onDecide,
}: {
  step: AgentStep;
  onDecide: (d: ApprovalDecision) => void;
}) {
  const spec = TOOL_BY_NAME[step.tool];
  const [always, setAlways] = useState(false);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const isUpload = step.tool === 'upload_file';
  return (
    <div className="mt-3 pl-8">
      {isUpload && (
        <div className="mb-3">
          {typeof step.input.purpose === 'string' && step.input.purpose && (
            <p className="mb-2 text-[12px] text-content-muted">Needed: {step.input.purpose}</p>
          )}
          <input
            ref={fileRef}
            type="file"
            aria-label="Choose a file to upload"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              if (f.size > 15_000_000) {
                setFileError('Files up to 15 MB can be uploaded by the agent.');
                return;
              }
              setFileError(null);
              setFile(await readFile(f));
            }}
          />
          <Button size="sm" icon="paperclip" onClick={() => fileRef.current?.click()}>
            {file ? file.name : 'Choose file…'}
          </Button>
          {fileError && <p className="mt-1.5 text-[11.5px] text-ignite-light">{fileError}</p>}
        </div>
      )}
      {!spec.alwaysAsk && (
        <label className="mb-2.5 flex cursor-pointer items-center gap-2 text-[12px] text-content-muted">
          <input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} className="accent-[rgb(var(--c-ignite))]" />
          Always allow “{step.tool.replace(/_/g, ' ')}”
        </label>
      )}
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="primary"
          icon="check-lg"
          disabled={isUpload && !file}
          onClick={() => onDecide({ approved: true, always, file: file ?? undefined })}
          autoFocus={!isUpload}
        >
          {isUpload ? 'Upload' : 'Approve'}
        </Button>
        <Button size="sm" icon="x-lg" onClick={() => onDecide({ approved: false })}>
          Reject
        </Button>
      </div>
    </div>
  );
}

export function AgentView({ tab, settings, keys, seed }: { tab: ActiveTabInfo | null; settings: Settings; keys: Partial<Record<string, string>>; seed: string }) {
  const [task, setTask] = useState(seed);
  const [phase, setPhase] = useState<Phase>('idle');
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [thinking, setThinking] = useState<number | null>(null);
  const [final, setFinal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [engineLabel, setEngineLabel] = useState<string | null>(null);
  const [workflows, setWorkflows] = useState<AgentWorkflow[]>([]);
  const [saving, setSaving] = useState<{ name: string; withStart: boolean } | null>(null);
  const [saved, setSaved] = useState(false);
  const [hasDirectEngine, setHasDirectEngine] = useState(true);
  const startUrlRef = useRef<string>('');
  const approvalRef = useRef<((d: ApprovalDecision) => void) | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => setTask(seed), [seed]);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [steps, final, thinking]);
  useEffect(() => {
    void directCandidates(settings).then((c) => setHasDirectEngine(c.length > 0));
  }, [settings, keys]);
  useEffect(() => {
    const load = () => void listWorkflows().then(setWorkflows);
    load();
    return onWorkflowsChanged(load);
  }, []);

  const awaiting = steps.find((s) => s.status === 'awaiting');
  const blocked = !isAutomatable(tab?.url);

  const start = async (taskText = task) => {
    if (!tab || !taskText.trim()) return;
    const controller = new AbortController();
    abortRef.current = controller;
    startUrlRef.current = isAutomatable(tab.url) ? tab.url : '';
    setTask(taskText);
    setPhase('running');
    setSteps([]);
    setFinal(null);
    setError(null);
    setEngineLabel(null);
    setSaving(null);
    setSaved(false);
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
      task: taskText.trim(),
      tabId: tab.id,
      settings: await getSettings(),
      onEvent,
      signal: controller.signal,
      requestApproval: () =>
        new Promise<ApprovalDecision>((resolve) => {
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

  const runWorkflow = async (w: AgentWorkflow) => {
    if (!tab) return;
    void touchWorkflow(w.id);
    if (w.startUrl) {
      await chrome.tabs.update(tab.id, { url: w.startUrl });
      await new Promise<void>((resolve) => {
        const timer = setTimeout(done, 20_000);
        function done() {
          clearTimeout(timer);
          chrome.tabs.onUpdated.removeListener(listener);
          resolve();
        }
        function listener(id: number, info: { status?: string }) {
          if (id === tab!.id && info.status === 'complete') done();
        }
        chrome.tabs.onUpdated.addListener(listener);
      });
    }
    await start(w.task);
  };

  const decide = (d: ApprovalDecision) => {
    approvalRef.current?.(d);
    approvalRef.current = null;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {phase === 'idle' ? (
          <div className="flex min-h-full flex-col justify-end pb-4 pt-4">
            {workflows.length > 0 && (
              <div className="mb-6">
                <div className="mb-1.5 flex items-center gap-2 px-1 text-[12px] font-medium text-content-muted">
                  <Icon name="workflow" /> Saved workflows
                </div>
                <ul className="space-y-1">
                  {workflows.map((w) => (
                    <li key={w.id} className="panel group flex items-center gap-2 rounded-xl px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium text-content">{w.name}</div>
                        <div className="truncate text-[11.5px] text-content-muted">
                          {w.startUrl ? `${hostOf(w.startUrl)} · ` : ''}
                          {w.task}
                        </div>
                      </div>
                      <IconButton icon="trash3" label={`Delete ${w.name}`} className="opacity-0 group-hover:opacity-100" onClick={() => void deleteWorkflow(w.id)} />
                      <Button size="sm" variant="primary" icon="play-fill" disabled={!hasDirectEngine} onClick={() => void runWorkflow(w)}>
                        Run
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <h2 className="font-display text-[19px] font-semibold tracking-[-0.015em] text-content">Let the agent do it</h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-content-muted">
              It clicks, types, hovers, drags, uploads and works across your tabs — including inside embedded frames. Anything that
              changes a page waits for your approval, and you can stop it any time.
            </p>
            {!hasDirectEngine && (
              <div className="panel mt-4 rounded-xl p-3.5">
                <div className="text-[12.5px] text-content">
                  <div className="mb-1 font-medium">Agent mode needs an API key or a local model</div>
                  <div className="mb-3 text-content-muted">
                    Your IgniteAI account keys stay on the server, so the agent runs on a key or model configured in this browser.
                  </div>
                  <Button size="sm" variant="primary" onClick={() => openSettings('engine')}>Set up AI engine</Button>
                </div>
              </div>
            )}
            <div className="mt-4 space-y-0.5">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  onClick={() => setTask(ex)}
                  className="focus-ignite flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-content/85 hover:bg-content/[0.05] hover:text-content"
                >
                  <Icon name="magic" className="shrink-0 text-[14px] text-content-muted" />
                  {ex}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-2 pt-3">
            <div className="px-1 pb-1">
              <div className="text-[11.5px] font-medium text-content-muted">Task</div>
              <div className="mt-0.5 text-[15px] font-semibold leading-snug text-content">{task}</div>
              {engineLabel && <div className="mt-1 truncate text-[11px] text-content-muted">{engineLabel}</div>}
            </div>

            {steps.map((s) => (
              <div key={s.id} className={`animate-fade-up rounded-xl px-3 py-2.5 ${s.status === 'awaiting' ? 'panel ring-1 ring-ignite/50' : 'panel'}`}>
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] ${
                      s.status === 'failed' || s.status === 'rejected'
                        ? 'bg-content/10 text-content-muted'
                        : s.status === 'awaiting'
                          ? 'bg-ignite text-white'
                          : 'bg-content/[0.07] text-content'
                    }`}
                  >
                    {s.status === 'running' ? <Spinner /> : <Icon name={TOOL_ICON[s.tool]} />}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-content">{describe(s)}</span>
                  <span className="text-[11.5px] text-content-muted">
                    {s.status === 'done' ? <Icon name="check2" className="text-success" label="Done" /> : s.status === 'awaiting' ? 'Needs approval' : s.status === 'running' ? '' : s.status}
                  </span>
                </div>
                {s.thought && <p className="mt-1.5 pl-8 text-[12px] leading-relaxed text-content-muted">{s.thought}</p>}
                {s.status === 'awaiting' && <ApprovalCard step={s} onDecide={decide} />}
              </div>
            ))}

            {thinking !== null && phase === 'running' && !awaiting && (
              <div className="flex items-center gap-2 px-1 py-1 text-[12.5px] text-content-muted">
                <IgniteMark className="animate-pulse text-ignite" />
                {thinking === 1 ? 'Reading the page and planning' : `Thinking about step ${thinking}`}…
              </div>
            )}

            {final && (
              <div className="animate-fade-up px-1 pt-2">
                <div className="mb-1.5 flex items-center gap-2 text-[12px] font-medium text-content-muted">
                  <Icon name="check2" className="text-success" /> Result
                </div>
                <Markdown text={final} />
              </div>
            )}
            {error && (
              <div className="flex items-start gap-2.5 rounded-xl bg-ignite/10 px-3 py-2.5 text-[12.5px] text-content" role="alert">
                <Icon name="exclamation-octagon" className="mt-0.5 text-ignite-light" />
                <div className="min-w-0 flex-1">{error}</div>
              </div>
            )}

            {phase === 'done' && !saved && (
              <div className="px-1 pt-2">
                {saving ? (
                  <form
                    className="panel space-y-2.5 rounded-xl p-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!saving.name.trim()) return;
                      void saveWorkflow({
                        name: saving.name.trim(),
                        task,
                        startUrl: saving.withStart && startUrlRef.current ? startUrlRef.current : undefined,
                      }).then(() => {
                        setSaving(null);
                        setSaved(true);
                      });
                    }}
                  >
                    <input autoFocus className={inputClass} placeholder="Workflow name" value={saving.name} onChange={(e) => setSaving({ ...saving, name: e.target.value })} aria-label="Workflow name" />
                    {startUrlRef.current && (
                      <label className="flex cursor-pointer items-center gap-2 text-[12px] text-content-muted">
                        <input type="checkbox" checked={saving.withStart} onChange={(e) => setSaving({ ...saving, withStart: e.target.checked })} className="accent-[rgb(var(--c-ignite))]" />
                        Start from {hostOf(startUrlRef.current)}
                      </label>
                    )}
                    <div className="flex gap-2">
                      <Button size="sm" variant="primary" type="submit" disabled={!saving.name.trim()}>
                        Save workflow
                      </Button>
                      <Button size="sm" variant="ghost" type="button" onClick={() => setSaving(null)}>
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <Button size="sm" variant="ghost" icon="bookmark-plus" onClick={() => setSaving({ name: task.slice(0, 48), withStart: true })}>
                    Save as workflow
                  </Button>
                )}
              </div>
            )}
            {saved && (
              <p className="flex items-center gap-1.5 px-1 pt-2 text-[12px] text-content-muted">
                <Icon name="check2" className="text-success" /> Saved — run it again from the Agent tab.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="shrink-0 px-3 pb-3">
        <div className="glass rounded-lg p-2.5">
          {tab && (
            <div className="mb-1 ml-1 inline-flex max-w-full items-center gap-1.5 rounded-full px-1 py-0.5 text-[11.5px] text-content-muted">
              {blocked ? <Icon name="slash-circle" /> : <img src={faviconUrl(tab.url, 16)} alt="" className="h-3.5 w-3.5" />}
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
              <Button size="sm" variant="ghost" icon="arrow-counterclockwise" onClick={() => setPhase('idle')}>
                New task
              </Button>
            )}
            {phase === 'running' ? (
              <Button size="sm" icon="stop-fill" onClick={() => abortRef.current?.abort()}>
                Stop
              </Button>
            ) : (
              <Button size="sm" variant="primary" icon="play-fill" disabled={!task.trim() || !tab || !hasDirectEngine} onClick={() => void start()}>
                Run
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
