/**
 * A VTOL that shuts down in the air is forced to land: a driving roll 4 harder,
 * or a crash (MegaMek 48fcb2f64 TWGameManager.java:19255-19266).
 */
import type { IVTOLCrashCheckPayload } from '@/types/gameplay';

import { GameEventType, GamePhase } from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { availableUnitOrders } from '@/utils/gameplay/unitOrders';

import { catalogBattle } from './catalogBattle';

const COBRA = 'vehicles/Cobra VTOL Transport (Fusion)';

function shutDownAloft(dice: readonly number[]) {
  const battle = catalogBattle(COBRA, 7);
  const { session } = battle;
  session.applyRuntimeMovementState('attacker', {
    source: 'altitude_control_action',
    vehicleAltitude: 3,
  });
  for (let steps = 0; steps < 10; steps++) {
    session.advancePhase();
    if (session.getSession().currentState.phase === GamePhase.Movement) break;
  }
  const active = session.getActiveUnitId();
  if (active && active !== 'attacker') session.passActivation(active);
  expect(availableUnitOrders(session.getSession(), 'attacker')).toContain(
    'shut-down',
  );
  battle.load(dice);
  session.giveUnitOrder('attacker', 'shut-down');
  const { currentState, events, id } = session.getSession();
  const unit = currentState.units.attacker;
  expect(
    hydrateGameSessionFromEvents(id, events).currentState.units.attacker,
  ).toEqual(unit);
  if (unit.combatState?.kind !== 'vehicle') throw new Error('Not a vehicle');
  const [flight] = events
    .filter((event) => event.type === GameEventType.VTOLCrashCheck)
    .map((event) => event.payload as IVTOLCrashCheckPayload);
  return { unit, vehicle: unit.combatState.state, flight };
}

describe('a flying VTOL that shuts down', () => {
  it('crashes and takes falling damage on a failed driving roll', () => {
    const { unit, vehicle, flight } = shutDownAloft([1, 1]);
    expect(unit.shutdown).toBe(true);
    expect(flight).toMatchObject({ result: 'crashed', fallDamage: 12 });
    expect(vehicle.altitude).toBe(0);
  });

  it('lands unharmed on a good one', () => {
    const { vehicle, flight } = shutDownAloft([6, 6]);
    expect(flight).toMatchObject({ result: 'landed', fallDamage: 0 });
    expect(vehicle.altitude).toBe(0);
  });
});
