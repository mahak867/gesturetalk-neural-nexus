'use client';

import { useEffect, useRef, useState } from 'react';
import { useApp } from './useApp';
import { useGlove } from './useGlove';
import { softChime } from '../lib/speech';
import { stepWatchdog, type InputKind, type Signals, type WatchAlert, type WatchState } from '../lib/watchdog';

const TICK_MS = 1000;

interface BatteryLike extends EventTarget { level: number; charging: boolean }

/** A problem that was shown and has since cleared, kept until the carer taps OK. */
export interface MissedInput { alert: WatchAlert; until: number }

/**
 * Watches the live input (hand camera, glove, eye pointing) and returns the problem to
 * show the carer, if any. See lib/watchdog.ts for what counts and when.
 */
export function useWatchdog(): { alert: WatchAlert | null; missed: MissedInput | null; clearMissed: () => void } {
  const { settings } = useApp();
  const { source, status, cameraMode, cameraVideo, tracking, battery: gloveBattery, subscribe } = useGlove();
  const [alert, setAlert] = useState<WatchAlert | null>(null);
  const [missed, setMissed] = useState<MissedInput | null>(null);

  const kind: InputKind | null =
    source === 'camera' ? (cameraMode === 'face' ? 'face-camera' : 'hand-camera') : source === 'ble' ? 'glove' : source === 'demo' ? 'demo' : null;
  const live = kind != null && (status === 'connected' || status === 'reconnecting' || status === 'error');

  const lastFrameAt = useRef<number | null>(null);
  const lastSeenAt = useRef<number | null>(null);
  const hiddenSince = useRef<number | null>(null);
  const permissionDenied = useRef(false);
  const deviceBattery = useRef<{ level: number; charging: boolean } | null>(null);
  const state = useRef<WatchState>({});
  const lastSound = useRef<number | null>(null);
  const shown = useRef<WatchAlert | null>(null);
  const opts = { minutes: settings.watchdogMin, warnNoSubject: settings.watchdogNoSubject, sound: settings.watchdogSound };
  const optsRef = useRef(opts);
  useEffect(() => { optsRef.current = opts; });

  // Glove (and demo) frames: each one proves the input is alive.
  useEffect(() => {
    if (!live) return;
    const start = Date.now();
    lastFrameAt.current = start;
    lastSeenAt.current = start;
    if (kind === 'hand-camera' || kind === 'face-camera') return;
    return subscribe(() => {
      const now = Date.now();
      lastFrameAt.current = now;
      lastSeenAt.current = now;
    });
  }, [live, kind, subscribe]);

  // Camera: whether a hand or face is seen now (read on every tick below).
  const trackingRef = useRef(tracking);
  useEffect(() => {
    trackingRef.current = tracking;
    if (tracking) lastSeenAt.current = Date.now();
  }, [tracking]);

  const liveRef = useRef(live);
  useEffect(() => { liveRef.current = live; }, [live]);

  // Tab hidden or app in the background. Some phones freeze timers while hidden, so the
  // time away is also checked here, the moment the page is visible again.
  useEffect(() => {
    const update = () => {
      const now = Date.now();
      if (document.visibilityState === 'hidden') { hiddenSince.current ??= now; return; }
      const since = hiddenSince.current;
      hiddenSince.current = null;
      const min = optsRef.current.minutes;
      if (since != null && liveRef.current && min && now - since >= min * 60_000) {
        setMissed({ alert: { reason: 'hidden', kind: 'device', since, forMs: now - since, all: ['hidden'] }, until: now });
      }
    };
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  // Camera permission taken away while running (where the Permissions API knows it).
  useEffect(() => {
    permissionDenied.current = false;
    if (source !== 'camera' || !navigator.permissions?.query) return;
    let st: PermissionStatus | null = null;
    const update = () => { permissionDenied.current = st?.state === 'denied'; };
    navigator.permissions.query({ name: 'camera' as PermissionName }).then((s) => { st = s; update(); s.addEventListener('change', update); }).catch(() => {});
    return () => st?.removeEventListener('change', update);
  }, [source]);

  // Device battery, where the Battery API exists (Chrome, Android).
  useEffect(() => {
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryLike> };
    if (!nav.getBattery) return;
    let b: BatteryLike | null = null;
    const update = () => { if (b) deviceBattery.current = { level: b.level, charging: b.charging }; };
    nav.getBattery().then((x) => { b = x; update(); x.addEventListener('levelchange', update); x.addEventListener('chargingchange', update); }).catch(() => {});
    return () => { b?.removeEventListener('levelchange', update); b?.removeEventListener('chargingchange', update); };
  }, []);

  useEffect(() => {
    let lastVideoTime = -1;
    const tick = () => {
      const now = Date.now();
      let deviceLost = kind === 'glove' && status === 'error';
      if (cameraVideo && (kind === 'hand-camera' || kind === 'face-camera')) {
        if (cameraVideo.currentTime !== lastVideoTime) {
          lastVideoTime = cameraVideo.currentTime;
          lastFrameAt.current = now;
        }
        if (trackingRef.current) lastSeenAt.current = now;
        const track = (cameraVideo.srcObject as MediaStream | null)?.getVideoTracks?.()[0];
        if (track && track.readyState === 'ended') deviceLost = true;
      }
      const signals: Signals = {
        live,
        kind,
        lastFrameAt: lastFrameAt.current,
        lastSeenAt: lastSeenAt.current,
        permissionDenied: permissionDenied.current,
        deviceLost,
        reconnecting: kind === 'glove' && status === 'reconnecting',
        hiddenSince: hiddenSince.current,
        battery: deviceBattery.current,
        gloveBattery: kind === 'glove' ? gloveBattery : null,
      };
      const r = stepWatchdog(state.current, signals, now, optsRef.current, lastSound.current);
      state.current = r.state;
      if (r.sound) { lastSound.current = now; softChime(); }
      const was = shown.current;
      // Keep a note of a cleared problem, unless the visibility check above already did.
      if (!r.alert && was && was.reason !== 'hidden') setMissed({ alert: was, until: now });
      if (!r.alert) lastSound.current = null;
      shown.current = r.alert;
      setAlert(r.alert);
    };
    tick();
    const id = window.setInterval(tick, TICK_MS);
    // Catch up straight away when the page comes back from the background.
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [live, kind, status, cameraVideo, gloveBattery]);

  return { alert, missed, clearMissed: () => setMissed(null) };
}
