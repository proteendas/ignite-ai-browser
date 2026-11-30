import { useState } from 'react';
import { TOOLS } from '@/agent/tools';
import { idbClear } from '@/lib/idb';
import { clearDeviceThreads } from '@/lib/history';
import { updateSettings } from '@/lib/sync';
import type { GlassLevel, SearchEngine, Settings, ThemePref, Tone } from '@/shared/types';
import { Button, Select, Toggle } from '@/ui/components/controls';
import { Logo } from '@/ui/components/Glass';
import { Card, Row, Segment, SectionHeader } from '../ui';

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
        {TOOLS.map((t) => (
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
              { value: 'dark', label: 'Dark', icon: 'bi-moon-stars' },
              { value: 'light', label: 'Light', icon: 'bi-sun' },
              { value: 'system', label: 'System', icon: 'bi-circle-half' },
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
      <div className="relative h-44 overflow-hidden rounded-[24px]">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_30%,rgb(237_21_21/0.7),transparent_45%),radial-gradient(circle_at_80%_70%,rgb(255_77_77/0.55),transparent_40%)]" />
        <div className="absolute inset-0 flex items-center justify-center gap-4">
          <div className="glass glass-refract flex h-24 w-56 items-center gap-3 rounded-[22px] px-5">
            <div className="relative z-[2] flex items-center gap-3">
              <Logo size={36} />
              <div>
                <div className="text-[14px] font-semibold text-content">Liquid Glass</div>
                <div className="text-[12px] text-content-muted">{settings.glass} preview</div>
              </div>
            </div>
          </div>
          <div className="glass-chip flex h-12 items-center rounded-full px-5 text-[13px] font-semibold text-content">Chip</div>
        </div>
      </div>
    </div>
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
          <li><i className="bi bi-lock mr-2 text-ignite-light" aria-hidden="true" />API keys are encrypted with AES-256-GCM using a non-extractable key; they are only sent to the provider they belong to.</li>
          <li><i className="bi bi-globe2 mr-2 text-ignite-light" aria-hidden="true" />Web search runs from this browser (DuckDuckGo, then Bing as a fallback). Your account is never attached to searches.</li>
          <li><i className="bi bi-file-earmark-text mr-2 text-ignite-light" aria-hidden="true" />Page content is only read when you ask about a page or run the agent, and only sent to the engine answering you.</li>
          <li><i className="bi bi-shield-check mr-2 text-ignite-light" aria-hidden="true" />The agent treats page text as untrusted and asks before any action that changes a page, unless you allow it.</li>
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
        </div>
      </Card>
    </div>
  );
}
