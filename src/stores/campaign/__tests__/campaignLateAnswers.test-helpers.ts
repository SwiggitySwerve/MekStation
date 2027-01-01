/** The same fake server and controllable request order for both switch suites. */
import {
  fakeServer,
  newCampaign,
  openWindow,
  reply,
  rows,
  server,
} from './campaignWindows.test-helpers';

export type Window = ReturnType<typeof openWindow>;
export type Answer = Response | Error;

interface IHeld {
  /** Settles when the request has left the page. */
  readonly reached: Promise<void>;
  /** Lets the server take the request, and its answer or `instead` arrive. */
  readonly release: (instead?: Answer) => Promise<void>;
}

export const settle = () => jest.advanceTimersByTimeAsync(0);
export const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms);
export const row = (id: string) => rows.get(id)!;
export const page = (w: Window) => w.persistence.getState();
export const openName = (w: Window) => w.campaign.getState().campaign?.name;

let holds: { matches: (url: string, method: string) => boolean; take: Taker }[];
type Taker = (serve: () => Promise<Response>) => Promise<Response>;
/** Every PUT sent: the campaign it was addressed to and the one it held. */
export const puts: { to: string; holds: string }[] = [];
/** Every other request sent. */
export const asked: string[] = [];

/**
 * Holds the next `method` request of `id`. A `stored` one reaches the server at
 * once and only its answer is late.
 */
export function hold(id: string, method: string, stored = false): IHeld {
  let arrive!: () => void;
  const reached = new Promise<void>((resolve) => (arrive = resolve));
  let answer!: (instead?: Answer) => void;
  const answered = new Promise<Answer | undefined>((resolve) => {
    answer = resolve;
  });
  holds.push({
    matches: (url, sent) => sent === method && url.includes(id),
    take: async (serve) => {
      const early = stored ? await serve() : undefined;
      arrive();
      const instead = await answered;
      if (instead instanceof Error) throw instead;
      return instead ?? early ?? serve();
    },
  });
  return {
    reached,
    release: async (instead) => {
      answer(instead);
      await settle();
    },
  };
}

export function installDelayedServer(): void {
  beforeEach(() => {
    jest.useFakeTimers();
    localStorage.clear();
    rows.clear();
    server.down = false;
    server.receipts = false;
    holds = [];
    puts.length = 0;
    asked.length = 0;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'PUT') {
        const { envelope } = JSON.parse(String(init?.body));
        puts.push({ to: url.split('/').at(-1)!, holds: envelope.campaignId });
      } else asked.push(`${method} ${url}`);
      const serve = () => fakeServer(input, init);
      const index = holds.findIndex((one) => one.matches(url, method));
      return index < 0 ? serve() : holds.splice(index, 1)[0].take(serve);
    });
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
}

export const conflictWith = (id: string, name: string): Response => {
  const stored = row(id);
  const current = {
    ...stored,
    version: stored.version + 1,
    body: { ...stored.body, name },
  };
  rows.set(id, current);
  return reply(409, {
    kind: 'conflict',
    reason: 'base-state-unavailable',
    recoveryAction: 'resync-to-active-head',
    conflictingFields: [],
    currentVersion: current.version,
    current,
  });
};

/** Two saved campaigns, the first one open. */
export async function twoCampaigns() {
  const b = await newCampaign('B');
  const a = await newCampaign('A');
  const w = openWindow();
  await w.open(a);
  puts.length = 0;
  return { a, b, w };
}

/** A is changed and being saved when B is opened and changed. */
export async function leftWhileSaving(stored = false) {
  const { a, b, w } = await twoCampaigns();
  w.rename('A changed');
  const save = hold(a, 'PUT', stored);
  const result = w.save();
  await save.reached;
  await w.open(b);
  w.rename('B changed');
  return { a, b, w, save, result };
}

export const failures: [string, (a: string) => Answer][] = [
  ['an error it can get past', () => reply(503, {})],
  ['an error it cannot get past', () => reply(400, {})],
  [
    'a refusal',
    () =>
      reply(422, { kind: 'refused', code: 'NO', reason: 'NO', error: 'No.' }),
  ],
  ['a lost connection', () => new TypeError('Failed to fetch')],
];
