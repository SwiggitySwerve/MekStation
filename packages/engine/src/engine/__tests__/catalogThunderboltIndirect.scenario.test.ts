/**
 * A Thunderbolt launcher over an obstacle (ThunderboltWeapon.java sets
 * F_INDIRECT_FIRE, MegaMek 48fcb2f64a1b): one missile, so no cluster roll.
 */
import type { IAttackDeclaredPayload, IGameEvent } from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { GameEventType } from '@/types/gameplay';
import { weaponFireModes } from '@/utils/gameplay/weaponAttackBuilder';

import { catalogBattle } from './catalogBattle';

const BOMBARD = 'battlemechs/4-clan-invasion/standard/Bombard BMB-013';

const of = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((e) => e.type === type).map((e) => e.payload as T);

function fireOverWoods(mode?: WeaponFireMode) {
  const battle = catalogBattle(BOMBARD, 8, undefined, [], {
    friend: 'battlemechs/2-star-league/standard/Atlas AS7-D',
    woods: [
      { q: -2, r: 1 },
      { q: -2, r: 2 },
    ],
  });
  battle.nextWeaponPhase();
  const launcher = battle.attacker.weapons.find((w) =>
    w.name.startsWith('Thunderbolt'),
  )!;
  const shot = battle.fire(
    [launcher.id],
    [6, 6, 3, 4],
    mode && { [launcher.id]: mode },
  );
  return { ...shot, launcher };
}

describe('Thunderbolt 15 indirect fire', () => {
  it('is offered to the player', () => {
    const { launcher } = fireOverWoods();
    expect(weaponFireModes(launcher.id, launcher.name)).toEqual([
      'Direct',
      'Indirect',
    ]);
  });

  it('delivers its one missile over the woods, one harder for it', () => {
    const { events } = fireOverWoods('Indirect');
    expect(of(events, GameEventType.AttackInvalid)).toEqual([]);
    expect(of(events, GameEventType.DamageApplied)).toEqual([
      expect.objectContaining({ damage: 15 }),
    ]);
    const [declared] = of<IAttackDeclaredPayload>(
      events,
      GameEventType.AttackDeclared,
    );
    expect(declared.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: expect.stringMatching(/indirect/i),
          value: 1,
        }),
      ]),
    );
  });
});
