/** Catalog and saved ProtoMechs as a battle needs them. */

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IWeapon } from '@/simulation/ai/types';
import type { IGameUnit } from '@/types/gameplay';

import { UNIT_DEFINITION_FAMILIES } from '@/services/units/unitLoaderService/definitionTypes';
import { mapProtoMechDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { ProtoMechLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { FiringArc } from '@/types/gameplay/HexGridInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ProtoChassis, ProtoLocation } from '@/types/unit/ProtoMechInterfaces';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { protoMechDamageLocations } from '@/utils/gameplay/protomech/structure';

import {
  extractWeapons,
  type AdaptableEquipmentItem,
} from './CompendiumAdapter.weapons';

type ProtoMechInit = NonNullable<IGameUnit['protoMechInit']>;

/** Whether the unit is a ProtoMech. */
export function isProtoMechDefinition(unit: IFullUnit): boolean {
  const types: readonly string[] =
    UNIT_DEFINITION_FAMILIES.protomechs.unitTypes;
  return types.includes(unit.unitType);
}

/**
 * The arcs a mount fires into: the torso to the front, an arm also to its own
 * side, the main gun to both sides (ProtoMek.java:634-647).
 */
const MOUNT_ARCS: Readonly<Partial<Record<string, readonly FiringArc[]>>> = {
  [ProtoLocation.TORSO]: [FiringArc.Front],
  [ProtoLocation.LEFT_ARM]: [FiringArc.Front, FiringArc.Left],
  [ProtoLocation.RIGHT_ARM]: [FiringArc.Front, FiringArc.Right],
  [ProtoLocation.MAIN_GUN]: [FiringArc.Front, FiringArc.Left, FiringArc.Right],
};

/** Torso gear a critical cannot hit: MiscType.java:9393, ArmorType.java:234. */
const UNHITTABLE = /magnetic\s*clamp|electric\s*discharge/i;

/** The unit file's `LEFT_ARM` as a battle names it; undefined for the body. */
function mountLocation(location: string): ProtoLocation | undefined {
  const named: string =
    ProtoMechLocation[location as keyof typeof ProtoMechLocation] ?? location;
  return Object.values(ProtoLocation).find((known) => known === named);
}

/**
 * A ProtoMech's weapons, armor and structure. It has no heat scale, so its
 * weapons make no heat (ProtoMek.java, getHeatCapacity). A quad has no arms,
 * and only a ProtoMech with a main gun has that location.
 */
export function adaptProtoMechConstruction(
  fullUnit: IFullUnit,
  secret = false,
): {
  readonly unitType: UnitType;
  readonly protoMechInit: ProtoMechInit;
  readonly armor: Record<string, number>;
  readonly structure: Record<string, number>;
  readonly weapons: readonly IWeapon[];
  readonly bv: number;
  readonly tonnage: number;
  readonly walkMP: number;
  readonly runMP: number;
  readonly jumpMP: number;
} {
  const definition = UnitContract.parse(fullUnit);
  const state = mapProtoMechDefinitionToState(definition);
  const { chassisType, hasMainGun } = state;
  const equipment = definition.equipment ?? [];
  const torsoMounts: string[] = [];
  const mounts: AdaptableEquipmentItem[] = [];
  for (const { id, name, location } of equipment) {
    const place = mountLocation(location);
    if (place) mounts.push({ id, name, location: place });
  }
  const weapons = extractWeapons(
    mounts.filter(({ id = '', name = '' }) => !isSystemMount(id, name)),
    definition.id,
    {},
    { secret },
  ).map((weapon) => ({
    ...weapon,
    heat: 0,
    mountingArcs: MOUNT_ARCS[weapon.location ?? ''] ?? Object.values(FiringArc),
  }));
  const inTorso = weapons.filter(
    ({ location }) => location === ProtoLocation.TORSO,
  );
  for (const { id = '', name = id, location } of mounts) {
    if (location !== ProtoLocation.TORSO || UNHITTABLE.test(`${id} ${name}`))
      continue;
    torsoMounts.push(
      isSystemMount(id, name) ? name : (inTorso.shift()?.id ?? name),
    );
  }

  const points = (source: Readonly<Record<string, number>>) =>
    Object.fromEntries(
      protoMechDamageLocations(chassisType, hasMainGun).map((location) => [
        location,
        source[location] ?? 0,
      ]),
    );
  const armor = points(state.armorByLocation);
  const structure = points(state.structureByLocation);
  const has = (pattern: RegExp) =>
    equipment.some(({ id, name = '' }) => pattern.test(`${id} ${name}`));
  const meleeSystem = has(/quad\s*melee/i)
    ? 'quad'
    : has(/proto(mech)?-?\s*melee/i)
      ? 'standard'
      : undefined;

  return {
    unitType: UnitType.PROTOMECH,
    protoMechInit: {
      chassisType,
      hasMainGun,
      armorByLocation: armor,
      structureByLocation: structure,
      ...(chassisType === ProtoChassis.GLIDER && { altitude: 0 }),
      ...(torsoMounts.length > 0 && { torsoMounts }),
      ...(state.hasMyomerBooster && { hasMyomerBooster: true }),
      ...(has(/partial\s*wing/i) && { hasPartialWing: true }),
      ...(meleeSystem && { meleeSystem }),
      ...(has(/electric[\s-]*discharge/i) && { dischargeArmor: true }),
    },
    armor,
    structure,
    weapons,
    bv: calculateUnitBV(definition),
    tonnage: state.tonnage,
    walkMP: state.walkMP,
    runMP: state.flankMP,
    jumpMP: state.jumpMP,
  };
}

/** Gear of a ProtoMech that is no weapon of its own. */
function isSystemMount(id: string, name: string): boolean {
  return /ecm|probe|clamp|discharge|wing|melee|booster|interface|jump/i.test(
    `${id} ${name}`,
  );
}
