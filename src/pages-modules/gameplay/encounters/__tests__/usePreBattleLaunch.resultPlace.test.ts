import '@/lib/p2p/localBattleHost';
import { act, renderHook } from '@testing-library/react';

import type { IForce } from '@/types/force';

import {
  usePreBattleLaunch,
  type IPreBattleLaunchOptions,
} from '../usePreBattleLaunch';

const mockPrepare = jest.fn();
const mockCheck = jest.fn();
const mockOpen = jest.fn();
jest.mock('../prepareEncounterBattle', () => ({
  prepareEncounterBattle: (...args: unknown[]) => mockPrepare(...args),
}));
jest.mock('../preBattleLaunchCommit', () => ({
  createBattleLaunchCommit: () => mockOpen,
}));
jest.mock('@/lib/encounters/playRunsInWorker', () => ({
  playBattleInWorker: async () => ({ id: 'battle' }),
}));
jest.mock('@/stores/campaign/campaignResultKeeping', () => ({
  whyResultHasNoPlace: () => mockCheck(),
}));

const force = (id: string) => ({ id, name: id, assignments: [] }) as never;

function launchOf(encounterId: string) {
  return {
    playerForce: force(`player-${encounterId}`) as IForce,
    opponentForce: force(`opponent-${encounterId}`) as IForce,
    mapConfig: undefined,
    linkage: { campaignId: 'campaign', encounterId, contractId: 'contract' },
    pilots: [],
    router: { push: jest.fn() } as never,
    setSession: jest.fn(),
    setInteractiveSession: jest.fn(),
    setSpectatorMode: jest.fn(),
    setIsResolving: jest.fn(),
    showToast: jest.fn(),
  } satisfies IPreBattleLaunchOptions;
}

/** A check that lasts until the returned function is called. */
function slowCheck(): (refusal: string | null) => void {
  let answer: (refusal: string | null) => void = () => undefined;
  mockCheck.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  return (refusal) => answer(refusal);
}

beforeEach(() => {
  mockPrepare.mockReset().mockRejectedValue(new Error('stop here'));
  mockCheck.mockReset().mockResolvedValue(null);
  mockOpen.mockReset();
});

describe('a campaign battle and the place for its result', () => {
  it.each(['auto', 'interactive', 'spectator'] as const)(
    'does not start (%s) when no place could take the result',
    async (mode) => {
      mockCheck.mockResolvedValue('No room');
      const options = launchOf('a');
      const { result } = renderHook(() => usePreBattleLaunch(options));
      await act(() => result.current(mode));
      expect(mockPrepare).not.toHaveBeenCalled();
      expect(options.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'No room' }),
      );
    },
  );

  it('starts once when there is room, whatever is clicked meanwhile', async () => {
    const answer = slowCheck();
    const options = launchOf('a');
    const { result } = renderHook(() => usePreBattleLaunch(options));
    await act(async () => {
      const clicks = [
        result.current('interactive'),
        result.current('interactive'),
      ];
      answer(null);
      await Promise.all(clicks);
    });
    expect(mockPrepare).toHaveBeenCalledTimes(1);
  });

  it.each(['auto', 'interactive'] as const)(
    'does not start (%s) once the page was left during the check',
    async (mode) => {
      const answer = slowCheck();
      const options = launchOf('a');
      const { result, unmount } = renderHook(() => usePreBattleLaunch(options));
      const run = result.current(mode);
      unmount();
      answer(null);
      await run;
      expect(mockPrepare).not.toHaveBeenCalled();
    },
  );

  it('does not start the encounter that is shown when the check ends', async () => {
    const answer = slowCheck();
    const { result, rerender } = renderHook(usePreBattleLaunch, {
      initialProps: launchOf('a') as IPreBattleLaunchOptions,
    });
    let run: Promise<void> = Promise.resolve();
    act(() => {
      run = result.current('interactive');
    });
    rerender(launchOf('b'));
    await act(async () => {
      answer(null);
      await run;
    });
    expect(mockPrepare).not.toHaveBeenCalled();
  });

  it('frees the page when the check itself fails', async () => {
    mockCheck.mockRejectedValue(new Error('broken'));
    const options = launchOf('a');
    const { result } = renderHook(() => usePreBattleLaunch(options));
    await act(async () => {
      await expect(result.current('interactive')).rejects.toThrow('broken');
    });
    expect(options.setIsResolving).toHaveBeenLastCalledWith(false);
  });

  it('asks again for another encounter, not for a battle that started', async () => {
    mockPrepare.mockResolvedValue({ prepared: {}, engineConfig: {} });
    mockOpen.mockRejectedValue(new Error('not opened'));
    const { result, rerender } = renderHook(usePreBattleLaunch, {
      initialProps: launchOf('a') as IPreBattleLaunchOptions,
    });
    await act(() => result.current('auto'));
    await act(() => result.current('auto'));
    expect(mockOpen).toHaveBeenCalledTimes(2);
    expect(mockCheck).toHaveBeenCalledTimes(1);

    rerender(launchOf('b'));
    await act(() => result.current('auto'));
    expect(mockCheck).toHaveBeenCalledTimes(2);
  });
});
