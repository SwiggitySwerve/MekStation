import { act, renderHook } from '@testing-library/react';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IAdaptedUnit } from '@/engine/types';
import type {
  ITacticalCommand,
  ITacticalCommandContext,
} from '@/types/gameplay';

import { createDemoSession } from '@/__fixtures__/gameplay';
import { GameEngine } from '@/engine/GameEngine';
import { ActionLedger } from '@/lib/interventions/ActionLedger';
import { InterventionLedger } from '@/lib/interventions/InterventionLedger';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';

import {
  resolveGameSessionShellMode,
  useGmTacticalInterventionSurface,
} from '../gmTacticalInterventionSurface';

function makeCtx(phase = GamePhase.Movement): ITacticalCommandContext {
  return {
    activeUnitId: 'unit-player-1',
    selectedUnitId: 'unit-player-1',
    targetUnitId: null,
    hoveredHex: null,
    phase,
    canAct: true,
  };
}

/**
 * A live-engine double exposing only the surface's event-backed path:
 * advancePhase appends a PhaseChanged event, getSession reads the result.
 * InteractiveSession has no member that sets a state outside its event log,
 * and every other member the surface reads is recorded in outsideEventLog, so
 * an empty outsideEventLog means the surface applied no state outside events.
 */
function eventBackedEngine(
  members: Pick<InteractiveSession, 'advancePhase' | 'getSession'>,
) {
  const outsideEventLog: PropertyKey[] = [];
  const interactiveSession = new Proxy(members, {
    get(target, key, receiver) {
      if (key !== 'advancePhase' && key !== 'getSession') {
        outsideEventLog.push(key);
      }
      return Reflect.get(target, key, receiver);
    },
  }) as unknown as InteractiveSession;
  return { interactiveSession, outsideEventLog };
}

function makeCommand(id = 'gm.advance-phase'): ITacticalCommand {
  return {
    id,
    category: 'gm',
    label: 'Advance Phase (GM)',
    phaseConstraints: [GamePhase.Movement],
    requiresConfirmation: true,
    undoable: false,
    availability: () => ({ available: true }),
    commit: () => ({ actionId: 'gm-intervention.preview' }),
  };
}

describe('gmTacticalInterventionSurface', () => {
  it('resolves GM shell mode from route query flags', () => {
    expect(resolveGameSessionShellMode({ mode: 'gm' })).toBe('gm');
    expect(resolveGameSessionShellMode({ gm: '1' })).toBe('gm');
    expect(resolveGameSessionShellMode({ gm: 'true' })).toBe('gm');
    expect(resolveGameSessionShellMode({ mode: 'combat' })).toBe('combat');
  });

  it('blocks a tactical preview after state changes without calling the live engine', () => {
    const base = createDemoSession();
    let session = {
      ...base,
      currentState: { ...base.currentState, phase: GamePhase.Movement },
    };
    const advancePhase = jest.fn();
    const setSession = jest.fn();
    const { interactiveSession, outsideEventLog } = eventBackedEngine({
      advancePhase,
      getSession: () => session,
    });
    const { result, rerender } = renderHook(() =>
      useGmTacticalInterventionSurface({
        enabled: true,
        session,
        interactiveSession,
        setSession,
      }),
    );
    const preview = result.current!.preview({
      commandId: 'gm.advance-phase',
      command: makeCommand(),
      ctx: makeCtx(),
    });
    expect(preview.status).toBe('ready');
    session = {
      ...session,
      currentState: {
        ...session.currentState,
        activationIndex: session.currentState.activationIndex + 1,
      },
    };
    rerender();
    act(() => {
      expect(result.current!.approve?.(preview)).toMatchObject({
        status: 'blocked',
        appended: false,
      });
    });
    expect(advancePhase).not.toHaveBeenCalled();
    expect(outsideEventLog).toEqual([]);
    expect(setSession).not.toHaveBeenCalled();
    expect(result.current?.playerLog).toEqual([]);
  });

  it('approves a live tactical GM preview through the combat ledgers and public log', () => {
    const session = createDemoSession();
    const movementSession = {
      ...session,
      currentState: {
        ...session.currentState,
        phase: GamePhase.Movement,
      },
    };
    const setSession = jest.fn();
    let engineSession = movementSession;
    const { interactiveSession, outsideEventLog } = eventBackedEngine({
      advancePhase: jest.fn(() => {
        engineSession = {
          ...engineSession,
          currentState: {
            ...engineSession.currentState,
            phase: GamePhase.WeaponAttack,
          },
        };
      }),
      getSession: () => engineSession,
    });
    const { result } = renderHook(() =>
      useGmTacticalInterventionSurface({
        enabled: true,
        session: movementSession,
        interactiveSession,
        setSession,
      }),
    );

    const surface = result.current;
    expect(surface).toBeDefined();

    const preview = surface!.preview({
      commandId: 'gm.advance-phase',
      command: makeCommand(),
      ctx: makeCtx(),
    });

    expect(preview.status).toBe('ready');
    expect(preview.publicEffect?.summary).toContain('phase');
    expect(preview.privateMetadata?.reason).toContain('phase correction');

    act(() => {
      const approval = surface!.approve?.(preview);
      expect(approval).toMatchObject({
        status: 'approved',
        appended: true,
      });
    });

    expect(interactiveSession.advancePhase).toHaveBeenCalledTimes(1);
    expect(outsideEventLog).toEqual([]);
    expect(setSession.mock.calls[0]?.[0]).toBe(engineSession);
    expect(setSession).toHaveBeenCalledWith(
      expect.objectContaining({
        currentState: expect.objectContaining({
          phase: GamePhase.WeaponAttack,
        }),
      }),
    );
    expect(result.current?.playerLog).toHaveLength(1);
    expect(result.current?.playerLog?.[0]).toMatchObject({
      domain: 'combat',
      status: 'approved',
      publicEffect: expect.objectContaining({
        changedStateRefs: expect.arrayContaining([
          `game:${movementSession.id}`,
          `game:${movementSession.id}:turn-order`,
        ]),
      }),
    });
    expect(JSON.stringify(result.current?.playerLog)).not.toContain(
      preview.privateMetadata?.reason,
    );
  });

  it.each([
    'gm.set-damage',
    'gm.set-initiative',
    'gm.set-lifecycle',
    'gm.set-objective',
  ] as const)(
    'blocks %s, including stale ready previews, without mutation or records',
    (commandId) => {
      const session = createDemoSession();
      const before = JSON.parse(JSON.stringify(session.currentState));
      const interventionAppend = jest.spyOn(
        InterventionLedger.prototype,
        'appendApprovedRecord',
      );
      const actionAppend = jest.spyOn(
        ActionLedger.prototype,
        'appendGmInterventionRecord',
      );
      const setSession = jest.fn();
      const { interactiveSession, outsideEventLog } = eventBackedEngine({
        advancePhase: jest.fn(),
        getSession: () => session,
      });
      const { result } = renderHook(() =>
        useGmTacticalInterventionSurface({
          enabled: true,
          session,
          interactiveSession,
          setSession,
        }),
      );
      const preview = result.current!.preview({
        commandId,
        command: makeCommand(commandId),
        ctx: { ...makeCtx(), hoveredHex: { q: 2, r: 2 } },
      });
      const reason =
        'Damage, initiative, rescue and objective corrections are unavailable: the next game action would discard them.';
      expect(preview).toMatchObject({ status: 'blocked', reason });
      for (const candidate of [
        preview,
        { ...preview, status: 'ready' as const },
      ]) {
        act(() => {
          expect(result.current!.approve?.(candidate)).toEqual({
            status: 'blocked',
            appended: false,
            reason,
          });
        });
      }
      expect(session.currentState).toEqual(before);
      expect(interventionAppend).not.toHaveBeenCalled();
      expect(actionAppend).not.toHaveBeenCalled();
      interventionAppend.mockRestore();
      actionAppend.mockRestore();
      expect(outsideEventLog).toEqual([]);
      expect(interactiveSession.advancePhase).not.toHaveBeenCalled();
      expect(setSession).not.toHaveBeenCalled();
      expect(result.current?.playerLog).toEqual([]);
    },
  );

  describe('heat and position corrections', () => {
    function liveBattle() {
      const unit = (id: string, side: GameSide, r: number) =>
        ({
          id,
          side,
          position: { q: 0, r },
          facing: Facing.North,
          heat: 0,
          movementThisTurn: MovementType.Stationary,
          hexesMovedThisTurn: 0,
          armor: {},
          structure: {},
          destroyedLocations: [],
          destroyedEquipment: [],
          ammo: {},
          pilotWounds: 0,
          pilotConscious: true,
          destroyed: false,
          lockState: 'pending',
          weapons: [],
          walkMP: 4,
          runMP: 6,
          jumpMP: 0,
        }) as unknown as IAdaptedUnit;
      return new GameEngine({
        seed: 3,
        mapRadius: 5,
      }).createInteractiveSession(
        [unit('a', GameSide.Player, 3)],
        [unit('b', GameSide.Opponent, -3)],
        [
          { id: 'a', side: GameSide.Player },
          { id: 'b', side: GameSide.Opponent },
        ].map((entry) => ({
          ...entry,
          name: entry.id,
          unitRef: entry.id,
          pilotRef: 'default',
          gunnery: 4,
          piloting: 5,
        })),
      );
    }
    const ctx = { ...makeCtx(), activeUnitId: 'a', selectedUnitId: 'a' };
    const mount = (networked = false) => {
      const engine = liveBattle();
      const setSession = jest.fn();
      const hook = renderHook(() =>
        useGmTacticalInterventionSurface({
          enabled: true,
          session: engine.getSession(),
          interactiveSession: engine,
          networked,
          setSession,
        }),
      );
      return { engine, setSession, ...hook };
    };

    it('writes the entered heat as an event, without the private reason', () => {
      const { engine, result, setSession } = mount();
      const command = makeCommand('gm.set-heat-ammo');
      const request = { commandId: 'gm.set-heat-ammo' as const, command, ctx };
      // The present value changes nothing, so it cannot be approved.
      expect(result.current!.preview(request)).toMatchObject({
        status: 'blocked',
        reason: 'Enter a value that differs from the current one.',
      });
      const preview = result.current!.preview({
        ...request,
        correction: { family: 'heat-ammo', unitId: 'a', heat: 9 },
      });
      expect(preview.status).toBe('ready');
      act(() => {
        expect(result.current!.approve?.(preview)).toMatchObject({
          status: 'approved',
          appended: true,
        });
      });
      const last = engine.getSession().events.at(-1)!;
      expect(last.type).toBe(GameEventType.GmCorrectionApplied);
      expect(JSON.stringify(last)).not.toContain(
        preview.privateMetadata!.reason,
      );
      expect(engine.getState().units.a.heat).toBe(9);
      expect(setSession).toHaveBeenCalledWith(engine.getSession());
    });

    it('moves the unit to the entered hex and facing', () => {
      const { engine, result } = mount();
      const preview = result.current!.preview({
        commandId: 'gm.set-position-facing',
        command: makeCommand('gm.set-position-facing'),
        ctx,
        correction: {
          family: 'reposition-facing',
          unitId: 'a',
          position: { q: 1, r: 1 },
          facing: Facing.South,
        },
      });
      act(() => {
        expect(result.current!.approve?.(preview).status).toBe('approved');
      });
      expect(engine.getState().units.a).toMatchObject({
        position: { q: 1, r: 1 },
        facing: Facing.South,
        secondaryFacing: Facing.South,
      });
    });

    it('refuses a correction in a battle shared with a peer', () => {
      const { engine, result } = mount(true);
      const before = engine.getSession().events.length;
      const preview = result.current!.preview({
        commandId: 'gm.set-heat-ammo',
        command: makeCommand('gm.set-heat-ammo'),
        ctx,
        correction: { family: 'heat-ammo', unitId: 'a', heat: 9 },
      });
      expect(preview).toMatchObject({
        status: 'blocked',
        reason: 'Corrections work only in a battle played on this device.',
      });
      act(() => {
        expect(
          result.current!.approve?.({ ...preview, status: 'ready' }).status,
        ).toBe('blocked');
      });
      expect(engine.getSession().events).toHaveLength(before);
    });
  });

  it('blocks an unrecognized ready preview instead of falling back to the correction setter', () => {
    const session = createDemoSession();
    const advancePhase = jest.fn();
    const setSession = jest.fn();
    const { interactiveSession, outsideEventLog } = eventBackedEngine({
      advancePhase,
      getSession: () => session,
    });
    const { result } = renderHook(() =>
      useGmTacticalInterventionSurface({
        enabled: true,
        session,
        interactiveSession,
        setSession,
      }),
    );
    const preview = result.current!.preview({
      commandId: 'gm.advance-phase',
      command: makeCommand(),
      ctx: makeCtx(),
    });
    act(() => {
      expect(
        result.current!.approve?.({
          ...preview,
          status: 'ready',
          interventionId: 'unrecognized',
        }),
      ).toMatchObject({ status: 'blocked', appended: false });
    });
    expect(outsideEventLog).toEqual([]);
    expect(advancePhase).not.toHaveBeenCalled();
    expect(setSession).not.toHaveBeenCalled();
    expect(result.current?.playerLog).toEqual([]);
  });

  it('records nothing when the live engine refuses the approved correction (S14)', () => {
    const session = createDemoSession();
    const movementSession = {
      ...session,
      currentState: { ...session.currentState, phase: GamePhase.Movement },
    };
    const setSession = jest.fn();
    let engineActive = false;
    const interactiveSession = {
      advancePhase: jest.fn(() => {
        if (!engineActive) throw new Error('Game is not active');
      }),
      getSession: () => movementSession,
    } as unknown as InteractiveSession;
    const { result } = renderHook(() =>
      useGmTacticalInterventionSurface({
        enabled: true,
        session: movementSession,
        interactiveSession,
        setSession,
      }),
    );
    const preview = result.current!.preview({
      commandId: 'gm.advance-phase',
      command: makeCommand(),
      ctx: makeCtx(),
    });

    let refused: unknown;
    act(() => {
      refused = result.current!.approve?.(preview);
    });

    expect(refused).toMatchObject({
      status: 'blocked',
      appended: false,
      reason: expect.stringContaining('Game is not active'),
    });
    expect(setSession).not.toHaveBeenCalled();
    expect(result.current?.playerLog).toHaveLength(0);

    // The refusal left no record behind, so the same preview still approves
    // once the engine accepts it.
    engineActive = true;
    let approved: unknown;
    act(() => {
      approved = result.current!.approve?.(preview);
    });

    expect(approved).toMatchObject({ status: 'approved', appended: true });
    expect(result.current?.playerLog).toHaveLength(1);
  });

  it('applies one tactical preview to the engine once, however often it is approved (S14)', () => {
    const session = createDemoSession();
    const movementSession = {
      ...session,
      currentState: { ...session.currentState, phase: GamePhase.Movement },
    };
    const { interactiveSession, outsideEventLog } = eventBackedEngine({
      advancePhase: jest.fn(),
      getSession: () => movementSession,
    });
    const { result } = renderHook(() =>
      useGmTacticalInterventionSurface({
        enabled: true,
        session: movementSession,
        interactiveSession,
        setSession: jest.fn(),
      }),
    );
    const preview = result.current!.preview({
      commandId: 'gm.advance-phase',
      command: makeCommand(),
      ctx: makeCtx(),
    });

    const approvals: unknown[] = [];
    act(() => {
      approvals.push(result.current!.approve?.(preview));
    });
    act(() => {
      approvals.push(result.current!.approve?.(preview));
    });

    expect(approvals[0]).toMatchObject({ status: 'approved' });
    expect(approvals[1]).toMatchObject({ status: 'blocked', appended: false });
    expect(interactiveSession.advancePhase).toHaveBeenCalledTimes(1);
    expect(outsideEventLog).toEqual([]);
    expect(result.current?.playerLog).toHaveLength(1);
  });

  it.each([
    [
      'gm.correct-attack',
      'Attack-resolution corrections are not yet appliable to the live session without new resolution semantics.',
    ],
    [
      'gm.reload-unit',
      'Unit reload corrections require session-unit replacement semantics and are deferred from the tactical live-session commit seam.',
    ],
    [
      'gm.grant-resource',
      'Resource grants target the campaign economy domain and are deferred from the tactical live-session commit seam.',
    ],
  ] as const)(
    'preserves the live-session refusal for %s',
    (commandId, reason) => {
      const session = createDemoSession();
      const advancePhase = jest.fn();
      const setSession = jest.fn();
      const { interactiveSession, outsideEventLog } = eventBackedEngine({
        advancePhase,
        getSession: () => session,
      });
      const { result } = renderHook(() =>
        useGmTacticalInterventionSurface({
          enabled: true,
          session,
          interactiveSession,
          setSession,
        }),
      );
      const preview = result.current!.preview({
        commandId,
        command: makeCommand(commandId),
        ctx: makeCtx(),
      });
      act(() => {
        expect(
          result.current!.approve?.({ ...preview, status: 'ready' }),
        ).toEqual({ status: 'unsupported', appended: false, reason });
      });
      expect(outsideEventLog).toEqual([]);
      expect(advancePhase).not.toHaveBeenCalled();
      expect(setSession).not.toHaveBeenCalled();
      expect(result.current?.playerLog).toEqual([]);
    },
  );

  it('returns explicit deferred approval for tactical resource grants without appending', () => {
    const session = createDemoSession();
    const setSession = jest.fn();
    const { interactiveSession, outsideEventLog } = eventBackedEngine({
      advancePhase: jest.fn(),
      getSession: () => session,
    });
    const { result } = renderHook(() =>
      useGmTacticalInterventionSurface({
        enabled: true,
        session,
        interactiveSession,
        setSession,
      }),
    );

    const preview = result.current!.preview({
      commandId: 'gm.grant-resource',
      command: makeCommand('gm.grant-resource'),
      ctx: makeCtx(),
    });

    expect(preview.status).toBe('deferred');

    act(() => {
      const approval = result.current!.approve?.(preview);
      expect(approval).toMatchObject({
        status: 'deferred',
        appended: false,
      });
    });

    expect(interactiveSession.advancePhase).not.toHaveBeenCalled();
    expect(outsideEventLog).toEqual([]);
    expect(setSession).not.toHaveBeenCalled();
    expect(result.current?.playerLog).toHaveLength(0);
  });
});
