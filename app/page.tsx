'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AppProvider, useApp } from './hooks/useApp';
import { GloveProvider } from './hooks/useGlove';
import { ProfilesProvider, useProfiles } from './hooks/useProfiles';
import { TranslatorProvider } from './hooks/useTranslator';
import { useScanner } from './hooks/useScanner';
import { GloveBar } from './components/GloveBar';
import { TranslateView } from './components/TranslateView';
import { SignsView } from './components/SignsView';
import { BoardView } from './components/BoardView';
import { SettingsPanel } from './components/SettingsPanel';
import { ProfilesPanel } from './components/ProfilesPanel';
import { AlarmOverlay, History, PartnerView } from './components/Overlays';
import { Icon, type IconName } from './components/Icon';
import { Tour } from './components/Tour';
import { GazeLayer } from './components/GazeLayer';
import { pick, QUICK } from './lib/vocab';
import { load, save } from './lib/storage';
import { wantsTour } from './lib/tour';

/** Set NEXT_PUBLIC_DEMO_MODE=1 on a public deploy to show the simulator banner and offer the tour. */
const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === '1';
const TOUR_KEY = 'gt.tourDone';

type Tab = 'translate' | 'signs' | 'board' | 'history' | 'settings';

const TABS: { id: Tab; icon: IconName; en: string; hi: string; ta: string }[] = [
  { id: 'translate', icon: 'hand', en: 'Translate', hi: 'अनुवाद', ta: 'மொழிபெயர்' },
  { id: 'signs', icon: 'hand-heart', en: 'Signs', hi: 'इशारे', ta: 'சைகைகள்' },
  { id: 'board', icon: 'layout-grid', en: 'Board', hi: 'बोर्ड', ta: 'பலகை' },
  { id: 'history', icon: 'history', en: 'History', hi: 'इतिहास', ta: 'வரலாறு' },
  { id: 'settings', icon: 'settings', en: 'Settings', hi: 'सेटिंग्स', ta: 'அமைப்புகள்' },
];

function Shell() {
  const { settings, say } = useApp();
  const { active } = useProfiles();
  const [tab, setTab] = useState<Tab>('translate');
  const [showPartner, setShowPartner] = useState(false);
  const [touring, setTouring] = useState(false);
  const [tourDone, setTourDone] = useState(true);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- read device storage and the link after hydration */
    setTourDone(load(TOUR_KEY, false));
    // ?tour=1 opens the guided demo straight away, e.g. on a projector for judges.
    if (wantsTour(window.location.search)) setTouring(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const startTour = () => {
    setTab('translate');
    setTouring(true);
  };
  const endTour = useCallback(() => {
    setTouring(false);
    setTourDone(true);
    save(TOUR_KEY, true);
  }, []);
  const callHelp = () => say(QUICK.help.text[settings.lang], { urgent: true });
  useScanner(settings.scanning, settings.scanMs);

  useEffect(() => {
    const root = document.documentElement;
    root.style.fontSize = `${settings.scale * 100}%`;
    root.dataset.contrast = settings.highContrast ? 'high' : 'normal';
    root.lang = settings.lang;
  }, [settings.scale, settings.highContrast, settings.lang]);

  const show = () => setShowPartner(true);

  return (
    <div
      className={`mx-auto flex min-h-dvh max-w-5xl flex-col gap-3 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-5 ${
        touring ? 'pb-[calc(var(--nav-h)+env(safe-area-inset-bottom)+min(52dvh,30rem)+1.5rem)]' : 'pb-[calc(var(--nav-h)+env(safe-area-inset-bottom)+1rem)]'
      }`}
    >
      {DEMO_MODE && (
        <aside aria-label="About this demo" className="demo-banner flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl px-4 py-2.5 text-[0.88em]">
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <Icon name="sparkles" className="shrink-0" />
            <span>Public demo with a simulated glove. No hardware needed, and nothing leaves this device.</span>
          </span>
          {!touring && (
            <button type="button" className="font-bold underline underline-offset-2" onClick={startTour}>
              {tourDone ? 'Replay the 3-minute guided demo' : 'Take the 3-minute guided demo'}
            </button>
          )}
        </aside>
      )}

      <header className="flex items-center gap-2">
        <GloveBar />
        <div className="ml-auto flex min-w-0 items-center gap-2">
          {active && (
            <button type="button" className="pill min-w-0" onClick={() => setTab('settings')} aria-label={`Person: ${active.name}. Change in settings`}>
              <Icon name="user" className="shrink-0" />
              <span className="truncate">{active.name}</span>
            </button>
          )}
          <button type="button" data-scan className="pill pill--urgent shrink-0" onClick={callHelp} aria-label="Call for help now">
            <Icon name="siren" />
            {pick(settings.lang, { en: 'Help', hi: 'मदद', ta: 'உதவி' })}
          </button>
        </div>
      </header>

      <main className="flex-1">
        <div key={tab} className="fade-in">
          {tab === 'translate' && (
            <TranslateView onShow={show} goSigns={() => setTab('signs')} onTour={touring ? undefined : startTour} />
          )}
          {tab === 'signs' && <SignsView />}
          {tab === 'board' && <BoardView onShow={show} />}
          {tab === 'history' && <History />}
          {tab === 'settings' && (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
              <ProfilesPanel />
              <SettingsPanel />
              <p className="text-center text-[0.85em] text-[var(--muted)]">
                Works offline · Everything stays on this device · <Link className="underline" href="/privacy">Privacy</Link>
              </p>
            </div>
          )}
        </div>
      </main>

      <nav aria-label="Main" className="bottom-nav">
        <div className="mx-auto grid max-w-5xl grid-cols-5 gap-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              data-scan
              className="tab"
              aria-current={tab === t.id ? 'page' : undefined}
              onClick={() => setTab(t.id)}
            >
              <Icon name={t.icon} className="tab-icon" />
              {t[settings.lang]}
            </button>
          ))}
        </div>
      </nav>

      {touring && <Tour setTab={setTab} onClose={endTour} />}
      {showPartner && <PartnerView onClose={() => setShowPartner(false)} />}
      <AlarmOverlay />
      <GazeLayer />
    </div>
  );
}

export default function Page() {
  return (
    <AppProvider>
      <GloveProvider>
        <ProfilesProvider>
          <TranslatorProvider>
            <Shell />
          </TranslatorProvider>
        </ProfilesProvider>
      </GloveProvider>
    </AppProvider>
  );
}
