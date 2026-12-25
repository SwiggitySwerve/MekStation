/**
 * Every critical slot that names a weapon belongs to a weapon the BattleMech
 * mounted, so a critical hit there takes that gun. MegaMek builds each mount
 * from the name in its slot (MtfFile.java:1052-1056, 48fcb2f64).
 */
import { GameEventType } from '@/types/gameplay';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
} from './catalogBattle';

const MECHS = 'battlemechs';
const ATLAS = `${MECHS}/2-star-league/standard/Atlas AS7-D`;

/** The unit with no armour on one location. */
function bare(file: string, location: string): CatalogUnitFile {
  const unit = readCatalogUnit(file);
  const armor = unit.armor as unknown as {
    allocation: Record<string, unknown>;
  };
  return {
    ...unit,
    armor: {
      ...armor,
      allocation: {
        ...armor.allocation,
        [location]: location.endsWith('TORSO') ? { front: 0, rear: 0 } : 0,
      },
    },
  } as unknown as CatalogUnitFile;
}

/**
 * An Atlas medium laser hits the bare location (`hitRoll` is each location
 * die) and scores one critical hit on the location's `slot`th slot, then the
 * struck unit fires everything it has left.
 */
function firesAfterCritical(
  file: string,
  location: string,
  hitRoll: number,
  slot: number,
) {
  const battle = catalogBattle(ATLAS, 2, bare(file, location));
  const { events } = battle.fire(
    ['atlas-as7-d-medium-laser-1'],
    [4, 4, hitRoll, hitRoll, 4, 1, 4, 1, 1, 1, slot, 1],
  );
  const critical = events.flatMap((event) =>
    event.type === GameEventType.CriticalHitResolved ? [event.payload] : [],
  );
  battle.nextWeaponPhase();
  const { attacker, target, session } = battle;
  const from = session.getSession().events.length;
  session.applyAttack(
    target.id,
    attacker.id,
    target.weapons.map(({ id }) => id),
  );
  session.advancePhase();
  const fired = session
    .getSession()
    .events.slice(from)
    .flatMap((event) =>
      event.type === GameEventType.AttackResolved ? [event.payload] : [],
    )
    .map((payload) => (payload as { weaponId: string }).weaponId);
  const lost = target.weapons
    .map(({ id }) => id)
    .filter((id) => !fired.includes(id));
  return { critical, lost };
}

describe('a critical hit on a slot the gun is named differently in', () => {
  it('takes the second prototype laser and no other gun', () => {
    const { critical, lost } = firesAfterCritical(
      `${MECHS}/3-succession-wars/standard/Starslayer STY-2C-EC`,
      'LEFT_TORSO',
      4,
      6,
    );
    expect(critical).toMatchObject([
      { componentName: 'CLERMediumLaserPrototype', slotIndex: 5 },
    ]);
    expect(lost).toEqual(['starslayer-sty-2c-ec-prototype-er-medium-laser-2']);
  });

  it('takes the iNARC launcher in that arm', () => {
    const { critical, lost } = firesAfterCritical(
      `${MECHS}/4-clan-invasion/advanced/Battle Cobra BTL-C-2OC`,
      'LEFT_ARM',
      5,
      4,
    );
    expect(critical).toMatchObject([
      { componentName: 'ISImprovedNarc (OMNIPOD)', slotIndex: 3 },
    ]);
    expect(lost).toEqual(['battle-cobra-btl-c-2oc-inarc-1']);
  });

  it('takes the Clan heavy machine gun in that torso', () => {
    const { critical, lost } = firesAfterCritical(
      `${MECHS}/4-clan-invasion/advanced/Crossbow C`,
      'LEFT_TORSO',
      4,
      1,
    );
    expect(critical).toMatchObject([
      { componentName: 'CLHeavyMG (OMNIPOD)', slotIndex: 0 },
    ]);
    expect(lost).toHaveLength(1);
    expect(lost[0]).toContain('heavy-machine-gun-1');
  });
});
