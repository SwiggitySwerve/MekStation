import { act, renderHook } from '@testing-library/react';

import { readCampaignLaunchHead } from '@/lib/campaign/encounter/readCampaignLaunchHead';

import { useReadinessAuthority } from '../useReadinessAuthority';

jest.mock('@/lib/campaign/encounter/readCampaignLaunchHead', () => ({
  readCampaignLaunchHead: jest.fn(),
}));
const readHead = jest.mocked(readCampaignLaunchHead);
type HeadRead = Awaited<ReturnType<typeof readCampaignLaunchHead>>;

/**
 * Hand the next read a promise the test settles inside act(). A waitFor would
 * race its 1000 ms clock against React's setTimeout hops, and a stalled CI
 * worker loses that race with the hook still correct.
 */
function nextRead(): (head: HeadRead) => Promise<void> {
  let resolve: ((head: HeadRead) => void) | undefined;
  readHead.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  return (head) => act(async () => resolve?.(head));
}

describe('useReadinessAuthority', () => {
  beforeEach(() => readHead.mockReset());

  it('uses snapshot authority when an older successful reader result omits the field', async () => {
    const settle = nextRead();
    const { result } = renderHook(() => useReadinessAuthority('campaign-1'));
    expect(result.current.kind).toBe('loading');
    await settle({ kind: 'no-authoritative-stream' });
    expect(result.current).toEqual({ kind: 'snapshot' });
  });

  it('settles a failed read as unavailable instead of leaving readiness loading', async () => {
    const settle = nextRead();
    const { result } = renderHook(() => useReadinessAuthority('campaign-1'));
    expect(result.current.kind).toBe('loading');
    await settle({ kind: 'unavailable', reason: 'Network failure' });
    expect(result.current).toEqual({
      kind: 'blocked',
      reason: 'Readiness authority is unavailable.',
    });
  });

  it('never carries another campaign’s journal status into a replacement', async () => {
    const settleFirst = nextRead();
    const { result, rerender } = renderHook(
      ({ id }) => useReadinessAuthority(id),
      { initialProps: { id: 'campaign-1' } },
    );
    await settleFirst({
      kind: 'head',
      branchId: 'root',
      revision: 1,
      effectiveGeneration: 0,
      readinessAuthority: { kind: 'journal', units: { 'unit-1': 'destroyed' } },
    });
    expect(result.current.kind).toBe('journal');
    const settleSecond = nextRead();
    rerender({ id: 'campaign-2' });
    expect(result.current.kind).toBe('loading');
    await settleSecond({ kind: 'no-authoritative-stream' });
    expect(result.current.kind).toBe('snapshot');
  });

  it('ignores a response after unmount', async () => {
    let resolve:
      | ((value: Awaited<ReturnType<typeof readCampaignLaunchHead>>) => void)
      | undefined;
    readHead.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const { result, unmount } = renderHook(() =>
      useReadinessAuthority('campaign-1'),
    );
    unmount();
    await act(async () => resolve?.({ kind: 'no-authoritative-stream' }));
    expect(result.current.kind).toBe('loading');
  });
});
