/**
 * A VTOL that shuts down in the air is forced to land: a driving roll 4 harder,
 * or a crash (MegaMek 48fcb2f64 TWGameManager.java:19255-19266).
 */
import type { IVTOLCrashCheckPayload } from '@/types/gameplay';
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';

import { GameEventType, GamePhase } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { availableUnitOrders } from '@/utils/gameplay/unitOrders';

import { catalogBattle } from './catalogBattle';

const COBRA = 'vehicles/Cobra VTOL Transport (Fusion)';

const WIGE = 'vehicles/Fensalir Combat WiGE (3132 Upgrade)';

function shutDownAloft(
  dice: readonly number[],
  unitFile = COBRA,
  below?: ITerrainFeature,
) {
  const battle = catalogBattle(unitFile, 7);
  const { session } = battle;
  if (below) {
    const { position } = session.getSession().currentState.units.attacker;
    const key = `${position.q},${position.r}`;
    const { hexes } = session.getGrid();
    hexes.set(key, {
      ...hexes.get(key)!,
      terrain: terrainStringFromFeatures([below]),
    });
  }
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

const WOODS = { type: TerrainType.HeavyWoods, level: 1 };
const WATER = { type: TerrainType.Water, level: 1 };
const BUILDING = { type: TerrainType.Building, level: 2 };

// AirborneVehicleCrashHandler.java:377-440 and canWiGERollToLand: a VTOL gets
// no roll over woods or water, a WiGE none over woods.
it.each([
  ['a VTOL over woods', COBRA, WOODS, 'crashed', 0, false, false],
  ['a VTOL over water', COBRA, WATER, 'crashed', 0, false, true],
  ['a VTOL over a building', COBRA, BUILDING, 'landed', 2, true, false],
  ['a WiGE over woods', WIGE, WOODS, 'crashed', 0, false, true],
  ['a WiGE over water', WIGE, WATER, 'landed', 0, true, false],
  ['a WiGE over a building', WIGE, BUILDING, 'landed', 2, true, false],
])(
  'brings %s down',
  (_label, unitFile, below, result, altitude, rolls, lost) => {
    const { vehicle, flight } = shutDownAloft([6, 6], unitFile, below);
    expect(flight).toMatchObject({ result, altitudeAfter: altitude });
    expect(flight.targetNumber !== undefined).toBe(rolls);
    expect(vehicle.altitude).toBe(altitude);
    if (lost) expect(vehicle.destroyed).toBe(true);
  },
);
