/** A fresh visit after a generated opponent failed, through the real routes and SQLite. */
import type { Router } from 'next/router';

import { act, render } from '@testing-library/react';
import Database from 'better-sqlite3';
import React from 'react';

import type { IGeneratedScenario } from '@/types/scenario';

import { initializeInProcessApiDatabase } from '@/lib/campaign/fastForward/inProcessApiRouter';
import App from '@/pages/_app';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { ForceType } from '@/types/force';
import { BiomeType } from '@/types/scenario';
import { generateUUID } from '@/utils/uuid';

import { appFetch } from './storeApi.test-helpers';

let mockPathname = '/';
jest.mock('@/styles/globals.css', () => ({}));
jest.mock('next/router', () => ({
  useRouter: () => ({
    pathname: mockPathname,
    query: {},
    events: { on: jest.fn(), off: jest.fn() },
  }),
}));
jest.mock('@/components/common/Layout', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('@/components/common/TopBar', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@/services/persistence/IndexedDBService', () => ({
  getIndexedDBService: () => ({ initialize: () => new Promise(() => {}) }),
}));

const scenario = {
  opFor: {
    metadata: { faction: 'davion' },
    units: [
      {
        sourceUnitId: 'atlas-as7-d',
        pilot: { name: 'Morgan', gunnery: 4, piloting: 5 },
      },
    ],
  },
  mapPreset: { biome: BiomeType.Plains, radius: 8 },
} as unknown as IGeneratedScenario;

// An independent module registry, as in a different window. Only the browser
// storage and server can carry a failure from this page to the app on revisit.
let generator: typeof import('@/pages-modules/gameplay/encounters/applyGeneratedScenario');
const originalFetch = global.fetch;
beforeAll(() => {
  jest.isolateModules(() => {
    generator = jest.requireActual(
      '@/pages-modules/gameplay/encounters/applyGeneratedScenario',
    );
  });
  initializeInProcessApiDatabase();
  getEncounterService().getAllEncounters();
  getForceRepository().initialize();
});
afterEach(() => {
  mockPathname = '/';
  global.fetch = originalFetch;
  jest.useRealTimers();
  jest.restoreAllMocks();
  localStorage.clear();
});

const counts = () => [
  getForceRepository().getAllForces().length,
  getPilotRepository().list().length,
];

function generate() {
  const name = 'Bridgehead';
  const { id } = getEncounterService().createEncounter({ name });
  return generator.applyGeneratedScenario({ id: id!, name }, scenario, {
    left: new AbortController().signal,
    onSilent: jest.fn(),
  });
}

async function visit(server = appFetch, reconnect = false) {
  const sent: string[] = [];
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method) sent.push(`${init.method} ${url}`);
    return server(url, init);
  }) as typeof fetch;
  const page = render(
    <App Component={() => null} pageProps={{}} router={{} as Router} />,
  );
  await act(async () => {
    if (reconnect) window.dispatchEvent(new Event('online'));
  });
  page.unmount();
  return sent;
}

async function failOpponent(exhaust = false) {
  const before = counts();
  jest.useFakeTimers();
  let attempts = 0;
  let forceId = '';
  let attemptId = '';
  let storedAtDispatch: string | null = null;
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST' && url === '/api/forces') {
      const body = JSON.parse(String(init.body));
      forceId = body.id;
      attemptId = body.attemptId;
    }
    if (init?.method === 'PUT')
      return {
        ok: false,
        status: 400,
        json: async () => ({ error: 'Refused' }),
      };
    if (init?.method === 'DELETE') {
      if (attempts === 0)
        storedAtDispatch = localStorage.getItem(
          `mekstation:failed-launch:v1:${attemptId}`,
        );
      attempts++;
      if (!exhaust) return new Promise(() => {});
      throw new TypeError('Offline');
    }
    return appFetch(url, init);
  }) as typeof fetch;
  const failure = expect(generate()).rejects.toThrow('Refused');
  await jest.advanceTimersByTimeAsync(exhaust ? 120_000 : 1001);
  await failure;
  expect(attempts).toBe(exhaust ? 60 : 1);
  expect(counts()).toEqual(before.map((n) => n + 1));
  // The original page can no longer retry.
  jest.clearAllTimers();
  jest.useRealTimers();
  return { forceId, attemptId, storedAtDispatch };
}

it.each([
  ['the page closes during cleanup', false],
  ['all retries run out', true],
] as const)(
  'takes back just the failed opponent on the next visit when %s',
  async (_when, exhaust) => {
    const before = counts();
    await failOpponent(exhaust);
    const sent = await visit();
    expect(counts()).toEqual(before);
    expect(sent).toEqual(['DELETE /api/forces']);
    expect(await visit()).toEqual([]);
  },
);

it('keeps the request for the right server even if the other holds the same force id', async () => {
  const sqlite = getSQLiteService();
  const other = new Database(sqlite.getDatabase().serialize());
  const before = counts();
  const { forceId } = await failOpponent();
  const serveOther = jest.spyOn(sqlite, 'getDatabase').mockReturnValue(other);
  try {
    const response = await appFetch('/api/forces', {
      method: 'POST',
      body: JSON.stringify({
        id: forceId,
        name: 'Other',
        forceType: ForceType.Lance,
        provisional: true,
        attemptId: generateUUID(),
      }),
    });
    expect(response.ok).toBe(true);
    expect(await visit()).toEqual(['DELETE /api/forces']);
    expect(getForceRepository().getForceById(forceId)?.name).toBe('Other');
  } finally {
    serveOther.mockRestore();
    other.close();
  }
  expect(await visit()).toEqual(['DELETE /api/forces']);
  expect(counts()).toEqual(before);
  expect(await visit()).toEqual([]);
});

it('acknowledges one window without losing a second failure in the meantime', async () => {
  const before = counts();
  const first = await failOpponent();
  let answer = () => {};
  const sent = await visit(async (url, init) => {
    const response = await appFetch(url, init);
    return new Promise<Response>((resolve) => {
      answer = () => resolve(response);
    });
  });
  expect(sent).toEqual(['DELETE /api/forces']);
  expect(counts()).toEqual(before);
  const second = await failOpponent();
  expect(first.attemptId).not.toEqual(second.attemptId);
  await act(async () => answer());
  const requests: unknown[] = [];
  await visit(async (url, init) => {
    requests.push(JSON.parse(String(init?.body)));
    return appFetch(url, init);
  });
  expect(requests).toEqual([{ attemptId: second.attemptId }]);
  expect(counts()).toEqual(before);
});

it('stores only a random attempt id before the server answers and ignores damaged entries', async () => {
  const before = Object.keys(localStorage);
  const { attemptId, storedAtDispatch } = await failOpponent();
  expect(storedAtDispatch).toBe('1');
  const keys = Object.keys(localStorage).filter((key) => !before.includes(key));
  expect(keys).toEqual([`mekstation:failed-launch:v1:${attemptId}`]);
  expect(localStorage.getItem(keys[0])).toBe('1');
  localStorage.setItem(keys[0].replace(attemptId, 'broken'), '1');
  localStorage.setItem(keys[0].replace(attemptId, generateUUID()), 'broken');
  expect(await visit()).toEqual(['DELETE /api/forces']);
  expect(await visit()).toEqual([]);
});

it('never asks to take back a successful opponent on a later visit', async () => {
  global.fetch = appFetch as typeof fetch;
  await generate();
  const saved = counts();
  expect(await visit()).toEqual([]);
  expect(counts()).toEqual(saved);
});

it('does not mistake a second window opening during a save for a failure', async () => {
  const before = counts();
  let accept = () => {};
  let saving = () => {};
  const started = new Promise<void>((resolve) => {
    saving = resolve;
  });
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      saving();
      await new Promise<void>((resolve) => {
        accept = resolve;
      });
    }
    return appFetch(url, init);
  }) as typeof fetch;
  const savingOpponent = generate();
  await started;
  expect(await visit()).toEqual([]);
  accept();
  await savingOpponent;
  expect(await visit()).toEqual([]);
  expect(counts()).toEqual(before.map((n) => n + 1));
});

it('still uses the live page when storage is full', async () => {
  const before = counts();
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT')
      return {
        ok: false,
        status: 400,
        json: async () => ({ error: 'Refused' }),
      };
    return appFetch(url, init);
  }) as typeof fetch;
  await expect(generate()).rejects.toThrow('Refused');
  expect(counts()).toEqual(before);
});

it.each([400, 408])(
  'distinguishes a refused first create from a timeout after it was stored (%i)',
  async (status) => {
    const before = counts();
    global.fetch = (async (url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') return new Promise(() => {});
      if (status === 408) await appFetch(url, init);
      return {
        ok: false,
        status,
        json: async () => ({ error: 'No pilots returned' }),
      };
    }) as typeof fetch;
    jest.useFakeTimers();
    const failure = expect(generate()).rejects.toThrow('No pilots returned');
    await jest.advanceTimersByTimeAsync(1001);
    await failure;
    jest.clearAllTimers();
    jest.useRealTimers();
    expect(counts()).toEqual([before[0], before[1] + Number(status === 408)]);
    expect(await visit()).toEqual(status === 408 ? ['DELETE /api/forces'] : []);
    expect(counts()).toEqual(before);
  },
);

it('starts only one recovery when a window also reconnects while opening', async () => {
  const before = counts();
  await failOpponent();
  expect(await visit(appFetch, true)).toEqual(['DELETE /api/forces']);
  expect(counts()).toEqual(before);
});

it('leaves browser storage alone on the data restore page', async () => {
  await failOpponent();
  mockPathname = '/data-restore';
  expect(await visit(appFetch, true)).toEqual([]);
  mockPathname = '/';
  expect(await visit()).toEqual(['DELETE /api/forces']);
});

it('leaves cleanup for the owner while visiting through a guest door', async () => {
  await failOpponent();
  document.cookie = 'mekstation_door=1; Path=/';
  try {
    expect(await visit(appFetch, true)).toEqual([]);
  } finally {
    document.cookie = 'mekstation_door=; Max-Age=0; Path=/';
  }
  expect(await visit()).toEqual(['DELETE /api/forces']);
});

it.each([true, false])(
  'requires both success and the right acknowledgement (success %s)',
  async (success) => {
    const before = counts();
    const { attemptId } = await failOpponent();
    const reply = { success, attemptId: success ? generateUUID() : attemptId };
    const mismatch = async () =>
      ({ ok: true, status: 200, json: async () => reply }) as Response;
    expect(await visit(mismatch)).toEqual(['DELETE /api/forces']);
    expect(await visit()).toEqual(['DELETE /api/forces']);
    expect(counts()).toEqual(before);
  },
);
it.each(['/api/pilots', '/api/forces'])(
  'recovers a closed page while the answer to %s is still in flight',
  async (path) => {
    const before = counts();
    const reached = Promise.withResolvers<void>();
    global.fetch = (async (url: string, init?: RequestInit) => {
      const stored = await appFetch(url, init);
      if (url === path && init?.method === 'POST') {
        expect(stored.ok).toBe(true);
        reached.resolve();
        return new Promise<Response>(() => {});
      }
      return stored;
    }) as typeof fetch;
    // This document disappears before its request can throw or be retried.
    void generate();
    await reached.promise;
    const provisional = counts();
    expect(provisional[1]).toBe(before[1] + 1);
    window.dispatchEvent(
      new PageTransitionEvent('pagehide', { persisted: true }),
    );
    expect(await visit()).toEqual([]);
    expect(counts()).toEqual(provisional);
    window.dispatchEvent(
      new PageTransitionEvent('pagehide', { persisted: false }),
    );
    expect(await visit()).toEqual(['DELETE /api/forces']);
    expect(counts()).toEqual(before);
    expect(await visit()).toEqual([]);
  },
);

it('closing the page after a successful opponent never requests a withdrawal', async () => {
  global.fetch = appFetch as typeof fetch;
  await generate();
  const saved = counts();
  window.dispatchEvent(
    new PageTransitionEvent('pagehide', { persisted: false }),
  );
  expect(await visit()).toEqual([]);
  expect(counts()).toEqual(saved);
});
