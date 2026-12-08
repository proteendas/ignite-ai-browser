import { useEffect, useState } from 'react';
import { refreshAccount } from '@/lib/studio';
import { Avatar } from '@/ui/components/Account';
import { Backdrop, IgniteMark } from '@/ui/components/Glass';
import { useAccount, useApplyTheme, useKeyPreviews, useSettings, useSyncState } from '@/ui/hooks';
import { AccountSection } from './sections/AccountSection';
import { EngineSection } from './sections/EngineSection';
import { AboutSection, AppearanceSection, AssistantSection, PrivacySection, SearchSection } from './sections/OtherSections';
import { Icon } from '@/ui/icons';

const SECTIONS = [
  { id: 'account', label: 'Account', icon: 'person-circle' },
  { id: 'engine', label: 'AI engine', icon: 'cpu' },
  { id: 'assistant', label: 'Assistant', icon: 'magic' },
  { id: 'appearance', label: 'Appearance', icon: 'palette' },
  { id: 'search', label: 'Search & new tab', icon: 'search' },
  { id: 'privacy', label: 'Privacy', icon: 'shield-lock' },
  { id: 'about', label: 'About', icon: 'info-circle' },
] as const;
type SectionId = (typeof SECTIONS)[number]['id'];

function fromHash(): SectionId {
  const h = location.hash.slice(1);
  return (SECTIONS.find((s) => s.id === h)?.id ?? 'account') as SectionId;
}

export function App() {
  const settings = useSettings();
  const account = useAccount();
  const sync = useSyncState();
  const keys = useKeyPreviews();
  useApplyTheme(settings);
  const [section, setSection] = useState<SectionId>(fromHash);

  useEffect(() => {
    const onHash = () => setSection(fromHash());
    window.addEventListener('hashchange', onHash);
    void refreshAccount();
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = (id: SectionId) => {
    history.replaceState(null, '', `#${id}`);
    setSection(id);
  };

  return (
    <div className="relative flex h-full overflow-hidden">
      <Backdrop />
      <aside className="relative z-10 hidden w-[248px] shrink-0 flex-col border-r border-surface-3 bg-surface-1 md:flex">
        <div className="flex flex-1 flex-col p-4">
          {/* Brand block, as in IgniteAI Studio's sidebar. */}
          <div className="mb-7 flex items-center gap-2 px-2">
            <IgniteMark className="text-[26px] text-ignite" />
            <div>
              <div className="text-[15px] font-semibold leading-tight text-content">IgniteAI Browser</div>
              <div className="text-[10.5px] leading-tight text-content-muted">Settings</div>
            </div>
          </div>
          <nav className="space-y-1" aria-label="Settings sections">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                onClick={() => go(s.id)}
                aria-current={section === s.id ? 'page' : undefined}
                className={`focus-ignite flex h-9 w-full items-center gap-3 rounded-md px-3 text-left text-[13.5px] font-medium transition-colors ${
                  section === s.id ? 'selected' : 'text-content-muted hover:bg-surface-2 hover:text-content'
                }`}
              >
                <Icon name={s.icon} className="text-[15px]" />
                {s.label}
              </button>
            ))}
          </nav>
          <div className="flex-1" />
          {account.signedIn && (
            <button onClick={() => go('account')} className="focus-ignite flex items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-content/[0.05]">
              <Avatar account={account} size={28} />
              <span className="min-w-0">
                <span className="block truncate text-[12.5px] font-semibold text-content">{account.user?.name || account.user?.email}</span>
                <span className="block text-[11px] text-content-muted">Syncing</span>
              </span>
            </button>
          )}
        </div>
      </aside>

      <main className="relative z-[1] min-w-0 flex-1 overflow-y-auto">
        <div className="md:hidden">
          <div className="flex gap-1 overflow-x-auto px-4 pt-4">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                onClick={() => go(s.id)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-[12.5px] ${section === s.id ? 'selected' : 'glass-chip text-content-muted'}`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <div className="mx-auto max-w-[820px] px-8 py-10">
          {section === 'account' && <AccountSection settings={settings} account={account} sync={sync} />}
          {section === 'engine' && <EngineSection settings={settings} account={account} sync={sync} keys={keys} />}
          {section === 'assistant' && <AssistantSection settings={settings} />}
          {section === 'appearance' && <AppearanceSection settings={settings} />}
          {section === 'search' && <SearchSection settings={settings} />}
          {section === 'privacy' && <PrivacySection />}
          {section === 'about' && <AboutSection />}
        </div>
      </main>
    </div>
  );
}
