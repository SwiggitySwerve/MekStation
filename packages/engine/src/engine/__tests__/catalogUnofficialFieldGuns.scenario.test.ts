/**
 * The 17 unofficial guns a platoon may field, each mounted on an Atlas and
 * fired in a player's battle. Numbers are MegaMek 48fcb2f64a1b's, from each
 * gun's class under weapons/unofficial/ and weapons/autoCannons/.
 */
import type { CombatLocation } from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import {
  GameEventType,
  GameSide,
  type IAttackDeclaredPayload,
  type IAttackResolvedPayload,
  type ICriticalHitResolvedPayload,
  type IDamageAppliedPayload,
} from '@/types/gameplay';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { appendPhysicalCriticalChecks } from '@/utils/gameplay/gameSessionPhysicalCriticals';
import { ignitionNumber } from '@/utils/gameplay/hexFire';

import { adapted, catalogBattle, readCatalogUnit } from './catalogBattle';
import { of } from './catalogSupport.test-helpers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

interface IGun {
  readonly id: string;
  /** The names MegaMek gives the gun's and its bin's critical slots. */
  readonly slot: string;
  readonly bin: string;
  readonly slots: number;
  readonly damage: number;
  readonly heat: number;
  readonly min: number;
  readonly shots: number;
  /** What a critical on it does to its own 'Mech. */
  readonly blast?: number;
}

const gun = (
  id: string,
  slot: string,
  bin: string,
  [slots, damage, heat, min, shots, blast]: readonly number[],
): IGun => ({ id, slot, bin, slots, damage, heat, min, shots, blast });

// Slots, damage, heat, minimum range, shots per ton, explosion damage.
const ULTRAS: readonly IGun[] = [
  gun(
    'ultra-ac-2-thb',
    'ISUltraAC2 (THB)',
    'IS Ultra AC/2 Ammo (THB)',
    [3, 2, 1, 3, 45],
  ),
  gun(
    'ultra-ac-10-thb',
    'ISUltraAC10 (THB)',
    'IS Ultra AC/10 Ammo (THB)',
    [7, 10, 4, 0, 10],
  ),
  gun(
    'ultra-ac-20-thb',
    'ISUltraAC20 (THB)',
    'IS Ultra AC/20 Ammo (THB)',
    [11, 20, 10, 0, 5],
  ),
];
const LBXS: readonly IGun[] = [
  gun(
    'lb-2-x-ac-thb',
    'ISTHBLBXAC2',
    'IS LB 2-X AC Ammo (THB)',
    [4, 2, 1, 6, 40],
  ),
  gun(
    'lb-5-x-ac-thb',
    'ISTHBLBXAC5',
    'IS LB 5-X AC Ammo (THB)',
    [6, 5, 1, 3, 16],
  ),
  gun(
    'lb-20-x-ac-thb',
    'ISTHBLBXAC20',
    'IS LB 20-X AC Ammo (THB)',
    [10, 20, 6, 0, 4],
  ),
];
const ROTARIES: readonly IGun[] = [
  gun('clan-rac-10', 'CLRotaryAC10', 'CLRotaryAC10 Ammo', [7, 10, 3, 0, 10]),
  gun('clan-rac-20', 'CLRotaryAC20', 'CLRotaryAC20 Ammo', [10, 20, 7, 0, 5]),
];
const GATLINGS: readonly IGun[] = [
  gun('gac-2', 'GAC/2', 'IS Ammo GAC/2', [2, 4, 2, 4, 22, 4]),
  gun('gac-4', 'GAC/4', 'IS Ammo GAC/4', [4, 8, 4, 4, 11, 8]),
  gun('gac-6', 'GAC/6', 'IS Ammo GAC/6', [4, 12, 6, 4, 7, 12]),
  gun('gac-8', 'GAC/8', 'IS Ammo GAC/8', [4, 16, 8, 4, 5, 16]),
];
const PLAIN: readonly IGun[] = [
  gun('lac-10', 'Light Auto Cannon/10', 'IS Ammo LAC/10', [4, 10, 3, 0, 10]),
  gun('lac-20', 'Light Auto Cannon/20', 'IS Ammo LAC/20', [6, 20, 7, 0, 5]),
  gun('ac-10i', 'ISAutocannon10i', 'IS Ammo AC/10i', [7, 10, 3, 1, 10]),
  gun('ac-15', 'Autocannon/15', 'IS Ammo AC/15', [8, 15, 5, 0, 7]),
  gun('rail-gun', 'ISRailGun', 'ISRailGun Ammo', [9, 22, 1, 1, 5, 20]),
];
const ALL = [...ULTRAS, ...LBXS, ...ROTARIES, ...GATLINGS, ...PLAIN];

/** An Atlas with this gun and two tons of this round (one where only one
 * fits) in its right torso. */
function atlasWith({ id, slot, slots }: IGun, bin: string) {
  const base = readCatalogUnit(ATLAS);
  return {
    ...base,
    equipment: [
      ...(base.equipment as { id: string }[]).filter(
        (entry) => entry.id !== 'ac-20',
      ),
      { id, location: 'RIGHT_TORSO' },
    ],
    criticalSlots: {
      ...base.criticalSlots,
      RIGHT_TORSO: [...Array<string>(slots).fill(slot), bin, bin].slice(0, 12),
    },
  };
}

function battleWith(under: IGun, distance: number, bin = under.bin) {
  const battle = catalogBattle(atlasWith(under, bin), distance);
  const mounted = battle.attacker.weapons.find(({ id }) =>
    id.includes(`-${under.id}-`),
  )!;
  const bins = () =>
    Object.values(
      battle.session.getSession().currentState.units.attacker.ammoState!,
    ).filter(({ binId }) => binId.startsWith('right_torso'));
  const rounds = () =>
    bins().reduce((sum, { remainingRounds }) => sum + remainingRounds, 0);
  return {
    ...battle,
    bins,
    /** Attack roll `roll`, then cluster and location dice of 8 and 7. */
    shoot: (mode?: WeaponFireMode, roll: readonly number[] = [6, 6]) => {
      const before = rounds();
      const { events } = battle.fire(
        [mounted.id],
        [...roll, 4, 4, ...Array.from({ length: 12 }, () => [3, 4]).flat()],
        mode ? { [mounted.id]: mode } : undefined,
      );
      const [declared] = of<IAttackDeclaredPayload>(
        events,
        GameEventType.AttackDeclared,
      );
      return {
        declared,
        hits: of<IAttackResolvedPayload>(events, GameEventType.AttackResolved),
        /** Each hit's damage to the target, in order. */
        damage: of<IDamageAppliedPayload>(events, GameEventType.DamageApplied)
          .filter(({ unitId }) => unitId === 'target')
          .map(({ damage }) => damage),
        rounds: before - rounds(),
        jammed:
          battle.session
            .getSession()
            .currentState.units.attacker.jammedWeapons?.includes(mounted.id) ??
          false,
      };
    },
  };
}

const modifier = (declared: IAttackDeclaredPayload, name: RegExp): number =>
  declared.weaponAttacks![0].modifiers!.find((entry) => name.test(entry.name))
    ?.value ?? 0;

it('covers all 17', () => {
  expect(new Set(ALL.map(({ id }) => id)).size).toBe(17);
});

describe.each(ALL)('$id in a battle', (under) => {
  it('hits for its damage and heat with one round of its own bin', () => {
    const battle = battleWith(under, 2);
    expect(battle.bins()[0].maxRounds).toBe(under.shots);
    const shot = battle.shoot();
    expect(shot.rounds).toBe(1);
    expect(shot.hits).toMatchObject([
      { hit: true, damage: under.damage, heat: under.heat },
    ]);
  });

  it(`has a minimum range of ${under.min}`, () => {
    const { declared } = battleWith(under, 1).shoot();
    expect(modifier(declared, /minimum range/i)).toBe(under.min);
  });

  it('does what a critical does to it', () => {
    const unit = adapted(atlasWith(under, under.bin), GameSide.Player, 'a');
    const damage = unit.criticalSlotManifest!.right_torso.filter(
      (entry) => entry.componentType === 'weapon',
    );
    expect(damage).toHaveLength(under.slots);
    expect(new Set(damage.map((entry) => entry.explosionDamage))).toEqual(
      new Set([under.blast]),
    );
  });

  it('has its own to-hit modifier', () => {
    const { declared } = battleWith(under, 6).shoot();
    expect(modifier(declared, /weapon accuracy/i)).toBe(
      GATLINGS.includes(under) ? -1 : 0,
    );
  });
});

describe.each(ULTRAS)('$id at two shots (UACWeapon.java:66)', (under) => {
  it('takes two rounds, heats twice and hits twice', () => {
    const shot = battleWith(under, 2).shoot('Burst2');
    expect(shot.rounds).toBe(2);
    expect(shot.declared.weaponAttacks![0]).toMatchObject({
      heat: under.heat * 2,
    });
    expect(shot.damage).toEqual([under.damage, under.damage]);
  });

  it('jams on a 2', () => {
    expect(battleWith(under, 2).shoot('Burst2', [1, 1]).jammed).toBe(true);
  });
});

describe.each(ROTARIES)('$id at six shots (RACWeapon.java:66-68)', (under) => {
  it('takes six rounds and heats six times', () => {
    const shot = battleWith(under, 2).shoot('Burst6');
    expect(shot.rounds).toBe(6);
    expect(shot.declared.weaponAttacks![0]).toMatchObject({
      heat: under.heat * 6,
    });
    expect(shot.damage.length).toBeGreaterThan(1);
    expect(new Set(shot.damage)).toEqual(new Set([under.damage]));
  });

  it('jams on a 4', () => {
    expect(battleWith(under, 2).shoot('Burst6', [2, 2]).jammed).toBe(true);
    expect(battleWith(under, 2).shoot('Burst6', [2, 3]).jammed).toBe(false);
  });
});

describe.each(LBXS)('$id with cluster rounds (LBXACWeapon.java)', (under) => {
  it('lands one-point pellets at -1 to hit', () => {
    const battle = battleWith(
      under,
      2,
      under.bin.replace('AC Ammo', 'Cluster Ammo'),
    );
    const shot = battle.shoot('Cluster');
    expect(shot.rounds).toBe(1);
    expect(shot.damage.length).toBeGreaterThan(1);
    expect(new Set(shot.damage)).toEqual(new Set([1]));
    expect(modifier(shot.declared, /cluster/i)).toBe(-1);
  });
});

describe.each([
  [GATLINGS[1], 8],
  [PLAIN[4], 20],
])('a critical on $0.id', (under, blast) => {
  it(`blows it up for ${blast}`, () => {
    const session = catalogBattle(
      atlasWith(under, under.bin),
      4,
    ).session.getSession();
    // 4 + 4 is one critical; 1 and 1 pick the gun's first slot.
    const dice = [4, 4, 1, 1];
    const { events } = appendPhysicalCriticalChecks(session, {
      unitId: 'attacker',
      sourceUnitId: 'attacker',
      locations: ['right_torso' as CombatLocation],
      d6Roller: () => dice.shift() ?? 1,
    });
    expect(
      of<ICriticalHitResolvedPayload>(
        events.slice(session.events.length),
        GameEventType.CriticalHitResolved,
      )[0],
    ).toMatchObject({ explosionDamage: blast });
  });
});

/** What MegaMek 0.51.01.17 gives each of these Atlases, without its pilot. */
const MEGAMEK_BV: Readonly<Record<string, number>> = {
  'ultra-ac-2-thb': 1770,
  'ultra-ac-10-thb': 1971,
  'ultra-ac-20-thb': 1983,
  'lb-2-x-ac-thb': 1737,
  'lb-5-x-ac-thb': 1794,
  'lb-20-x-ac-thb': 1931,
  'clan-rac-10': 2353,
  'clan-rac-20': 2557,
  'gac-2': 1763,
  'gac-4': 1834,
  'gac-6': 1999,
  'gac-8': 2119,
  'lac-10': 1779,
  'lac-20': 1823,
  'ac-10i': 1896,
  'ac-15': 1897,
  'rail-gun': 2225,
};

it.each(ALL)("$id gives its 'Mech MegaMek's Battle Value", (under) => {
  expect(calculateUnitBV(atlasWith(under, under.bin))).toBe(
    MEGAMEK_BV[under.id],
  );
});

it('the Rail Gun starts no fires, as no Gauss weapon does', () => {
  // ISRailGun.java extends GaussWeapon, which flags F_NO_FIRES.
  expect(ignitionNumber('rail-gun-1', 'Rail Gun')).toBeUndefined();
  expect(ignitionNumber('gac-4-1', 'GAC/4')).toBe(9);
});
