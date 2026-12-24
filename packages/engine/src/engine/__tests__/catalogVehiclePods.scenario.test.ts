/**
 * The B- and M-Pods of a vehicle are weapons to a critical hit: one may jam
 * or be destroyed, and a loaded one explodes as it is destroyed, for 2 and 5
 * points (MegaMek 48fcb2f64a1b TWGameManager.java:22604-22687,
 * TWRulesExplosions.java:189-194, BPodWeapon.java:84, MPodWeapon.java:78).
 */
import type {
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** One B-Pod on each side, the front one alone in its location. */
const SHERIFF = 'vehicles/Sheriff Infantry Support Tank';
/** One M-Pod, alone at the front. */
const PROWLER = 'vehicles/Prowler Multi-Terrain Vehicle (RAF)';

/** The die that makes the critical at the front this result. */
const JAM = 2;
const DESTROY = 6;

/** A laser hits the front and rolls a critical there. */
function hitFront(file: string, critical: number) {
  const battle = catalogBattle(ATLAS, 3, file);
  const laser = battle.attacker.weapons.find(({ name }) =>
    /medium laser/i.test(name),
  )!;
  const dice = [6, 6, 1, 1, 5, 3, critical];
  const { events } = battle.fire([laser.id], dice);
  const of = <T>(type: GameEventType) =>
    events
      .filter((event) => event.type === type)
      .map(({ payload }) => payload as T);
  return {
    battle,
    criticals: of<ICriticalHitResolvedPayload>(
      GameEventType.CriticalHitResolved,
    ),
    damage: of<IDamageAppliedPayload>(GameEventType.DamageApplied),
  };
}

it('explodes in the tank that loses it to a critical', () => {
  // The Sheriff has CASE, which leads the blast to its rear armor.
  for (const [file, name, points, location] of [
    [SHERIFF, 'B-Pod', 2, 'Rear'],
    [PROWLER, 'M-Pod', 5, 'Front'],
  ] as const) {
    const { criticals, damage } = hitFront(file, DESTROY);
    expect(criticals[0]).toMatchObject({
      effect: 'weapon_destroyed',
      componentName: name,
      explosionDamage: points,
    });
    expect(damage[1]).toMatchObject({ location, damage: points });
  }
});

it('jams like a gun, and does not explode', () => {
  const { criticals, damage } = hitFront(SHERIFF, JAM);
  expect(criticals).toMatchObject([
    { effect: 'weapon_jammed', componentName: 'B-Pod' },
  ]);
  expect(damage).toHaveLength(1);
});

it('is never offered as a gun to fire', () => {
  const { attacker } = catalogBattle(SHERIFF, 3);
  expect(attacker.weapons.map(({ name }) => name)).toEqual([
    'Light AC/5',
    'Light AC/5',
  ]);
});
