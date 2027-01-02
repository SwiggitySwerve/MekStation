import type { NextRouter } from 'next/router';

import '@/lib/p2p/localBattleHost';
import { act, renderHook, waitFor } from '@testing-library/react';

import type { IAdaptedUnit } from '@/engine/types';
import type { IWeapon } from '@/simulation/ai/types';
import type { IEncounter } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type {
  ISkirmishLaunchConfig,
  ISkirmishUnitSelection,
} from '@/utils/gameplay/preBattleSessionBuilder';

import { usePreBattleLaunch } from '@/pages-modules/gameplay/encounters/usePreBattleLaunch';

const mockCompleteEncounterSession = jest.fn();
const mockPreparedBattleData = jest.fn();
jest.mock('@/lib/battle-session/preBattleSessionBuilder', () => ({
  getAssignedUnitIds: () => ['unit'],
  buildPreparedBattleData: () => mockPreparedBattleData(),
}));
const mockLinkEncounterSession = jest.fn();
jest.mock('@/services/encounter/encounterLifecycleClient', () => ({
  linkEncounterSession: (session: unknown, options: unknown) =>
    mockLinkEncounterSession(session, options),
  completeEncounterSession: (session: unknown) =>
    mockCompleteEncounterSession(session),
}));

const mockAdaptUnit = jest.fn();
jest.mock('@/engine/adapters/CompendiumAdapter', () => ({
  adaptUnit: (unitRef: string, options: unknown) =>
    mockAdaptUnit(unitRef, options),
}));

const mockPersistInteractiveLaunchRecoveryLog = jest.fn();
jest.mock('@/engine/InteractiveSession.persistence', () => ({
  persistInteractiveLaunchRecoveryLog: (session: unknown, ...rest: unknown[]) =>
    mockPersistInteractiveLaunchRecoveryLog(session, ...rest),
}));

import { usePreBattleSkirmish } from '@/pages-modules/gameplay/encounters/usePreBattleSkirmish';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
} from '@/types/encounter';
import { Facing, GameSide, LockState, MovementType } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { SANDBOX_ONLY } from '@/utils/gameplay/rectangleDoors';

const LONG_BOARD = {
  name: 'Long',
  radius: 19,
  halfWidth: 11,
  width: 23,
  height: 39,
  hexesOutside: 0,
  hexes: [],
  leftOut: [],
  simplified: [],
};

function makeWeapon(id: string): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 6,
    mediumRange: 12,
    longRange: 20,
    heat: 3,
    damage: 5,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function makeAdaptedUnit(id: string, side: GameSide): IAdaptedUnit {
  const structure = {
    head: 3,
    center_torso: 21,
    left_torso: 14,
    right_torso: 14,
    left_arm: 11,
    right_arm: 11,
    left_leg: 14,
    right_leg: 14,
  };
  return {
    id,
    side,
    position: side === GameSide.Player ? { q: 0, r: -2 } : { q: 0, r: 2 },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 9,
      center_torso: 31,
      left_torso: 22,
      right_torso: 22,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
    structure,
    startingInternalStructure: structure,
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [makeWeapon(`${id}-medium-laser`)],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
    tonnage: 65,
  };
}

function makeSelection(unitId: string): ISkirmishUnitSelection {
  return {
    unitId,
    designation: unitId,
    tonnage: 65,
    bv: 1500,
    pilot: {
      pilotId: `${unitId}-pilot`,
      callsign: `${unitId}-pilot`,
      gunnery: 4,
      piloting: 5,
    },
  };
}

function makeConfig(): ISkirmishLaunchConfig {
  return {
    encounterId: 'enc-skirmish',
    mapRadius: 5,
    terrainPreset: TerrainPreset.Clear,
    player: { units: [makeSelection('atlas-as7-d')] },
    opponent: { units: [makeSelection('marauder-mad-3r')] },
    turnLimit: 30,
  };
}

function makeEncounter(): IEncounter {
  return {
    id: 'enc-skirmish',
    name: 'Recovery Skirmish',
    status: EncounterStatus.Ready,
    mapConfig: {
      radius: 5,
      terrain: TerrainPreset.Clear,
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
    },
    victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
    optionalRules: [],
    createdAt: '2026-06-21T00:00:00.000Z',
    updatedAt: '2026-06-21T00:00:00.000Z',
  };
}

describe('usePreBattleSkirmish recovery persistence', () => {
  beforeEach(() => {
    mockLinkEncounterSession.mockReset().mockResolvedValue(undefined);
    mockAdaptUnit.mockImplementation(
      async (
        unitRef: string,
        options: { side: GameSide } = { side: GameSide.Player },
      ) => makeAdaptedUnit(unitRef, options.side),
    );
    mockPersistInteractiveLaunchRecoveryLog.mockReset();
  });

  it('refuses a launch that leaves a unit without a place to start', async () => {
    mockAdaptUnit.mockImplementation(
      async (unitRef: string, options: { side: GameSide }) => ({
        ...makeAdaptedUnit(unitRef, options.side),
        ...(unitRef === 'boat' && {
          unitType: UnitType.VEHICLE,
          movementMode: 'naval',
          vehicleInit: {
            motionType: GroundMotionType.NAVAL,
            originalCruiseMP: 4,
            armor: {},
            structure: {},
          },
        }),
      }),
    );
    const showToast = jest.fn();
    const push = jest.fn();
    const { result } = renderHook(() =>
      usePreBattleSkirmish({
        encounter: makeEncounter(),
        router: { push } as unknown as NextRouter,
        setInteractiveSession: jest.fn(),
        showToast,
      }),
    );

    await act(() =>
      result.current.launchSkirmish({
        ...makeConfig(),
        player: { units: [makeSelection('boat')] },
      }),
    );

    expect(showToast).toHaveBeenCalledWith({
      message:
        'boat needs water, and your side of this map has none free. Choose another map or unit.',
      variant: 'error',
    });
    expect(mockPersistInteractiveLaunchRecoveryLog).not.toHaveBeenCalled();
    expect(mockLinkEncounterSession).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<IEncounter['mapConfig']>, string]>([
    [
      'whose stored board cannot be used',
      { boardError: 'The board cannot be used (test).' },
      'The board cannot be used (test).',
    ],
    ['on a long map', { radius: 19, board: LONG_BOARD }, SANDBOX_ONLY],
    [
      'on a wide map',
      { radius: 10, board: { ...LONG_BOARD, radius: 10, halfWidth: 20 } },
      SANDBOX_ONLY,
    ],
    [
      'on a great wide map, which has the radius of Medium',
      { radius: 12, board: { ...LONG_BOARD, radius: 12, halfWidth: 30 } },
      SANDBOX_ONLY,
    ],
  ])('refuses a launch %s', async (_name, mapConfig, message) => {
    const showToast = jest.fn();
    const push = jest.fn();
    const encounter = makeEncounter();
    const { result } = renderHook(() =>
      usePreBattleSkirmish({
        encounter: {
          ...encounter,
          mapConfig: {
            ...encounter.mapConfig,
            ...mapConfig,
          },
        },
        router: { push } as unknown as NextRouter,
        setInteractiveSession: jest.fn(),
        showToast,
      }),
    );

    await act(() => result.current.launchSkirmish(makeConfig()));

    expect(showToast).toHaveBeenCalledWith({ message, variant: 'error' });
    expect(mockLinkEncounterSession).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it('guards skirmish preparation and pending navigation against repeat launches', async () => {
    let finishNavigation!: (value: boolean) => void;
    const push = jest.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finishNavigation = resolve;
        }),
    );
    const setInteractiveSession = jest.fn();
    const { result, rerender } = renderHook(() =>
      usePreBattleSkirmish({
        encounter: makeEncounter(),
        router: { push } as unknown as NextRouter,
        setInteractiveSession,
        showToast: jest.fn(),
      }),
    );
    let pending!: Promise<void>;
    await act(async () => {
      pending = result.current.launchSkirmish(makeConfig());
      void result.current.launchSkirmish(makeConfig());
    });
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    rerender();
    await act(async () => {
      void result.current.launchSkirmish(makeConfig());
    });
    expect(result.current.isLaunching).toBe(true);
    expect(mockLinkEncounterSession).toHaveBeenCalledTimes(1);
    expect(setInteractiveSession).toHaveBeenCalledTimes(1);
    await act(async () => {
      finishNavigation(true);
      await pending;
    });
    expect(result.current.isLaunching).toBe(false);
  });

  it.each(['cancelled', 'rejected'] as const)(
    'reports %s skirmish navigation and allows retry',
    async (failure) => {
      const push = jest.fn().mockResolvedValue(true);
      if (failure === 'cancelled') push.mockResolvedValueOnce(false);
      else push.mockRejectedValueOnce(new Error('Navigation refused'));
      const showToast = jest.fn();
      const { result } = renderHook(() =>
        usePreBattleSkirmish({
          encounter: makeEncounter(),
          router: { push } as unknown as NextRouter,
          setInteractiveSession: jest.fn(),
          showToast,
        }),
      );
      await act(async () => result.current.launchSkirmish(makeConfig()));
      expect(showToast).toHaveBeenLastCalledWith({
        message:
          failure === 'cancelled'
            ? 'Failed to launch skirmish'
            : 'Navigation refused',
        variant: 'error',
      });
      expect(result.current.isLaunching).toBe(false);
      await act(async () => result.current.launchSkirmish(makeConfig()));
      expect(push).toHaveBeenCalledTimes(2);
    },
  );

  describe('leaving a skirmish that is being launched', () => {
    /** Holds one step of the launch, and goes away or stays meanwhile. */
    async function leaveDuring(
      step: 'prepare' | 'store' | 'link',
      how: string,
    ) {
      const answer = Promise.withResolvers<void>();
      if (step === 'link')
        mockLinkEncounterSession.mockReturnValueOnce(answer.promise);
      else if (step === 'store')
        mockPersistInteractiveLaunchRecoveryLog.mockReturnValueOnce(
          answer.promise,
        );
      else
        mockAdaptUnit.mockImplementationOnce(
          async (unitRef: string, { side }: { side: GameSide }) => {
            await answer.promise;
            return makeAdaptedUnit(unitRef, side);
          },
        );
      const push = jest.fn(async () => true);
      const setInteractiveSession = jest.fn();
      const showToast = jest.fn();
      const encounter = makeEncounter();
      const { result, rerender, unmount } = renderHook(
        (shown: IEncounter) =>
          usePreBattleSkirmish({
            encounter: shown,
            router: { push } as unknown as NextRouter,
            setInteractiveSession,
            showToast,
          }),
        { initialProps: encounter },
      );
      let launch!: Promise<void>;
      await act(async () => {
        launch = result.current.launchSkirmish(makeConfig());
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(result.current.isLaunching).toBe(true);
      expect(push).not.toHaveBeenCalled();
      if (how === 'closes') unmount();
      else rerender({ ...encounter, ...(how === 'stays' ? {} : { id: 'b' }) });
      const end = (settle: () => void) =>
        act(async () => {
          settle();
          await launch;
        });
      return { answer, end, push, result, setInteractiveSession, showToast };
    }

    it.each([
      ['prepare', 'stays', 1],
      ['store', 'stays', 1],
      ['link', 'stays', 1],
      ['prepare', 'closes', 0],
      ['store', 'closes', 1],
      ['link', 'closes', 1],
      ['prepare', 'shows another encounter', 0],
      ['store', 'shows another encounter', 1],
      ['link', 'shows another encounter', 1],
    ] as const)(
      'during the %s, when the page %s',
      async (step, how, stored) => {
        const skirmish = await leaveDuring(step, how);
        await skirmish.end(skirmish.answer.resolve);
        const opened = how === 'stays' ? 1 : 0;
        expect(mockPersistInteractiveLaunchRecoveryLog).toHaveBeenCalledTimes(
          stored,
        );
        expect(mockLinkEncounterSession).toHaveBeenCalledTimes(stored);
        expect(skirmish.setInteractiveSession).toHaveBeenCalledTimes(opened);
        expect(skirmish.showToast).toHaveBeenCalledTimes(opened);
        expect(skirmish.push).toHaveBeenCalledTimes(opened);
        if (how !== 'closes')
          expect(skirmish.result.current.isLaunching).toBe(false);
      },
    );

    it.each([
      ['stays', 1],
      ['shows another encounter', 0],
    ] as const)('and failing, when the page %s', async (how, toasts) => {
      const skirmish = await leaveDuring('link', how);
      await skirmish.end(() => skirmish.answer.reject(new Error('Lost')));
      expect(skirmish.showToast).toHaveBeenCalledTimes(toasts);
      expect(skirmish.push).not.toHaveBeenCalled();
    });
  });

  it('persists the launch recovery log before navigating to the game page', async () => {
    const calls: string[] = [];
    mockPersistInteractiveLaunchRecoveryLog.mockImplementation(async () => {
      calls.push('persist');
    });
    mockLinkEncounterSession.mockImplementation(async () => calls.push('link'));
    const router = {
      push: jest.fn((path: string) => {
        calls.push('push');
        return Promise.resolve(path);
      }),
    } as unknown as NextRouter;
    const setInteractiveSession = jest.fn(() => calls.push('set'));
    const showToast = jest.fn();

    const { result } = renderHook(() =>
      usePreBattleSkirmish({
        encounter: makeEncounter(),
        router,
        setInteractiveSession,
        showToast,
      }),
    );

    await act(async () => {
      await result.current.launchSkirmish(makeConfig());
    });

    expect(setInteractiveSession).toHaveBeenCalledTimes(1);
    expect(mockPersistInteractiveLaunchRecoveryLog).toHaveBeenCalledWith(
      expect.objectContaining({
        id: expect.any(String),
      }),
    );
    expect(router.push).toHaveBeenCalledWith(
      expect.stringMatching(/^\/gameplay\/games\//),
    );
    expect(calls).toEqual(['persist', 'link', 'set', 'push']);
    expect(mockLinkEncounterSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: expect.any(String) }),
      { restart: true },
    );
  });

  it('does not expose or navigate to a skirmish whose recovery log failed', async () => {
    mockPersistInteractiveLaunchRecoveryLog.mockRejectedValue(
      new Error(
        'Unable to create a recoverable game session. Check browser storage and try again.',
      ),
    );
    const router = {
      push: jest.fn(),
    } as unknown as NextRouter;
    const setInteractiveSession = jest.fn();
    const showToast = jest.fn();

    const { result } = renderHook(() =>
      usePreBattleSkirmish({
        encounter: makeEncounter(),
        router,
        setInteractiveSession,
        showToast,
      }),
    );

    await act(async () => {
      await result.current.launchSkirmish(makeConfig());
    });

    expect(setInteractiveSession).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith({
      message:
        'Unable to create a recoverable game session. Check browser storage and try again.',
      variant: 'error',
    });
  });
  it('keys adapted construction by the launched roster instance while retaining qualified references', async () => {
    mockAdaptUnit.mockImplementation(
      async (ref: string, options: { side: GameSide }) =>
        makeAdaptedUnit(ref.split(':').at(-1) ?? ref, options.side),
    );
    mockPersistInteractiveLaunchRecoveryLog.mockResolvedValue(undefined);
    const setInteractiveSession = jest.fn();
    const config = makeConfig();
    const mixed = {
      ...config,
      player: {
        units: [
          makeSelection('vehicles:tomahawk-c'),
          makeSelection('aerospace:tomahawk-c'),
        ],
      },
    };
    const router: NextRouter = {
      route: '/',
      pathname: '/',
      query: {},
      asPath: '/',
      basePath: '',
      isFallback: false,
      isReady: true,
      isPreview: false,
      isLocaleDomain: false,
      push: jest.fn().mockResolvedValue(true),
      replace: jest.fn().mockResolvedValue(true),
      reload: jest.fn(),
      back: jest.fn(),
      forward: jest.fn(),
      prefetch: jest.fn().mockResolvedValue(undefined),
      beforePopState: jest.fn(),
      events: { on: jest.fn(), off: jest.fn(), emit: jest.fn() },
    };
    const { result } = renderHook(() =>
      usePreBattleSkirmish({
        encounter: makeEncounter(),
        router,
        setInteractiveSession,
        showToast: jest.fn(),
        seedOverride: 123,
      }),
    );
    await act(async () => {
      await result.current.launchSkirmish(mixed);
    });
    expect(setInteractiveSession).toHaveBeenCalledTimes(1);
    const live = setInteractiveSession.mock.calls[0][0].getSession();
    expect(
      live.units.slice(0, 2).map((u: { unitRef: string }) => u.unitRef),
    ).toEqual(['vehicles:tomahawk-c', 'aerospace:tomahawk-c']);
    for (const unit of live.units)
      expect(live.currentState.units[unit.id].armor).toMatchObject({
        head: 9,
        center_torso: 31,
      });
  });
});

it('does not publish or navigate a skirmish whose encounter link is rejected', async () => {
  mockLinkEncounterSession.mockRejectedValueOnce(
    new Error('Encounter already launched'),
  );
  const router = { push: jest.fn() } as unknown as NextRouter;
  const setInteractiveSession = jest.fn();
  const showToast = jest.fn();
  const { result } = renderHook(() =>
    usePreBattleSkirmish({
      encounter: makeEncounter(),
      router,
      setInteractiveSession,
      showToast,
    }),
  );
  await act(async () => result.current.launchSkirmish(makeConfig()));
  expect(setInteractiveSession).not.toHaveBeenCalled();
  expect(router.push).not.toHaveBeenCalled();
  expect(showToast).toHaveBeenCalledWith({
    message: 'Encounter already launched',
    variant: 'error',
  });
});

describe('S1a force-based launch modes', () => {
  beforeEach(() => {
    mockLinkEncounterSession.mockReset().mockResolvedValue(undefined);
    mockCompleteEncounterSession.mockReset().mockResolvedValue(undefined);
    mockPersistInteractiveLaunchRecoveryLog
      .mockReset()
      .mockResolvedValue(undefined);
    const adapted = [
      makeAdaptedUnit('player', GameSide.Player),
      makeAdaptedUnit('opponent', GameSide.Opponent),
    ];
    mockPreparedBattleData.mockReset().mockResolvedValue({
      playerAdapted: [adapted[0]],
      opponentAdapted: [adapted[1]],
      gameUnits: adapted.map((unit) => ({
        id: unit.id,
        name: unit.id,
        side: unit.side,
        unitRef: unit.id,
        pilotRef: '',
        gunnery: 4,
        piloting: 5,
      })),
    });
  });
  function launchHook() {
    const push = jest.fn().mockResolvedValue(true);
    const router = { push } as unknown as NextRouter;
    const publish = jest.fn();
    const spectator = jest.fn();
    const showToast = jest.fn();
    const setIsResolving = jest.fn();
    const { result, rerender } = renderHook(() =>
      usePreBattleLaunch({
        playerForce: { id: 'player' } as IForce,
        opponentForce: { id: 'opponent' } as IForce,
        mapConfig: makeEncounter().mapConfig,
        gameConfig: {
          mapRadius: 5,
          turnLimit: 1,
          victoryConditions: [],
          optionalRules: [],
        },
        linkage: { encounterId: 'enc-skirmish' },
        pilots: [],
        router,
        setSession: publish,
        setInteractiveSession: publish,
        setSpectatorMode: spectator,
        setIsResolving,
        showToast,
        seedOverride: 42,
      }),
    );
    return {
      result,
      rerender,
      router,
      push,
      publish,
      spectator,
      showToast,
      setIsResolving,
    };
  }
  it.each(['interactive', 'spectator', 'auto'] as const)(
    'guards %s preparation and pending navigation against repeat launches',
    async (mode) => {
      const h = launchHook();
      let finishNavigation!: (value: boolean) => void;
      h.push.mockImplementation(
        () =>
          new Promise<boolean>((resolve) => {
            finishNavigation = resolve;
          }),
      );
      let pending!: Promise<void>;
      await act(async () => {
        pending = h.result.current(mode);
        void h.result.current(mode);
      });
      await waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
      h.rerender();
      await act(async () => {
        void h.result.current(mode);
      });
      expect(mockPreparedBattleData).toHaveBeenCalledTimes(1);
      expect(mockLinkEncounterSession).toHaveBeenCalledTimes(1);
      expect(h.publish.mock.calls.length + h.spectator.mock.calls.length).toBe(
        1,
      );
      expect(h.setIsResolving).not.toHaveBeenCalledWith(false);
      await act(async () => {
        finishNavigation(true);
        await pending;
      });
      expect(h.setIsResolving).toHaveBeenLastCalledWith(false);
    },
  );
  it.each(['interactive', 'spectator', 'auto'] as const)(
    'reports cancelled %s navigation and allows retry',
    async (mode) => {
      const h = launchHook();
      h.push.mockResolvedValueOnce(false);
      await act(async () => h.result.current(mode));
      expect(h.showToast).toHaveBeenLastCalledWith({
        message:
          mode === 'auto'
            ? 'Failed to resolve battle'
            : `Failed to start ${mode} mode`,
        variant: 'error',
      });
      expect(h.setIsResolving).toHaveBeenLastCalledWith(false);
      await act(async () => h.result.current(mode));
      expect(h.push).toHaveBeenCalledTimes(2);
    },
  );
  it('surfaces rejected navigation and permits another force launch', async () => {
    const h = launchHook();
    h.push.mockRejectedValueOnce(new Error('Navigation refused'));
    await act(async () => h.result.current('interactive'));
    expect(h.showToast).toHaveBeenLastCalledWith({
      message: 'Navigation refused',
      variant: 'error',
    });
    expect(h.setIsResolving).toHaveBeenLastCalledWith(false);
    await act(async () => h.result.current('interactive'));
    expect(h.push).toHaveBeenCalledTimes(2);
  });
  it.each(['interactive', 'spectator', 'auto'] as const)(
    'links the actual %s session before publication/navigation',
    async (mode) => {
      const h = launchHook();
      await act(async () => h.result.current(mode));
      const linked = mockLinkEncounterSession.mock.calls[0][0];
      expect(linked.config.encounterId).toBe('enc-skirmish');
      expect(mockLinkEncounterSession).toHaveBeenCalledWith(linked, {
        restart: true,
      });
      expect(h.router.push).toHaveBeenCalledWith(
        `/gameplay/games/${linked.id}${mode === 'spectator' ? '?spectator=1' : ''}`,
      );
      expect(mockLinkEncounterSession.mock.invocationCallOrder[0]).toBeLessThan(
        h.push.mock.invocationCallOrder[0],
      );
      if (mode === 'auto') {
        expect(mockCompleteEncounterSession).toHaveBeenCalledWith(linked);
        expect(
          mockCompleteEncounterSession.mock.invocationCallOrder[0],
        ).toBeLessThan(h.publish.mock.invocationCallOrder[0]);
      } else expect(mockCompleteEncounterSession).not.toHaveBeenCalled();
    },
  );
  it.each([
    ['interactive', undefined],
    ['spectator', true],
    ['auto', undefined],
  ] as const)('stores an %s battle with watched: %s', async (mode, watched) => {
    const stored: { watched?: true } = {};
    mockPersistInteractiveLaunchRecoveryLog.mockImplementation(
      (session, _storage, units, mark) =>
        jest
          .requireActual<
            typeof import('@/engine/InteractiveSession.persistence')
          >('@/engine/InteractiveSession.persistence')
          .persistInteractiveLaunchRecoveryLog(
            session,
            {
              appendEvent: async () => undefined,
              flushPendingWrites: async () => undefined,
              upsertMatchMetadata: async (fields) =>
                Object.assign(stored, fields),
            },
            units,
            mark,
          ),
    );
    const h = launchHook();
    await act(async () => h.result.current(mode));
    expect(stored).toHaveProperty('matchId');
    expect(stored.watched).toBe(watched);
  });
  it.each(['interactive', 'spectator', 'auto'] as const)(
    'does not publish %s after rejected linking',
    async (mode) => {
      mockLinkEncounterSession.mockRejectedValueOnce(
        new Error('Already launched'),
      );
      const h = launchHook();
      await act(async () => h.result.current(mode));
      expect(h.publish).not.toHaveBeenCalled();
      expect(h.spectator).not.toHaveBeenCalled();
      expect(h.router.push).not.toHaveBeenCalled();
      expect(mockCompleteEncounterSession).not.toHaveBeenCalled();
    },
  );
  it('surfaces auto completion failure before publication/navigation', async () => {
    mockCompleteEncounterSession.mockRejectedValueOnce(
      new Error('Completion failed'),
    );
    const h = launchHook();
    await act(async () => h.result.current('auto'));
    expect(h.publish).not.toHaveBeenCalled();
    expect(h.router.push).not.toHaveBeenCalled();
    expect(h.showToast).toHaveBeenCalledWith({
      message: 'Completion failed',
      variant: 'error',
    });
  });
});
