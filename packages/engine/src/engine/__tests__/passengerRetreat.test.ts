/** A carrier leaves the map, or the battle ends, with units aboard. */
import type { IGameSession, IGameState } from '@/types/gameplay';

import { calculateGameOutcome } from '@/lib/battle-session/GameOutcomeCalculator';
import { deriveCombatOutcome } from '@/lib/battle-session/outcome/combatOutcome';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { projectKillCredits } from '@/utils/gameplay/combatStatistics';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import {
  applyMoralePass,
  applyWithdrawalEdgeExits,
  withdrawSide,
} from '@/utils/gameplay/morale/withdrawalProcessing';
import { exitProgress } from '@/utils/gameplay/objectives/battleMission';
import { evaluateCrippleVictory } from '@/utils/gameplay/objectives/crippleVictory';
import { withPassengerLosses } from '@/utils/gameplay/transport/passengerLosses';

import { catalogBattle } from './catalogBattle';

/** An APC (`attacker`) with a platoon (`friend`) aboard, against a Mech. */
function loadedApc(): IGameSession {
  const { session } = catalogBattle(
    'vehicles/Heavy Tracked APC',
    10,
    undefined,
    [],
    { friend: 'infantry/clan-foot-point-rifle' },
  );
  const state = () => session.getSession().currentState;
  do session.advancePhase();
  while (state().phase !== GamePhase.Movement);
  session.applyMovement(
    'attacker',
    state().units.friend.position,
    state().units.attacker.facing,
    MovementType.Walk,
    undefined,
    undefined,
    { cargo: { kind: 'load', unitIds: ['friend'] } },
  );
  expect(state().passengers?.friend).toBeDefined();
  return session.getSession();
}

/** The battle with other values in its state. */
function having(
  session: IGameSession,
  to: (state: IGameState) => Partial<IGameState>,
): IGameSession {
  const { currentState, events } = session;
  const changed = { ...currentState, ...to(currentState) };
  stampFoldRevision(changed, events);
  return { ...session, currentState: changed };
}

const withApc = (
  session: IGameSession,
  apc: Partial<IGameState['units'][string]>,
) =>
  having(session, ({ units }) => ({
    units: { ...units, attacker: { ...units.attacker, ...apc } },
  }));

const CONVOY: IGameState['mission'] = {
  kind: 'convoy',
  attacker: 'player',
  crippledAtStart: [],
  exit: { edge: 'north', percent: 100, unitIds: ['attacker', 'friend'] },
};

it('takes the platoon over the edge with the carrier', () => {
  const convoy = having(loadedApc(), () => ({ mission: CONVOY }));
  expect(exitProgress(convoy.currentState)).toMatchObject({
    through: 0,
    possible: 2,
  });
  const { mapRadius } = convoy.config;
  const gone = applyWithdrawalEdgeExits(
    withApc(convoy, {
      position: { q: 0, r: -mapRadius },
      isWithdrawing: true,
      retreatTargetEdge: 'north',
    }),
  );
  expect(
    gone.events.slice(convoy.events.length).map(({ type, payload }) => ({
      type,
      ...(payload as object),
    })),
  ).toEqual(
    ['friend', 'attacker'].map((unitId) =>
      expect.objectContaining({
        type: GameEventType.UnitRetreated,
        unitId,
        retreatEdge: 'north',
      }),
    ),
  );
  expect(gone.currentState.passengers).toBeUndefined();
  expect(gone.currentState.units.friend).toMatchObject({
    hasRetreated: true,
    destroyed: false,
  });
  expect(exitProgress(gone.currentState).through).toBe(2);
});

it('takes the platoon along when its side gives up', () => {
  const { units } = withdrawSide(loadedApc(), GameSide.Player).currentState;
  expect(units.attacker.hasRetreated).toBe(true);
  expect(units.friend.hasRetreated).toBe(true);
  expect(units.target.hasRetreated).toBeFalsy();
});

it.each([
  [50, GameSide.Opponent],
  [75, undefined],
])(
  'counts the platoon in a side that loses at %i%% crippled',
  (threshold, winner) => {
    const session = loadedApc();
    const { combatState } = session.currentState.units.attacker;
    if (combatState?.kind !== 'vehicle') throw new Error('Not a vehicle');
    const { state } = combatState;
    // One side without armor cripples the vehicle.
    const armor = { ...state.armor, [VehicleLocation.FRONT]: 0 };
    const { currentState } = having(
      withApc(session, {
        combatState: { ...combatState, state: { ...state, armor } },
      }),
      () => ({ crippleVictory: { threshold, crippledAtStart: [] } }),
    );
    expect(evaluateCrippleVictory(currentState)?.winningSide).toBe(winner);
  },
);

it('reports the platoon as it is aboard when the battle ends', () => {
  const session = having(loadedApc(), ({ passengers }) => ({
    passengers: {
      friend: {
        ...passengers!.friend,
        unit: { ...passengers!.friend.unit, heat: 7 },
      },
    },
  }));
  const { unitDeltas } = deriveCombatOutcome(session);
  expect(unitDeltas.find(({ unitId }) => unitId === 'friend')).toMatchObject({
    destroyed: false,
    heatEnd: 7,
  });
  const { currentState: state, events, config } = session;
  expect(
    calculateGameOutcome({
      state,
      events,
      config,
      startedAt: '2026-01-01T00:00:00Z',
      endedAt: '2026-01-01T00:00:01Z',
    }).playerUnitsSurviving,
  ).toBe(2);
});

it('credits nobody with a platoon that a cargo hit kills, but its side feels it', () => {
  const session = loadedApc();
  const hit = appendEvent(session, {
    ...session.events[0],
    id: 'cargo-hit',
    sequence: session.events.length,
    type: GameEventType.CriticalHitResolved,
    payload: {
      unitId: 'attacker',
      location: 'Body',
      slotIndex: 0,
      componentType: 'cargo',
      componentName: 'Cargo',
      effect: '',
      destroyed: false,
      cargoDamage: 200,
    },
  });
  const after = withPassengerLosses(hit, session.events.length, {
    grid: { config: { radius: 20 }, hexes: new Map() },
    movementByUnit: new Map(),
    d6Roller: () => 3,
  });
  expect(projectKillCredits(after.events)).toEqual([
    expect.objectContaining({ victimId: 'friend', killerId: undefined }),
  ]);
  expect(
    applyMoralePass(after)
      .events.slice(after.events.length)
      .map(({ payload }) => (payload as { side: GameSide }).side)
      .sort(),
  ).toContain(GameSide.Player);
});
