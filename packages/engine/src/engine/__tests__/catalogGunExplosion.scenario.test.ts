/**
 * A gun that explodes does so once, when a critical first hits it, and does
 * its damage inside the 'Mech (MegaMek 48fcb2f64a1b
 * TWGameManager.java:20889-20954,24487).
 */
import {
  GameEventType,
  GameSide,
  type ICriticalHitResolvedPayload,
  type IDamageAppliedPayload,
} from '@/types/gameplay';

import { adaptUnitFromData } from '../adapters/CompendiumAdapter';
import { catalogBattle, readCatalogUnit } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** A Gauss rifle in the right torso: 8 armor, 8 structure, no CASE. */
const HOLLANDER = 'battlemechs/4-clan-invasion/advanced/Hollander BZK-F3';

/** Two medium lasers hit the right torso; the second one gets through. */
const TORSO = [6, 6, 3, 3, 6, 6, 3, 3];

function criticals(dice: readonly number[]) {
  const battle = catalogBattle(ATLAS, 3, HOLLANDER);
  const lasers = battle.attacker.weapons
    .filter(({ name }) => /medium laser/i.test(name))
    .slice(0, 2)
    .map(({ id }) => id);
  const { events } = battle.fire(lasers, [...TORSO, ...dice]);
  const of = <T>(type: GameEventType) =>
    events
      .filter((event) => event.type === type)
      .map(({ payload }) => payload as T);
  return {
    unit: battle.session.getSession().currentState.units.target,
    gauss: battle.target.weapons.find(({ name }) => /gauss/i.test(name))!.id,
    crits: of<ICriticalHitResolvedPayload>(GameEventType.CriticalHitResolved),
    damage: of<IDamageAppliedPayload>(GameEventType.DamageApplied),
  };
}

describe("a 'Mech's Gauss rifle hit by a critical", () => {
  // Each critical die is the first of a rolled pair: 4 + 4 is one critical
  // hit, and 1 then 3 picks the third slot, the first of the Gauss rifle.
  it('explodes for 20 inside its torso and is lost', () => {
    const { unit, gauss, crits, damage } = criticals([4, 1, 4, 1, 1, 1, 3, 1]);
    expect(crits[0]).toMatchObject({
      location: 'right_torso',
      weaponId: gauss,
      explosionDamage: 20,
    });
    // 8 armor and 2 structure went to the lasers, so 6 of the 20 fit here and
    // the rest goes on to the center torso.
    expect(damage.map((hit) => [hit.location, hit.damage])).toEqual([
      ['right_torso', 5],
      ['right_torso', 5],
      ['right_torso', 20],
      ['center_torso', 14],
    ]);
    expect(unit.componentDamage?.weaponsDestroyed).toContain(gauss);
    expect(unit.destroyedLocations).toContain('right_torso');
  });

  it('explodes once when two of its slots are hit', () => {
    const { crits, gauss } = criticals([5, 1, 5, 1, 1, 1, 3, 1, 1, 1, 4, 1]);
    const ofGun = crits.filter(({ weaponId }) => weaponId === gauss);
    expect(ofGun).toHaveLength(2);
    expect(ofGun.filter((crit) => crit.explosionDamage)).toHaveLength(1);
  });
});

const CASES: readonly (readonly [string, RegExp, number])[] = [
  ['4-clan-invasion/advanced/Albatross ALB-4U', /gauss/i, 16],
  ['4-clan-invasion/advanced/Atlas AS7-S2', /gauss/i, 25],
  ['5-civil-war/experimental/Barghest BGS-4X', /gauss/i, 30],
  ['3-succession-wars/experimental/Devastator DVS-2-EC', /gauss/i, 20],
  ['4-clan-invasion/experimental/Tsunami TS-P1D', /magshot/i, 3],
  ['5-civil-war/advanced/Fire Scorpion 3', /gauss/i, 3],
  ['5-civil-war/advanced/Bowman 3', /hag|hyper/i, 10],
  ['5-civil-war/standard/Cephalus D', /improvedheavylarge/i, 8],
  ['6-dark-age/standard/Emperor EMP-6X', /hyperlaser/i, 10],
  ['6-dark-age/experimental/Catapult II CPLT-L7', /tsemp/i, 10],
  ['6-dark-age/standard/Icarus II ICR-2X', /tsemp/i, 10],
  ['4-clan-invasion/standard/Aquagladius AQS-3', /taser/i, 6],
];

const slotDamage = (file: string, gun: RegExp): readonly unknown[] => {
  const unit = adaptUnitFromData(readCatalogUnit(file), {
    side: GameSide.Player,
  });
  return Array.from(
    new Set(
      Object.values(unit?.criticalSlotManifest ?? {})
        .flat()
        .filter(
          (slot) =>
            slot.componentType === 'weapon' && gun.test(slot.componentName),
        )
        .map((slot) => slot.explosionDamage),
    ),
  );
};

describe('the damage of every gun that explodes', () => {
  it.each(CASES)('%s: %s does %i', (file, gun, expected) => {
    expect(slotDamage(`battlemechs/${file}`, gun)).toEqual([expected]);
  });

  it('is none for a gun that does not', () => {
    expect(slotDamage(ATLAS, /AC|Laser|LRM|SRM/i)).toEqual([undefined]);
  });
});
