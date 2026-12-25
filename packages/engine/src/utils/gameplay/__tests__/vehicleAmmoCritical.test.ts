/**
 * A vehicle's ammunition critical: every bin goes up, and the blast does what
 * any explosion inside the vehicle does (MegaMek 48fcb2f64
 * TWGameManager.java:22343-22372, TWDamageManager.java:3087-3120).
 */
import {
  GameEventType,
  VehicleLocation,
  TurretType,
  attackEvent,
  config,
  createGameSession,
  d6RollerFor,
  diceRollerFor,
  markTargetHullDown,
  mechUnit,
  resolveAttack,
  vehicleArmor,
  vehicleUnit,
} from './gameSessionVehicleAttackResolution.test-helpers';

/** A medium laser hits the empty-armored turret and rolls the ammunition. */
function criticalOnAmmunition({
  hasCase = false,
  rounds,
  moreDice = [],
}: {
  readonly hasCase?: boolean;
  readonly rounds: readonly number[];
  readonly moreDice?: readonly number[];
}) {
  const session = markTargetHullDown(
    createGameSession(config(), [
      mechUnit('attacker'),
      {
        ...vehicleUnit({
          turretType: TurretType.SINGLE,
          ...(hasCase && { hasCase: true as const }),
          armor: vehicleArmor({
            [VehicleLocation.TURRET]: 0,
            [VehicleLocation.REAR]: 30,
          }),
          structure: vehicleArmor({
            [VehicleLocation.TURRET]: 10,
            [VehicleLocation.REAR]: 3,
          }),
        }),
        ammoConstruction: rounds.map((count, index) => ({
          binId: `bin-${index}`,
          weaponType: 'AC/2',
          location: VehicleLocation.TURRET,
          maxRounds: count,
          damagePerRound: 2,
          isExplosive: true,
        })),
      },
    ]),
  );
  const resolved = resolveAttack(
    session,
    attackEvent(session.id, session.events.length),
    diceRollerFor([[6, 6]]),
    d6RollerFor([5, 6, ...moreDice]),
  );
  const unit = resolved.currentState.units.target;
  if (unit.combatState?.kind !== 'vehicle') throw new Error('Not a vehicle');
  return {
    unit,
    vehicle: unit.combatState.state,
    left: Object.values(unit.ammoState ?? {}).map((b) => b.remainingRounds),
    exploded: resolved.events.filter(
      (event) => event.type === GameEventType.AmmoExplosion,
    ),
  };
}

it('sends every bin to the rear armor of a vehicle with CASE', () => {
  const { unit, vehicle, left, exploded } = criticalOnAmmunition({
    hasCase: true,
    rounds: [3, 4],
  });

  expect(unit.destroyed).toBe(false);
  expect(vehicle.destroyed).toBe(false);
  expect(unit.armor[VehicleLocation.REAR]).toBe(30 - 14);
  expect(vehicle.motive.crewStunnedPhases).toBeGreaterThan(0);
  expect(left).toEqual([0, 0]);
  expect(exploded).toHaveLength(2);
});

it('takes a small blast on the structure without CASE, with one more critical', () => {
  // The last two dice are the extra critical, which finds nothing.
  const { unit, left } = criticalOnAmmunition({
    rounds: [1],
    moreDice: [1, 1],
  });

  expect(unit.destroyed).toBe(false);
  // Five from the laser and two from the round.
  expect(unit.structure[VehicleLocation.TURRET]).toBe(3);
  expect(left).toEqual([0]);
});

it('wrecks a vehicle without CASE when the blast empties the location', () => {
  const { unit, vehicle } = criticalOnAmmunition({ rounds: [20] });

  expect(unit.destroyed).toBe(true);
  expect(vehicle.destructionCause).toBe('ammo_explosion');
});
