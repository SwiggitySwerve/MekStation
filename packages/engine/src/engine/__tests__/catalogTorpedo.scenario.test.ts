/**
 * Torpedo launchers: torpedo ammunition, through water only, at targets in
 * water only (LRTWeapon.java, SRTWeapon.java,
 * ComputeToHitIsImpossible.java:598-610, Compute.java:1463-1465,
 * MegaMek 48fcb2f64a1b).
 */
import type {
  IAmmoConsumedPayload,
  IAttackInvalidPayload,
  IAttackResolvedPayload,
  IGameEvent,
} from '@/types/gameplay';

import { weaponOptions } from '@/lib/battle-session/soloBattleWeaponForecast';
import { GameEventType } from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';

const POOL = Array.from({ length: 17 }, (_, i) => i - 8).flatMap((r) =>
  [-2, -1, 0, 1, 2].map((q) => ({ q, r })),
);

const find = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events.find((e) => e.type === type)?.payload as T | undefined;

describe.each([
  ['5-civil-war/advanced/Avatar AV1-OU', /-lrt-15-/, 15, 'lrtorpedo-15'],
  ['2-star-league/standard/Javelin JVN-10U', /-srt-6-/, 12, 'srtorpedo-6'],
  ['5-civil-war/advanced/Thor U', /-lrt-15-/, 15, 'lrtorpedo-15'],
])('%s torpedoes', (name, mount, damage, ammunition) => {
  const fire = (water: typeof POOL) => {
    const battle = catalogBattle(`battlemechs/${name}`, 8, undefined, [], {
      water,
    });
    const launcher = battle.attacker.weapons.find((w) => mount.test(w.id))!;
    const forecast = weaponOptions(
      battle.session.getSession(),
      battle.session.getGrid(),
      { id: 'attacker', weapons: battle.attacker.weapons },
      'target',
    ).find((option) => option.id === launcher.id)!;
    const { events } = battle.fire([launcher.id], [6, 6, 6, 6]);
    return { forecast, events };
  };

  it('hit a target in the water with torpedo ammunition', () => {
    const { forecast, events } = fire(POOL);
    expect(forecast.available).toBe(true);
    expect(
      find<IAmmoConsumedPayload>(events, GameEventType.AmmoConsumed)?.binId,
    ).toContain(ammunition);
    expect(
      find<IAttackResolvedPayload>(events, GameEventType.AttackResolved)
        ?.damage,
    ).toBe(damage);
  });

  it('are refused on dry land', () => {
    const { forecast, events } = fire([]);
    expect(forecast.available).toBe(false);
    expect(
      find<IAttackInvalidPayload>(events, GameEventType.AttackInvalid)?.details,
    ).toBe('Weapon can only fire underwater.');
  });
});

it.each([
  // 10 column: a 7 brings 6 missiles, Artemis IV's 9 brings 8.
  ['Arctic Fox AF1U', 8],
  // 15 column: Artemis V's 10 brings 12.
  ['Vulture U', 12],
])('%s keeps its Artemis system on its torpedoes', (name, damage) => {
  const battle = catalogBattle(
    `battlemechs/5-civil-war/standard/${name}`,
    8,
    undefined,
    [],
    { water: POOL },
  );
  const launcher = battle.attacker.weapons.find((w) => w.isTorpedo)!;
  const { events } = battle.fire([launcher.id], [6, 6, 3, 4]);
  expect(
    find<IAttackResolvedPayload>(events, GameEventType.AttackResolved)?.damage,
  ).toBe(damage);
});
