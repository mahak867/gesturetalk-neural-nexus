import { describe, expect, it } from 'vitest';
import { createWardDemoBus, type WardDemoCommand, type WardDemoEvent } from '../app/lib/wardDemo';

describe('Nurse screen demo bus (guided demo hook)', () => {
  it('reports whether a mounted screen acted on a command', () => {
    const bus = createWardDemoBus();
    expect(bus.send({ kind: 'open', sub: 'pain' })).toBe(false); // nothing mounted yet
    const got: WardDemoCommand[] = [];
    const offView = bus.onCommand((c) => {
      got.push(c);
      return c.kind === 'open';
    });
    const offScreen = bus.onCommand((c) => c.kind === 'attention');
    expect(bus.send({ kind: 'open', sub: 'pain' })).toBe(true);
    expect(bus.send({ kind: 'attention', run: 'misses' })).toBe(true);
    expect(bus.send({ kind: 'pain' })).toBe(false); // no pain screen showing
    expect(got.map((c) => c.kind)).toEqual(['open', 'attention', 'pain']);
    offScreen();
    expect(bus.send({ kind: 'attention', run: 'clean' })).toBe(false);
    offView();
    expect(bus.send({ kind: 'open', sub: 'screen' })).toBe(false);
  });

  it('stop reaches every screen, and is harmless with none', () => {
    const bus = createWardDemoBus();
    expect(bus.send({ kind: 'stop' })).toBe(false);
    let stopped = 0;
    bus.onCommand((c) => (c.kind === 'stop' ? (stopped++, true) : false));
    bus.onCommand((c) => (c.kind === 'stop' ? (stopped++, false) : false)); // a screen with nothing to stop
    expect(bus.send({ kind: 'stop' })).toBe(true);
    expect(stopped).toBe(2);
  });

  it('delivers events to listeners until they unsubscribe', () => {
    const bus = createWardDemoBus();
    const seen: WardDemoEvent[] = [];
    const off = bus.onEvent((e) => seen.push(e));
    bus.emit({ kind: 'pain-asked', level: 6.2 });
    bus.emit({ kind: 'handoff-qr', version: 12, cut: false });
    off();
    bus.emit({ kind: 'pain-answered', answer: 'yes', level: 6.2 });
    expect(seen.map((e) => e.kind)).toEqual(['pain-asked', 'handoff-qr']);
  });

  it('a handler that unsubscribes while handling does not break the send', () => {
    const bus = createWardDemoBus();
    const off = bus.onCommand(() => {
      off();
      return true;
    });
    expect(bus.send({ kind: 'stop' })).toBe(true);
    expect(bus.send({ kind: 'stop' })).toBe(false);
  });
});
