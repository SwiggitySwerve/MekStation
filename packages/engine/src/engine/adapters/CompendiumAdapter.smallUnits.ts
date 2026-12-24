/**
 * Catalog infantry platoons and battle armor squads as a battle needs them.
 */

import { z } from 'zod';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IWeapon } from '@/simulation/ai/types';
import type { IGameUnit } from '@/types/gameplay';
import type { IInfantry } from '@/types/unit/PersonnelInterfaces';

import { UNIT_DEFINITION_FAMILIES } from '@/services/units/unitLoaderService/definitionTypes';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { WeightClass } from '@/types/enums/WeightClass';
import { getEraForYear } from '@/types/temporal/Era';
import { BAArmorType } from '@/types/unit/BattleArmorInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { mapBattleArmorContractArmor } from '@/utils/construction/battlearmor/battleArmorBVAdapter';
import { isMagneticClamp } from '@/utils/construction/battlearmor/battleArmorMounts';
import { battleArmorEquipmentBlock } from '@/utils/construction/battlearmor/sourceEquipment';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';
import { findInfantryWeapon } from '@/utils/construction/infantry/infantryWeaponResolver';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { isPrimaryWeaponDamageCapped } from '@/utils/construction/infantry/primaryWeaponDamage';
import { infantryDamagePerTrooper } from '@/utils/gameplay/infantry/platoonFire';
import {
  PLATOON_LOCATION,
  trooperLocation,
} from '@/utils/gameplay/infantry/smallUnitLocations';

import { calculateMovement } from './CompendiumAdapter.movement';
import { getWeaponData } from './CompendiumAdapter.weaponData';
import {
  extractWeapons,
  type AdaptableEquipmentItem,
} from './CompendiumAdapter.weapons';

/** What attack resolution needs to know about a small unit's weapon. */
export interface ISmallUnitWeaponFacts {
  /**
   * Who fires it: the platoon's small arms, a platoon's field gun, every
   * trooper of a squad, one trooper, or a squad support weapon.
   */
  readonly carriedBy?: 'platoon' | 'fieldGun' | 'squad' | 'trooper' | 'support';
  /** Set on infantry weapons only: resolve these with `resolvePlatoonFire`. */
  readonly damagePerTrooper?: number;
  /** +1D6 against conventional infantry. */
  readonly burst?: boolean;
  /** MegaMek's infantry range: short, medium and long are 1x, 2x, 3x it. */
  readonly infantryRange?: number;
  readonly isMissile?: boolean;
  readonly rackSize?: number;
  /** Damage of one shot or missile, for `resolveSquadWeaponHits`. */
  readonly damagePerHit?: number;
}

export type ISmallUnitWeapon = IWeapon & ISmallUnitWeaponFacts;

type SmallUnitEquipment = AdaptableEquipmentItem & {
  readonly fire: ISmallUnitWeaponFacts &
    Partial<
      Pick<IWeapon, 'damage' | 'shortRange' | 'mediumRange' | 'longRange'>
    >;
};

interface ISmallUnitConstruction {
  readonly unitType: UnitType;
  readonly armor: Record<string, number>;
  readonly structure: Record<string, number>;
  readonly equipment: readonly SmallUnitEquipment[];
  /** Weapons of the definition a battle cannot mount: unknown or unfireable. */
  readonly unresolvedWeapons: readonly string[];
  readonly bv: number;
}

/**
 * Infantry weapons MegaMek flags `F_INF_BURST`, which our catalog does not
 * record: `flags` of each class under common/weapons/infantry/ (for example
 * InfantryRifleMauser960LaserWeapon.java:66).
 */
const BURST_WEAPON_IDS: ReadonlySet<string> = new Set([
  'autocannon-bearhunter-superheavy-registry',
  'infantryfederatedbarrettm42b-registry',
  'infantryfederatedbarrettm61a-registry',
  'laser-rifle-mauser-1200-lss-registry',
  'laser-rifle-mauser-960-registry',
  'laser-rifle-mauser-iic-ias-registry',
  'machine-gun-portable-registry',
  'machine-gun-semi-portable-registry',
  'machine-gun-support-registry',
  'smg-boudicca-7',
  'smg-jinse-yanjingshe-ap-rounds',
  'support-pulse-laser-registry',
]);

/** Whether the unit is a conventional infantry platoon. */
export function isInfantryDefinition(unit: IFullUnit): boolean {
  const types: readonly string[] = UNIT_DEFINITION_FAMILIES.infantry.unitTypes;
  return types.includes(unit.unitType);
}

/** Whether the unit is a battle armor squad. */
export function isBattleArmorDefinition(unit: IFullUnit): boolean {
  const types: readonly string[] =
    UNIT_DEFINITION_FAMILIES.battlearmor.unitTypes;
  return types.includes(unit.unitType);
}

/**
 * The weapons of adapted small unit equipment, each as `extractWeapons` reads
 * it with its fire facts and MegaMek ranges laid over, numbered per weapon.
 */
export function extractSmallUnitWeapons(
  equipment: readonly AdaptableEquipmentItem[],
  unitId: string,
): readonly ISmallUnitWeapon[] {
  const counts = new Map<string, number>();
  return (equipment as readonly SmallUnitEquipment[]).flatMap((item) =>
    extractWeapons([item], unitId, {}).map((weapon) => {
      const count = (counts.get(weapon.mountId ?? weapon.id) ?? 0) + 1;
      counts.set(weapon.mountId ?? weapon.id, count);
      return {
        ...weapon,
        ...item.fire,
        id: `${unitId}-${weapon.mountId ?? weapon.id}-${count}`,
      };
    }),
  );
}

/** Ammunition rows; small unit ammunition is not a weapon of its own. */
function isAmmunition(item: { id: string; name?: string }): boolean {
  return /ammo/i.test(`${item.id} ${item.name ?? ''}`);
}

/**
 * An infantry weapon's line: its range is MegaMek's `infantryRange` (long is
 * three times it, InfantryWeapon.java:191-196), because some catalog entries
 * record only the long range.
 */
function infantryLine(
  weapon: NonNullable<ReturnType<typeof findInfantryWeapon>>,
  damagePerTrooper: number,
  troopers: number,
) {
  const infantryRange = weapon.longRange / 3;
  return {
    id: weapon.editor?.catalogId ?? weapon.id,
    fire: {
      damagePerTrooper,
      infantryRange,
      damage: Math.round(damagePerTrooper * troopers),
      shortRange: infantryRange,
      mediumRange: infantryRange * 2,
      longRange: weapon.longRange,
    },
  };
}

const infantrySource = z.object({
  year: z.number(),
  equipment: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().optional(),
        location: z.string(),
      }),
    )
    .optional(),
});

/**
 * A platoon's construction record, its one small arms line and its field guns.
 *
 * The line is mounted as BLKInfantryFile.java:141-160 mounts it: the secondary
 * weapon sets the range when a squad has two or more, else the primary. A TAG
 * secondary leaves the primary's range and adds the TAG (:172-178).
 * Disposable weapons and SRM munitions are not read.
 */
export function adaptInfantryConstruction(
  fullUnit: IFullUnit | IUnitContract,
): ISmallUnitConstruction & { readonly infantryInit: IInfantry } {
  const definition = UnitContract.parse(fullUnit);
  const source = infantrySource.parse(definition);
  const config = mapInfantryDefinition(definition);
  const state = {
    ...createDefaultInfantryState({ ...config, id: definition.id }),
    ...config,
  };
  const troopers = state.squadSize * state.numberOfSquads;
  const bv = calculateUnitBV(definition);
  const era = getEraForYear(source.year);
  const movement = calculateMovement({ ...fullUnit });

  const equipment: SmallUnitEquipment[] = [];
  const unresolvedWeapons: string[] = [];
  const reference = (id: string | undefined, name: string) =>
    findInfantryWeapon({ id, name });
  const primary = reference(state.primaryWeaponId, state.primaryWeapon);
  const secondary =
    state.secondaryWeapon && state.secondaryWeaponCount > 0
      ? reference(state.secondaryWeaponId, state.secondaryWeapon)
      : undefined;
  if (!primary) unresolvedWeapons.push(state.primaryWeapon);
  if (state.secondaryWeapon && state.secondaryWeaponCount > 0 && !secondary)
    unresolvedWeapons.push(state.secondaryWeapon);

  if (primary) {
    const tag = /\btag\b|infantrytag/i.test(
      `${state.secondaryWeaponId ?? ''} ${state.secondaryWeapon ?? ''}`,
    );
    const ranged =
      secondary && !tag && state.secondaryWeaponCount > 1 ? secondary : primary;
    const line = infantryLine(
      ranged,
      infantryDamagePerTrooper({
        primaryDamage: primary.infantryDamage,
        secondaryDamage: secondary?.infantryDamage,
        squadSize: state.squadSize,
        secondaryPerSquad: secondary ? state.secondaryWeaponCount : 0,
      }),
      troopers,
    );
    equipment.push({
      id: line.id,
      location: PLATOON_LOCATION,
      fire: {
        ...line.fire,
        carriedBy: 'platoon',
        burst:
          BURST_WEAPON_IDS.has(line.id) ||
          isPrimaryWeaponDamageCapped(primary.infantryDamage),
      },
    });
    if (tag) {
      const id = state.secondaryWeaponId ?? 'infantrytag';
      if (getWeaponData(id))
        equipment.push({
          id,
          location: PLATOON_LOCATION,
          fire: { carriedBy: 'platoon' },
        });
      else unresolvedWeapons.push(id);
    }
  }

  for (const item of source.equipment ?? []) {
    if (item.location !== 'FIELD_GUNS' || isAmmunition(item)) continue;
    const data = getWeaponData(item.id);
    const gun = { id: item.id, location: PLATOON_LOCATION };
    // `extractWeapons` also refuses a known weapon it cannot fire (Long Tom).
    if (!data || extractWeapons([gun], definition.id, {}).length === 0)
      unresolvedWeapons.push(item.id);
    else
      equipment.push({
        ...gun,
        fire: { carriedBy: 'fieldGun', damagePerHit: data.damage },
      });
  }

  const infantryInit: IInfantry = {
    id: definition.id,
    name: state.name,
    techBase: state.techBase,
    rulesLevel: state.rulesLevel,
    introductionYear: source.year,
    era,
    // Not computed from the catalog definition.
    cost: 0,
    battleValue: bv,
    unitType: UnitType.INFANTRY,
    // The nominal mass InfantryUnitHandler.ts gives a platoon without one.
    tonnage: 0.1,
    weightClass: WeightClass.LIGHT,
    metadata: {
      chassis: state.chassis,
      model: state.model,
      era,
      year: source.year,
      rulesLevel: state.rulesLevel,
    },
    totalWeight: 0.1,
    remainingTonnage: 0,
    isValid: true,
    validationErrors: [],
    motionType: state.motionType,
    movement: {
      groundMP: movement.walkMP,
      jumpMP: movement.jumpMP,
      umuMP: state.umuMP ?? 0,
    },
    squadSize: state.squadSize,
    armorPerTrooper: 0,
    damageDivisor: state.damageDivisor,
    numberOfSquads: state.numberOfSquads,
    platoonStrength: troopers,
    primaryWeapon: state.primaryWeapon,
    primaryWeaponId: state.primaryWeaponId,
    secondaryWeapon: state.secondaryWeapon,
    secondaryWeaponId: state.secondaryWeaponId,
    secondaryWeaponCount: state.secondaryWeaponCount,
    armorKit: state.armorKit,
    specialization: state.specialization,
    fieldGuns: state.fieldGuns.map((gun) => ({
      equipmentId: gun.equipmentId,
      name: gun.name,
      crew: gun.crew,
    })),
    hasAntiMechTraining: state.hasAntiMechTraining,
    isAugmented: state.isAugmented,
    augmentationType: state.augmentationType,
    canSwarm: state.hasAntiMechTraining,
    canLegAttack: state.hasAntiMechTraining,
  };

  return {
    unitType: UnitType.INFANTRY,
    infantryInit,
    armor: { [PLATOON_LOCATION]: 0 },
    structure: { [PLATOON_LOCATION]: troopers },
    equipment,
    unresolvedWeapons,
    bv,
  };
}

const battleArmorSource = z.object({
  squadSize: z.number().int().positive(),
  armorPerTrooper: z.number().int().nonnegative(),
  armor: z.object({ type: z.string() }),
  equipment: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().optional(),
        unitLocation: z.string().optional(),
        isSquadSupportWeapon: z.boolean().optional(),
      }),
    )
    .optional(),
});

type BattleArmorInit = NonNullable<IGameUnit['battleArmorInit']>;

const STEALTH_KINDS: Partial<
  Record<BAArmorType, NonNullable<BattleArmorInit['stealthKind']>>
> = {
  [BAArmorType.MIMETIC]: 'mimetic',
  [BAArmorType.STEALTH_BASIC]: 'stealth_basic',
  [BAArmorType.STEALTH_IMPROVED]: 'stealth_improved',
  [BAArmorType.STEALTH_PROTOTYPE]: 'stealth_prototype',
};

/** Missiles per launcher and damage per missile, read from a weapon's name. */
function missileFacts(name: string) {
  const match = /^(?:advanced )?(srm|lrm|mrm|rocket launcher) (\d+)/i.exec(
    name,
  );
  return match
    ? {
        isMissile: true,
        rackSize: Number(match[2]),
        damagePerHit: match[1].toLowerCase() === 'srm' ? 2 : 1,
      }
    : undefined;
}

/**
 * A squad's construction block and every weapon of its definition. A weapon
 * listed for `Trooper N` or flagged as squad support is one weapon; any other
 * is carried by every trooper (BattleArmor `LOC_SQUAD`). An infantry weapon
 * rolls troopers hit from the whole squad wherever it is listed
 * (InfantryWeaponHandler.java:120-122).
 */
export function adaptBattleArmorConstruction(
  fullUnit: IFullUnit | IUnitContract,
): ISmallUnitConstruction & { readonly battleArmorInit: BattleArmorInit } {
  const definition = UnitContract.parse(fullUnit);
  const source = battleArmorSource.parse(definition);
  const items = source.equipment ?? [];
  const equipment: SmallUnitEquipment[] = [];
  const unresolvedWeapons: string[] = [];

  for (const item of items) {
    if (isAmmunition(item)) continue;
    const block = battleArmorEquipmentBlock(item.unitLocation);
    const trooper = block?.kind === 'trooper' ? block.index : undefined;
    const carriedBy = item.isSquadSupportWeapon
      ? 'support'
      : trooper === undefined
        ? 'squad'
        : 'trooper';
    const location =
      trooper === undefined ? {} : { location: trooperLocation(trooper - 1) };
    const antiPersonnel = findInfantryWeapon({
      id: item.id,
      name: item.name,
    });
    if (antiPersonnel) {
      const line = infantryLine(
        antiPersonnel,
        antiPersonnel.infantryDamage,
        source.squadSize,
      );
      equipment.push({
        id: line.id,
        ...location,
        fire: {
          ...line.fire,
          carriedBy,
          burst: BURST_WEAPON_IDS.has(line.id),
        },
      });
      continue;
    }
    const data = getWeaponData(item.id);
    if (data) {
      equipment.push({
        id: item.id,
        ...location,
        fire: {
          carriedBy,
          ...(missileFacts(data.name) ?? {
            isMissile: false,
            damagePerHit: data.damage,
          }),
        },
      });
      continue;
    }
    // Anything else the catalog knows without a damage figure is not a weapon.
    const entry = getEquipmentEntry(item.id);
    if (!entry || typeof entry.damage === 'number')
      unresolvedWeapons.push(item.id);
  }

  const vibroClawCount = Math.min(
    2,
    items.filter((item) => /battleclawvibro/i.test(item.id)).length,
  );
  const battleArmorInit: BattleArmorInit = {
    squadSize: source.squadSize,
    armorPointsPerTrooper: source.armorPerTrooper,
    stealthKind:
      STEALTH_KINDS[
        mapBattleArmorContractArmor(source.armor.type).baArmorType
      ] ?? 'none',
    hasMagneticClamp: items.some((item) => isMagneticClamp(item.id)),
    hasVibroClaws: vibroClawCount > 0,
    vibroClawCount,
  };
  const perTrooper = (points: number) =>
    Object.fromEntries(
      Array.from({ length: source.squadSize }, (_, index) => [
        trooperLocation(index),
        points,
      ]),
    );

  return {
    unitType: UnitType.BATTLE_ARMOR,
    battleArmorInit,
    armor: perTrooper(source.armorPerTrooper),
    structure: perTrooper(1),
    equipment,
    unresolvedWeapons,
    bv: calculateUnitBV(definition),
  };
}
