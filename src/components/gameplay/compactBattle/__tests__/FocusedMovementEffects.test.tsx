/**
 * The focused unit's live movement effects beside the compact unit chip:
 * the local actor's real draft (picked or only legal mode), or another
 * visible ally's applied move from this turn. Nothing is invented, and no
 * enemy, hidden unit or other unit's draft leaks into the readout.
 */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import React from 'react';

import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type IBudgetOption,
  type IIntentItem,
} from '@/types/gameplay';

import type { IGameplayLayoutViewProps } from '../../GameplayLayout.render';

import { FocusedMovementEffects } from '../FocusedMovementEffects';

const WALK: IBudgetOption = {
  mode: MovementType.Walk,
  budgetMp: 4,
  ledgerMp: 3,
  affordable: true,
  heatGenerated: 1,
  attackerToHitModifier: 1,
  evasion: 1,
};
const RUN: IBudgetOption = {
  mode: MovementType.Run,
  budgetMp: 6,
  ledgerMp: 3,
  affordable: true,
  heatGenerated: 2,
  attackerToHitModifier: 2,
  evasion: 1,
};

interface IFixture {
  readonly phase?: GamePhase;
  readonly activeUnitId?: string | null;
  readonly activeSide?: GameSide;
  readonly budgets?: readonly IBudgetOption[];
  readonly pending?: MovementType | null;
  readonly composerUnit?: string;
  readonly hidden?: readonly string[];
  readonly events?: IGameplayLayoutViewProps['visibleEvents'];
  readonly units?: Record<string, unknown>;
}

const moved = (overrides: Record<string, unknown> = {}) => ({
  id: 'ally',
  side: GameSide.Player,
  position: { q: 2, r: 0 },
  heat: 9,
  movementThisTurn: MovementType.Jump,
  hexesMovedThisTurn: 5,
  ...overrides,
});

function declared(
  unitId: string,
  heatGenerated: number,
  turn = 3,
  movementType = MovementType.Jump,
) {
  return {
    id: `${unitId}-${turn}-${heatGenerated}`,
    type: GameEventType.MovementDeclared,
    turn,
    actorId: unitId,
    payload: {
      unitId,
      from: { q: 0, r: 0 },
      to: { q: 2, r: 0 },
      facing: 0,
      movementType,
      mpUsed: 5,
      heatGenerated,
    },
  };
}

function view({
  phase = GamePhase.Movement,
  activeUnitId = 'actor',
  activeSide = GameSide.Player,
  budgets = [WALK, RUN],
  pending = null,
  composerUnit = 'actor',
  hidden = [],
  events = [],
  units,
}: IFixture = {}): IGameplayLayoutViewProps {
  const unitStates = units ?? {
    actor: {
      id: 'actor',
      side: GameSide.Player,
      position: { q: 0, r: 0 },
      heat: 0,
      movementThisTurn: MovementType.Stationary,
      hexesMovedThisTurn: 0,
    },
    ally: moved(),
    enemy: moved({ id: 'enemy', side: GameSide.Opponent }),
  };
  return {
    session: {
      units: Object.keys(unitStates).map((id) => ({ id, name: id })),
      currentState: { phase, turn: 3, units: unitStates },
    },
    phaseQueueProjection: { phase, activeUnitId, activeSide },
    playerSide: GameSide.Player,
    composerDockContext: {
      active: true,
      unit: { id: composerUnit },
      budgetOptions: budgets,
      choice: [pending, jest.fn()],
    },
    visibleEvents: events,
    isHiddenFromViewer: (id: string) => hidden.includes(id),
    hexTerrain: [],
    eventActorLookup: { actor: 'Atlas', ally: 'Wolverine', enemy: 'Raven' },
  } as unknown as IGameplayLayoutViewProps;
}

function draft(count: number): void {
  const items = Array.from(
    { length: count },
    (_, i) =>
      ({ kind: 'waypoint', hex: { q: i + 1, r: 0 } }) as unknown as IIntentItem,
  );
  act(() => {
    useGameplayStore.setState((state) => ({
      movementIntent: { ...state.movementIntent, items },
    }));
  });
}

const readout = () => screen.queryByTestId('focused-movement-effects');
const values = () =>
  Array.from(readout()?.querySelectorAll('[data-effect]') ?? []).map(
    (el) => `${el.getAttribute('data-effect')}:${el.textContent}`,
  );

beforeEach(() => draft(0));

describe('FocusedMovementEffects', () => {
  it('shows the picked mode of the local actor’s real draft', () => {
    draft(2);
    render(
      <FocusedMovementEffects
        view={view({ pending: MovementType.Run })}
        unitId="actor"
      />,
    );
    expect(values()).toEqual(['route:3/6', 'heat:+2', 'fire:+2', 'evasion:+1']);
    expect(readout()).toHaveAccessibleName(
      'Atlas · Run 3 of 6 MP · Heat +2 · Your fire +2 · Defense +1',
    );
  });

  it('says a sprint leaves no attacks instead of an own-fire penalty', () => {
    draft(2);
    render(
      <FocusedMovementEffects
        view={view({ budgets: [{ ...RUN, mode: MovementType.Sprint }] })}
        unitId="actor"
      />,
    );
    expect(values()).toContain('fire:No Attacks');
    expect(readout()).not.toHaveAccessibleName(/Your fire/);
  });

  it('previews the only legal mode without a pick', () => {
    draft(2);
    render(
      <FocusedMovementEffects
        view={view({ budgets: [WALK, { ...RUN, affordable: false }] })}
        unitId="actor"
      />,
    );
    expect(values()).toEqual(['route:3/4', 'heat:+1', 'fire:+1', 'evasion:+1']);
  });

  it('shows nothing while several modes are open and none is picked', () => {
    draft(2);
    render(<FocusedMovementEffects view={view()} unitId="actor" />);
    expect(readout()).toBeNull();
  });

  it('shows nothing when the route fits no mode', () => {
    draft(4);
    render(
      <FocusedMovementEffects
        view={view({
          pending: MovementType.Run,
          budgets: [
            { ...WALK, affordable: false },
            { ...RUN, affordable: false },
          ],
        })}
        unitId="actor"
      />,
    );
    expect(readout()).toBeNull();
  });

  it('omits route cost for a forced stationary preview', () => {
    const stay: IBudgetOption = {
      mode: MovementType.Stationary,
      budgetMp: 0,
      ledgerMp: 0,
      affordable: true,
      heatGenerated: 0,
      attackerToHitModifier: 0,
    };
    render(
      <FocusedMovementEffects
        view={view({ budgets: [stay] })}
        unitId="actor"
      />,
    );
    expect(values()).toEqual(['heat:+0', 'fire:+0']);
  });

  it('never shows the actor’s draft for a focused ally', () => {
    draft(2);
    render(
      <FocusedMovementEffects
        view={view({
          pending: MovementType.Run,
          events: [declared('ally', 5)] as never,
        })}
        unitId="ally"
      />,
    );
    // Jump 5 hexes: TMM bracket +2, jump +1; attacker jump +3. Heat is the
    // event's generated heat, not the unit's accumulated 9.
    expect(values()).toEqual(['heat:+5', 'fire:+3', 'evasion:+3']);
    expect(readout()).toHaveAccessibleName(
      'Wolverine · Heat +5 · Your fire +3 · Defense +3',
    );
  });

  it('shows a run cut short by a fall as the walk it was', () => {
    const order = {
      ...declared('ally', 2, 3, MovementType.Run),
      sequence: 1,
    };
    const fall = {
      ...order,
      id: 'fall',
      sequence: 2,
      type: GameEventType.MovementInterrupted,
      payload: {
        unitId: 'ally',
        cause: 'fall',
        at: { q: 1, r: 0 },
        facing: 0,
        hexesMoved: 1,
        path: [
          { q: 0, r: 0 },
          { q: 1, r: 0 },
        ],
        movementType: MovementType.Walk,
        heatChange: -1,
      },
    };
    const units = {
      ally: moved({
        movementThisTurn: MovementType.Walk,
        hexesMovedThisTurn: 1,
      }),
    };
    render(
      <FocusedMovementEffects
        view={view({ units, events: [order, fall] as never })}
        unitId="ally"
      />,
    );
    expect(values()).toEqual(['heat:+1', 'fire:+1', 'evasion:+0']);
  });

  it('adds up the orders of this turn and ignores earlier turns', () => {
    const second = declared('ally', 1);
    render(
      <FocusedMovementEffects
        view={view({
          events: [
            declared('ally', 1, 2),
            declared('ally', 3),
            // An order given after a fall records what it adds.
            { ...second, payload: { ...second.payload, afterFall: true } },
          ] as never,
        })}
        unitId="ally"
      />,
    );
    expect(values()[0]).toBe('heat:+4');
  });

  it('shows nothing for an ally that has not moved this turn', () => {
    render(
      <FocusedMovementEffects
        view={view({ events: [declared('ally', 4, 2)] as never })}
        unitId="ally"
      />,
    );
    expect(readout()).toBeNull();
  });

  it('shows nothing when the event disagrees with the authoritative state', () => {
    render(
      <FocusedMovementEffects
        view={view({
          events: [declared('ally', 2, 3, MovementType.Run)] as never,
        })}
        unitId="ally"
      />,
    );
    expect(readout()).toBeNull();
  });

  it('shows the actor’s applied move once it is no longer drafting', () => {
    render(
      <FocusedMovementEffects
        view={view({
          phase: GamePhase.WeaponAttack,
          activeUnitId: 'ally',
          composerUnit: 'ally',
          pending: MovementType.Run,
          events: [declared('ally', 5)] as never,
        })}
        unitId="ally"
      />,
    );
    expect(values()).toEqual(['heat:+5', 'fire:+3', 'evasion:+3']);
  });

  it('withholds enemies, hidden allies and missing units', () => {
    const events = [declared('enemy', 5), declared('ally', 5)] as never;
    const { rerender } = render(
      <FocusedMovementEffects view={view({ events })} unitId="enemy" />,
    );
    expect(readout()).toBeNull();
    rerender(
      <FocusedMovementEffects
        view={view({ events, hidden: ['ally'] })}
        unitId="ally"
      />,
    );
    expect(readout()).toBeNull();
    rerender(<FocusedMovementEffects view={view({ events })} unitId={null} />);
    expect(readout()).toBeNull();
  });

  it('does not treat a remote side’s active unit as a local draft', () => {
    draft(2);
    render(
      <FocusedMovementEffects
        view={view({
          activeSide: GameSide.Opponent,
          pending: MovementType.Run,
        })}
        unitId="actor"
      />,
    );
    expect(readout()).toBeNull();
  });
});
