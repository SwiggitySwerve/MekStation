/**
 * The browser reader for one assigned design copy. Only an explicit
 * `unbound` answer lets a caller fall back to legacy resolution; every
 * other failure, including a payload this client does not understand,
 * is a refusal.
 *
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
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

describe('browser safety', () => {
  it('loads with SQLite unavailable', () => {
    jest.isolateModules(() => {
      jest.doMock('better-sqlite3', () => {
        throw new Error('better-sqlite3 imported by a browser module');
      });
      jest.doMock('@/services/persistence/SQLiteService', () => {
        throw new Error('SQLiteService imported by a browser module');
      });
      expect(
        (
          jest.requireActual('../fetchAssignedDesign') as {
            fetchAssignedDesign: unknown;
          }
        ).fetchAssignedDesign,
      ).toEqual(expect.any(Function));
    });
  });
});
