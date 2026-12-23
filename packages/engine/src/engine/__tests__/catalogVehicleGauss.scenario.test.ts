/**
 * A vehicle's Gauss weapon that a "weapon destroyed" critical takes explodes
 * into the internal structure of its location; with CASE the damage goes to
 * the rear armor and the crew is stunned (MegaMek 48fcb2f64a1b
 * TWGameManager.java:22634-22637,24529-24605,
 * TWDamageManager.java:1754-1780,3087-3120).
 */
import type {
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** A Gauss rifle and a Silver Bullet Gauss in the turret; no CASE. */
const CHALLENGER = 'vehicles/Challenger MBT Mk. XV';
/** A Gauss rifle among the turret guns, and CASE. */
const AJAX = 'vehicles/Ajax Assault Tank Prime';
/** AP Gauss rifles beside lasers in the turret; no CASE. */
const ATHENA = 'vehicles/Athena Combat Vehicle (HAG)';
/** Dice that hit a tank's turret and roll "weapon destroyed". */
const TURRET = [6, 6, 5, 3, 5, 3];

/**
 * A medium laser hits through the armor and its critical takes a gun of the
 * location: the highest Battle Value on a 4-6, the lowest on a 1-3.
 */
function loseGun(file: string, die: number) {
  const battle = catalogBattle(ATLAS, 3, file);
  const laser = battle.attacker.weapons.find((w) =>
    /medium laser/i.test(w.name),
  )!;
  const unit = () =>
    battle.session.getSession().currentState.units[battle.target.id];
  const vehicle = () => {
    const { combatState } = unit();
    if (combatState?.kind !== 'vehicle') throw new Error('Not a vehicle');
    return combatState.state;
  };
  const before = { ...unit() };
  const { events } = battle.fire([laser.id], [6, 6, ...TURRET, die, 3]);
  const of = <T>(type: GameEventType) =>
    events
      .filter((event) => event.type === type)
      .map(({ payload }) => payload as T);
  return {
    unit,
    vehicle,
    before,
    criticals: of<ICriticalHitResolvedPayload>(
      GameEventType.CriticalHitResolved,
    ),
    damage: of<IDamageAppliedPayload>(GameEventType.DamageApplied),
  };
}

describe('a Gauss weapon lost to a critical', () => {
  it('explodes and destroys a tank without CASE', () => {
    const { unit, criticals, damage, before } = loseGun(CHALLENGER, 4);
    expect(criticals).toMatchObject([
      { effect: 'weapon_destroyed', explosionDamage: 20 },
    ]);
    expect(criticals[0].componentName).toMatch(/Gauss/);
    // The laser's hit, then the explosion: past the armor, into the turret.
    expect(damage[1]).toMatchObject({
      location: 'Turret',
      damage: 20,
      armorRemaining: before.armor.Turret - 5,
      structureRemaining: 0,
      locationDestroyed: true,
    });
    expect(unit().destroyed).toBe(true);
  });

  it('leaves a tank standing after an AP Gauss, and rolls a critical', () => {
    const { unit, vehicle, criticals, damage } = loseGun(ATHENA, 1);
    expect(criticals.map(({ componentName }) => componentName)[0]).toBe(
      'AP Gauss Rifle',
    );
    expect(damage[1]).toMatchObject({
      location: 'Turret',
      damage: 3,
      structureRemaining: 5,
      locationDestroyed: false,
    });
    expect(criticals.map(({ effect }) => effect)).toEqual([
      'weapon_destroyed',
      'stabilizer_hit',
    ]);
    expect(unit().structure.Turret).toBe(5);
    expect(unit().destroyed).toBe(false);
  });

  it('goes to the rear armor of a tank with CASE, stunning its crew', () => {
    const { unit, vehicle, criticals, before } = loseGun(AJAX, 4);
    expect(criticals.map(({ effect }) => effect)).toEqual([
      'weapon_destroyed',
      'crew_stunned',
    ]);
    expect(criticals[0].componentName).toBe('Gauss Rifle');
    expect(unit().armor.Rear).toBe(Math.max(0, before.armor.Rear - 20));
    expect(unit().structure.Turret).toBe(before.structure.Turret);
    expect(vehicle().motive.crewStunnedPhases).toBeGreaterThan(0);
    expect(unit().destroyed).toBe(false);
  });
});
