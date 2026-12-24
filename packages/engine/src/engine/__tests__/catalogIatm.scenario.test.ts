/**
 * The improved ATM locks on like a Streak launcher: a hit lands every
 * missile, a miss fires nothing (CLIATMHandler.java:412-466, MegaMek
 * 48fcb2f64a1b). Standard rounds do 2 a missile, in the ATM's
 * groups of 5 (TWRulesWeapons.java:65).
 */
import type { IGameEvent } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';

const of = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((e) => e.type === type).map((e) => e.payload as T);

describe.each([
  ['Dragonfly Z', /-iatm-3-/, [5, 1]],
  ['Pariah (Septicemia) Z', /-iatm-12-/, [5, 5, 5, 5, 4]],
])('%s iATM', (name, mount, groups) => {
  const fire = (dice: readonly number[]) => {
    const battle = catalogBattle(`battlemechs/5-civil-war/standard/${name}`, 8);
    const launcher = battle.attacker.weapons.find((w) => mount.test(w.id))!;
    return battle.fire([launcher.id], dice).events;
  };

  it('lands every missile on a hit', () => {
    const damage = of<{ damage: number }>(
      fire([6, 6, 1, 2]),
      GameEventType.DamageApplied,
    ).map((hit) => hit.damage);
    expect(damage).toEqual(groups);
  });

  it('fires nothing on a miss', () => {
    const events = fire([1, 2]);
    expect(of(events, GameEventType.AmmoConsumed)).toEqual([]);
  });
});
