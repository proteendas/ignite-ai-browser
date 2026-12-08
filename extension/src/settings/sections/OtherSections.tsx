import { useState } from 'react';
import { TOOLS } from '@/agent/tools';
import { idbClear } from '@/lib/idb';
import { clearDeviceThreads } from '@/lib/history';
import { updateSettings } from '@/lib/sync';
import type { GlassLevel, SearchEngine, SearchProvider, Settings, ThemePref, Tone } from '@/shared/types';
import { removeProviderKey, setProviderKey } from '@/lib/secrets';
import { useKeyPreviews } from '@/ui/hooks';
import { Button, Select, Toggle, inputClass } from '@/ui/components/controls';
import { Logo } from '@/ui/components/Glass';
import { Card, Row, Segment, SectionHeader } from '../ui';
import { Icon } from '@/ui/icons';

const TONES: { value: Tone; label: string }[] = [
  { value: 'professional', label: 'Professional' },
  { value: 'casual', label: 'Casual' },
  { value: 'technical', label: 'Technical' },
  { value: 'persuasive', label: 'Persuasive' },
  { value: 'formal', label: 'Formal' },
  { value: 'playful', label: 'Playful' },
];

export function AssistantSection({ settings }: { settings: Settings }) {
  return (
    <div className="space-y-5">
      <SectionHeader
        title="Assistant & agent"
        subtitle="The assistant panel can act on pages for you. Every action that changes a page asks first unless you allow it here."
      />
      <Card>
        <Row label="Answer tone" description="Applies to chats and the assistant. Synced with IgniteAI Studio’s default tone.">
          <Select<Tone> label="Tone" value={settings.tone} options={TONES} onChange={(tone) => void updateSettings({ tone })} className="w-44" />
        </Row>
        <Row label="Agent step limit" description="Maximum think → act → observe steps per task.">
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={3}
              max={30}
              value={settings.agent.maxSteps}
              onChange={(e) => void updateSettings({ agent: { maxSteps: Number(e.target.value) } })}
              className="w-40 accent-[rgb(var(--c-ignite))]"
              aria-label="Agent step limit"
            />
            <span className="w-8 text-right text-[13px] font-semibold tabular-nums text-content">{settings.agent.maxSteps}</span>
          </div>
        </Row>
      </Card>
      <Card title="Run without asking">
        <p className="-mt-2 mb-3 text-[12px] text-content-muted">
          Synced to your account. Keep side-effecting actions on “ask” for sites where mistakes matter.
        </p>
        {TOOLS.filter((t) => !t.alwaysAsk).map((t) => (
          <Row
            key={t.name}
            label={t.name.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())}
            description={
              <>
                {t.description}
                {t.sideEffect && <span className="ml-1.5 rounded-full bg-ignite/15 px-1.5 py-px text-[10px] font-semibold text-ignite-light">changes pages</span>}
              </>
            }
          >
            <Toggle
              label={`Auto-approve ${t.name}`}
              checked={Boolean(settings.agent.autoApprove[t.name])}
              onChange={(v) => void updateSettings({ agent: { autoApprove: { ...settings.agent.autoApprove, [t.name]: v } } })}
            />
          </Row>
        ))}
      </Card>
    </div>
  );
}

export function AppearanceSection({ settings }: { settings: Settings }) {
  return (
    <div className="space-y-5">
      <SectionHeader title="Appearance" subtitle="Dark-first red and black, like IgniteAI Studio — with a Liquid Glass finish you can dial up or down." />
      <Card>
        <Row label="Theme" description="Synced with your IgniteAI account.">
          <Segment<ThemePref>
            label="Theme"
            value={settings.theme}
            onChange={(theme) => void updateSettings({ theme })}
            options={[
              { value: 'dark', label: 'Dark', icon: 'moon-stars' },
              { value: 'light', label: 'Light', icon: 'sun' },
              { value: 'system', label: 'System', icon: 'circle-half' },
            ]}
          />
        </Row>
        <Row label="Liquid Glass" description="How translucent and refractive glass surfaces are. Subtle is easiest to read and lightest on battery.">
          <Segment<GlassLevel>
            label="Glass intensity"
            value={settings.glass}
            onChange={(glass) => void updateSettings({ glass })}
            options={[
              { value: 'subtle', label: 'Subtle' },
              { value: 'standard', label: 'Standard' },
              { value: 'vivid', label: 'Vivid' },
            ]}
          />
        </Row>
      </Card>
      <div className="panel relative h-48 overflow-hidden rounded-2xl" aria-hidden="true">
        <div className="space-y-2.5 p-5">
          <div className="h-3 w-2/5 rounded-full bg-content/[0.18]" />
          {[92, 84, 96, 70, 88, 60].map((w, i) => (
            <div key={i} className="h-2 rounded-full bg-content/[0.08]" style={{ width: `${w}%` }} />
          ))}
          <div className="flex gap-2.5 pt-1">
            <div className="h-12 w-20 rounded-lg bg-[linear-gradient(135deg,#5b8def,#7c5cff)]" />
            <div className="h-12 w-20 rounded-lg bg-[linear-gradient(135deg,#f59e0b,#ef4444)]" />
            <div className="h-12 w-20 rounded-lg bg-[linear-gradient(135deg,#10b981,#0ea5e9)]" />
          </div>
        </div>
        <div className="glass absolute bottom-4 left-1/2 flex w-[78%] -translate-x-1/2 items-center gap-2 rounded-[16px] p-2.5">
          <span className="flex-1 px-1.5 text-[13px] text-content-muted">Ask anything…</span>
          <span className="accent inline-flex h-7 w-7 items-center justify-center rounded-full text-[13px]">
            <Icon name="arrow-up" strokeWidth={2.25} />
          </span>
        </div>
      </div>
    </div>
  );
}

function BraveKeyRow() {
  const keys = useKeyPreviews();
  const [value, setValue] = useState('');
  const preview = (keys as Record<string, string | undefined>)['brave-search'];
  return (
    <Row
      label="Brave Search API key"
      description={
        <>
          Free tier available at{' '}
          <a className="text-ignite-light underline" href="https://api-dashboard.search.brave.com" target="_blank" rel="noreferrer">
            api-dashboard.search.brave.com
          </a>
          . Stored encrypted on this device.
        </>
      }
    >
      <input
        type="password"
        className={`${inputClass} w-52`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={preview ? `Replace ${preview}` : 'Paste key'}
        autoComplete="off"
      />
      <Button
        size="sm"
        disabled={!value.trim()}
        onClick={() => void setProviderKey('brave-search', value).then(() => setValue(''))}
      >
        Save
      </Button>
      {preview && <Button size="sm" variant="ghost" icon="trash3" aria-label="Remove key" onClick={() => void removeProviderKey('brave-search')} />}
    </Row>
  );
}

export function SearchSection({ settings }: { settings: Settings }) {
  return (
    <div className="space-y-5">
      <SectionHeader title="Search & new tab" subtitle="Every new tab is an IgniteAI chat. Type “ai” then Space in the address bar to ask from anywhere." />
      <Card>
        <Row label="Search the web by default" description="New chats look up live sources and cite them, Perplexity-style. Toggle per chat with the Web chip.">
          <Toggle label="Web search by default" checked={settings.webSearch} onChange={(webSearch) => void updateSettings({ webSearch })} />
        </Row>
        <Row label="Search backend" description="Where sourced answers and the Images / Videos tabs get results. DuckDuckGo needs no key; Brave Search API is the most reliable.">
          <Select<SearchProvider>
            label="Search backend"
            value={settings.searchProvider}
            onChange={(searchProvider) => void updateSettings({ searchProvider })}
            options={[
              { value: 'duckduckgo', label: 'DuckDuckGo', description: 'Keyless (default)' },
              { value: 'brave-api', label: 'Brave Search API', description: 'Your API key · web, images, videos' },
              { value: 'searxng', label: 'SearXNG', description: 'Your self-hosted instance' },
            ]}
            className="w-52"
          />
        </Row>
        {settings.searchProvider === 'brave-api' && <BraveKeyRow />}
        {settings.searchProvider === 'searxng' && (
          <Row label="SearXNG URL" description="Your instance must have the JSON output format enabled (search.formats in settings.yml).">
            <input
              className={`${inputClass} w-64`}
              defaultValue={settings.searxngUrl}
              placeholder="https://searx.example.com"
              spellCheck={false}
              onBlur={(e) => void updateSettings({ searxngUrl: e.target.value.trim() })}
            />
          </Row>
        )}
        <Row label="“Search instead” engine" description="Used when you choose to run a classic web search from the new tab.">
          <Select<SearchEngine>
            label="Search engine"
            value={settings.searchEngine}
            onChange={(searchEngine) => void updateSettings({ searchEngine })}
            options={[
              { value: 'google', label: 'Google' },
              { value: 'duckduckgo', label: 'DuckDuckGo' },
              { value: 'bing', label: 'Bing' },
              { value: 'brave', label: 'Brave Search' },
            ]}
            className="w-44"
          />
        </Row>
      </Card>
    </div>
  );
}

export function PrivacySection() {
  const [done, setDone] = useState<string | null>(null);
  const run = async (label: string, fn: () => Promise<void>) => {
    await fn();
    setDone(label);
    setTimeout(() => setDone(null), 2000);
  };
  return (
    <div className="space-y-5">
      <SectionHeader title="Privacy" subtitle="What stays on this device, and how to clear it." />
      <Card>
        <Row label="On-device chats" description="Chats answered by a local model or a browser-held key. Account chats are managed in IgniteAI Studio.">
          <Button variant="danger" size="sm" onClick={() => confirm('Delete all chats saved on this device?') && void run('chats', clearDeviceThreads)}>
            {done === 'chats' ? 'Cleared' : 'Clear'}
          </Button>
        </Row>
        <Row label="Model list cache" description="Discovered model names per provider (refreshed hourly).">
          <Button size="sm" onClick={() => void run('models', () => idbClear('models'))}>
            {done === 'models' ? 'Cleared' : 'Clear'}
          </Button>
        </Row>
      </Card>
      <Card title="How your data is handled">
        <ul className="space-y-2.5 text-[12.5px] leading-relaxed text-content-muted">
          <li><Icon name="lock" className="mr-2 text-ignite-light" />API keys are encrypted with AES-256-GCM using a non-extractable key; they are only sent to the provider they belong to.</li>
          <li><Icon name="globe2" className="mr-2 text-ignite-light" />Web search runs from this browser (DuckDuckGo, then Bing as a fallback). Your account is never attached to searches.</li>
          <li><Icon name="file-earmark-text" className="mr-2 text-ignite-light" />Page content is only read when you ask about a page or run the agent, and only sent to the engine answering you.</li>
          <li><Icon name="shield-check" className="mr-2 text-ignite-light" />The agent treats page text as untrusted and asks before any action that changes a page, unless you allow it.</li>
        </ul>
      </Card>
    </div>
  );
}

export function AboutSection() {
  const ua = navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1] ?? 'unknown';
  return (
    <div className="space-y-5">
      <SectionHeader title="About" subtitle="IgniteAI Browser — a Chromium-based browser for IgniteAI Studio." />
      <Card>
        <div className="flex items-center gap-4">
          <Logo size={56} />
          <div>
            <div className="text-[17px] font-bold text-content">IgniteAI Browser</div>
            <div className="text-[12.5px] text-content-muted">
              IgniteAI {chrome.runtime.getManifest().version} · Chromium {ua}
            </div>
          </div>
          <div className="flex-1" />
          <Button icon="play-fill" onClick={() => void chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html') })}>
            Welcome tour
          </Button>
        </div>
      </Card>
    </div>
  );
}
