import { act, renderHook } from '@testing-library/react';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type {
  ITacticalCommand,
  ITacticalCommandContext,
} from '@/types/gameplay';

import { createDemoSession } from '@/__fixtures__/gameplay';
import { resolveGameSessionShellMode } from '@/components/gameplay/gameSessionShellMode';
import { GamePhase } from '@/types/gameplay';

import { useGmTacticalInterventionSurface } from '../gmTacticalInterventionSurface';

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
    expect(preview.privateMetadata?.reason).toContain('game master correction');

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
      reason: 'The battle could not apply this correction.',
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
});
