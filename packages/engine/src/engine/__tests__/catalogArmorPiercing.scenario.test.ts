/**
 * Armor-piercing autocannon rounds: +1 to hit, and a hit that stays in the
 * armor still rolls for a critical, worse the larger the gun (MegaMek
 * 48fcb2f64a1b TWRulesAmmo.java:50-88, ACAPHandler.java:176,
 * TWDamageManager.java:714-721,3163-3186).
 */
import {
  GameEventType,
  GameSide,
  type ICriticalHitResolvedPayload,
  type IAttackDeclaredPayload,
  type ILocationDamage,
} from '@/types/gameplay';
import { armorPiercingCriticalModifier } from '@/utils/gameplay/armorPiercing';

import {
  adapted,
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
} from './catalogBattle';

const EMPEROR = 'battlemechs/1-age-of-war/standard/Emperor EMP-1A';

/** The Emperor with its AC/5 rounds replaced, as the customizer writes them. */
function withRounds(slotName: string): CatalogUnitFile {
  const unit = readCatalogUnit(EMPEROR);
  const criticalSlots = Object.fromEntries(
    Object.entries(unit.criticalSlots!).map(([location, slots]) => [
      location,
      slots.map((slot) => (slot === 'IS Ammo AC/5' ? slotName : slot)),
    ]),
  );
  return { ...unit, criticalSlots };
}

const ARMOR_PIERCING = withRounds('AC/5 Armor-Piercing Ammo');

/**
 * Fire the AC/5: attack 6+6, a hit on the Atlas's center torso (3+4), then the
 * critical roll of 6+6 (each of its dice draws a pair) and the slot it picks.
 */
function fire(unit: CatalogUnitFile, target?: string) {
  const battle = catalogBattle(unit, 8, target);
  const gun = battle.attacker.weapons.find(({ name }) => name === 'AC/5')!;
  const { events, diceDrawn } = battle.fire([gun.id], [6, 6, 3, 4, 6, 6, 6, 6]);
  const declared = events.find(
    ({ type }) => type === GameEventType.AttackDeclared,
  )!.payload as IAttackDeclaredPayload;
  return {
    toHit: declared.weaponAttacks![0].toHitNumber!,
    diceDrawn,
    criticals: events
      .filter(({ type }) => type === GameEventType.CriticalHitResolved)
      .map(({ payload }) => payload as ICriticalHitResolvedPayload),
  };
}

describe('armor-piercing AC/5 rounds', () => {
  it('load as their own half-size bins', () => {
    const { ammoState } = adapted(ARMOR_PIERCING, GameSide.Player, 'a');
    const bins = Object.values(ammoState ?? {}).filter(
      (bin) => bin.weaponType === 'ac-5',
    );
    expect(bins.length).toBeGreaterThan(0);
    for (const bin of bins) {
      expect(bin).toMatchObject({
        maxRounds: 10,
        munition: 'armor-piercing',
      });
    }
  });

  it('are one harder to hit with than standard rounds', () => {
    expect(
      fire(ARMOR_PIERCING).toHit - fire(readCatalogUnit(EMPEROR)).toHit,
    ).toBe(1);
  });

  it('roll for a critical on a hit that stays in the armor', () => {
    const standard = fire(readCatalogUnit(EMPEROR));
    const piercing = fire(ARMOR_PIERCING);
    expect(standard.criticals).toEqual([]);
    // 12 on the dice, -3 for an AC/5: one critical hit.
    expect(piercing.criticals).toHaveLength(1);
    expect(piercing.criticals[0]).toMatchObject({ location: 'center_torso' });
    expect(piercing.diceDrawn).toBeGreaterThan(standard.diceDrawn);
  });
});

describe('armor-piercing rounds against a vehicle', () => {
  it('roll for a critical on a hit that stays in the armor', () => {
    const target = 'vehicles/Demolisher II Heavy Tank';
    const standard = fire(readCatalogUnit(EMPEROR), target);
    const piercing = fire(ARMOR_PIERCING, target);
    // The extra roll is the only difference between the two shots' dice.
    expect(piercing.diceDrawn).toBeGreaterThan(standard.diceDrawn);
  });
});

describe('the critical roll of an armor-piercing round', () => {
  const bin = { weaponType: 'ac-20', munition: 'armor-piercing' } as const;
  const hit = {
    location: 'center_torso',
    damage: 20,
    armorDamage: 20,
    structureDamage: 0,
    transferredDamage: 0,
    destroyed: false,
  } as ILocationDamage;
  const on = (armor: string) =>
    armorPiercingCriticalModifier(bin, hit, { center_torso: armor });

  it.each([
    ['ac-2', -4],
    ['ac-5', -3],
    ['ac-10', -2],
    ['ac-20', -1],
  ])('takes %s by its calibre', (weaponType, modifier) => {
    expect(
      armorPiercingCriticalModifier({ ...bin, weaponType }, hit, undefined),
    ).toBe(modifier);
  });

  it('is changed or refused by special armor', () => {
    expect(on('Reflective')).toBe(1);
    expect(on('Impact-Resistant')).toBe(0);
    expect(on('Hardened')).toBeUndefined();
    expect(on('Ferro-Lamellor')).toBeUndefined();
    expect(on('Reactive')).toBeUndefined();
  });

  it('is not rolled once the structure is reached', () => {
    const opened = { ...hit, structureDamage: 1 };
    expect(
      armorPiercingCriticalModifier(bin, opened, undefined),
    ).toBeUndefined();
  });
});
