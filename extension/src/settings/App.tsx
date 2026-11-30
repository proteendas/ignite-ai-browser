import { useEffect, useState } from 'react';
import { refreshAccount } from '@/lib/studio';
import { Avatar } from '@/ui/components/Account';
import { EmberField, Logo } from '@/ui/components/Glass';
import { useAccount, useApplyTheme, useKeyPreviews, useSettings, useSyncState } from '@/ui/hooks';
import { AccountSection } from './sections/AccountSection';
import { EngineSection } from './sections/EngineSection';
import { AboutSection, AppearanceSection, AssistantSection, PrivacySection, SearchSection } from './sections/OtherSections';

const SECTIONS = [
  { id: 'account', label: 'Account', icon: 'bi-person-circle' },
  { id: 'engine', label: 'AI engine', icon: 'bi-cpu' },
  { id: 'assistant', label: 'Assistant', icon: 'bi-magic' },
  { id: 'appearance', label: 'Appearance', icon: 'bi-palette' },
  { id: 'search', label: 'Search & new tab', icon: 'bi-search' },
  { id: 'privacy', label: 'Privacy', icon: 'bi-shield-lock' },
  { id: 'about', label: 'About', icon: 'bi-info-circle' },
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
      <EmberField intensity={0.45} />
      <aside className="glass relative z-10 m-3 mr-0 hidden w-[248px] shrink-0 flex-col rounded-[26px] md:flex">
        <div className="relative z-[2] flex flex-1 flex-col p-3">
          <div className="flex items-center gap-2.5 px-2 pb-4 pt-1">
            <Logo size={30} />
            <div>
              <div className="text-[15px] font-bold leading-tight text-content">Settings</div>
              <div className="text-[11px] text-content-muted">IgniteAI Browser</div>
            </div>
          </div>
          <nav className="space-y-0.5" aria-label="Settings sections">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                onClick={() => go(s.id)}
                aria-current={section === s.id ? 'page' : undefined}
                className={`focus-ignite flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13.5px] transition-colors ${
                  section === s.id ? 'nav-active font-semibold text-content' : 'text-content/75 hover:bg-content/[0.07] hover:text-content'
                }`}
              >
                <i className={`bi ${s.icon} ${section === s.id ? 'text-ignite-light' : 'text-content-muted'}`} aria-hidden="true" />
                {s.label}
              </button>
            ))}
          </nav>
          <div className="flex-1" />
          {account.signedIn && (
            <button onClick={() => go('account')} className="focus-ignite glass-chip flex items-center gap-2.5 rounded-2xl px-2.5 py-2 text-left">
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
                className={`shrink-0 rounded-full px-3 py-1.5 text-[12.5px] ${section === s.id ? 'nav-active text-content' : 'glass-chip text-content-muted'}`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <div className="mx-auto max-w-[860px] px-6 py-8">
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
