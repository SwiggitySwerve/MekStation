/**
 * A big beast is easier to hit: the mount's size changes the roll against its
 * platoon (MegaMek 48fcb2f64 ComputeTargetToHitMods.java:331-334,
 * InfantryMount.java:50-52).
 */
import { GameEventType, type IAttackDeclaredPayload } from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** The medium laser's target number against a platoon standing on that beast. */
function toHit(mount: string): number {
  const battle = catalogBattle(ATLAS, 3, `infantry/beast-infantry-${mount}`);
  // Nobody moves in the second turn, whatever either walked to get here.
  battle.nextWeaponPhase();
  const laser = battle.attacker.weapons.find(({ name }) =>
    /medium laser/i.test(name),
  )!;
  const { events } = battle.fire([laser.id], []);
  const declared = events.find(
    ({ type }) => type === GameEventType.AttackDeclared,
  )!.payload as IAttackDeclaredPayload;
  return declared.toHitNumber!;
}

it('takes 1 off for a very large beast and 2 for a monstrous one', () => {
  const horse = toHit('horse-sniper');
  expect(toHit('elephant-needler-srm')).toBe(horse - 1);
  expect(toHit('hipposaur-smg-gl')).toBe(horse - 2);
});
