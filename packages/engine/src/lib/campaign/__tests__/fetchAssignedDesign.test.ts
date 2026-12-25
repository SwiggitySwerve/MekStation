/**
 * The browser reader for one assigned design copy. Only an explicit
 * `unbound` answer lets a caller fall back to legacy resolution; every
 * other failure, including a payload this client does not understand,
 * is a refusal.
 */

import type { AssignedDesignUnit } from '@/types/campaign/AssignedDesign';

import { LIFECYCLE_RULES_REQUEST_HEADER } from '@/types/campaign/ContractLifecycleRules';

import { fetchAssignedDesign } from '../fetchAssignedDesign';

const DIGEST = 'a'.repeat(64);
const canonical: AssignedDesignUnit = {
  unitId: 'unit/1',
  unitRef: 'Atlas AS7-D',
  unitSource: 'canonical',
};
const custom: AssignedDesignUnit = {
  unitId: 'unit-2',
  unitRef: 'custom-abc',
  unitSource: 'custom',
  sourceVersion: 3,
};
const canonicalBody = {
  kind: 'bound',
  unitSource: 'canonical',
  design: { id: 'Atlas AS7-D', unitType: 'BattleMech', tonnage: 100 },
  digest: DIGEST,
};

function respond(status: number, body: unknown): jest.Mock {
  const fetchMock = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () =>
      body instanceof Error ? Promise.reject(body) : Promise.resolve(body),
  });
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

const realFetch = global.fetch;
afterEach(() => {
  global.fetch = realFetch;
});

function expectRefused(
  result: Awaited<ReturnType<typeof fetchAssignedDesign>>,
) {
  expect(result.kind).toBe('refused');
  expect(result).not.toHaveProperty('design');
  if (result.kind === 'refused') expect(result.message).not.toBe('');
}

describe('requests', () => {
  it('asks for exactly the unit identity, with the reader header', async () => {
    const fetchMock = respond(200, canonicalBody);
    await fetchAssignedDesign('camp/ 1', canonical);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url.startsWith('/api/campaigns/camp%2F%201/assigned-design?')).toBe(
      true,
    );
    expect(
      Object.fromEntries(new URL(url, 'http://x').searchParams.entries()),
    ).toEqual({
      unitId: 'unit/1',
      unitRef: 'Atlas AS7-D',
      unitSource: 'canonical',
    });
    expect(init.method).toBe('GET');
    expect(init.headers).toMatchObject({
      [LIFECYCLE_RULES_REQUEST_HEADER]: expect.any(String),
    });
  });

  it('sends a custom version', async () => {
    const fetchMock = respond(200, {
      ...canonicalBody,
      unitSource: 'custom',
    });
    await fetchAssignedDesign('c', custom);
    const url = new URL(fetchMock.mock.calls[0][0] as string, 'http://x');
    expect(url.searchParams.get('sourceVersion')).toBe('3');
  });

  it('refuses an unusable identity without asking', async () => {
    const fetchMock = respond(200, { kind: 'unbound' });
    expectRefused(await fetchAssignedDesign('c', { ...canonical, unitId: '' }));
    expectRefused(await fetchAssignedDesign('', canonical));
    expectRefused(
      await fetchAssignedDesign('c', {
        ...canonical,
        unitSource: 'salvage' as never,
      }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('answers', () => {
  it('returns a bound canonical copy with only its result fields', async () => {
    respond(200, { ...canonicalBody, extra: 'dropped' });
    expect(await fetchAssignedDesign('c', canonical)).toEqual(canonicalBody);
  });

  it('returns a bound custom copy', async () => {
    const body = {
      ...canonicalBody,
      unitSource: 'custom',
      design: { id: custom.unitRef },
    };
    respond(200, body);
    expect(await fetchAssignedDesign('c', custom)).toEqual(body);
  });

  it('treats a legacy source-less unit as canonical', async () => {
    respond(200, canonicalBody);
    expect(
      await fetchAssignedDesign('c', { ...canonical, unitSource: undefined }),
    ).toEqual(canonicalBody);
  });

  it('returns unbound only for an exact 200 unbound answer', async () => {
    respond(200, { kind: 'unbound' });
    expect(await fetchAssignedDesign('c', canonical)).toEqual({
      kind: 'unbound',
    });
  });

  it('passes a server refusal through', async () => {
    respond(409, { kind: 'refused', message: 'does not match the roster' });
    expect(await fetchAssignedDesign('c', canonical)).toEqual({
      kind: 'refused',
      message: 'does not match the roster',
    });
  });
});

describe('everything else fails closed', () => {
  it.each([
    ['a 404 unbound', 404, { kind: 'unbound' }],
    ['a 500 bound', 500, canonicalBody],
    ['an unbound with extra fields', 200, { kind: 'unbound', design: {} }],
    ['a refusal without a message', 409, { error: 'no' }],
    ['a 200 refusal', 200, { kind: 'refused', message: 'x' }],
    ['an unknown kind', 200, { kind: 'legacy' }],
    ['null', 200, null],
    ['an array', 200, [canonicalBody]],
    [
      'a wrong family',
      200,
      {
        ...canonicalBody,
        design: { ...canonicalBody.design, unitType: 'Vehicle' },
      },
    ],
    ['a missing digest', 200, { ...canonicalBody, digest: undefined }],
    ['an empty digest', 200, { ...canonicalBody, digest: '' }],
    ['a malformed digest', 200, { ...canonicalBody, digest: 'not-a-digest' }],
    [
      'a different design',
      200,
      { ...canonicalBody, design: { id: 'different' } },
    ],
    ['a missing design', 200, { ...canonicalBody, design: undefined }],
    ['a null design', 200, { ...canonicalBody, design: null }],
    ['an array design', 200, { ...canonicalBody, design: [] }],
    ['a string design', 200, { ...canonicalBody, design: '{}' }],
    ['an unknown source', 200, { ...canonicalBody, unitSource: 'salvage' }],
    ['another source', 200, { ...canonicalBody, unitSource: 'custom' }],
    ['a non-JSON body', 200, new Error('bad json')],
  ])('refuses %s', async (_label, status, body) => {
    respond(status, body);
    expectRefused(await fetchAssignedDesign('c', canonical));
  });

  it('refuses a transport failure', async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
    expectRefused(await fetchAssignedDesign('c', canonical));
  });
});

describe('units asked for together', () => {
  const third: AssignedDesignUnit = { ...canonical, unitId: 'unit-3' };
  const { design, ...bound } = canonicalBody;
  const together = {
    designs: [design, { id: custom.unitRef }],
    units: [
      { ...bound, unitId: canonical.unitId, design: 0 },
      { ...bound, unitId: custom.unitId, unitSource: 'custom', design: 1 },
      { ...bound, unitId: third.unitId, design: 0 },
    ],
  };
  const ask = () =>
    Promise.all(
      [canonical, custom, third].map((unit) => fetchAssignedDesign('c', unit)),
    );
  /** The first request gets `first`; a unit asked alone gets its own answer. */
  function thenAlone(first: () => Promise<unknown>): jest.Mock {
    const fetchMock = jest.fn((url: string, init: RequestInit) => {
      if (init.method === 'POST') return first();
      const custom3 = url.includes('custom-abc');
      return Promise.resolve({
        status: 200,
        json: async () =>
          custom3
            ? { ...bound, unitSource: 'custom', design: { id: 'custom-abc' } }
            : canonicalBody,
      });
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    return fetchMock;
  }

  it('sends one request, with every identity and the reader header', async () => {
    const fetchMock = respond(200, together);
    const answers = await ask();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/campaigns/c/assigned-design');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      [LIFECYCLE_RULES_REQUEST_HEADER]: expect.any(String),
    });
    expect(JSON.parse(init.body as string)).toEqual({
      units: [canonical, { ...custom, sourceVersion: '3' }, third],
    });
    expect(answers).toEqual([
      canonicalBody,
      { ...bound, unitSource: 'custom', design: { id: custom.unitRef } },
      canonicalBody,
    ]);
  });

  it('gives each unit a design of its own, as one asked alone gets', async () => {
    respond(200, together);
    const [first, , last] = await ask();
    if (first.kind !== 'bound' || last.kind !== 'bound')
      throw new Error('expected designs');
    expect(last.design).toEqual(first.design);
    (first.design as { tonnage: number }).tonnage = 1;
    expect(last.design).toMatchObject({ tonnage: 100 });
  });

  it('keeps campaigns apart', async () => {
    const fetchMock = respond(200, canonicalBody);
    await Promise.all([
      fetchAssignedDesign('a', canonical),
      fetchAssignedDesign('b', canonical),
    ]);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      expect.stringContaining('/campaigns/a/assigned-design?'),
      expect.stringContaining('/campaigns/b/assigned-design?'),
    ]);
  });

  it.each([
    ['a refusal', { unitId: custom.unitId, kind: 'refused', message: 'no' }],
    ['a design number that is not there', { ...together.units[1], design: 2 }],
    ['a design of another unit', { ...together.units[1], design: 0 }],
    ['a missing digest', { ...together.units[1], digest: undefined }],
    ['an answer for another unit', { ...together.units[1], unitId: 'x' }],
    ['null', null],
  ])('refuses only the unit that gets %s', async (_label, bad) => {
    const fetchMock = respond(200, {
      ...together,
      units: [together.units[0], bad, together.units[2]],
    });
    const [first, second, last] = await ask();
    expect([first, last]).toEqual([canonicalBody, canonicalBody]);
    expectRefused(second);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([403, 404, 422, 426])(
    'refuses every unit on a campaign refusal (%i), without asking again',
    async (status) => {
      const fetchMock = respond(status, {
        kind: 'refused',
        message: 'solo only',
      });
      for (const answer of await ask())
        expect(answer).toEqual({ kind: 'refused', message: 'solo only' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ['cut off before the answer', () => Promise.reject(new Error('reset'))],
    [
      'cut off inside the answer',
      async () => ({
        status: 200,
        json: () => Promise.reject(new SyntaxError('Unexpected end')),
      }),
    ],
    [
      'answered with a server error',
      async () => ({
        status: 500,
        json: async () => ({ kind: 'refused', message: 'could not be read' }),
      }),
    ],
    [
      'too large for the server',
      async () => ({
        status: 413,
        json: async () => ({ error: 'Body exceeded 1mb limit' }),
      }),
    ],
    [
      "refused by the home door's own page",
      async () => ({
        status: 403,
        json: async () => JSON.parse('<!doctype html><h1>Not Available Here'),
      }),
    ],
    ...[401, 403, 405].map((status): [string, () => Promise<unknown>] => [
      `refused with ${status} by something other than this route`,
      async () => ({ status, json: async () => ({ error: 'Forbidden' }) }),
    ]),
    [
      'short of an answer',
      async () => ({
        status: 200,
        json: async () => ({ ...together, units: together.units.slice(1) }),
      }),
    ],
  ])('asks for each unit alone when the request is %s', async (_l, first) => {
    const fetchMock = thenAlone(first);
    expect((await ask()).map(({ kind }) => kind)).toEqual([
      'bound',
      'bound',
      'bound',
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('asks for each unit alone on a page opened through the home door', async () => {
    document.cookie = 'mekstation_door=1; Path=/';
    try {
      const fetchMock = thenAlone(() => Promise.reject(new Error('refused')));
      for (const answer of await ask()) expect(answer.kind).toBe('bound');
      expect(fetchMock.mock.calls.map(([, init]) => init.method)).toEqual([
        'GET',
        'GET',
        'GET',
      ]);
    } finally {
      document.cookie = 'mekstation_door=; Max-Age=0; Path=/';
    }
  });
});
