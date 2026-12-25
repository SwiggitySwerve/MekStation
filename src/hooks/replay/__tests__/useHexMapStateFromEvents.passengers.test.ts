/** The replayed board shows who gets on, off and lost. */
import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import {
  GameEventType,
  GamePhase,
  MovementType,
  type IGameEvent,
  type IVehicleToken,
} from '@/types/gameplay';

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
