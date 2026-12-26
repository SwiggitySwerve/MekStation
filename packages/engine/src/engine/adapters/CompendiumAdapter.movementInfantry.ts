/**
 * Movement points and motive mode of catalog platoons and squads, which list
 * a motion type but mostly no MP (platoons) or unadjusted MP (squads).
 */
import type {
  IInfantryMovementTraits,
  MovementMotiveMode,
} from '@/types/gameplay/HexGridInterfaces';

import { getEquipmentEntry } from '@/utils/construction/equipmentBV/resolution';
import { lookupDeclaredInfantryMotion } from '@/utils/construction/infantry/infantryMotionFacts';
import { parseInfantryMount } from '@/utils/construction/infantry/infantryMounts';
import { findInfantryWeapon } from '@/utils/construction/infantry/infantryWeaponResolver';
import { isSlowedBySupportWeapons } from '@/utils/construction/infantry/platoonComposition';
import { beastMountLimits } from '@/utils/gameplay/infantry/closeCombat';

import {
  normalizedKey,
  numberField,
  recordField,
  stringField,
} from './CompendiumAdapter.fields';
import { carriesFieldArtillery } from './CompendiumAdapter.turnRules';

export interface IInfantryMovementPoints {
  readonly walkMP: number;
  /** Ground MP of a squad whose `walkMP` is its UMU MP. */
  readonly landMP?: number;
  /** Ground MP of one that flies, for when it has landed. */
  readonly landedMP?: number;
  readonly jumpMP: number;
  readonly movementMode: MovementMotiveMode;
  readonly traits?: IInfantryMovementTraits;
}

/**
 * The MP and mode of a catalog platoon or squad. Returns `undefined` for any
 * other unit, and for a platoon that states its own MP or an unknown motion.
 */
export function infantryMovementFromUnitData(
  unitData: Record<string, unknown>,
): IInfantryMovementPoints | undefined {
  switch (normalizedKey(unitData.unitType)) {
    case 'infantry':
      return platoonMovement(unitData);
    case 'battlearmor':
      return squadMovement(unitData);
    default:
      return undefined;
  }
}

/**
 * A platoon's MP: its beast's, or its motion's with the support-weapon,
 * encumbering-armor and field-artillery reductions (MegaMek 48fcb2f64,
 * ConvInfantry.java:1125-1170 and 1739-1760). VTOL platoons fly on the
 * jump figure and walk on the ground one (ConvInfantry.java:1999-2001).
 */
function platoonMovement(
  unitData: Record<string, unknown>,
): IInfantryMovementPoints | undefined {
  if (
    unitData.movement !== undefined ||
    numberField(unitData, 'walkMP', 'groundMP', 'cruiseMP') !== undefined
  ) {
    return undefined;
  }
  const motive = stringField(unitData, 'motiveType', 'motionType');
  if (!motive) return undefined;
  if (/^beast:/i.test(motive)) return beastMovement(motive);
  const declared = lookupDeclaredInfantryMotion(motive);
  if (!declared) return undefined;

  const [ground, jump, umu] = declared.defaultMP;
  const motion = normalizedKey(declared.motionType);
  const submarine = declared.contractMotionType === 'SUBMARINE';
  const vtol = motion === 'vtol';
  const tracked = motion === 'tracked';

  const secondary = recordField(unitData.secondaryWeapon);
  const perSquad = numberField(secondary, 'count') ?? 0;
  const support = isSlowedBySupportWeapons({
    supportWeapon:
      findInfantryWeapon({
        id: stringField(secondary, 'id'),
        name: stringField(secondary, 'name'),
      })?.support === true,
    perSquad,
    augmentations: Array.isArray(unitData.augmentations)
      ? unitData.augmentations
      : [],
    specializations: numberField(unitData, 'specializations') ?? 0,
  });

  let walk = ground;
  const flags = unitData.armorFlags;
  if (Array.isArray(flags) && flags.includes('encumberingarmor')) {
    walk = Math.max(walk - 1, 1);
  }
  if (support && !tracked && motion !== 'jump') walk = Math.max(walk - 1, 0);
  const artillery = carriesFieldArtillery(unitData.equipment);
  if (artillery) walk = Math.min(walk, 1);

  let jumpMP = jump;
  if ((support && !submarine) || (vtol && perSquad > 0)) {
    jumpMP = Math.max(jumpMP - 1, 0);
  }

  if (vtol) {
    return { walkMP: jumpMP, landedMP: walk, jumpMP: 0, movementMode: 'vtol' };
  }
  const wings = support ? { support: true as const } : {};
  if (submarine) {
    return {
      walkMP: umu,
      jumpMP: 0,
      movementMode: 'submarine',
      traits: { wings },
    };
  }
  const movementMode =
    motion === 'umu'
      ? 'umu'
      : motion === 'tracked' || motion === 'wheeled' || motion === 'hover'
        ? motion
        : 'walk';
  return {
    walkMP: walk,
    jumpMP,
    movementMode,
    traits: { ...footTraits(motion, artillery), wings },
  };
}

/**
 * What abilities add to a platoon on foot: Foot Cavalry to leg and jump
 * troops, prosthetic leg MASC to leg troops (MegaMek 48fcb2f64,
 * ConvInfantry.java:1143-1160).
 */
function footTraits(
  motion: string,
  artillery: boolean,
): IInfantryMovementTraits {
  if (motion !== 'foot' && motion !== 'jump') return {};
  const legs = motion === 'foot';
  return {
    ...(legs && { legs: true }),
    abilityMP: legs ? ['pl_masc', 'foot_cav'] : ['foot_cav'],
    ...(artillery && { maxWalkMP: 1 }),
  };
}

/**
 * A beast platoon moves as its mount does (ConvInfantry.java:1980-2016). One
 * that both swims and walks keeps its land MP in the mode that enters both.
 */
function beastMovement(motive: string): IInfantryMovementPoints | undefined {
  const mount = parseInfantryMount(motive);
  if (!mount) return undefined;
  const swims = mount.movementMode === 'SUBMARINE';
  // A beast keeps its own MP: abilities add none (ConvInfantry.java:1127).
  const traits: IInfantryMovementTraits = {
    ...(mount.movementMode === 'INF_LEG' && { legs: true }),
    mount: beastMountLimits(mount),
    ...(mount.movementMode !== 'VTOL' && { wings: {} }),
  };
  if (swims && mount.secondaryGroundMP > 0) {
    return {
      walkMP: mount.secondaryGroundMP,
      jumpMP: 0,
      movementMode: 'umu',
      traits,
    };
  }
  return {
    traits,
    // A flying mount walks on its ground MP (ConvInfantry.java:2093-2101).
    ...(mount.movementMode === 'VTOL' && {
      landedMP: mount.secondaryGroundMP,
    }),
    walkMP: mount.movementPoints,
    jumpMP: 0,
    movementMode: swims
      ? 'submarine'
      : mount.movementMode === 'VTOL'
        ? 'vtol'
        : 'walk',
  };
}

/**
 * Whether the suits are light enough and have the hands to climb a 'Mech's
 * legs (MegaMek 48fcb2f64, MekFileParser.java:708-800).
 */
function canClimbLegs(
  unitData: Record<string, unknown>,
  equipment: readonly (Record<string, unknown> | undefined)[],
): boolean {
  const weight = normalizedKey(unitData.weightClass);
  if (
    weight === 'heavy' ||
    weight === 'assault' ||
    normalizedKey(unitData.chassisType) === 'quad'
  )
    return false;
  const arms = recordField(unitData.manipulators);
  const mounted = equipment.map((item) =>
    normalizedKey(stringField(item, 'id')),
  );
  const held = [arms?.leftArm, arms?.rightArm].map(normalizedKey);
  // A catalog squad states its hands both ways, a design sometimes only one.
  const hands = (kind: string): number =>
    Math.max(
      ...[mounted, held].map(
        (ids) => ids.filter((id) => id.includes(kind)).length,
      ),
    );
  return (
    hands('battleclaw') > 0 ||
    hands('basicmanipulator') > 1 ||
    (weight !== 'medium' && hands('armoredglove') > 1)
  );
}

/** What a squad carries and how it moves, for its MP and its leg attacks. */
export function squadLoad(unitData: Record<string, unknown>) {
  const equipment = Array.isArray(unitData.equipment)
    ? unitData.equipment.map(recordField)
    : [];
  const mounts = (fragment: string): boolean =>
    equipment.some((item) =>
      normalizedKey(stringField(item, 'id')).includes(fragment),
    );
  // Clan squads are never burdened.
  const clan =
    unitData.clanChassis === true ||
    normalizedKey(unitData.techBase) === 'clan';
  const movement = recordField(unitData.movement);
  const motion = normalizedKey(
    stringField(unitData, 'motionType', 'motiveType'),
  );
  return {
    clan,
    equipment,
    mounts,
    motion,
    climbsLegs: canClimbLegs(unitData, equipment),
    /** MP of its own jump jets; swimming squads have none. */
    ownJumpMP:
      motion === 'umu'
        ? 0
        : (numberField(movement, 'jumpMP', 'jump') ??
          numberField(unitData, 'jumpMP') ??
          0),
    jumpBooster: mounts('mechanicaljumpbooster'),
    myomerBooster: mounts('myomerbooster'),
    bodyLauncher:
      !clan &&
      equipment.some(
        (item) =>
          item?.location === 'BODY' &&
          getEquipmentEntry(stringField(item, 'id') ?? '')?.category ===
            'Missile',
      ),
  };
}

/**
 * A squad's MP with its boosters, detachable weapon pack and body missile
 * launcher (MegaMek 48fcb2f64, BattleArmor.java:446-580 and 954-980).
 */
function squadMovement(
  unitData: Record<string, unknown>,
): IInfantryMovementPoints {
  const movement = recordField(unitData.movement);
  const {
    equipment,
    mounts,
    motion,
    ownJumpMP,
    jumpBooster,
    myomerBooster,
    bodyLauncher: burdened,
  } = squadLoad(unitData);
  const weight = normalizedKey(unitData.weightClass);
  const heavy = weight === 'heavy' || weight === 'assault';
  const detachablePack = equipment.some((item) => item?.isDWPMounted === true);

  // A few catalog squads state their MP beside the movement block.
  let walk =
    numberField(movement, 'groundMP', 'walk', 'walkMP') ??
    numberField(unitData, 'groundMP', 'walkMP') ??
    0;
  if (myomerBooster) walk += heavy ? 1 : 2;
  else if (jumpBooster) walk += 1;
  if (detachablePack) {
    if (weight === 'medium') walk -= 3;
    else if (heavy) walk -= 2;
    walk = walk === 0 ? 1 : Math.max(walk, 0);
  }

  let jumpMP = ownJumpMP;
  if (jumpMP === 0 && jumpBooster) jumpMP = 1;
  if (jumpMP > 0 && mounts('partialwing')) jumpMP += 1;
  if (jumpMP > 0 && mounts('bajumpbooster')) jumpMP += 1;
  if (burdened || detachablePack) jumpMP = 0;

  if (motion === 'vtol') {
    // It flies on its jump MP; without any it has only its ground MP
    // (MoveStep.java:2419-2423).
    return {
      walkMP: jumpMP || walk,
      landedMP: walk,
      jumpMP: 0,
      movementMode: 'vtol',
    };
  }
  // It swims on its UMU MP (MoveStep.java:2404-2408) and walks on the ground
  // MP, whichever is lower on land.
  const umuMP = motion === 'umu' ? (numberField(movement, 'umuMP') ?? 0) : 0;
  if (umuMP > walk) {
    return { walkMP: umuMP, landMP: walk, jumpMP, movementMode: 'umu' };
  }
  return {
    walkMP: walk,
    jumpMP,
    movementMode: motion === 'umu' ? 'umu' : 'walk',
  };
}
