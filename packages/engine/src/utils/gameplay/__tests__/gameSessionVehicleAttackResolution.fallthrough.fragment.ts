import type { IUnitDestroyedPayload } from '@/types/gameplay';

import type { ICriticalHitResolvedPayload } from './gameSessionVehicleAttackResolution.test-helpers';

import {
  EngineType,
  VehicleLocation,
  GameEventType,
  createGameSession,
  resolveAttack,
  config,
  mechUnit,
  vehicleUnit,
  frontWeaponCriticalAvailability,
  attackEvent,
  diceRollerFor,
  d6RollerFor,
} from './gameSessionVehicleAttackResolution.test-helpers';
/** Two front hits in one session; the second crit must be `lastEffect`. */
function resolveTwoFrontCrits(
  firstCrit: [number, number],
  secondCrit: [number, number],
  lastEffect: string,
) {
  const session = createGameSession(config(), [
    mechUnit('attacker'),
    vehicleUnit({
      criticalAvailability: frontWeaponCriticalAvailability(),
    }),
  ]);
  const first = resolveAttack(
    session,
    attackEvent(session.id),
    diceRollerFor([
      [6, 6],
      [1, 1],
    ]),
    d6RollerFor(firstCrit),
  );
  const resolved = resolveAttack(
    first,
    attackEvent(first.id, first.events.length),
    diceRollerFor([
      [6, 6],
      [1, 1],
    ]),
    d6RollerFor(secondCrit),
  );

  const criticals = resolved.events.filter(
    (event) => event.type === GameEventType.CriticalHitResolved,
  );
  expect(
    (criticals[criticals.length - 1].payload as ICriticalHitResolvedPayload)
      .effect,
  ).toBe(lastEffect);
  return resolved;
}

describe('resolveAttack vehicle target dispatch', () => {
  it('front roll 12 kills vehicle crew instead of selecting ammo', () => {
    const session = createGameSession(config(), [
      mechUnit('attacker'),
      {
        ...vehicleUnit({
          engineType: EngineType.ICE,
        }),
        ammoConstruction: [
          {
            binId: 'ac10-front',
            weaponType: 'AC/10',
            location: VehicleLocation.FRONT,
            maxRounds: 5,
            damagePerRound: 10,
            isExplosive: true,
          },
        ],
      },
    ]);
    const diceRoller = diceRollerFor([
      [6, 6],
      [1, 1],
    ]);
    const d6Roller = d6RollerFor([6, 6]);

    const resolved = resolveAttack(
      session,
      attackEvent(session.id),
      diceRoller,
      d6Roller,
    );

    const critical = resolved.events.find(
      (event) => event.type === GameEventType.CriticalHitResolved,
    )!;
    expect((critical.payload as ICriticalHitResolvedPayload).effect).toBe(
      'crew_killed',
    );
    expect(
      resolved.events.some(
        (event) => event.type === GameEventType.AmmoExplosion,
      ),
    ).toBe(false);
    expect(resolved.currentState.units.target.destroyed).toBe(true);
    expect(
      resolved.currentState.units.target.combatState?.kind === 'vehicle'
        ? resolved.currentState.units.target.combatState.state.destructionCause
        : undefined,
    ).toBe('crew_killed');
    expect(
      (
        resolved.events.find(
          (event) => event.type === GameEventType.UnitDestroyed,
        )?.payload as IUnitDestroyedPayload | undefined
      )?.cause,
    ).toBe('damage');
  });

  it.each([
    {
      name: 'uses target weapon availability to fall through front weapon criticals',
      weaponLocations: [] as VehicleLocation[],
      effect: 'sensor_hit',
    },
    {
      name: 'keeps front stabilizer criticals available for represented mounted weapons already unavailable for weapon crits',
      weaponLocations: [VehicleLocation.FRONT],
      effect: 'stabilizer_hit',
    },
  ])('$name', ({ weaponLocations, effect }) => {
    const session = createGameSession(config(), [
      mechUnit('attacker'),
      vehicleUnit({
        criticalAvailability: {
          weaponLocations,
          jammableWeaponLocations: [],
          destroyableWeaponLocations: [],
        },
      }),
    ]);
    const diceRoller = diceRollerFor([
      [6, 6],
      [1, 1],
    ]);
    const d6Roller = d6RollerFor([3, 4]);

    const resolved = resolveAttack(
      session,
      attackEvent(session.id),
      diceRoller,
      d6Roller,
    );

    const critical = resolved.events.find(
      (event) => event.type === GameEventType.CriticalHitResolved,
    )!;
    expect((critical.payload as ICriticalHitResolvedPayload).effect).toBe(
      effect,
    );
  });

  it('uses runtime weapon destruction to reduce represented front weapon availability', () => {
    const resolved = resolveTwoFrontCrits([5, 6], [3, 4], 'stabilizer_hit');

    expect(
      resolved.currentState.units.target.componentDamage
        ?.vehicleCriticalsByLocation?.[VehicleLocation.FRONT]?.weaponsDestroyed,
    ).toBe(1);
  });

  it('uses runtime stabilizer hits to fall through later front stabilizer criticals', () => {
    const resolved = resolveTwoFrontCrits([4, 4], [4, 4], 'sensor_hit');

    expect(
      resolved.currentState.units.target.componentDamage
        ?.vehicleCriticalsByLocation?.[VehicleLocation.FRONT]?.stabilizerHit,
    ).toBe(true);
  });
});
