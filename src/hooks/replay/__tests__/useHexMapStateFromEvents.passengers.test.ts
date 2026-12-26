/** The replayed board shows who gets on, off and lost. */
import {
  adapted,
  catalogBattle,
  pilot,
} from '@/engine/__tests__/catalogBattle';
import { gameUnitsWithAdaptedCombatSeeds } from '@/engine/InteractiveSession.setup';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type IGameEvent,
  type IVehicleToken,
} from '@/types/gameplay';
import { createGameSession } from '@/utils/gameplay/gameSession';

import { deriveHexMapStateFromEvents } from '../useHexMapStateFromEvents';

const { session, attacker } = catalogBattle(
  'vehicles/Heavy Tracked APC',
  10,
  undefined,
  [],
  { friend: 'infantry/clan-foot-point-rifle' },
);
const state = () => session.getSession().currentState;
const tokensNow = (events = session.getSession().events) =>
  new Map(
    deriveHexMapStateFromEvents(events, Infinity).tokens.map((token) => [
      token.unitId,
      token,
    ]),
  );
const aboard = (events?: readonly IGameEvent[]) =>
  (tokensNow(events).get(attacker.id) as IVehicleToken).passengersAboard;

function order(kind: 'load' | 'unload'): void {
  do session.advancePhase();
  while (state().phase !== GamePhase.Movement);
  const at = state().units.friend?.position ?? state().units.attacker.position;
  session.applyMovement(
    'attacker',
    at,
    state().units.attacker.facing,
    MovementType.Walk,
    undefined,
    undefined,
    { cargo: { kind, unitIds: ['friend'] } },
  );
}

it('takes the platoon off the board while it rides', () => {
  expect(aboard()).toBeUndefined();
  order('load');
  expect([...tokensNow().keys()].sort()).toEqual(['attacker', 'target']);
  expect(aboard()).toBe(1);

  const events = session.getSession().events;
  const lost = {
    ...events[events.length - 1],
    type: GameEventType.UnitDestroyed,
    payload: { unitId: 'friend', cause: 'damage' },
  } as IGameEvent;
  expect(tokensNow([...events, lost]).get('friend')).toMatchObject({
    isDestroyed: true,
    position: state().units.attacker.position,
  });

  order('unload');
  expect(aboard()).toBeUndefined();
  expect(tokensNow().get('friend')).toMatchObject({
    position: state().units.friend.position,
    facing: state().units.friend.facing,
  });
});

/** A battle whose platoon starts in an APC, which arrives on `turn`. */
function startsAboard(turn?: number): readonly IGameEvent[] {
  const late = turn === undefined ? {} : { arrivesOnTurn: turn };
  const units = [
    adapted('vehicles/Heavy Tracked APC', GameSide.Player, 'apc'),
    adapted('infantry/clan-foot-point-rifle', GameSide.Player, 'men'),
    adapted('vehicles/Heavy Tracked APC', GameSide.Player, 'here'),
  ];
  const { events } = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    gameUnitsWithAdaptedCombatSeeds(
      [
        { ...pilot('apc', GameSide.Player), ...late },
        { ...pilot('men', GameSide.Player), ...late, startAboard: 'apc' },
        pilot('here', GameSide.Player),
      ],
      units,
      [],
    ),
  );
  return events;
}

it('shows a platoon that starts aboard only on its vehicle', () => {
  const tokens = tokensNow(startsAboard());
  expect([...tokens.keys()].sort()).toEqual(['apc', 'here']);
  expect((tokens.get('apc') as IVehicleToken).passengersAboard).toBe(1);
});

it('brings a platoon onto the board inside its late vehicle', () => {
  const events = startsAboard(2);
  expect([...tokensNow(events).keys()]).toEqual(['here']);
  const position = { q: 0, r: 8 };
  const tokens = tokensNow([
    ...events,
    {
      ...events[0],
      sequence: 1,
      type: GameEventType.UnitArrived,
      payload: { unitId: 'apc', position, facing: Facing.North },
    } as IGameEvent,
  ]);
  expect([...tokens.keys()].sort()).toEqual(['apc', 'here']);
  expect(tokens.get('apc')).toMatchObject({ position, passengersAboard: 1 });
});
