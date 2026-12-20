'use client';

import { useEffect, useRef, useState } from 'react';
import { useGlove } from '../hooks/useGlove';
import { useProfiles } from '../hooks/useProfiles';
import { useApp } from '../hooks/useApp';
import { Icon } from './Icon';
import { faceCameraAllowed } from '../lib/liteMode';

/**
 * Small mirrored live view of the camera, so the user can see their hand or face is in frame.
 * Shows the camera stream in its own video: the one the tracker reads stays in the page, so
 * tracking keeps running after this preview closes.
 */
function CameraPreview({ video }: { video: HTMLVideoElement }) {
  const view = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    el.srcObject = video.srcObject;
    el.play().catch(() => {});
    return () => {
      el.srcObject = null;
    };
  }, [video]);
  // Mirrored like a selfie view, so moving left looks like moving left.
  return (
    <div aria-hidden className="aspect-[4/3] w-40 shrink-0 -scale-x-100 overflow-hidden rounded-xl bg-black">
      <video ref={view} muted playsInline autoPlay className="block h-full w-full object-cover" />
    </div>
  );
}

/** Header pill showing glove state; opens a sheet to connect the real glove, the camera or the demo glove. */
export function GloveBar() {
  const {
    status, source, battery, error, bleSupported, connectBle, startDemo, disconnect,
    startCamera, cameraMode, cameraVideo, tracking, cameraSupported,
  } = useGlove();
  const { active } = useProfiles();
  const { settings, setSettings } = useApp();
  const [open, setOpen] = useState(false);
  const on = status === 'connected';

  const dot = on ? 'dot dot--on' : status === 'connecting' || status === 'reconnecting' ? 'dot dot--busy' : 'dot';
  const camera = source === 'camera';
  const label = on
    ? source === 'demo'
      ? 'Demo glove'
      : camera
        ? `Camera · ${cameraMode === 'face' ? 'face' : 'hand'}`
        : `Glove${battery != null ? ` · ${battery}%` : ''}`
    : status === 'reconnecting' ? 'Reconnecting…'
    : status === 'connecting' ? (camera ? 'Starting camera…' : 'Connecting…')
    : 'Connect glove';

  return (
    <>
      <button
        type="button"
        className={`pill pill--sm ${on || status === 'reconnecting' ? '' : 'pill--cta'}`}
        aria-haspopup="dialog"
        aria-label={`Glove: ${label}`}
        onClick={() => setOpen(true)}
      >
        <Icon name={camera ? 'camera' : 'hand'} />
        <span className={dot} aria-hidden />
        <span className="whitespace-nowrap">{label}</span>
        {battery != null && battery < 20 && source === 'ble' && <Icon name="battery-low" className="text-[var(--alarm-ink)]" />}
      </button>

      {open && (
        <div className="overlay fixed inset-0 z-40 flex items-end bg-black/40 sm:items-center sm:justify-center" onClick={() => setOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Glove connection"
            className="sheet card max-h-[85dvh] w-full overflow-y-auto rounded-b-none p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:max-w-md sm:rounded-b-[22px]"
            onClick={(e) => e.stopPropagation()}
          >
            <div aria-hidden className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[var(--line)] sm:hidden" />
            <h2 className="text-[1.3em] font-bold">Glove</h2>
            <p className="mb-4 text-[0.92em] text-[var(--muted)]">
              {on
                ? source === 'demo'
                  ? 'Using the demo glove — make hand shapes with the buttons on the Translate screen.'
                  : camera
                    ? cameraMode === 'face'
                      ? 'Using the camera on your face: blinks, eyebrows, mouth and head turns act like the glove. Video stays on this device.'
                      : 'Using the camera on your hand: finger bends and wrist turns act like the glove. Video stays on this device.'
                    : `Connected${battery != null ? ` · battery ${battery}%` : ''}. Signs are recognised on this device.`
                : 'Connect the GestureTalk glove over Bluetooth, or use the camera with no hardware at all: hand shapes, or face and eyes for people who cannot move their hands. Camera video never leaves this device. You can also try everything with the demo glove.'}
            </p>
            {on && camera && cameraVideo && (
              <div className="mb-4 flex items-center gap-3">
                <CameraPreview video={cameraVideo} />
                <p role="status" className="text-[0.92em]">
                  {tracking
                    ? cameraMode === 'face' ? 'Face seen. Signs are read from your face.' : 'Hand seen. Signs are read from your hand.'
                    : cameraMode === 'face' ? 'No face seen yet. Look at the camera.' : 'No hand seen yet. Hold your hand up in view.'}
                </p>
              </div>
            )}
            {error && <p role="alert" className="mb-3 rounded-xl bg-[var(--tint-pain)] p-3">{error}</p>}
            {on && active && !active.calibrated && (
              <p className="mb-3 rounded-xl bg-[var(--tint-feel)] p-3 text-[0.92em]">Next: calibrate the glove for {active.name} on the Signs screen.</p>
            )}

            <div className="grid gap-2">
              {on ? (
                <>
                  {camera && cameraMode === 'face' && (
                    <button
                      type="button"
                      className={`key py-4 ${settings.gaze ? 'key--selected' : 'key--accent'}`}
                      aria-pressed={settings.gaze}
                      onClick={() => { setSettings({ gaze: !settings.gaze }); setOpen(false); }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Icon name="eye" /> {settings.gaze ? 'Look to choose: on (tap to stop)' : 'Look to choose: point with the eyes'}
                      </span>
                    </button>
                  )}
                  <button type="button" className="key py-4" onClick={() => { disconnect(); setOpen(false); }}>Disconnect</button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="key key--accent py-4 text-[1.05em]"
                    disabled={!bleSupported || status === 'connecting'}
                    onClick={async () => { await connectBle(); setOpen(false); }}
                  >
                    <span className="inline-flex items-center gap-2"><Icon name="bluetooth" /> Connect GestureTalk glove</span>
                  </button>
                  {!bleSupported && (
                    <p className="text-[0.85em] text-[var(--muted)]">This browser has no Bluetooth. Use Chrome or Edge on Android, Windows, macOS or ChromeOS.</p>
                  )}
                  <button
                    type="button"
                    className="key py-4"
                    disabled={!cameraSupported || status === 'connecting'}
                    onClick={() => { void startCamera('hand'); }}
                  >
                    <span className="inline-flex items-center gap-2"><Icon name="camera" /> Use camera: hand shapes</span>
                  </button>
                  <button
                    type="button"
                    className="key py-4"
                    disabled={!cameraSupported || status === 'connecting'}
                    onClick={() => {
                      // Lite mode runs the face camera only for eye pointing, so starting it turns Look to choose on.
                      if (!faceCameraAllowed(settings.liteMode, 'face-signs')) setSettings({ gaze: true });
                      void startCamera('face');
                    }}
                  >
                    <span className="inline-flex items-center gap-2"><Icon name="scan-face" /> {faceCameraAllowed(settings.liteMode, 'face-signs') ? 'Use camera: face and eyes' : 'Use camera: eyes (Look to choose, Lite mode)'}</span>
                  </button>
                  {!cameraSupported && (
                    <p className="text-[0.85em] text-[var(--muted)]">This browser cannot use the camera here. Open the app over HTTPS in a current browser.</p>
                  )}
                  <button type="button" className="key py-4" onClick={() => { startDemo(); setOpen(false); }}>
                    <span className="inline-flex items-center gap-2"><Icon name="sparkles" /> Try the demo glove (no hardware)</span>
                  </button>
                </>
              )}
            </div>
            <p className="mt-4 text-[0.82em] text-[var(--muted)]">Build your own glove for about ₹4,000 — see hardware/glove in the project repository.</p>
            <button type="button" className="key key--ghost mt-3 w-full py-3" onClick={() => setOpen(false)}>Close</button>
          </div>
        </div>
      )}
    </>
  );
}
