import {
  armTacticalObserver,
  readTacticalObserver,
} from '../../e2e/helpers/tacticalBackpressureObserver';

/** Frames as the match socket delivers them. */
const frame = (deliverySequence: number) =>
  JSON.stringify({
    kind: 'Event',
    ts: '2026-12-24T00:00:00.000Z',
    deliverySequence,
  });

it('counts each frame off once when several arrive before a paint', async () => {
  const paints: FrameRequestCallback[] = [];
  jest
    .spyOn(window, 'requestAnimationFrame')
    .mockImplementation((paint) => paints.push(paint));
  Object.defineProperty(window, 'WebSocket', {
    configurable: true,
    writable: true,
    value: class extends EventTarget {},
  });
  const scripts: Array<() => void> = [];
  await armTacticalObserver({
    addInitScript: async (script: () => void) => scripts.push(script),
  } as never);
  for (const script of scripts) script();

  const socket = new window.WebSocket('ws://host/api/multiplayer/socket');
  const deliver = (...sequences: number[]) => {
    for (const sequence of sequences)
      socket.dispatchEvent(
        new MessageEvent('message', { data: frame(sequence) }),
      );
  };
  const paint = () => paints.splice(0).forEach((run) => run(0));

  deliver(1, 2);
  paint();
  deliver(3, 4, 5);
  paint();

  const reading = await readTacticalObserver({
    evaluate: async (read: () => unknown) => read(),
  } as never);
  expect(reading.peakPendingEnvelopes).toBe(3);
  expect(reading.peakPendingBytes).toBe(
    frame(3).length + frame(4).length + frame(5).length,
  );
  expect(reading.frames.map((seen) => seen.deliverySequence)).toEqual([
    1, 2, 3, 4, 5,
  ]);
});
