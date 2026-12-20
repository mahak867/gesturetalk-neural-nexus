'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AppProvider, useApp } from './hooks/useApp';
import { GloveProvider, useGlove } from './hooks/useGlove';
import { useWakeLock } from './hooks/useWakeLock';
import { ProfilesProvider } from './hooks/useProfiles';
import { TranslatorProvider } from './hooks/useTranslator';
import { useScanner } from './hooks/useScanner';
import { TranslateView } from './components/TranslateView';
import { SignsView } from './components/SignsView';
import { BoardView, type BoardSub } from './components/BoardView';
import { LookView } from './components/LookView';
import { CarerView } from './components/CarerView';
import { WardView } from './components/WardView';
import { SettingsPanel } from './components/SettingsPanel';
import { ProfilesPanel } from './components/ProfilesPanel';
import { AlarmOverlay, History, PartnerView } from './components/Overlays';
import { Icon, type IconName } from './components/Icon';
import { PatientBar } from './components/PatientBar';
import { Tour } from './components/Tour';
import { GazeLayer } from './components/GazeLayer';
import { FatigueBanner } from './components/FatigueBanner';
import { WatchdogBanner } from './components/WatchdogBanner';
import { load, save } from './lib/storage';
import { isNight } from './lib/settings';
import { wantsTour, type TourTab } from './lib/tour';
import { CONSENT_KEY, consentCurrent, type ConsentRecord } from './lib/consent';
import { ConsentGate } from './components/ConsentGate';

/** Set NEXT_PUBLIC_DEMO_MODE=1 on a public deploy to show the simulator banner and offer the tour. */
const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === '1';
const TOUR_KEY = 'gt.tourDone';

export type Tab = 'talk' | 'look' | 'carer' | 'boards' | 'signs' | 'ward' | 'history' | 'settings';

type Words = { en: string; hi: string; ta: string };
const TABS: (Words & { id: Tab; icon: IconName; short?: Words })[] = [
  { id: 'talk', icon: 'w-talk', en: 'Talk', hi: 'बात', ta: 'பேசு' },
  { id: 'look', icon: 'w-look', en: 'Look', hi: 'देखें', ta: 'பார்' },
  { id: 'carer', icon: 'w-carer', en: 'Carer asks', hi: 'सवाल', ta: 'கேள்வி', short: { en: 'Carer', hi: 'सवाल', ta: 'கேள்வி' } },
  { id: 'boards', icon: 'w-boards', en: 'Boards', hi: 'बोर्ड', ta: 'பலகைகள்' },
  { id: 'signs', icon: 'w-signs', en: 'Signs', hi: 'इशारे', ta: 'சைகைகள்' },
  { id: 'ward', icon: 'w-pulse', en: 'Nurse', hi: 'नर्स', ta: 'செவிலியர்' },
  { id: 'history', icon: 'w-history', en: 'History', hi: 'इतिहास', ta: 'வரலாறு' },
  { id: 'settings', icon: 'w-settings', en: 'Settings', hi: 'सेटिंग्स', ta: 'அமைப்புகள்' },
];

/** Screens the patient uses: the screen stays on there (Wake Lock, where supported). */
const PATIENT_TABS: Tab[] = ['talk', 'look', 'carer', 'boards', 'signs'];

function Shell() {
  const { settings, alarm } = useApp();
  const { source } = useGlove();
  const [tab, setTab] = useState<Tab>('talk');
  useWakeLock(PATIENT_TABS.includes(tab) || source !== 'none' || !!alarm);
  const [boardSub, setBoardSub] = useState<BoardSub>('needs');
  const [showPartner, setShowPartner] = useState(false);
  const [touring, setTouring] = useState(false);
  const [tourDone, setTourDone] = useState(true);
  const [night, setNight] = useState(false);
  // undefined until device storage is read; null when no consent to the current notice.
  const [consent, setConsent] = useState<ConsentRecord | null | undefined>(undefined);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- read device storage and the link after hydration */
    setTourDone(load(TOUR_KEY, false));
    const c = load<unknown>(CONSENT_KEY, null);
    setConsent(consentCurrent(c) ? c : null);
    // ?tour=1 opens the guided demo straight away, e.g. on a projector for judges.
    if (wantsTour(window.location.search)) setTouring(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // Night look: chosen in Settings, or automatic by the clock (checked every minute).
  useEffect(() => {
    const check = () => setNight(isNight(settings.theme));
    check();
    const id = window.setInterval(check, 60_000);
    return () => window.clearInterval(id);
  }, [settings.theme]);

  const startTour = () => {
    setTab('talk');
    setTouring(true);
  };
  const endTour = useCallback(() => {
    setTouring(false);
    setTourDone(true);
    save(TOUR_KEY, true);
  }, []);
  const tourTab = useCallback((t: TourTab) => {
    if (t === 'boards') setBoardSub('needs');
    setTab(t);
  }, []);
  useScanner(settings.scanning, settings.scanMs);

  useEffect(() => {
    const root = document.documentElement;
    root.style.fontSize = `${settings.scale * 100}%`;
    root.dataset.contrast = settings.highContrast ? 'high' : 'normal';
    root.classList.toggle('night', night && !settings.highContrast);
    // The body map (and anything else) follows the app's own day / night look, not the OS.
    root.dataset.theme = night || settings.highContrast ? 'night' : 'day';
    root.lang = settings.lang;
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', night ? '#0d1013' : '#f2eee5'));
  }, [settings.scale, settings.highContrast, settings.lang, night]);

  const show = () => setShowPartner(true);
  const openBoard = (sub: BoardSub) => {
    setBoardSub(sub);
    setTab('boards');
  };
  const t = (x: Words) => x[settings.lang];
  // Consent comes before first use with a patient; the guided demo (?tour=1) skips it.
  const asking = consent === null && !touring;

  return (
    <>
    {asking && <ConsentGate lang={settings.lang} onDone={setConsent} />}
    <div inert={asking} className={`ward-app ${tab === 'look' ? 'ward-app--full' : ''}`}>
      <PatientBar night={night} onPerson={() => setTab('settings')} />

      <nav aria-label="Main" className="rail">
        {TABS.map((x, i) => (
          <RailItem key={x.id} spacer={i === TABS.length - 1} current={tab === x.id} icon={x.icon} onClick={() => setTab(x.id)}>
            {x.short ? (
              <>
                <span className="max-[899px]:hidden">{t(x)}</span>
                <span className="min-[900px]:hidden">{t(x.short)}</span>
              </>
            ) : (
              <span>{t(x)}</span>
            )}
          </RailItem>
        ))}
      </nav>

      <main className={`wmain ${touring ? 'pb-[min(52dvh,30rem)]' : ''}`}>
        {DEMO_MODE && (
          <aside aria-label="About this demo" className="demo-banner mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl px-4 py-2.5 text-[0.9em]">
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
        <WatchdogBanner />
        {!touring && <FatigueBanner openLook={() => setTab('look')} />}
        <div key={tab} className="screen fade-in">
          {tab === 'talk' && (
            <TranslateView
              onShow={show}
              goSigns={() => setTab('signs')}
              goHistory={() => setTab('history')}
              openBoard={openBoard}
              onTour={touring ? undefined : startTour}
            />
          )}
          {tab === 'look' && <LookView onExit={() => setTab('talk')} />}
          {tab === 'carer' && <CarerView openBoard={openBoard} />}
          {tab === 'boards' && <BoardView sub={boardSub} setSub={setBoardSub} onShow={show} />}
          {tab === 'signs' && <SignsView goLook={() => setTab('look')} />}
          {tab === 'ward' && <WardView />}
          {tab === 'history' && <History />}
          {tab === 'settings' && (
            <div className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-4 max-[899px]:pt-2">
              <h1 className="h1">{t(TABS[6])}</h1>
              <SettingsPanel />
              <ProfilesPanel />
              <p className="text-center text-[0.85em] text-[var(--ink-2)]">
                Works offline · Everything stays on this device · <Link className="underline" href="/privacy">Privacy</Link>
              </p>
            </div>
          )}
        </div>
      </main>

      {touring && <Tour setTab={tourTab} onClose={endTour} />}
      {showPartner && <PartnerView onClose={() => setShowPartner(false)} />}
      <AlarmOverlay />
      <GazeLayer />
    </div>
    </>
  );
}

function RailItem({ current, icon, spacer, onClick, children }: { current: boolean; icon: IconName; spacer?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <>
      {spacer && <span className="sp" aria-hidden />}
      <button type="button" data-scan className="rail-item" aria-current={current ? 'page' : undefined} onClick={onClick}>
        <Icon name={icon} />
        {children}
      </button>
    </>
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
