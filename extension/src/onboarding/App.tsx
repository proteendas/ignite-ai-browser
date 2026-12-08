import { useCallback, useEffect, useState, type ReactNode } from 'react';
import * as studio from '@/lib/studio';
import { syncNow, updateSettings } from '@/lib/sync';
import { PROVIDERS } from '@/shared/providers';
import type { AccountState, SyncState, ThemePref } from '@/shared/types';
import { Avatar } from '@/ui/components/Account';
import { Backdrop, Kbd, Logo, Spinner } from '@/ui/components/Glass';
import { Button, inputClass } from '@/ui/components/controls';
import { useAccount, useApplyTheme, useKeyPreviews, useSettings, useSyncState } from '@/ui/hooks';
import { Icon, IgniteMark } from '@/ui/icons';

/**
 * First-run onboarding. Replaces Chromium's welcome/sign-in intro (disabled in
 * the browser build): explains what makes IgniteAI Browser different, signs the
 * user in to their IgniteAI Studio account right here, and sets the basics.
 */

const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
const CTRL = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌃' : 'Ctrl';

type StepId = 'welcome' | 'ask' | 'assistant' | 'agent' | 'models' | 'account' | 'personalize' | 'ready';
const STEPS: StepId[] = ['welcome', 'ask', 'assistant', 'agent', 'models', 'account', 'personalize', 'ready'];

async function finish(open: 'newtab' | 'stay' = 'newtab'): Promise<void> {
  await chrome.storage.local.set({ onboarding: { at: Date.now() } });
  if (open === 'newtab') location.replace(chrome.runtime.getURL('newtab.html'));
}

export function App() {
  const settings = useSettings();
  const account = useAccount();
  const sync = useSyncState();
  useApplyTheme(settings);
  const [index, setIndex] = useState(0);
  const step = STEPS[index];

  const go = useCallback((delta: number) => setIndex((i) => Math.min(STEPS.length - 1, Math.max(0, i + delta))), []);
  const jump = (id: StepId) => setIndex(STEPS.indexOf(id));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest('input, textarea, select');
      if (typing) return;
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  return (
    <div className="relative flex h-full flex-col overflow-hidden">
      <Backdrop />
      <div className="ember" aria-hidden="true" />

      <header className="relative z-10 flex h-16 shrink-0 items-center gap-3 px-8">
        <Logo size={26} />
        <span className="text-[15px] font-semibold tracking-[-0.01em] text-content">IgniteAI Browser</span>
        <div className="flex-1" />
        <Progress index={index} onJump={setIndex} />
        <div className="flex-1" />
        {step !== 'ready' && (
          <button onClick={() => void finish()} className="focus-ignite rounded-lg px-2.5 py-1.5 text-[13px] text-content-muted hover:text-content">
            Skip setup
          </button>
        )}
      </header>

      <main className="relative z-10 mx-auto grid min-h-0 w-full max-w-[1120px] flex-1 grid-cols-1 items-center gap-12 px-8 pb-10 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
        <section key={step} className="animate-fade-up">
          {step === 'welcome' && (
            <Copy
              eyebrow="Welcome"
              title={
                <>
                  A browser that <span className="text-ignite-light">answers</span>, explains and gets things done.
                </>
              }
              body="IgniteAI Browser is Chromium — every site and extension works — with IgniteAI built into the new tab, the toolbar and the page itself."
            >
              <Button variant="primary" onClick={() => go(1)} className="h-11 px-5 text-[14px]">
                Get started <Icon name="arrow-up" className="rotate-90" />
              </Button>
              {!account.signedIn && (
                <Button variant="ghost" onClick={() => jump('account')} className="h-11">
                  I already use IgniteAI Studio
                </Button>
              )}
            </Copy>
          )}

          {step === 'ask' && (
            <Copy
              eyebrow="New tab"
              title="Every new tab is an answer."
              body="Ask a question and get a written answer with numbered sources from the web, then keep going with follow-ups. Your chats are saved in the sidebar — and in IgniteAI Studio when you sign in."
              points={[
                ['search', 'Web-cited answers, images and videos in one view'],
                ['at', 'Type @ to bring an open tab into the question'],
                ['globe2', 'Or just type a web address — it opens normally'],
              ]}
            >
              <Nav onBack={() => go(-1)} onNext={() => go(1)} />
            </Copy>
          )}

          {step === 'assistant' && (
            <Copy
              eyebrow="Assistant"
              title="An assistant beside every page."
              body="Open it from the flame in the toolbar, or press the shortcut. It reads the page you're on, so you can ask about it, summarise it, translate it or compare it with other tabs."
              points={[
                ['keyboard', <>Open anywhere with <Kbd>{CTRL}</Kbd> <Kbd>Shift</Kbd> <Kbd>Space</Kbd></>],
                ['file-earmark-text', 'Summaries, explanations and answers grounded in the page'],
                ['chat-dots', 'Right-click selected text → “Ask IgniteAI”'],
              ]}
            >
              <Nav onBack={() => go(-1)} onNext={() => go(1)} />
            </Copy>
          )}

          {step === 'agent' && (
            <Copy
              eyebrow="Agent"
              title="Tell it what to do. Watch it happen."
              body="The agent clicks, types, scrolls and moves between tabs in this browser to finish a task — booking, filling forms, collecting information. Anything that changes a page waits for your OK first."
              points={[
                ['pointer', 'Works on real pages, in your signed-in session'],
                ['shield-check', 'Asks before it clicks, types or submits'],
                ['workflow', 'Save a task as a workflow and re-run it in one click'],
              ]}
            >
              <Nav onBack={() => go(-1)} onNext={() => go(1)} />
            </Copy>
          )}

          {step === 'models' && (
            <Copy
              eyebrow="Any model"
              title="Your models, your keys."
              body="Use the AI in your IgniteAI account, a model running on this computer (Ollama, LM Studio), or any of 12 cloud providers. Keys are encrypted on this device and only ever sent to their provider."
              points={[
                ['pc-display', 'Local models work fully offline'],
                ['key', 'Keys in your IgniteAI account are added here automatically'],
                ['shuffle', 'If one provider fails, the next one answers'],
              ]}
            >
              <Nav onBack={() => go(-1)} onNext={() => go(1)} />
            </Copy>
          )}

          {step === 'account' && <AccountStep account={account} sync={sync} onBack={() => go(-1)} onNext={() => go(1)} />}

          {step === 'personalize' && (
            <Copy eyebrow="Make it yours" title="A few finishing touches." body="You can change all of this later in Settings.">
              <div className="w-full space-y-5">
                <ThemePicker value={settings.theme} />
                <div className="grid gap-2 sm:grid-cols-2">
                  <ActionTile
                    icon="check2"
                    title="Make it your default browser"
                    detail="Open links from other apps here"
                    onClick={() => void chrome.tabs.create({ url: 'chrome://settings/defaultBrowser' })}
                  />
                  <ActionTile
                    icon="download"
                    title="Import from another browser"
                    detail="Bookmarks, history and passwords"
                    onClick={() => void chrome.tabs.create({ url: 'chrome://settings/importData' })}
                  />
                </div>
                <Nav onBack={() => go(-1)} onNext={() => go(1)} />
              </div>
            </Copy>
          )}

          {step === 'ready' && (
            <Copy
              eyebrow="All set"
              title={account.signedIn && account.user?.name ? `You're all set, ${account.user.name.split(' ')[0]}.` : "You're all set."}
              body="Three shortcuts worth remembering:"
            >
              <div className="w-full space-y-5">
                <ul className="divide-y divide-content/[0.07] overflow-hidden rounded-2xl glass">
                  <Shortcut keys={[CTRL, 'Shift', 'Space']} label="Open the assistant on any page" />
                  <Shortcut keys={[MOD, 'Shift', 'K']} label="Start a new chat" />
                  <Shortcut keys={['ai', 'Space']} label="Ask from the address bar" />
                </ul>
                <div className="flex gap-2">
                  <Button variant="primary" onClick={() => void finish()} className="h-11 px-5 text-[14px]">
                    Start browsing
                  </Button>
                  <Button variant="ghost" onClick={() => go(-1)} className="h-11">
                    Back
                  </Button>
                </div>
              </div>
            </Copy>
          )}
        </section>

        <section className="hidden min-w-0 lg:block" aria-hidden="true">
          <Stage step={step} account={account} />
        </section>
      </main>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Layout pieces                                                              */
/* -------------------------------------------------------------------------- */

function Progress({ index, onJump }: { index: number; onJump: (i: number) => void }) {
  return (
    <nav className="flex items-center gap-1.5" aria-label="Setup progress">
      {STEPS.map((s, i) => (
        <button
          key={s}
          onClick={() => onJump(i)}
          aria-label={`Step ${i + 1} of ${STEPS.length}`}
          aria-current={i === index ? 'step' : undefined}
          className={`focus-ignite h-1.5 rounded-full transition-all duration-300 ease-liquid ${
            i === index ? 'w-6 bg-ignite' : i < index ? 'w-1.5 bg-content/50' : 'w-1.5 bg-content/15 hover:bg-content/30'
          }`}
        />
      ))}
    </nav>
  );
}

function Copy({
  eyebrow,
  title,
  body,
  points,
  children,
}: {
  eyebrow: string;
  title: ReactNode;
  body: string;
  points?: [string, ReactNode][];
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start">
      <div className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-ignite/10 px-2.5 py-1 text-[12px] font-medium text-ignite-light">
        <IgniteMark className="text-[12px]" />
        {eyebrow}
      </div>
      <h1 className="font-display text-[38px] font-semibold leading-[1.08] tracking-[-0.025em] text-content">{title}</h1>
      <p className="mt-4 text-[15.5px] leading-relaxed text-content-muted">{body}</p>
      {points && (
        <ul className="mt-6 space-y-3">
          {points.map(([icon, text], i) => (
            <li key={i} className="flex items-center gap-3 text-[14px] text-content/90">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md glass-chip text-[15px] text-content">
                <Icon name={icon} />
              </span>
              <span>{text}</span>
            </li>
          ))}
        </ul>
      )}
      {children && <div className="mt-8 flex w-full flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

function Nav({ onBack, onNext, nextLabel = 'Continue', disabled }: { onBack: () => void; onNext: () => void; nextLabel?: string; disabled?: boolean }) {
  return (
    <div className="flex gap-2">
      <Button variant="primary" onClick={onNext} disabled={disabled} className="h-11 px-5 text-[14px]">
        {nextLabel}
      </Button>
      <Button variant="ghost" onClick={onBack} className="h-11">
        Back
      </Button>
    </div>
  );
}

function Shortcut({ keys, label }: { keys: string[]; label: string }) {
  return (
    <li className="flex items-center justify-between gap-4 px-4 py-3 text-[13.5px] text-content">
      {label}
      <span className="flex gap-1">
        {keys.map((k) => (
          <Kbd key={k}>{k}</Kbd>
        ))}
      </span>
    </li>
  );
}

function ActionTile({ icon, title, detail, onClick }: { icon: string; title: string; detail: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="press focus-ignite flex items-center gap-3 rounded-2xl glass-chip p-3.5 text-left">
      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-content/[0.07] text-[16px] text-content">
        <Icon name={icon} />
      </span>
      <span className="min-w-0">
        <span className="block text-[13.5px] font-medium text-content">{title}</span>
        <span className="block text-[12px] text-content-muted">{detail}</span>
      </span>
    </button>
  );
}

function ThemePicker({ value }: { value: ThemePref }) {
  const options: { id: ThemePref; label: string; icon: string }[] = [
    { id: 'dark', label: 'Dark', icon: 'moon-stars' },
    { id: 'light', label: 'Light', icon: 'sun' },
    { id: 'system', label: 'Match device', icon: 'circle-half' },
  ];
  return (
    <div>
      <div className="mb-2 text-[12.5px] font-medium text-content-muted">Appearance of IgniteAI pages</div>
      <div className="grid grid-cols-3 gap-2">
        {options.map((o) => (
          <button
            key={o.id}
            onClick={() => void updateSettings({ theme: o.id })}
            aria-pressed={value === o.id}
            className={`press focus-ignite overflow-hidden rounded-2xl p-1.5 text-left ${value === o.id ? 'ring-2 ring-ignite' : 'glass-chip'}`}
          >
            <span
              className={`block h-16 rounded-xl ${
                o.id === 'dark' ? 'bg-[#141416]' : o.id === 'light' ? 'bg-[#f4f4f5]' : 'bg-[linear-gradient(90deg,#141416_50%,#f4f4f5_50%)]'
              } shadow-[inset_0_0_0_1px_rgb(127_127_127/0.2)]`}
            >
              <span className="flex h-full items-end gap-1 p-2">
                <span className="h-1.5 w-8 rounded-full bg-[#ed1515]" />
                <span className={`h-1.5 w-5 rounded-full ${o.id === 'light' ? 'bg-black/20' : 'bg-white/25'}`} />
              </span>
            </span>
            <span className="flex items-center gap-1.5 px-1.5 pb-1 pt-2 text-[12.5px] font-medium text-content">
              <Icon name={o.icon} className="text-content-muted" />
              {o.label}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Account                                                                    */
/* -------------------------------------------------------------------------- */

function AccountStep({ account, sync, onBack, onNext }: { account: AccountState; sync: SyncState; onBack: () => void; onNext: () => void }) {
  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keys = useKeyPreviews();
  const keyCount = Object.keys(sync.importedKeys).length || sync.accountKeys.length;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (mode === 'signin') await studio.signInWithPassword(email, password);
      else await studio.register(email, password, name);
      setPassword('');
      await syncNow();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  if (account.signedIn) {
    const synced: [string, string][] = [
      ['chat-left-text', 'Chat history'],
      ['sliders', 'AI preferences and default model'],
      ['key', keyCount ? `${keyCount} API key${keyCount === 1 ? '' : 's'} from your account` : 'API keys (none saved in your account yet)'],
      ['shield-check', 'Agent approvals'],
      ['circle-half', 'Theme'],
    ];
    return (
      <Copy eyebrow="Account" title="You're signed in." body="IgniteAI Browser now uses your IgniteAI Studio account. This syncs automatically, in both directions.">
        <div className="w-full space-y-5">
          <div className="flex items-center gap-4 rounded-2xl glass p-4">
            <Avatar account={account} size={48} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-semibold text-content">{account.user?.name || account.user?.email}</div>
              <div className="truncate text-[12.5px] text-content-muted">{account.user?.email}</div>
            </div>
            <span className="flex items-center gap-1.5 text-[12px] text-content-muted">
              <span className={`h-1.5 w-1.5 rounded-full ${sync.lastError ? 'bg-ignite' : 'bg-success'}`} />
              {sync.lastError ? 'Sync issue' : sync.lastSyncAt ? 'Synced' : 'Syncing…'}
            </span>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {synced.map(([icon, label]) => (
              <li key={label} className="flex items-center gap-2.5 text-[13px] text-content/90">
                <Icon name="check2" className="text-success" />
                <Icon name={icon} className="text-content-muted" />
                {label}
              </li>
            ))}
          </ul>
          {sync.keyImport === 'unsupported' && Object.keys(keys).length === 0 && (
            <p className="text-[12.5px] leading-relaxed text-content-muted">
              Your account’s keys are used through IgniteAI Studio for now; you can also add keys in Settings → AI engine.
            </p>
          )}
          <Nav onBack={onBack} onNext={onNext} />
        </div>
      </Copy>
    );
  }

  return (
    <Copy
      eyebrow="Account"
      title="Sign in to IgniteAI."
      body="Use your IgniteAI Studio account to bring your chats, AI setup and API keys into the browser — and keep them in sync."
    >
      <form
        // IgniteAI Studio's sign-in card: bordered, with the faint red halo of its /login page.
        className="w-full space-y-3 rounded-lg border border-ignite/25 bg-surface-1 p-6 shadow-[0_0_0_1px_rgba(237,21,21,0.08),0_0_40px_-12px_rgba(237,21,21,0.35)]"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {mode === 'register' && (
          <input className={`${inputClass} h-11`} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        )}
        <input
          className={`${inputClass} h-11`}
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
          autoFocus
        />
        <input
          className={`${inputClass} h-11`}
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
          required
          minLength={mode === 'register' ? 8 : undefined}
        />
        {error && <div className="rounded-xl bg-ignite/10 px-3 py-2 text-[12.5px] text-ignite-light">{error}</div>}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button variant="primary" type="submit" disabled={busy || !email || !password} className="h-11 px-5 text-[14px]">
            {busy && <Spinner />}
            {mode === 'signin' ? 'Sign in' : 'Create account'}
          </Button>
          <Button
            type="button"
            variant="glass"
            icon="box-arrow-up-right"
            className="h-11"
            onClick={async () => void chrome.tabs.create({ url: await studio.webLoginUrl() })}
          >
            Google or GitHub
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[12.5px] text-content-muted">
          <button type="button" className="focus-ignite underline-offset-2 hover:text-content hover:underline" onClick={() => setMode(mode === 'signin' ? 'register' : 'signin')}>
            {mode === 'signin' ? 'New to IgniteAI? Create an account' : 'Already have an account? Sign in'}
          </button>
          <button type="button" className="focus-ignite hover:text-content" onClick={onNext}>
            Not now →
          </button>
        </div>
      </form>
    </Copy>
  );
}

/* -------------------------------------------------------------------------- */
/* Illustrations — small, honest mock-ups of the real UI                      */
/* -------------------------------------------------------------------------- */

function Stage({ step, account }: { step: StepId; account: AccountState }) {
  return (
    <div key={step} className="animate-fade-up">
      {step === 'welcome' && <WelcomeArt />}
      {step === 'ask' && <AskArt />}
      {step === 'assistant' && <AssistantArt />}
      {step === 'agent' && <AgentArt />}
      {step === 'models' && <ModelsArt />}
      {step === 'account' && <AccountArt account={account} />}
      {step === 'personalize' && <WindowArt />}
      {step === 'ready' && <WindowArt />}
    </div>
  );
}

/** A browser window frame in the IgniteAI theme. */
function Frame({ children, url = 'New Tab', panel }: { children: ReactNode; url?: string; panel?: ReactNode }) {
  return (
    <div className="glass glass-pop overflow-hidden rounded-lg">
      <div className="flex h-10 items-center gap-2 bg-black/30 px-4">
        <span className="h-2.5 w-2.5 rounded-full bg-content/20" />
        <span className="h-2.5 w-2.5 rounded-full bg-content/20" />
        <span className="h-2.5 w-2.5 rounded-full bg-content/20" />
        <span className="ml-3 flex h-7 items-center gap-1.5 rounded-t-lg bg-content/[0.07] px-3 text-[11.5px] text-content/80">
          <IgniteMark className="text-ignite" /> {url}
        </span>
      </div>
      <div className="flex h-9 items-center gap-2 border-b border-content/[0.06] px-3">
        <span className="text-[12px] text-content-muted">‹ ›</span>
        <span className="flex h-6 flex-1 items-center gap-1.5 rounded-full bg-content/[0.06] px-3 text-[11px] text-content-muted">
          <IgniteMark className="text-ignite" /> Ask anything or type a URL
        </span>
        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-ignite/15 px-2 text-[11px] font-medium text-ignite-light">
          <IgniteMark /> Assistant
        </span>
      </div>
      <div className="flex min-h-[340px]">
        <div className="min-w-0 flex-1 p-6">{children}</div>
        {panel}
      </div>
    </div>
  );
}

function Lines({ widths, className = '' }: { widths: number[]; className?: string }) {
  return (
    <div className={`space-y-2 ${className}`}>
      {widths.map((w, i) => (
        <div key={i} className="h-2 rounded-full bg-content/[0.09]" style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}

function WelcomeArt() {
  return (
    <div className="relative mx-auto flex aspect-square max-w-[460px] items-center justify-center">
      <div className="absolute inset-[12%] rounded-full border border-content/[0.06]" />
      <div className="absolute inset-[26%] rounded-full border border-content/[0.08]" />
      <div className="glass glass-pop relative flex h-40 w-40 items-center justify-center rounded-[40px]">
        <Logo size={92} />
      </div>
      {[
        ['search', 'Answers', 'left-[2%] top-[20%]'],
        ['layout-sidebar-reverse', 'Assistant', 'right-[0%] top-[30%]'],
        ['pointer', 'Agent', 'left-[8%] bottom-[18%]'],
        ['cpu', 'Any model', 'right-[6%] bottom-[14%]'],
      ].map(([icon, label, pos]) => (
        <span key={label} className={`glass absolute ${pos} flex items-center gap-2 rounded-full px-3.5 py-2 text-[13px] font-medium text-content`}>
          <Icon name={icon} className="text-ignite-light" />
          {label}
        </span>
      ))}
    </div>
  );
}

function AskArt() {
  return (
    <Frame>
      <div className="mx-auto max-w-[440px]">
        <div className="text-[19px] font-semibold tracking-[-0.01em] text-content">Best laptops for programming under ₹1 lakh</div>
        <div className="mt-3 flex gap-3 border-b border-surface-3 pb-2 text-[12px]">
          <span className="border-b-2 border-ignite pb-2 font-medium text-content">Answer</span>
          <span className="text-content-muted">Images</span>
          <span className="text-content-muted">Videos</span>
          <span className="text-content-muted">Sources · 6</span>
        </div>
        <div className="mt-3 flex gap-2">
          {['rtings.com', 'notebookcheck', 'reddit'].map((s, i) => (
            <span key={s} className="flex-1 rounded-xl bg-content/[0.05] p-2 text-[10.5px] text-content-muted">
              <span className="mb-1 block font-medium text-content/80">{i + 1}. {s}</span>
              <span className="block h-1.5 w-4/5 rounded-full bg-content/[0.08]" />
            </span>
          ))}
        </div>
        <p className="mt-4 text-[12.5px] leading-relaxed text-content/85">
          For most developers the <b className="text-content">MacBook Air M3</b> offers the best battery life{' '}
          <sup className="rounded bg-content/10 px-1 text-[9px]">1</sup>, while the <b className="text-content">ThinkPad T14</b> wins on
          keyboard and Linux support <sup className="rounded bg-content/10 px-1 text-[9px]">2</sup>…
        </p>
        <Lines widths={[92, 84, 60]} className="mt-3" />
        <div className="glass mt-5 flex h-10 items-center gap-2 rounded-full px-4 text-[12px] text-content-muted">
          Ask a follow-up…
          <span className="ml-auto inline-flex h-6 w-6 items-center justify-center rounded-full bg-ignite text-white">
            <Icon name="arrow-up" />
          </span>
        </div>
      </div>
    </Frame>
  );
}

function AssistantArt() {
  return (
    <Frame
      url="wikipedia.org"
      panel={
        <div className="w-[44%] border-l border-surface-3 bg-content/[0.03] p-4">
          <div className="mb-3 flex items-center gap-2 text-[12.5px] font-semibold text-content">
            <IgniteMark className="text-ignite" /> Assistant
          </div>
          <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-content/[0.08] px-3 py-2 text-[11.5px] text-content">
            Summarise this article in 3 points
          </div>
          <div className="mt-3 space-y-2 text-[11.5px] leading-relaxed text-content/85">
            <p>• Founded in 2001 as a free, collaborative encyclopedia.</p>
            <p>• Over 6 million English articles, edited by volunteers.</p>
            <p>• Run by a non-profit and funded by donations.</p>
          </div>
          <div className="glass mt-4 flex h-9 items-center rounded-full px-3 text-[11px] text-content-muted">Ask about this page…</div>
        </div>
      }
    >
      <div className="text-[17px] font-semibold text-content">Wikipedia</div>
      <Lines widths={[95, 88, 92, 70]} className="mt-3" />
      <div className="mt-4 h-24 rounded-xl bg-content/[0.05]" />
      <Lines widths={[90, 94, 80, 86, 40]} className="mt-4" />
    </Frame>
  );
}

function AgentArt() {
  const steps: [string, string, 'done' | 'ask'][] = [
    ['globe2', 'Opened irctc.co.in', 'done'],
    ['pencil', 'Typed “Howrah” in From', 'done'],
    ['pencil', 'Typed “New Delhi” in To', 'done'],
    ['pointer', 'Click “Search trains”?', 'ask'],
  ];
  return (
    <Frame
      url="irctc.co.in"
      panel={
        <div className="w-[46%] border-l border-surface-3 bg-content/[0.03] p-4">
          <div className="mb-3 flex items-center gap-2 text-[12.5px] font-semibold text-content">
            <Icon name="pointer" className="text-ignite-light" /> Agent
          </div>
          <div className="mb-3 rounded-xl bg-content/[0.06] px-3 py-2 text-[11.5px] text-content">Find trains from Howrah to Delhi this Friday</div>
          <ol className="space-y-2">
            {steps.map(([icon, text, state]) => (
              <li key={text} className="flex items-center gap-2 text-[11.5px] text-content/90">
                <span
                  className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${
                    state === 'done' ? 'bg-success/15 text-success' : 'bg-ignite/15 text-ignite-light'
                  }`}
                >
                  <Icon name={state === 'done' ? 'check-lg' : icon} />
                </span>
                {text}
              </li>
            ))}
          </ol>
          <div className="mt-4 flex gap-2">
            <span className="rounded-lg bg-ignite px-3 py-1.5 text-[11px] font-medium text-white">Allow</span>
            <span className="rounded-lg bg-content/[0.07] px-3 py-1.5 text-[11px] text-content">Deny</span>
          </div>
        </div>
      }
    >
      <div className="text-[15px] font-semibold text-content">Book ticket</div>
      <div className="mt-4 space-y-3">
        {[
          ['From', 'Howrah Jn (HWH)'],
          ['To', 'New Delhi (NDLS)'],
          ['Date', 'Fri, 11 Dec'],
        ].map(([label, value]) => (
          <div key={label}>
            <div className="mb-1 text-[10.5px] text-content-muted">{label}</div>
            <div className="flex h-8 items-center rounded-lg bg-content/[0.06] px-3 text-[12px] text-content">{value}</div>
          </div>
        ))}
        <div className="relative inline-flex h-8 items-center rounded-lg bg-content/[0.12] px-4 text-[12px] font-medium text-content ring-2 ring-ignite">
          Search trains
          <Icon name="pointer" className="absolute -bottom-3 -right-3 text-[18px] text-content drop-shadow" />
        </div>
      </div>
    </Frame>
  );
}

function ModelsArt() {
  const local = PROVIDERS.filter((p) => p.kind === 'local' && p.id !== 'custom');
  const cloud = PROVIDERS.filter((p) => p.kind === 'cloud').slice(0, 9);
  return (
    <div className="glass glass-pop rounded-lg p-6">
      <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-content">
        <IgniteMark className="text-ignite" /> IgniteAI account
        <span className="ml-auto rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-medium text-success">Default</span>
      </div>
      <div className="mb-5 rounded-xl bg-content/[0.05] px-3 py-2.5 text-[12px] text-content-muted">Uses the providers and keys saved in IgniteAI Studio.</div>
      <div className="mb-2 text-[11.5px] font-medium uppercase tracking-wide text-content-muted">On this computer</div>
      <div className="mb-5 flex flex-wrap gap-2">
        {local.map((p) => (
          <span key={p.id} className="glass-chip flex items-center gap-2 rounded-xl px-3 py-2 text-[12.5px] text-content">
            <Icon name="pc-display" className="text-content-muted" /> {p.label}
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
          </span>
        ))}
      </div>
      <div className="mb-2 text-[11.5px] font-medium uppercase tracking-wide text-content-muted">Cloud</div>
      <div className="grid grid-cols-3 gap-2">
        {cloud.map((p) => (
          <span key={p.id} className="glass-chip flex items-center gap-2 rounded-xl px-3 py-2 text-[12px] text-content">
            <Icon name="cloud" className="text-content-muted" /> <span className="truncate">{p.label}</span>
          </span>
        ))}
      </div>
      <div className="mt-5 flex items-center gap-2 text-[12px] text-content-muted">
        <Icon name="lock" /> Keys are encrypted with a key that never leaves this device.
      </div>
    </div>
  );
}

function AccountArt({ account }: { account: AccountState }) {
  return (
    <div className="mx-auto max-w-[420px]">
      <div className="glass glass-pop rounded-lg p-6">
        <div className="flex items-center gap-3">
          {account.signedIn ? (
            <Avatar account={account} size={44} />
          ) : (
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-content/[0.08] text-[22px] text-content-muted">
              <Icon name="person-circle" />
            </span>
          )}
          <div>
            <div className="text-[14px] font-semibold text-content">{account.signedIn ? account.user?.name || account.user?.email : 'Your IgniteAI account'}</div>
            <div className="text-[12px] text-content-muted">IgniteAI Studio ⇄ IgniteAI Browser</div>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2">
          {[
            ['chat-left-text', 'Chats'],
            ['key', 'API keys'],
            ['sliders', 'AI preferences'],
            ['shield-check', 'Agent approvals'],
          ].map(([icon, label]) => (
            <div key={label} className="flex items-center gap-2 rounded-xl bg-content/[0.05] px-3 py-2.5 text-[12.5px] text-content">
              <Icon name={icon} className="text-ignite-light" />
              {label}
              {account.signedIn && <Icon name="check2" className="ml-auto text-success" />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function WindowArt() {
  return (
    <Frame>
      <div className="flex h-full flex-col items-center justify-center pt-10">
        <Logo size={44} />
        <div className="mt-4 text-[22px] font-semibold tracking-[-0.02em] text-content">What do you want to know?</div>
        <div className="glass mt-5 flex h-12 w-[78%] items-center rounded-2xl px-4 text-[12.5px] text-content-muted">
          Ask anything — type @ to bring in an open tab
        </div>
        <div className="mt-5 grid w-[78%] grid-cols-3 gap-2">
          {['Clock', 'Weather', 'Note'].map((w) => (
            <div key={w} className="glass-chip h-16 rounded-xl p-2 text-[10.5px] text-content-muted">
              {w}
            </div>
          ))}
        </div>
      </div>
    </Frame>
  );
}
