/**
 * Armor-piercing autocannon rounds: +1 to hit, and a hit that stays in the
 * armor still rolls for a critical, worse the larger the gun (MegaMek
 * 48fcb2f64a1b TWRulesAmmo.java:50-88, ACAPHandler.java:176,
 * TWDamageManager.java:714-721,3163-3186). Hardened and Ferro-Lamellor armor
 * do not reduce their damage (TWDamageManager.java:3485-3490,3615-3619).
 * A ton holds four fifths of the standard rounds and is worth as much
 * Battle Value (AmmoType.java:1054-1066,16643-16644).
 */
import {
  GameEventType,
  GameSide,
  type ICriticalHitResolvedPayload,
  type IDamageAppliedPayload,
  type IAttackDeclaredPayload,
  type ILocationDamage,
} from '@/types/gameplay';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { armorPiercingCriticalModifier } from '@/utils/gameplay/armorPiercing';
import { absorbWithArmor } from '@/utils/gameplay/damage/specialArmor';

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

/** An Atlas with this autocannon and two tons of these rounds. */
function atlasWith(size: number, slots: number, rounds: string) {
  const base = readCatalogUnit(
    'battlemechs/2-star-league/standard/Atlas AS7-D',
  );
  return {
    ...base,
    equipment: [
      ...(base.equipment as { id: string }[]).filter(
        ({ id }) => id !== 'ac-20',
      ),
      { id: `ac-${size}`, location: 'RIGHT_TORSO' },
    ],
    criticalSlots: {
      ...base.criticalSlots,
      RIGHT_TORSO: [
        ...Array<string>(slots).fill(`Autocannon/${size}`),
        rounds,
        rounds,
      ],
    },
  };
}

// Size, slots, shots per ton, MegaMek 0.51.01.17's BV for the 'Mech.
describe.each([
  [2, 1, 36, 1734],
  [5, 4, 16, 1775],
])('AC/%i armor-piercing rounds', (size, slots, shots, bv) => {
  const unit = atlasWith(size, slots, `IS Armor-Piercing Ammo AC/${size}`);

  it(`come ${shots} to the ton`, () => {
    const { ammoState } = adapted(unit, GameSide.Player, 'a');
    const bins = Object.values(ammoState ?? {}).filter(
      (bin) => bin.weaponType === `ac-${size}`,
    );
    expect(bins.map((bin) => bin.maxRounds)).toEqual([shots, shots]);
  });

  it("are worth the standard rounds' Battle Value", () => {
    expect(calculateUnitBV(unit)).toBe(bv);
  });
});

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
        maxRounds: 16,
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

describe('an armor-piercing round against armor that reduces damage', () => {
  it('breaks hardened armor point for point, a half point counting whole', () => {
    expect(absorbWithArmor(3, 5, 'Hardened', 'armor-piercing')).toMatchObject({
      armorDamage: 3,
      remainingDamage: 2,
    });
    expect(absorbWithArmor(2.5, 5, 'Hardened', 'armor-piercing')).toMatchObject(
      {
        armorDamage: 2.5,
        remainingDamage: 2,
      },
    );
  });

  /** Armor the first hit of the AC/5 takes off the target's struck location. */
  const lost = (unit: CatalogUnitFile, target: string) => {
    const battle = catalogBattle(unit, 8, target);
    const gun = battle.attacker.weapons.find(({ name }) => name === 'AC/5')!;
    const [first] = battle
      .fire([gun.id], [6, 6, 3, 4])
      .events.filter(({ type }) => type === GameEventType.DamageApplied)
      .map(({ payload }) => payload as IDamageAppliedPayload);
    return battle.target.armor[first.location] - first.armorRemaining;
  };

  it.each([
    [
      'BattleMech',
      "battlemechs/3-succession-wars/standard/Titan TI-1Ak 'Highshooter'",
      2.5,
    ],
    ['vehicle', 'vehicles/Ballista Artillery Trailer', 2.5],
  ])('takes 5 points off a hardened %s', (_, target, standard) => {
    expect(lost(readCatalogUnit(EMPEROR), target)).toBe(standard);
    expect(lost(ARMOR_PIERCING, target)).toBe(5);
  });
});

describe('armor-piercing rounds against an aircraft', () => {
  it('take their full damage from Ferro-Lamellor armor', () => {
    const lost = (unit: CatalogUnitFile) => {
      // Ten hexes is where the two deploy, so neither has to walk.
      const battle = catalogBattle(unit, 10, 'aerospace/Slayer SL-CX1');
      const gun = battle.attacker.weapons.find(({ name }) => name === 'AC/5')!;
      const [first] = battle
        .fire([gun.id], [6, 6, 3, 4])
        .events.filter(({ type }) => type === GameEventType.DamageApplied)
        .map(({ payload }) => payload as IDamageAppliedPayload);
      const arc =
        first.location.charAt(0).toLowerCase() +
        first.location.slice(1).replace(/ /g, '');
      return battle.target.armor[arc] - first.armorRemaining;
    };
    expect(lost(readCatalogUnit(EMPEROR))).toBe(4);
    expect(lost(ARMOR_PIERCING)).toBe(5);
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

  it('is 2 worse on a glancing hit', () => {
    expect(armorPiercingCriticalModifier(bin, hit, undefined, -2)).toBe(-3);
  });

  it('is not rolled once the structure is reached', () => {
    const opened = { ...hit, structureDamage: 1 };
    expect(
      armorPiercingCriticalModifier(bin, opened, undefined),
    ).toBeUndefined();
  });
});
