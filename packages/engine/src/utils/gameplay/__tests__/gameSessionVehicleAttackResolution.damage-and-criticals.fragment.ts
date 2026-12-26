import type { IUnitDestroyedPayload } from '@/types/gameplay';

import type {
  IDamageAppliedPayload,
  IAttackResolvedPayload,
  ICriticalHitResolvedPayload,
} from './gameSessionVehicleAttackResolution.test-helpers';

import {
  VehicleLocation,
  GameEventType,
  TurretType,
  createGameSession,
  resolveAttack,
  config,
  mechUnit,
  vehicleArmor,
  vehicleUnit,
  attackEvent,
  diceRollerFor,
  d6RollerFor,
  markTargetHullDown,
} from './gameSessionVehicleAttackResolution.test-helpers';
describe('resolveAttack vehicle target dispatch', () => {
  it('uses vehicle hit locations and vehicle damage for represented vehicles', () => {
    const session = createGameSession(config(), [
      mechUnit('attacker'),
      vehicleUnit(),
    ]);
    const diceRoller = diceRollerFor([
      [6, 6],
      [3, 3],
    ]);

    const resolved = resolveAttack(
      session,
      attackEvent(session.id),
      diceRoller,
    );

    const attackResolved = resolved.events.find(
      (event) => event.type === GameEventType.AttackResolved,
    )!;
    expect((attackResolved.payload as IAttackResolvedPayload).location).toBe(
      VehicleLocation.FRONT,
    );

    const damageApplied = resolved.events.find(
      (event) => event.type === GameEventType.DamageApplied,
    )!;
    const damagePayload = damageApplied.payload as IDamageAppliedPayload;
    expect(damagePayload.location).toBe(VehicleLocation.FRONT);
    expect(damagePayload.armorRemaining).toBe(5);
    expect(
      resolved.currentState.units.target.combatState?.kind === 'vehicle'
        ? (
            resolved.currentState.units.target.combatState.state
              .armor as Record<string, number>
          )[VehicleLocation.FRONT]
        : undefined,
    ).toBe(5);
    expect(diceRoller).toHaveBeenCalledTimes(2);
  });

  it('uses hull-down vehicle fixed turret location without consuming a location roll', () => {
    let session = createGameSession(config(), [
      mechUnit('attacker'),
      vehicleUnit({
        turretType: TurretType.SINGLE,
        armor: vehicleArmor({
          [VehicleLocation.FRONT]: 10,
          [VehicleLocation.TURRET]: 10,
        }),
        structure: vehicleArmor({
          [VehicleLocation.FRONT]: 5,
          [VehicleLocation.TURRET]: 5,
        }),
      }),
    ]);
    session = markTargetHullDown(session);
    const diceRoller = diceRollerFor([[6, 6]]);

    const resolved = resolveAttack(
      session,
      attackEvent(session.id, session.events.length),
      diceRoller,
    );

    const attackResolved = resolved.events.find(
      (event) => event.type === GameEventType.AttackResolved,
    )!;
    expect((attackResolved.payload as IAttackResolvedPayload).location).toBe(
      VehicleLocation.TURRET,
    );

    const damageApplied = resolved.events.find(
      (event) => event.type === GameEventType.DamageApplied,
    )!;
    expect((damageApplied.payload as IDamageAppliedPayload).location).toBe(
      VehicleLocation.TURRET,
    );
    expect(diceRoller).toHaveBeenCalledTimes(1);
  });

  it('dispatches vehicle TAC critical effects into replay-visible state', () => {
    const session = createGameSession(config(), [
      mechUnit('attacker'),
      vehicleUnit(),
    ]);
    const diceRoller = diceRollerFor([
      [6, 6],
      [1, 1],
    ]);
    const d6Roller = d6RollerFor([3, 3]);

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
      'driver_hit',
    );

    expect(
      resolved.events.some(
        (event) => event.type === GameEventType.VehicleCrewStunned,
      ),
    ).toBe(false);
    expect(
      resolved.currentState.units.target.combatState?.kind === 'vehicle'
        ? resolved.currentState.units.target.combatState.state.motive.driverHits
        : undefined,
    ).toBe(1);
  });

  const ablative = {
    armorTypeByLocation: {
      [VehicleLocation.FRONT]: 'Anti-Penetrative Ablation',
    },
  };
  // TWGameManager.java:23254-23264; nothing on a roll of 5, the driver on 6.
  it.each([
    [{ unitQuirks: ['prototype'] }, 2],
    [{ unitQuirks: ['poor_work'] }, 1],
    [{ unitQuirks: ['prototype', 'poor_work'] }, 3],
    [ablative, -2],
  ])('the struck vehicle changes its critical roll: %j', (own, bonus) => {
    const criticals = (total: number) => {
      const session = createGameSession(config(), [
        mechUnit('attacker'),
        { ...vehicleUnit(), ...own },
      ]);
      return resolveAttack(
        session,
        attackEvent(session.id),
        diceRollerFor([
          [6, 6],
          [1, 1],
        ]),
        d6RollerFor([1, total - 1]),
      )
        .events.filter(({ type }) => type === GameEventType.CriticalHitResolved)
        .map(({ payload }) => (payload as ICriticalHitResolvedPayload).effect);
    };
    expect(criticals(5 - bonus)).toEqual([]);
    expect(criticals(6 - bonus)).toEqual(['driver_hit']);
  });

  it('emits crit-induced ammo explosions for vehicle ammo crits', () => {
    let session = createGameSession(config(), [
      mechUnit('attacker'),
      {
        ...vehicleUnit({
          turretType: TurretType.SINGLE,
          armor: vehicleArmor({
            [VehicleLocation.FRONT]: 10,
            [VehicleLocation.TURRET]: 0,
          }),
          structure: vehicleArmor({
            [VehicleLocation.FRONT]: 5,
            [VehicleLocation.TURRET]: 10,
          }),
        }),
        ammoConstruction: [
          {
            binId: 'ac10-turret',
            weaponType: 'AC/10',
            location: VehicleLocation.TURRET,
            maxRounds: 5,
            damagePerRound: 10,
            isExplosive: true,
          },
        ],
      },
    ]);
    session = markTargetHullDown(session);
    const diceRoller = diceRollerFor([[6, 6]]);
    const d6Roller = d6RollerFor([5, 6]);

    const resolved = resolveAttack(
      session,
      attackEvent(session.id, session.events.length),
      diceRoller,
      d6Roller,
    );

    expect(
      resolved.events.some(
        (event) => event.type === GameEventType.AmmoExplosion,
      ),
    ).toBe(true);
    expect(
      resolved.events.some(
        (event) => event.type === GameEventType.UnitDestroyed,
      ),
    ).toBe(true);
    expect(resolved.currentState.units.target.destroyed).toBe(true);
    expect(
      resolved.currentState.units.target.combatState?.kind === 'vehicle'
        ? resolved.currentState.units.target.combatState.state.destructionCause
        : undefined,
    ).toBe('ammo_explosion');
    expect(
      (
        resolved.events.find(
          (event) => event.type === GameEventType.UnitDestroyed,
        )!.payload as IUnitDestroyedPayload
      ).cause,
    ).toBe('ammo_explosion');
  });

  it('falls through turret ammo crits when no explosive ammo is represented', () => {
    let session = createGameSession(config(), [
      mechUnit('attacker'),
      vehicleUnit({
        turretType: TurretType.SINGLE,
        armor: vehicleArmor({
          [VehicleLocation.FRONT]: 10,
          [VehicleLocation.TURRET]: 0,
        }),
        structure: vehicleArmor({
          [VehicleLocation.FRONT]: 5,
          [VehicleLocation.TURRET]: 10,
        }),
      }),
    ]);
    session = markTargetHullDown(session);
    const diceRoller = diceRollerFor([[6, 6]]);
    const d6Roller = d6RollerFor([5, 6]);

    const resolved = resolveAttack(
      session,
      attackEvent(session.id, session.events.length),
      diceRoller,
      d6Roller,
    );

    const critical = resolved.events.find(
      (event) => event.type === GameEventType.CriticalHitResolved,
    )!;
    expect((critical.payload as ICriticalHitResolvedPayload).effect).toBe(
      'turret_destroyed',
    );
    expect(
      resolved.events.some(
        (event) => event.type === GameEventType.AmmoExplosion,
      ),
    ).toBe(false);
    expect(
      resolved.events.some(
        (event) => event.type === GameEventType.UnitDestroyed,
      ),
    ).toBe(true);
    expect(resolved.currentState.units.target.destroyed).toBe(true);
    expect(
      resolved.currentState.units.target.combatState?.kind === 'vehicle'
        ? resolved.currentState.units.target.combatState.state.destructionCause
        : undefined,
    ).toBe('turret_destroyed');
    expect(
      (
        resolved.events.find(
          (event) => event.type === GameEventType.UnitDestroyed,
        )!.payload as IUnitDestroyedPayload
      ).cause,
    ).toBe('damage');
  });

  it('rounds the post-motive-damage flank MP up in the motive penalty event', () => {
    const session = createGameSession(config(), [
      mechUnit('attacker'),
      vehicleUnit({
        originalCruiseMP: 5,
        armor: vehicleArmor({ [VehicleLocation.FRONT]: 3 }),
        structure: vehicleArmor({ [VehicleLocation.FRONT]: 10 }),
      }),
    ]);
    const diceRoller = diceRollerFor([
      [6, 6],
      [2, 2],
    ]);
    // A 4 on the location table damages the motive system. 5 + 5 is heavy
    // damage, half of the cruise MP; 1 + 1 is a critical roll without effect.
    const d6Roller = d6RollerFor([5, 5, 1, 1]);

    const resolved = resolveAttack(
      session,
      attackEvent(session.id),
      diceRoller,
      d6Roller,
    );

    const penalty = resolved.events.find(
      (event) => event.type === GameEventType.MotivePenaltyApplied,
    )!;
    // Cruise 5 - 2 = 3; flank ceil(3 x 1.5) = 5 (MegaMek Entity.getRunMP).
    expect(penalty.payload).toMatchObject({
      previousCruiseMP: 5,
      newCruiseMP: 3,
      newFlankMP: 5,
    });
  });
});
