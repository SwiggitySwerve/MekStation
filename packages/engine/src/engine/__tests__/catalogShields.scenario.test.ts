/**
 * What a shield does without any order (BipedMek.java:154-161,
 * Mek.java:1839-1865, TWRulesPhysical.java:76-83, MegaMek 48fcb2f64a1b).
 */
import { GameEventType, type IAttackDeclaredPayload } from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';

const EXPERIMENTAL = 'battlemechs/6-dark-age/experimental';
/** 75 tons, walk 4, medium shield in the right arm. */
const BLACK_KNIGHT = `${EXPERIMENTAL}/Black Knight BLK-NT-2Y`;
/** 85 tons, walk 5, large shield in the left arm. */
const SASQUATCH = 'battlemechs/4-clan-invasion/standard/Sasquatch SQS-TH-002';
/** 50 tons, walk 5, jump 4, medium shield in the left arm. */
const CENTURION = `${EXPERIMENTAL}/Centurion CN11-OD`;
/** 50 tons, walk 5, jump 5, small shield in the left arm. */
const TREBUCHET = 'battlemechs/6-dark-age/standard/Trebuchet TBT-XK7';

const movement = (file: string) => {
  const capability = catalogBattle(file, 1).session.getMovementCapability(
    'attacker',
  );
  return [capability?.walkMP, capability?.runMP, capability?.jumpMP];
};

describe('a shield, with no order given', () => {
  it.each([
    ['a medium shield takes 1 walking MP', BLACK_KNIGHT, [3, 5, 0]],
    ['a large shield takes 1 walking MP', SASQUATCH, [4, 6, 0]],
    ['a medium shield takes 1 jumping MP', CENTURION, [4, 6, 3]],
    ['a small shield costs nothing', TREBUCHET, [5, 8, 5]],
  ])('%s', (_case, file, expected) => {
    expect(movement(file)).toEqual(expected);
  });

  it('adds 1 to hit for a weapon in its arm only', () => {
    const battle = catalogBattle(TREBUCHET, 3);
    const weapon = (location: string) => {
      const found = battle.attacker.weapons.find(
        (candidate) => candidate.location === location,
      );
      if (!found) throw new Error(`No weapon in ${location}`);
      return found.id;
    };
    const shieldArm = weapon('LEFT_ARM');
    const elsewhere = battle.attacker.weapons.find(
      ({ location }) => location !== 'LEFT_ARM',
    );
    if (!elsewhere) throw new Error('No other weapon');
    const { events } = battle.fire([shieldArm, elsewhere.id], []);
    const declaration = events.find(
      ({ type }) => type === GameEventType.AttackDeclared,
    )?.payload as IAttackDeclaredPayload;
    const shield = (id: string) =>
      declaration.weaponAttacks
        ?.find(({ weaponId }) => weaponId === id)
        ?.modifiers?.find(({ name }) => name === 'Shield');
    expect(shield(shieldArm)).toMatchObject({ value: 1 });
    expect(shield(elsewhere.id)).toBeUndefined();
  });
});
