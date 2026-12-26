/** Critical slots of a catalog BattleMech's guns, including guns that lie in
 * two locations. */
import { GameEventType, type IGameEvent } from '@/types/gameplay';

import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
  type CatalogUnitFile,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
// Each AC/20 has 8 slots in an arm and 2 in that side's torso.
const KING_CRAB =
  catalogUnitFiles('battlemechs').find((file) =>
    file.endsWith('/King Crab KGC-000'),
  ) ?? '';

/** The King Crab with no armour on its left arm. */
function bareArmKingCrab(): CatalogUnitFile {
  const unit = readCatalogUnit(KING_CRAB);
  const armor = unit.armor as unknown as {
    allocation: Record<string, unknown>;
  };
  return {
    ...unit,
    armor: { ...armor, allocation: { ...armor.allocation, LEFT_ARM: 0 } },
  } as unknown as CatalogUnitFile;
}

/** Shoot the bare left arm with one Atlas weapon, then let the King Crab fire. */
function crabFiresAfter(
  weaponId: string,
  dice: readonly number[],
): readonly string[] {
  const battle = catalogBattle(ATLAS, 2, bareArmKingCrab());
  // Attack 4+4, location 5+5 (left arm).
  battle.fire([weaponId], [4, 4, 5, 5, ...dice]);
  battle.nextWeaponPhase();
  const guns = battle.target.weapons
    .filter(({ name }) => name === 'AC/20')
    .map(({ id }) => id);
  const from = battle.session.getSession().events.length;
  battle.session.applyAttack(battle.target.id, battle.attacker.id, guns);
  battle.load([4, 4, 4, 4, 4, 4, 4, 4]);
  battle.session.advancePhase();
  return battle.session
    .getSession()
    .events.slice(from)
    .filter(({ type }: IGameEvent) => type === GameEventType.AttackResolved)
    .map(({ payload }) => (payload as { weaponId: string }).weaponId);
}

describe('Critical slots of catalog BattleMech weapons', () => {
  it('loses a split gun to a critical hit in its arm slots, once', () => {
    // Each single die is the first of a rolled pair. Crit roll 4+4 (one
    // critical); slot dice 1 and 5 pick the arm's fifth slot.
    const fired = crabFiresAfter(
      'atlas-as7-d-medium-laser-1',
      [4, 1, 4, 1, 1, 1, 5, 1],
    );
    expect(fired).toEqual(['king-crab-kgc-000-ac-20-2']);
  });

  it('loses a split gun with either of its locations', () => {
    // The Atlas AC/20 takes the whole arm off.
    const fired = crabFiresAfter('atlas-as7-d-ac-20-1', []);
    expect(fired).toEqual(['king-crab-kgc-000-ac-20-2']);
  });
});
