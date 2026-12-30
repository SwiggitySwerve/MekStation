import { act, renderHook } from '@testing-library/react';

import type { GmRewindPreviewOutcome } from '@/components/multiplayer/gmRewindPreviewPhrasing';
import type { GmRewindHeadOutcome } from '@/lib/multiplayer/client/readGmRewindHead';

import { readGmRewindHead } from '@/lib/multiplayer/client/readGmRewindHead';
import { useGmRewindProducers } from '@/pages-modules/multiplayer/useGmRewindProducers';
import { GamePhase } from '@/types/gameplay/GameSessionInterfaces';

/**
 * WHY the adapter is wrapped rather than replaced: every other row here
 * drives the REAL adapter over a faked `global.fetch`, so the only head it
 * can produce is one that already passed the adapter's 64-hex digest
 * check. The producer's own refusal - a head outcome carrying no digest,
 * or an empty one - is reachable only by handing the producer that
 * outcome, so the spy delegates to the real implementation and one row
 * overrides a single call.
 */
jest.mock('@/lib/multiplayer/client/readGmRewindHead', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/multiplayer/client/readGmRewindHead')
  >('@/lib/multiplayer/client/readGmRewindHead');
  return { readGmRewindHead: jest.fn(actual.readGmRewindHead) };
});

const HEAD = { branchId: 'main-after-rewind', revision: 17, generation: 4 };
const HEAD_DIGEST =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const point = (revision: number, orderFirstRevision: number) => ({
  revision,
  orderFirstRevision,
  turn: 2,
  phase: GamePhase.Movement,
});
/** The order after 14 is the newest: it ends at the head, 17. */
const POINTS = [point(9, 5), point(14, 10)];
const EXPECTED_BODY = {
  targetRevision: 14,
  expectedBranchId: 'main-after-rewind',
  expectedRevision: 17,
  expectedDigest: HEAD_DIGEST,
  expectedGeneration: 4,
};
const PREVIEW_ANSWER: GmRewindPreviewOutcome = {
  kind: 'preview',
  matchId: 'match-1',
  targetRevision: 14,
  priorHead: {
    branchId: 'main-after-rewind',
    revision: 17,
    effectiveGeneration: 4,
  },
  changedViewerIds: ['pid_host', 'pid_guest'],
  entries: [],
};
const COMMITTED = {
  kind: 'committed',
  matchId: 'match-1',
  activatedBranchId: 'candidate-1',
  priorBranchId: 'main-after-rewind',
  effectiveGeneration: 5,
  invalidations: [],
} as const;
const ORIGINAL_FETCH = global.fetch;

function mockFetch(
  status = 200,
  head: typeof HEAD | null = HEAD,
  rewindPoints = POINTS,
  answer:
    | GmRewindPreviewOutcome
    | Promise<GmRewindPreviewOutcome> = PREVIEW_ANSWER,
) {
  const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === '/api/matches/match-1/head') {
      return {
        status,
        json: async () =>
          head === null
            ? { error: 'no head' }
            : {
                branchId: head.branchId,
                revision: head.revision,
                effectiveGeneration: head.generation,
                digest: HEAD_DIGEST,
                rewindPoints,
              },
      } as Response;
    }
    return {
      status: 200,
      json: async () => (url.endsWith('/rewind-preview') ? answer : COMMITTED),
    } as Response;
  });
  global.fetch = fetchMock as typeof fetch;
  return fetchMock;
}

/**
 * A head with a missing (`undefined`) or empty digest must be refused, never
 * posted.
 */
function headOutcomeWithDigest(
  digest: string | undefined,
): GmRewindHeadOutcome {
  const head = digest === undefined ? { ...HEAD } : { ...HEAD, digest };
  return {
    kind: 'head',
    head,
    rewindPoints: POINTS,
  } as unknown as GmRewindHeadOutcome;
}

function mountHook(
  matchId: string | null = 'match-1',
  wireToken: string | null = 'wire-token',
) {
  return renderHook(() => useGmRewindProducers({ matchId, wireToken }));
}

afterEach(() => {
  global.fetch = ORIGINAL_FETCH;
});

describe('useGmRewindProducers', () => {
  it('posts the server head and its digest, returning the preview outcome', async () => {
    const fetchMock = mockFetch();
    const { result } = mountHook();

    await act(async () => {
      await expect(result.current.onPreviewRewind()).resolves.toStrictEqual(
        PREVIEW_ANSWER,
      );
    });

    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/matches/match-1/rewind-preview',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer wire-token',
        },
        body: JSON.stringify(EXPECTED_BODY),
      },
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/matches/match-1/head', {
      method: 'GET',
      headers: { Authorization: 'Bearer wire-token' },
    });
  });

  it.each([
    ['unavailable', 503, HEAD],
    ['no-head', 404, null],
  ] as const)(
    'does not post when the head is %s',
    async (_kind, status, head) => {
      const fetchMock = mockFetch(status, head);
      const { result } = mountHook();

      await act(async () => {
        await expect(result.current.onPreviewRewind()).resolves.toStrictEqual({
          kind: 'unavailable',
        });
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith('/api/matches/match-1/head', {
        method: 'GET',
        headers: { Authorization: 'Bearer wire-token' },
      });
    },
  );

  it('says there is nothing to take back when no whole order lies before the head', async () => {
    const fetchMock = mockFetch(200, HEAD, []);
    const { result } = mountHook();

    await act(async () => {
      await expect(result.current.onPreviewRewind()).resolves.toMatchObject({
        kind: 'refused',
        reason: 'rewind-target-above-head',
      });
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('lists the points and confirms the one the GM chose', async () => {
    const fetchMock = mockFetch(200, HEAD, POINTS, {
      ...PREVIEW_ANSWER,
      targetRevision: 9,
    });
    const { result } = mountHook();
    await act(async () => {
      await result.current.onPreviewRewind(9);
    });
    expect(result.current.rewindPoints).toEqual(POINTS);
    await act(async () => {
      await result.current.onConfirmRewind();
    });
    const chosen = JSON.stringify({ ...EXPECTED_BODY, targetRevision: 9 });
    expect(fetchMock.mock.calls.slice(1)).toEqual([
      [
        '/api/matches/match-1/rewind-preview',
        expect.objectContaining({ body: chosen }),
      ],
      [
        '/api/matches/match-1/rewind-commit',
        expect.objectContaining({ body: chosen }),
      ],
    ]);
  });

  it.each([
    { ...PREVIEW_ANSWER, targetRevision: 9 },
    {
      ...PREVIEW_ANSWER,
      priorHead: { ...PREVIEW_ANSWER.priorHead, revision: 18 },
    },
    { kind: 'refused', reason: 'STALE_REVISION', detail: 'moved' },
  ] as const)(
    'does not arm a mismatched or refused preview %j',
    async (answer) => {
      const fetchMock = mockFetch(200, HEAD, POINTS, answer);
      const { result } = mountHook();
      await act(async () => {
        const preview = await result.current.onPreviewRewind();
        expect(preview.kind).toBe(
          answer.kind === 'refused' ? 'refused' : 'unavailable',
        );
        await expect(result.current.onConfirmRewind()).rejects.toHaveProperty(
          'name',
          'GmCombatRewindNotSentError',
        );
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );

  it('does not commit while waiting or let a late preview replace the newer choice', async () => {
    let reply!: (answer: GmRewindPreviewOutcome) => void;
    const promise = new Promise<GmRewindPreviewOutcome>((resolve) => {
      reply = resolve;
    });
    const first = mockFetch(200, HEAD, POINTS, promise);
    const { result } = mountHook();
    let pending!: Promise<GmRewindPreviewOutcome>;
    await act(async () => {
      pending = result.current.onPreviewRewind();
    });
    expect(first).toHaveBeenCalledTimes(2);
    await expect(result.current.onConfirmRewind()).rejects.toHaveProperty(
      'name',
      'GmCombatRewindNotSentError',
    );
    const second = mockFetch(200, HEAD, POINTS, {
      ...PREVIEW_ANSWER,
      targetRevision: 9,
    });
    await act(async () => {
      await result.current.onPreviewRewind(9);
      reply(PREVIEW_ANSWER);
      await expect(pending).resolves.toEqual({ kind: 'unavailable' });
      await result.current.onConfirmRewind();
    });
    expect(second).toHaveBeenLastCalledWith(
      '/api/matches/match-1/rewind-commit',
      expect.objectContaining({
        body: JSON.stringify({ ...EXPECTED_BODY, targetRevision: 9 }),
      }),
    );
  });

  it('sends the private reason with the commit alone', async () => {
    const fetchMock = mockFetch();
    const { result } = mountHook();
    await act(async () => {
      await result.current.onPreviewRewind();
      await result.current.onConfirmRewind(' wrong hex ');
    });
    const bodies = fetchMock.mock.calls
      .slice(1)
      .map((call) => (call as unknown as [string, RequestInit])[1].body);
    expect(bodies).toEqual([
      JSON.stringify(EXPECTED_BODY),
      JSON.stringify({ ...EXPECTED_BODY, reason: 'wrong hex' }),
    ]);
  });

  it('confirms the saved head without reading the changed server head again', async () => {
    const fetchMock = mockFetch();
    const { result } = mountHook();
    await act(async () => {
      await result.current.onPreviewRewind();
    });
    const nextFetch = mockFetch(200, {
      branchId: 'later-head',
      revision: 21,
      generation: 5,
    });
    await act(async () => {
      await expect(result.current.onConfirmRewind()).resolves.toStrictEqual(
        COMMITTED,
      );
    });

    expect(nextFetch).toHaveBeenCalledTimes(1);
    expect(nextFetch).toHaveBeenCalledWith(
      '/api/matches/match-1/rewind-commit',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer wire-token',
        },
        body: JSON.stringify(EXPECTED_BODY),
      },
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    [null, 'wire-token'],
    ['match-1', null],
  ])(
    'answers unavailable without fetching when identity is %s / %s',
    async (matchId, wireToken) => {
      const fetchMock = mockFetch();
      const { result } = mountHook(matchId, wireToken);
      await act(async () => {
        await expect(result.current.onPreviewRewind()).resolves.toStrictEqual({
          kind: 'unavailable',
        });
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['absent', undefined],
    ['empty', ''],
  ])(
    'posts nothing when the head outcome carries an %s digest',
    async (_shape, digest) => {
      const fetchMock = mockFetch();
      jest
        .mocked(readGmRewindHead)
        .mockResolvedValueOnce(headOutcomeWithDigest(digest));
      const { result } = mountHook();

      await act(async () => {
        await expect(result.current.onPreviewRewind()).resolves.toStrictEqual({
          kind: 'unavailable',
        });
      });

      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});
