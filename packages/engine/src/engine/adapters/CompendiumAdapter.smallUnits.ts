/**
 * Catalog infantry platoons and battle armor squads as a battle needs them.
 */

import { z } from 'zod';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IWeapon } from '@/simulation/ai/types';
import type { IAmmoSlotState, IGameUnit } from '@/types/gameplay';
import type { AirTaint } from '@/types/gameplay/EnvironmentalConditions';
import type { ITransportMass } from '@/types/gameplay/GameSessionStateTypes';
import type { ISmallUnitWeaponFacts } from '@/types/gameplay/SmallUnitWeaponTypes';
import type { IInfantry } from '@/types/unit/PersonnelInterfaces';

import { getFamilyForUnitType } from '@/services/units/unitLoaderService/definitionTypes';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { WeightClass } from '@/types/enums/WeightClass';
import { getEraForYear } from '@/types/temporal/Era';
import { BAArmorType } from '@/types/unit/BattleArmorInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { InfantrySpecialization } from '@/types/unit/PersonnelInterfaces';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { mapBattleArmorContractArmor } from '@/utils/construction/battlearmor/battleArmorBVAdapter';
import { isMagneticClamp } from '@/utils/construction/battlearmor/battleArmorMounts';
import { battleArmorEquipmentBlock } from '@/utils/construction/battlearmor/sourceEquipment';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { nativeOneShotAmmoMounts } from '@/utils/construction/equipmentBV/nativeOneShotAmmoMounts';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';
import { computeInfantryCarryingWeightFromState } from '@/utils/construction/infantry/carryingWeight';
import { resolveEffectiveInfantryFacts } from '@/utils/construction/infantry/infantryEffectiveFacts';
import { parseInfantryMount } from '@/utils/construction/infantry/infantryMounts';
import { findInfantryWeapon } from '@/utils/construction/infantry/infantryWeaponResolver';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { specializationBitFor } from '@/utils/construction/infantry/libraryMappingHelpers';
import {
  infantryTemperatureProtection,
  kitAir,
  type TemperatureProtection,
} from '@/utils/construction/infantry/nativeArmorKits';
import { isPrimaryWeaponDamageCapped } from '@/utils/construction/infantry/primaryWeaponDamage';
import { BOMBS } from '@/utils/gameplay/aerospace/bombs';
import { selectedAmmoWeaponType } from '@/utils/gameplay/ammoTracking/weapons';
import { artilleryWeapon } from '@/utils/gameplay/artillery/artilleryWeapons';
import { isMicroBombRack } from '@/utils/gameplay/battlearmor/microBombs';
import {
  isPopUpMineLauncher,
  POP_UP_MINE_DAMAGE,
} from '@/utils/gameplay/battlearmor/popUpMines';
import { closeCombatFacts } from '@/utils/gameplay/infantry/closeCombat';
import { infantryDamagePerTrooper } from '@/utils/gameplay/infantry/platoonFire';
import { infantryFireTraits } from '@/utils/gameplay/infantry/rangedFlags';
import {
  PLATOON_LOCATION,
  trooperLocation,
} from '@/utils/gameplay/infantry/smallUnitLocations';
import {
  platoonMayAttackLegs,
  platoonMaySwarm,
} from '@/utils/gameplay/physicalAttacks/antiMek';
import { projectSkirmishPilotAbilities } from '@/utils/gameplay/pilotAbilityProjection';

import { recordedArmorTypes } from './CompendiumAdapter.armor';
import { calculateMovement } from './CompendiumAdapter.movement';
import { squadLoad } from './CompendiumAdapter.movementInfantry';
import { getWeaponData } from './CompendiumAdapter.weaponData';
import {
  extractWeapons,
  warnAboutEquipment,
  type AdaptableEquipmentItem,
} from './CompendiumAdapter.weapons';

type SmallUnitEquipment = AdaptableEquipmentItem & {
  readonly fire: ISmallUnitWeaponFacts;
  /** Infantry weapons carry their own damage and MegaMek ranges. */
  readonly line?: Pick<
    IWeapon,
    'damage' | 'shortRange' | 'mediumRange' | 'longRange'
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
  readonly transportMass?: ITransportMass;
  /** The implants and prosthetics a platoon's troopers are built with, as
   * pilot abilities (BLKInfantryFile.java:264-271). */
  readonly abilities?: readonly string[];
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

/** The motion types MegaMek calls mechanized (Infantry.java:683-685). */
const MECHANIZED_MOTION: ReadonlySet<string> = new Set([
  'MECHANIZED',
  'TRACKED',
  'WHEELED',
  'HOVER',
  'VTOL',
  'SUBMARINE',
]);

/** Whether the unit is a conventional infantry platoon. */
export function isInfantryDefinition(unit: IFullUnit): boolean {
  return getFamilyForUnitType(unit.unitType) === 'infantry';
}

/** Whether the unit is a battle armor squad. */
export function isBattleArmorDefinition(unit: IFullUnit): boolean {
  return getFamilyForUnitType(unit.unitType) === 'battlearmor';
}

/**
 * The weapons of adapted small unit equipment, each as `extractWeapons` reads
 * it with its fire facts and MegaMek ranges laid over, numbered per weapon.
 */
export function extractSmallUnitWeapons(
  equipment: readonly AdaptableEquipmentItem[],
  unitId: string,
  secret = false,
): readonly IWeapon[] {
  const counts = new Map<string, number>();
  return (equipment as readonly SmallUnitEquipment[]).flatMap((item) =>
    extractWeapons([item], unitId, {}, { secret }).map((weapon) => {
      const count = (counts.get(weapon.mountId ?? weapon.id) ?? 0) + 1;
      counts.set(weapon.mountId ?? weapon.id, count);
      const reloadable =
        item.fire.carriedBy !== 'fieldGun' && isReloadable(weapon);
      return {
        ...weapon,
        ...item.line,
        // Neither family has a heat scale (Infantry.java, getHeatCapacity).
        heat: 0,
        // Only launchers count shots; other weapons list no ammunition.
        ...(!reloadable &&
        !item.fire.isMissile &&
        item.fire.carriedBy !== 'fieldGun' &&
        !artilleryWeapon(weapon.id, weapon.name)
          ? { ammoPerTon: -1 }
          : {}),
        // The launchers of one kind draw on the same rounds.
        ...(reloadable ? { ammoWeaponType: weapon.name } : {}),
        smallUnit: item.fire,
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
 * `SRM 2` of a launcher's name or of `ba-srm2-ammo`, the squad's artillery
 * tube and the compact Narc pod; undefined for others.
 */
function launcherType(name: string): string | undefined {
  if (/tube ?artillery/i.test(name)) return 'tube-artillery';
  if (/compact[ -]narc|narc \(compact\)/i.test(name)) return 'compact-narc';
  const [, kind, size] = /(srm|lrm|mrm)\D*(\d+)/i.exec(name) ?? [];
  return kind ? `${kind.toLowerCase()}-${size}` : undefined;
}

/** Whether a launcher draws on ammunition rows, not on a round of its own. */
function isReloadable(weapon: IWeapon): boolean {
  return (
    launcherType(weapon.name) !== undefined &&
    !weapon.isOneShot &&
    !Object.hasOwn(nativeOneShotAmmoMounts, selectedAmmoWeaponType(weapon))
  );
}

/**
 * The rounds of a squad's launchers. The unit file counts them per launcher,
 * and one round is a salvo of every trooper who carries it. Rounds listed for
 * `Trooper N` feed that trooper's launcher alone.
 */
export function squadAmmoState(
  fullUnit: IFullUnit,
  weapons: readonly IWeapon[],
): Record<string, IAmmoSlotState> {
  const state: Record<string, IAmmoSlotState> = {};
  const rows = battleArmorSource.parse(fullUnit).equipment ?? [];
  rows.forEach((row, index) => {
    if (!isAmmunition(row) || !row.shots) return;
    const type = launcherType(row.id);
    const block = battleArmorEquipmentBlock(row.unitLocation);
    const trooper =
      block?.kind === 'trooper' ? trooperLocation(block.index - 1) : undefined;
    const launcher = weapons.find(
      ({ name, ammoWeaponType, smallUnit }) =>
        ammoWeaponType === name &&
        launcherType(name) === type &&
        smallUnit?.trooper === trooper,
    );
    if (!launcher) return;
    const binId = `squad-${index}-${row.id}`;
    state[binId] = {
      binId,
      weaponType: launcher.name,
      location: 'none',
      remainingRounds: row.shots,
      maxRounds: row.shots,
      isExplosive: false,
      ...(trooper && { weaponId: launcher.id }),
    };
  });
  return state;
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
    fire: { damagePerTrooper },
    line: {
      damage: Math.round(damagePerTrooper * troopers),
      shortRange: infantryRange,
      mediumRange: infantryRange * 2,
      longRange: weapon.longRange,
    },
  };
}

const infantrySource = z.object({
  year: z.number(),
  motionType: z.string(),
  specializations: z.number().optional(),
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

function readPlatoon(fullUnit: IFullUnit | IUnitContract) {
  const definition = UnitContract.parse(fullUnit);
  const config = mapInfantryDefinition(definition);
  return {
    definition,
    state: {
      ...createDefaultInfantryState({ ...config, id: definition.id }),
      ...config,
    },
  };
}

/**
 * The worst air a platoon lives in: it needs the kit and XCT training
 * (ConvInfantry.java:378-414).
 */
export function platoonSurvivesAir(fullUnit: IFullUnit): AirTaint | undefined {
  const { definition, state } = readPlatoon(fullUnit);
  const { specializations = 0 } = infantrySource.parse(definition);
  const trained =
    (specializations & specializationBitFor(InfantrySpecialization.XCT)) !== 0;
  return trained
    ? kitAir(resolveEffectiveInfantryFacts(state).armorKit)
    : undefined;
}

/** The extreme temperatures a platoon can fight in; undefined for neither. */
export function platoonTemperatures(
  fullUnit: IFullUnit,
): TemperatureProtection | undefined {
  const { definition, state } = readPlatoon(fullUnit);
  const { armorKit, effectiveArmorFlags } =
    resolveEffectiveInfantryFacts(state);
  const { motionType } = infantrySource.parse(definition);
  return infantryTemperatureProtection(
    armorKit,
    effectiveArmorFlags.includes('spacesuit'),
    !state.beastMount && MECHANIZED_MOTION.has(motionType.toUpperCase()),
  );
}

/** What decides whether a platoon lives where there is no air. */
export function platoonWithoutAir(fullUnit: IFullUnit): {
  readonly sealedSuits: boolean;
  /** On rotors or wings. */
  readonly flies: boolean;
} {
  const { definition, state } = readPlatoon(fullUnit);
  const { motionType } = infantrySource.parse(definition);
  const mount = state.beastMount && parseInfantryMount(state.beastMount);
  return {
    sealedSuits:
      resolveEffectiveInfantryFacts(state).effectiveArmorFlags.includes(
        'spacesuit',
      ),
    flies: /vtol/i.test((mount && mount.movementMode) || motionType),
  };
}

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
  secret = false,
): ISmallUnitConstruction & { readonly infantryInit: IInfantry } {
  const { definition, state } = readPlatoon(fullUnit);
  const source = infantrySource.parse(definition);
  const troopers = state.squadSize * state.numberOfSquads;
  const bv = calculateUnitBV(definition);
  const era = getEraForYear(source.year);
  const movement = calculateMovement({ ...fullUnit });
  const effective = resolveEffectiveInfantryFacts(state);
  const { abilities } = projectSkirmishPilotAbilities({
    abilities: effective.augmentations,
  });
  const mount = state.beastMount
    ? parseInfantryMount(state.beastMount)
    : undefined;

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

  let damagePerTrooper: number | undefined;
  if (primary) {
    const tag = /\btag\b|infantrytag/i.test(
      `${state.secondaryWeaponId ?? ''} ${state.secondaryWeapon ?? ''}`,
    );
    const ranged =
      secondary && !tag && state.secondaryWeaponCount > 1 ? secondary : primary;
    damagePerTrooper = infantryDamagePerTrooper({
      primaryDamage: primary.infantryDamage,
      secondaryDamage: secondary?.infantryDamage,
      squadSize: state.squadSize,
      secondaryPerSquad: secondary ? state.secondaryWeaponCount : 0,
    });
    const line = infantryLine(ranged, damagePerTrooper, troopers);
    equipment.push({
      id: line.id,
      location: PLATOON_LOCATION,
      line: line.line,
      fire: {
        ...line.fire,
        ...closeCombatFacts({
          prosthetics: effective.prostheticEnhancements,
          prostheticCounts: effective.prostheticEnhancementCounts,
          mount,
        }),
        carriedBy: 'platoon',
        ...(infantryFireTraits(line.id).nonPenetrating && {
          nonPenetrating: true as const,
        }),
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
    // `extractWeapons` also refuses a known weapon it cannot fire.
    if (
      !data ||
      extractWeapons([gun], definition.id, {}, { secret }).length === 0
    )
      unresolvedWeapons.push(item.id);
    else
      equipment.push({
        ...gun,
        fire: { carriedBy: 'fieldGun', damagePerHit: data.damage },
      });
  }

  const build = {
    motion: source.motionType,
    encumberingArmor: state.armorFlags?.includes('encumberingarmor') === true,
    fieldGuns: state.fieldGuns.length,
    beastMount: state.beastMount,
  };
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
    ...(state.beastMount && { beastMount: state.beastMount }),
    movement: {
      groundMP: movement.walkMP,
      jumpMP: movement.jumpMP,
      umuMP: state.umuMP ?? 0,
    },
    squadSize: state.squadSize,
    armorPerTrooper: 0,
    damageDivisor: state.damageDivisor,
    // ConvInfantry.java:2793-2798: every kit that keeps gas out is a space suit.
    ...(effective.effectiveArmorFlags.includes('spacesuit') && {
      sealedSuits: true,
    }),
    ...(source.equipment?.some(({ id }) => id === 'demolition-charge') && {
      demolitionCharges: true as const,
    }),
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
    ...(damagePerTrooper !== undefined && { damagePerTrooper }),
    canLegAttack: platoonMayAttackLegs(build),
    ...(!platoonMaySwarm(build) && { cannotSwarm: true as const }),
    ...((source.specializations ?? 0) &
      specializationBitFor(InfantrySpecialization.MOUNTAIN) && {
      isMountainTroops: true,
    }),
    ...((source.specializations ?? 0) &
      specializationBitFor(InfantrySpecialization.XCT) && { isXct: true }),
  };

  const mass = computeInfantryCarryingWeightFromState(state);

  return {
    unitType: UnitType.INFANTRY,
    infantryInit,
    ...(mass.available && { transportMass: mass.transport }),
    armor: { [PLATOON_LOCATION]: 0 },
    structure: { [PLATOON_LOCATION]: troopers },
    equipment,
    unresolvedWeapons,
    bv,
    ...(abilities && { abilities }),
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
        location: z.string().optional(),
        shots: z.number().int().nonnegative().optional(),
        isSquadSupportWeapon: z.boolean().optional(),
      }),
    )
    .optional(),
});

type BattleArmorInit = NonNullable<IGameUnit['battleArmorInit']>;

/** Armor code of standard stealth, which has no `BAArmorType` of its own. */
const STANDARD_STEALTH_CODE = 32;

const STEALTH_KINDS: Partial<
  Record<BAArmorType, NonNullable<BattleArmorInit['stealthKind']>>
> = {
  [BAArmorType.MIMETIC]: 'mimetic',
  [BAArmorType.STEALTH_BASIC]: 'stealth_basic',
  [BAArmorType.STEALTH_IMPROVED]: 'stealth_improved',
  [BAArmorType.STEALTH_PROTOTYPE]: 'stealth_prototype',
};

/**
 * The concealing armor of a squad. A myomer booster cancels it (MegaMek
 * 48fcb2f64, BattleArmor.java:1117,1124).
 */
function stealthKind(
  armor: string,
  hasMyomerBooster: boolean,
): NonNullable<BattleArmorInit['stealthKind']> {
  if (hasMyomerBooster) return 'none';
  const { armorType, baArmorType } = mapBattleArmorContractArmor(armor);
  return armorType === STANDARD_STEALTH_CODE
    ? 'stealth_standard'
    : (STEALTH_KINDS[baArmorType] ?? 'none');
}

/** Missiles per launcher and damage per missile, read from a weapon's name. */
function missileFacts(name: string) {
  const [, kind, size] =
    /^(?:advanced )?(srm|lrm|mrm|rocket launcher) (\d+)/i.exec(name) ?? [];
  return kind
    ? {
        isMissile: true,
        rackSize: Number(size),
        damagePerHit: kind.toLowerCase() === 'srm' ? 2 : 1,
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
        line: line.line,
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
      // The catalog knows no figure for the damage of a mine or a bomb.
      const ownHexDamage = isPopUpMineLauncher(item.id)
        ? POP_UP_MINE_DAMAGE
        : isMicroBombRack(item.id)
          ? BOMBS.he.damage
          : undefined;
      equipment.push({
        id: item.id,
        ...location,
        ...(ownHexDamage !== undefined && {
          line: {
            damage: ownHexDamage,
            shortRange: 0,
            mediumRange: 0,
            longRange: 0,
          },
        }),
        fire: {
          carriedBy,
          ...(carriedBy === 'trooper' &&
            trooper !== undefined && {
              trooper: trooperLocation(trooper - 1),
            }),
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
  const load = squadLoad(fullUnit);
  // Weapon damage while swarming. Missiles, body mounts and infantry arms do
  // not count (BattleArmor.java:1465-1490).
  const swarmDamage = { perTrooper: 0, flat: 0 };
  for (const item of items) {
    if (isAmmunition(item) || item.location === 'BODY') continue;
    const data = getWeaponData(item.id);
    if (
      !data ||
      data.damage <= 0 ||
      missileFacts(data.name) ||
      getEquipmentEntry(item.id)?.category === 'Missile' ||
      findInfantryWeapon({ id: item.id, name: item.name })
    )
      continue;
    const single =
      battleArmorEquipmentBlock(item.unitLocation)?.kind === 'trooper';
    swarmDamage[single ? 'flat' : 'perTrooper'] += data.damage;
  }
  const battleArmorInit: BattleArmorInit = {
    squadSize: source.squadSize,
    armorPointsPerTrooper: source.armorPerTrooper,
    stealthKind: stealthKind(source.armor.type, load.myomerBooster),
    ...(items.some((item) => item.id === 'camo-system') && {
      hasCamoSystem: true,
    }),
    hasMagneticClamp: items.some((item) => isMagneticClamp(item.id)),
    hasVibroClaws: vibroClawCount > 0,
    vibroClawCount,
    ...(load.myomerBooster && { hasMyomerBooster: true }),
    ...(items.some((item) => /battleclawmagnet/i.test(item.id)) && {
      hasMagneticClaws: true,
    }),
    ...((swarmDamage.perTrooper > 0 || swarmDamage.flat > 0) && {
      swarmDamage,
    }),
    ...(load.bodyLauncher && { hasBodyLauncher: true }),
    ...(!load.climbsLegs && { cannotClimbLegs: true }),
    ...(mapBattleArmorContractArmor(source.armor.type).baArmorType ===
      BAArmorType.FIRE_RESISTANT && { fireResistant: true }),
    ...(load.jumpBooster && load.ownJumpMP === 0 && { jumpsOnBooster: true }),
    // The same jump MP the battle gives the squad.
    ...(calculateMovement({ ...fullUnit }).jumpMP > 0 && { flies: true }),
    ...((load.motion === 'vtol' || load.motion === 'umu') && {
      motion: load.motion,
    }),
  };
  const perTrooper = <Value>(value: Value) =>
    Object.fromEntries(
      Array.from({ length: source.squadSize }, (_, index) => [
        trooperLocation(index),
        value,
      ]),
    );

  return {
    unitType: UnitType.BATTLE_ARMOR,
    battleArmorInit,
    // A ton for each trooper it was built with (BattleArmor.java:1392-1398);
    // in an infantry bay by how it moves (PlatoonType.java:73-80).
    transportMass: {
      perTrooper: 0,
      fixed: source.squadSize,
      cubicle: load.motion === 'vtol' ? 8 : load.motion === 'jump' ? 6 : 5,
    },
    armor: perTrooper(source.armorPerTrooper),
    // Reflective and reactive suits change the damage of a hit.
    ...recordedArmorTypes(
      perTrooper(mapBattleArmorContractArmor(source.armor.type).baArmorType),
    ),
    structure: perTrooper(1),
    equipment,
    unresolvedWeapons,
    bv: calculateUnitBV(definition),
  };
}

/**
 * What a battle needs of a catalog platoon or squad; undefined for any other
 * unit. A weapon a battle cannot mount leaves the unit with the others, and a
 * unit left without any weapon still moves and takes fire.
 */
export function adaptSmallUnitConstruction(
  fullUnit: IFullUnit,
  secret = false,
) {
  const adapted = isInfantryDefinition(fullUnit)
    ? adaptInfantryConstruction(fullUnit, secret)
    : isBattleArmorDefinition(fullUnit)
      ? adaptBattleArmorConstruction(fullUnit)
      : undefined;
  if (!adapted) return undefined;
  const { equipment, unresolvedWeapons, ...facts } = adapted;
  if (unresolvedWeapons.length > 0)
    warnAboutEquipment(
      secret,
      `[CompendiumAdapter] "${fullUnit.id}" fights without ` +
        unresolvedWeapons.join(', '),
    );
  return {
    ...facts,
    weapons: extractSmallUnitWeapons(equipment, fullUnit.id, secret),
  };
}
