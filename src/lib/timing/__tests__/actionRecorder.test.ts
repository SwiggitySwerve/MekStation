import { MessageChannel } from 'node:worker_threads';

import {
  disableDiagnosticCapture,
  enableDiagnosticCapture,
  getCapturedDiagnostics,
} from '@/utils/logger';
import { beginTiming, listenToTiming, timed } from '@/utils/timing';

import type { IActionRecord } from '../actionRecorder';

import { addressKind } from '../actionNames';
import { TIMING_SWITCH, startTimingsIfOn } from '../timingSwitch';

// The shared setup replaces the router by one without its page events.
jest.mock('next/router', () => jest.requireActual('next/router'));

/** A browser that reports nothing about its own work. */
class SilentObserver {
  static readonly supportedEntryTypes: readonly string[] = [];
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function until(holds: () => boolean): Promise<void> {
  const latest = Date.now() + 4000;
  while (!holds() && Date.now() < latest)
    await new Promise((resolve) => setTimeout(resolve, 20));
}

describe('the switch', () => {
  it('leaves the page as it is while the records are off', async () => {
    const { fetch } = window;

    startTimingsIfOn();
    await flush();

    expect(window.mekstationTimings).toBeUndefined();
    expect(window.fetch).toBe(fetch);
  });
});

describe('request categories', () => {
  it.each([
    ['/api/campaigns', '/api/campaigns'],
    ['/api/campaigns/hidden-atlas?pilot=Natasha', '/api/campaigns'],
    ['/api/campaigns-private', '/api'],
    ['/api/%63ampaigns', '/api'],
    ['/api/hidden-atlas', '/api'],
    ['/miniatures/hidden-atlas.glb', '/miniatures'],
    ['/miniatures-private/hidden-atlas.glb', 'resource'],
    ['https://other.example/api/campaigns', 'resource'],
  ])('keeps only a known group from %s', (input, expected) => {
    expect(addressKind(input)).toBe(expected);
  });
});

describe('the records of a page', () => {
  const answer = Promise.resolve({ status: 404 } as Response);
  const request = jest.fn((_input: RequestInfo | URL) => answer);
  let returned: Promise<Response>;
  let records: readonly IActionRecord[];
  let keydown: EventListener;
  let pointerdown: EventListener;
  let click: EventListener;

  beforeAll(async () => {
    Object.assign(globalThis, {
      PerformanceObserver: SilentObserver,
      MessageChannel,
    });
    performance.measure ??= jest.fn();
    window.fetch = request as unknown as typeof fetch;
    localStorage.setItem(TIMING_SWITCH, 'on');
    const added = jest.spyOn(window, 'addEventListener');
    startTimingsIfOn();
    await until(() => window.mekstationTimings !== undefined);
    // jsdom cannot dispatch trusted input. Exercise the registered listeners.
    const listener = (name: string) =>
      added.mock.calls.find(
        ([type, , capture]) => type === name && capture === true,
      )![1] as EventListener;
    keydown = listener('keydown');
    pointerdown = listener('pointerdown');
    click = listener('click');
    added.mockRestore();

    returned = window.fetch('/api/units/hidden-atlas/record?name=Natasha');
    timed('rules', () => {
      const latest = performance.now() + 5;
      while (performance.now() < latest);
      document.body.append('Hidden Atlas moves');
    });
    window.dispatchEvent(
      new ErrorEvent('error', { error: new TypeError('no Hidden Atlas') }),
    );
    await until(() => window.mekstationTimings!.records().length > 0);
    records = window.mekstationTimings!.records();
  });
  afterAll(() => {
    listenToTiming(null);
    localStorage.clear();
    sessionStorage.clear();
  });

  it('give the caller of a request the very promise it had before', () => {
    expect(returned).toBe(answer);
  });

  it('hold the time of each part and the errors on the way', () => {
    expect(records).toHaveLength(1);
    expect(records[0].action).toBe('Open Page');
    expect(records[0].parts.rules).toBeGreaterThanOrEqual(4);
    expect(records[0].errors).toEqual([
      { kind: 'uncaught', what: 'TypeError' },
      { kind: 'request', what: '404 /api/units' },
    ]);
  });

  it('survive leaving the page, and gather errors that belong to no action', async () => {
    await until(() => window.mekstationTimings!.records().length > 0);
    for (const name of ['atlas', 'locust'])
      await window.fetch(`/miniatures/${name}.glb`).catch(() => undefined);
    await flush();
    window.dispatchEvent(new Event('pagehide'));

    const kept = JSON.parse(
      sessionStorage.getItem('mekstation-timing-records')!,
    ) as IActionRecord[];
    expect(kept.map(({ action }) => action)).toEqual([
      'Open Page',
      'No Action',
    ]);
    expect(kept[1].errors).toEqual([
      { kind: 'request', what: '404 /miniatures' },
      { kind: 'request', what: '404 /miniatures' },
    ]);
  });

  it.each([
    ['is whole when its result was there before the page was left', undefined],
    ['is marked when an answer was still to come', 'interrupted'],
  ])('%s', async (_name, unfinished) => {
    window.mekstationTimings!.clear();
    timed('update', () => {
      if (unfinished) {
        request.mockReturnValueOnce(new Promise(() => {}));
        void window.fetch('/api/units');
      }
      document.body.append('moved');
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    window.dispatchEvent(new Event('pagehide'));

    const [record] = window.mekstationTimings!.records();
    expect(record.action).toBe('Update from Server');
    expect(record.unfinished).toBe(unfinished);
  });

  it('name no unit, player or address with an id', () => {
    const kept = JSON.stringify(records) + JSON.stringify(sessionStorage);

    expect(kept).not.toMatch(/atlas|natasha/i);
  });

  it('keeps unfamiliar paths, custom errors and rejection text out of both logs', async () => {
    window.mekstationTimings!.clear();
    enableDiagnosticCapture();
    try {
      const error = Object.assign(new Error('Natasha'), {
        name: 'Hidden Atlas',
      });
      window.dispatchEvent(new ErrorEvent('error', { error }));
      window.dispatchEvent(
        Object.assign(new Event('unhandledrejection'), { reason: 'Natasha' }),
      );
      await window.fetch('/hidden-atlas/picture');
      await window.fetch('/api/natasha/record');
      await window.fetch('data:text/plain,hidden-atlas');

      const diagnostics = getCapturedDiagnostics();
      expect(diagnostics.map(({ event }) => event)).toEqual([
        'uncaught-error',
        'unhandled-rejection',
      ]);
      expect(window.mekstationTimings!.records()[0].errors).toHaveLength(5);
      expect(
        JSON.stringify([
          diagnostics,
          sessionStorage,
          window.mekstationTimings!.records(),
        ]),
      ).not.toMatch(/atlas|natasha/i);
    } finally {
      disableDiagnosticCapture(true);
    }
  });

  it('preserves a failed fetch even when its address cannot be parsed', async () => {
    window.mekstationTimings!.clear();
    const failure = new TypeError('invalid address');
    const rejected = Promise.reject(failure);
    void rejected.catch(() => undefined);
    request.mockReturnValueOnce(rejected);

    const result = window.fetch('http://[');
    expect(result).toBe(rejected);
    await expect(result).rejects.toBe(failure);
    expect(window.mekstationTimings!.records()[0].errors).toEqual([
      { kind: 'request', what: 'resource' },
    ]);
  });

  it.each(['unrelated', 'pending', 'acknowledged'])(
    'keeps the arrival time of an update after a key press (%s)',
    async (order) => {
      window.mekstationTimings!.clear();
      keydown({
        isTrusted: true,
        key: 'Shift',
        repeat: false,
        timeStamp: performance.now() - 100,
        target: document.body,
      } as unknown as KeyboardEvent);
      const answerOrder =
        order === 'unrelated' ? undefined : beginTiming('server');
      if (order === 'acknowledged') answerOrder?.();
      const receivedAt = Math.round(performance.timeOrigin + performance.now());
      timed('update', () => document.body.append('new position'));
      if (order === 'pending') answerOrder?.();
      await new Promise((resolve) => setTimeout(resolve, 100));
      window.dispatchEvent(new Event('pagehide'));

      const seen = window.mekstationTimings!.records();
      expect(seen.map(({ action }) => action)).toEqual(
        order === 'unrelated'
          ? ['Key Press', 'Update from Server']
          : ['Key Press'],
      );
      expect(seen[0].at).toBeLessThan(receivedAt);
      if (order === 'unrelated')
        expect(seen[1].at).toBeGreaterThanOrEqual(receivedAt);
      else expect(seen[0].unfinished).toBeUndefined();
    },
  );

  it.each(['Shift', 'Tab', 'Enter', ' '])(
    'names a focused order only when the key %j activates it',
    (key) => {
      window.mekstationTimings!.clear();
      const target = document.createElement('button');
      target.dataset.testid = 'volley-fire-button';
      const timeStamp = performance.now() - 100;
      keydown({
        isTrusted: true,
        key,
        repeat: false,
        timeStamp,
        target,
      } as unknown as KeyboardEvent);
      const activated = key === 'Enter' || key === ' ';
      if (activated)
        click({
          isTrusted: true,
          detail: 0,
          target,
        } as unknown as MouseEvent);
      window.dispatchEvent(new Event('pagehide'));
      expect(window.mekstationTimings!.records()).toMatchObject([
        {
          action: activated ? 'Fire' : 'Key Press',
          at: Math.round(performance.timeOrigin + timeStamp),
        },
      ]);
    },
  );

  it('starts a separate update once the local reply has been painted', async () => {
    window.mekstationTimings!.clear();
    keydown({
      isTrusted: true,
      key: 'Enter',
      repeat: false,
      timeStamp: performance.now(),
      target: document.body,
    } as unknown as KeyboardEvent);
    const acknowledge = beginTiming('server');
    acknowledge?.();
    document.body.append('acknowledgement');
    await new Promise((resolve) => setTimeout(resolve, 75));
    timed('update', () => document.body.append('ready'));
    timed('update', () => document.body.append('same picture'));
    await new Promise((resolve) => setTimeout(resolve, 75));
    const receivedAt = Math.round(performance.timeOrigin + performance.now());
    timed('update', () => document.body.append('other player ready'));
    await new Promise((resolve) => setTimeout(resolve, 75));
    window.dispatchEvent(new Event('pagehide'));
    const seen = window.mekstationTimings!.records();
    expect(seen.map(({ action }) => action)).toEqual([
      'Key Press',
      'Update from Server',
    ]);
    expect(seen[0].unfinished).toBeUndefined();
    expect(seen[1].at).toBeGreaterThanOrEqual(receivedAt);
  });

  it.each(['click', 'right click', 'pointercancel'])(
    'names Fire only on pointer activation (%s)',
    (outcome) => {
      window.mekstationTimings!.clear();
      const target = document.createElement('button');
      target.dataset.testid = 'volley-fire-button';
      const timeStamp = performance.now() - 100;
      pointerdown({
        isTrusted: true,
        target,
        timeStamp,
        button: outcome === 'right click' ? 2 : 0,
      } as unknown as PointerEvent);
      window.dispatchEvent(
        new Event(outcome === 'pointercancel' ? 'pointercancel' : 'pointerup'),
      );
      if (outcome === 'click')
        click({ isTrusted: true, detail: 1, target } as unknown as MouseEvent);
      window.dispatchEvent(new Event('pagehide'));
      const orders = window
        .mekstationTimings!.records()
        .filter((r) => r.action === 'Fire');
      expect(orders.map((r) => r.at)).toEqual(
        outcome === 'click'
          ? [Math.round(performance.timeOrigin + timeStamp)]
          : [],
      );
    },
  );

  it('keeps a held Space open until the release activates Fire', async () => {
    window.mekstationTimings!.clear();
    const target = document.createElement('button');
    target.dataset.testid = 'volley-fire-button';
    const timeStamp = performance.now() - 1500;
    keydown({
      isTrusted: true,
      key: ' ',
      timeStamp,
      target,
    } as unknown as KeyboardEvent);
    // The usual quiet window and no-change timeout have both elapsed.
    for (let i = 0; i < 20; i++) await new Promise(requestAnimationFrame);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ' }));
    click({ isTrusted: true, detail: 0, target } as unknown as MouseEvent);
    document.body.append('shot');
    await new Promise((resolve) => setTimeout(resolve, 75));
    window.dispatchEvent(new Event('pagehide'));
    const [order] = window.mekstationTimings!.records();
    expect(order).toMatchObject({
      action: 'Fire',
      at: Math.round(performance.timeOrigin + timeStamp),
    });
    expect(order.unfinished).toBeUndefined();
    expect(order.parts.press).toBeGreaterThan(0);
  });

  it.each([
    { hold: 'pointer', testid: 'volley-fire-button', name: 'Fire', wait: 200 },
    { hold: 'pointer', testid: 'lobby-ready', name: 'Other Press', wait: 200 },
    { hold: 'Space', testid: 'volley-fire-button', name: 'Fire', wait: 200 },
    { hold: 'Space', testid: 'volley-fire-button', name: 'Fire', wait: 0 },
  ])(
    'gives $name its own press and reply when an update arrives $wait ms before the $hold hold ends',
    async ({ hold, testid, name, wait }) => {
      window.mekstationTimings!.clear();
      const target = document.createElement('button');
      target.dataset.testid = testid;
      const timeStamp = performance.now() - 200;
      const press = { isTrusted: true, key: ' ', button: 0, timeStamp, target };
      if (hold === 'Space') keydown(press as unknown as KeyboardEvent);
      else pointerdown(press as unknown as PointerEvent);
      const receivedAt = Math.round(performance.timeOrigin + performance.now());
      timed('update', () => document.body.append('other player ready'));
      // After 200 ms the interrupted press has been written down.
      await new Promise((resolve) => setTimeout(resolve, wait));

      window.dispatchEvent(
        hold === 'Space'
          ? new KeyboardEvent('keyup', { key: ' ' })
          : new Event('pointerup'),
      );
      click({ isTrusted: true, detail: 1, target } as unknown as MouseEvent);
      const answerOrder = beginTiming('server');
      await new Promise((resolve) => setTimeout(resolve, 100));
      answerOrder?.();
      timed('update', () => document.body.append('own reply'));
      await new Promise((resolve) => setTimeout(resolve, 75));
      window.dispatchEvent(new Event('pagehide'));

      const seen = window.mekstationTimings!.records();
      expect(seen.map(({ action }) => action)).toEqual([
        'Update from Server',
        name,
      ]);
      const [update, order] = seen;
      expect(update.at).toBeGreaterThanOrEqual(receivedAt);
      expect(update.parts.server).toBe(0);
      expect(order.at).toBe(Math.round(performance.timeOrigin + timeStamp));
      expect(order.unfinished).toBeUndefined();
      expect(order.parts.press).toBeGreaterThanOrEqual(wait * 0.9);
      expect(order.parts.server).toBeGreaterThanOrEqual(80);
    },
  );

  it('watches a press once when its update and click share a frame', async () => {
    window.mekstationTimings!.clear();
    const frames = jest.spyOn(window, 'requestAnimationFrame');
    const target = document.createElement('button');
    const timeStamp = performance.now();
    pointerdown({
      isTrusted: true,
      timeStamp,
      target,
    } as unknown as PointerEvent);
    timed('update', () => document.body.append('ready'));
    window.dispatchEvent(new Event('pointerup'));
    click({ isTrusted: true, detail: 1, target } as unknown as MouseEvent);
    frames.mockClear();
    let painted = 0;
    for (; painted < 5; painted++)
      await new Promise((resolve) => setTimeout(resolve, 17));
    const asked = frames.mock.calls.length;
    frames.mockRestore();
    window.dispatchEvent(new Event('pagehide'));
    // Two watchers would ask for twice as many frames as were painted.
    expect(asked).toBeLessThanOrEqual(painted + 2);
  });

  it('does not tie a click without a press to one from long ago', async () => {
    window.mekstationTimings!.clear();
    pointerdown({
      isTrusted: true,
      timeStamp: performance.now() - 20_000,
      target: document.body,
    } as unknown as PointerEvent);
    timed('update', () => document.body.append('ready'));
    window.dispatchEvent(new Event('pointerup'));
    await new Promise((resolve) => setTimeout(resolve, 75));
    const target = document.createElement('button');
    target.dataset.testid = 'volley-fire-button';
    click({ isTrusted: true, detail: 0, target } as unknown as MouseEvent);
    await new Promise((resolve) => setTimeout(resolve, 75));
    window.dispatchEvent(new Event('pagehide'));
    const seen = window.mekstationTimings!.records();
    expect(seen.map(({ action }) => action)).toEqual(['Update from Server']);
  });

  it('leaves an update alone when the press before it never activates', async () => {
    window.mekstationTimings!.clear();
    pointerdown({
      isTrusted: true,
      timeStamp: performance.now(),
      target: document.body,
    } as unknown as PointerEvent);
    timed('update', () => document.body.append('ready'));
    window.dispatchEvent(new Event('pointercancel'));
    await new Promise((resolve) => setTimeout(resolve, 75));
    window.dispatchEvent(new Event('pagehide'));
    const seen = window.mekstationTimings!.records();
    expect(seen.map(({ action }) => action)).toEqual(['Update from Server']);
    expect(seen[0].unfinished).toBeUndefined();
  });

  it('keeps a painted update that moves only an SVG element', async () => {
    window.mekstationTimings!.clear();
    const token = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    document.body.append(token);
    timed('update', () => token.setAttribute('transform', 'translate(1 2)'));
    await new Promise((resolve) => setTimeout(resolve, 75));
    window.dispatchEvent(new Event('pagehide'));
    token.remove();
    const [update] = window.mekstationTimings!.records();
    expect(update?.action).toBe('Update from Server');
    expect(update.unfinished).toBeUndefined();
  });

  it.each([false, true])(
    'keeps an update interrupted before its first paint (observer ran = %s)',
    async (delivered) => {
      window.mekstationTimings!.clear();
      timed('update', () => document.body.append('moved'));
      if (delivered) await Promise.resolve();
      window.dispatchEvent(new Event('pagehide'));
      expect(window.mekstationTimings!.records()).toMatchObject([
        { action: 'Update from Server', unfinished: 'interrupted' },
      ]);
    },
  );

  it.each(['script', 'stylesheet'])(
    'keeps a failed %s with its initiating action after another press',
    async (what) => {
      window.mekstationTimings!.clear();
      const code =
        what === 'script'
          ? Object.assign(document.createElement('script'), {
              src: '/hidden-atlas.js',
            })
          : Object.assign(document.createElement('link'), {
              href: '/hidden-atlas.css',
              rel: 'stylesheet',
            });
      timed('update', () => document.head.append(code));
      await flush();
      keydown({
        isTrusted: true,
        key: 'Tab',
        repeat: false,
        timeStamp: performance.now(),
        target: document.body,
      } as unknown as KeyboardEvent);
      code.dispatchEvent(new Event('error'));
      code.remove();
      window.dispatchEvent(new Event('pagehide'));
      expect(
        window.mekstationTimings!.records().map((record) => record.errors),
      ).toEqual([[{ kind: 'request', what }], []]);
    },
  );

  it.each([
    { group: '/miniatures', method: 'arrayBuffer', kind: 'broken off' },
    { group: '/api/replay-library', method: 'json', kind: 'request' },
  ] as const)(
    'keeps a failed $method read with its request after headers arrived',
    async ({ group, method, kind }) => {
      window.mekstationTimings!.clear();
      const body = Promise.withResolvers<unknown>();
      const read = jest.fn(() => body.promise);
      const response = { status: 200, [method]: read } as unknown as Response;
      request.mockResolvedValueOnce(response);
      const received = await timed('update', () =>
        window.fetch(`${group}/hidden-atlas`),
      );
      expect(received).toBe(response);
      expect(read).not.toHaveBeenCalled();
      const reading = received[method]();
      expect(reading).toBe(body.promise);
      await new Promise((resolve) => setTimeout(resolve, 100));
      window.dispatchEvent(new Event('pagehide'));

      timed('update', () => document.body.append('next update'));
      const error =
        kind === 'broken off'
          ? new DOMException('Hidden Atlas', 'AbortError')
          : new TypeError('Hidden Atlas truncated');
      body.reject(error);
      await expect(reading).rejects.toBe(error);
      await new Promise((resolve) => setTimeout(resolve, 100));
      window.dispatchEvent(new Event('pagehide'));

      const kept = JSON.parse(
        sessionStorage.getItem('mekstation-timing-records')!,
      ) as IActionRecord[];
      expect(kept.map(({ errors }) => errors)).toEqual([
        [{ kind, what: group }],
        [],
      ]);
      if (group === '/miniatures') expect(kept[0].parts.server).toBe(0);
      else expect(kept[0].parts.server).toBeGreaterThanOrEqual(80);
    },
  );

  it('discards a content-free update after its background download succeeds', async () => {
    window.mekstationTimings!.clear();
    request.mockResolvedValueOnce({ status: 200 } as Response);
    await timed('update', () => window.fetch('/miniatures/hidden-atlas.glb'));
    window.dispatchEvent(new Event('pagehide'));
    expect(window.mekstationTimings!.records()).toEqual([]);
  });

  it.each([
    { group: '/api/units', changed: true, waits: true },
    { group: '/api/units', changed: false, waits: true },
    { group: '/miniatures', changed: false, waits: false },
    { group: '/miniatures', changed: true, waits: false },
  ])(
    'attributes a late abort of $group with a painted change = $changed',
    async ({ group, changed, waits }) => {
      window.mekstationTimings!.clear();
      const pending = Promise.withResolvers<Response>();
      request.mockReturnValueOnce(pending.promise);
      timed('update', () => {
        if (changed) document.body.append('first update');
        void window.fetch(`${group}/hidden-atlas.glb`).catch(() => undefined);
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      window.dispatchEvent(new Event('pagehide'));

      timed('update', () => document.body.append('next update'));
      pending.reject(new DOMException('Hidden Atlas', 'AbortError'));
      await new Promise((resolve) => setTimeout(resolve, 100));
      window.dispatchEvent(new Event('pagehide'));

      const kept = JSON.parse(
        sessionStorage.getItem('mekstation-timing-records')!,
      ) as IActionRecord[];
      expect(kept.map(({ errors }) => errors)).toEqual([
        [{ kind: 'broken off', what: group }],
        [],
      ]);
      if (waits) {
        expect(kept[0].unfinished).toBe('interrupted');
        expect(kept[0].parts.server).toBeGreaterThanOrEqual(80);
        expect(kept[0].ms).toBeGreaterThanOrEqual(kept[0].parts.server);
        if (changed) expect(kept[0].firstMs).toBeLessThan(kept[0].ms);
      } else {
        expect(kept[0].parts.server).toBe(0);
        if (changed) expect(kept[0].unfinished).toBeUndefined();
      }
    },
  );
});
