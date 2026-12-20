// A small command bus between the guided demo (app/components/Tour.tsx) and the Nurse screen
// (app/components/WardView.tsx and app/components/ward/*). The tour asks the screens to run
// their own built-in demos (no camera) instead of clicking their buttons, and the screens
// report what happened. Nothing started this way is saved to the bedside log.
//
// Pure: no React and no DOM, so it can be unit-tested.

export type WardSub = 'screen' | 'pain' | 'handoff' | 'times';

export type WardDemoCommand =
  /** Show one part of the Nurse screen. */
  | { kind: 'open'; sub: WardSub }
  /** Attention check: "Demo (no camera)", pick a scripted run, start the letters, and answer Feature 4 from the script if needed. */
  | { kind: 'attention'; run: 'clean' | 'misses' }
  /** Pain cue: "Try the demo (no camera)", then the scripted grimace as soon as it is watching. */
  | { kind: 'pain' }
  /** Handoff summary: show or hide the QR code. */
  | { kind: 'handoff-qr'; show: boolean }
  /** Stop any demo the tour started and put the screens back to their start. */
  | { kind: 'stop' };

export type WardDemoEvent =
  | { kind: 'attention-result'; run: string; errors: number; unclear: number; f4Errors: number | null; status: string; label: string }
  | { kind: 'pain-asked'; level: number }
  | { kind: 'pain-answered'; answer: 'yes' | 'no' | 'no-answer'; level: number }
  | { kind: 'handoff-qr'; version: number | null; cut: boolean };

/** A handler returns true when it acted on the command. */
export type WardDemoHandler = (cmd: WardDemoCommand) => boolean | void;

export function createWardDemoBus() {
  const handlers = new Set<WardDemoHandler>();
  const listeners = new Set<(e: WardDemoEvent) => void>();
  return {
    /** Send a command. True when a mounted screen acted on it (false: the screen is not showing yet). */
    send(cmd: WardDemoCommand): boolean {
      let handled = false;
      for (const h of [...handlers]) if (h(cmd) === true) handled = true;
      return handled;
    },
    onCommand(h: WardDemoHandler): () => void {
      handlers.add(h);
      return () => {
        handlers.delete(h);
      };
    },
    emit(e: WardDemoEvent): void {
      for (const l of [...listeners]) l(e);
    },
    onEvent(l: (e: WardDemoEvent) => void): () => void {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
}

/** The app's one bus. */
export const wardDemo = createWardDemoBus();
