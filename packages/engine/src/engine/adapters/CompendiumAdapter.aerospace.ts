/** Aerospace combat admission and construction projection.
 * Reuses schema admission, SI/thrust/BV owners and the shared mounted-weapon adapter.
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IAerospaceArcArmor } from '@/utils/gameplay/aerospace/state';

import { blkEngineCode } from '@/services/conversion/blkEngineIdentity';
import { aerospaceStructuralIntegrity } from '@/services/conversion/BlkParserService.helpers';
import { mapHeatSinkType } from '@/services/conversion/ValueMappings';
import { UNIT_DEFINITION_FAMILIES } from '@/services/units/unitLoaderService/definitionTypes';
import {
  hydrateAmmoStateFromFullUnit,
  oneShotAmmoState,
} from '@/simulation/runner/UnitHydrationAmmo';
import { hydrateHeatSinksFromFullUnit } from '@/simulation/runner/UnitHydrationMovement';
import { UnitContract } from '@/types/contracts/generated/unit.zod';
import { GameSide, LockState, MovementType, Facing } from '@/types/gameplay';
import {
  AerospaceArc,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { normalizeArcLocation } from '@/utils/construction/aerospace/aerospaceBV';
import {
  equipmentHasPropChassisMod,
  fixedWingSupportRequiresFuel,
} from '@/utils/construction/aerospace/fixedWingSupportFuel';
import { calculateMaxThrust } from '@/utils/construction/aerospace/thrustCalculations';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import {
  contractUnitToBVUnit,
  resolveAerospaceContractArc,
} from '@/utils/construction/contractBVUnitAdapter';
import { calculateHeatDissipation } from '@/utils/construction/heatSinkCalculations';
import { withAirReach } from '@/utils/gameplay/aerospace/airReach';
import { arcArmorKey } from '@/utils/gameplay/aerospace/state';
import { ammoFromWeapons } from '@/utils/gameplay/ammoTracking/weapons';
import { weaponFirepowerFromWeapons } from '@/utils/gameplay/crippledUnit';
import { UNIT_QUIRK_IDS } from '@/utils/gameplay/quirkModifiers/catalog';

import type { IAdaptedUnit, IAdaptUnitOptions } from '../types';

import {
  applyInitialDamageToArmor,
  recordedArmorTypes,
} from './CompendiumAdapter.armor';
import { unitHeightFromUnitData } from './CompendiumAdapter.movementHeight';
import {
  battleWeapons,
  extractWeapons,
  ammoConstructionFromState,
  aerospaceMountArc,
} from './CompendiumAdapter.weapons';

/** The pilot and lifecycle state every adapted unit starts a battle with. */
export const OPENING_PILOT_STATE = {
  pilotWounds: 0,
  pilotConscious: true,
  destroyed: false,
  hasRetreated: false,
  hasEjected: false,
  lockState: LockState.Pending,
};

/**
 * Bombs the design can be loaded with: one for each 5 tons of a fighter, one
 * for each hardpoint of a support aircraft (AeroSpaceFighter.java:57,
 * FixedWingSupport.java:304, MegaMek 48fcb2f64). A small craft has none.
 */
function bombPlaces(
  { equipment, subType }: ReturnType<typeof UnitContract.parse>,
  unitType: UnitType,
  tonnage: number,
): number {
  if (unitType === UnitType.SMALL_CRAFT) return 0;
  return subType === 'FixedWingSupport'
    ? (equipment ?? []).filter(({ id }) => id === 'external-stores-hardpoint')
        .length
    : Math.round(tonnage / 5);
}

/**
 * Bombs the design's cargo bays hold with the Internal Bomb Bay quirk: one for
 * each full ton of each bay (SmallCraft.java:937-942, AeroSpaceFighter.java:
 * 60-64, FixedWingSupport.java:307-310).
 */
function bayPlaces({
  quirks,
  transporters,
}: ReturnType<typeof UnitContract.parse>): number {
  if (!quirks?.includes(UNIT_QUIRK_IDS.INTERNAL_BOMB)) return 0;
  return (transporters ?? []).reduce((sum, bay) => {
    const [kind, tons] = bay.split(':');
    return kind?.toLowerCase() === 'cargobay'
      ? sum + Math.floor(Number(tons))
      : sum;
  }, 0);
}

/**
 * What a flight burns when that is not the full amount: nothing for a
 * propeller aircraft with a fusion or fission engine (IAero.java:981,
 * FixedWingSupport.java:193-197), half for any other conventional fighter
 * without a fusion engine (ConvFighter.java:107).
 */
function fuelRate(
  { engine, equipment, subType }: ReturnType<typeof UnitContract.parse>,
  unitType: UnitType,
): { readonly fuelRate?: 0 | 0.5 } {
  if (unitType !== UnitType.CONVENTIONAL_FIGHTER) return {};
  if (
    subType === 'FixedWingSupport' &&
    (engine?.type === 'FUSION' || engine?.type === 'FISSION') &&
    fixedWingSupportRequiresFuel({
      engineCode: blkEngineCode(engine.type),
      hasPropChassisMod: equipmentHasPropChassisMod(
        (equipment ?? []).map(({ id }) => id),
      ),
    }) === false
  )
    return { fuelRate: 0 };
  return engine?.type === 'FUSION' ? {} : { fuelRate: 0.5 };
}

/**
 * A conventional fighter's airframe or a support aircraft's chassis for taking
 * off straight up, or from a short runway (Aero.java:2211,
 * FixedWingSupport.java:141).
 */
function runwayGear(
  { vstol }: IFullUnit,
  { equipment = [] }: ReturnType<typeof UnitContract.parse>,
): { readonly vstol?: true; readonly stol?: true } {
  const has = (gear: RegExp) => equipment.some(({ id }) => gear.test(id));
  return {
    ...(vstol === true || has(/^vstolchassismod$/i) ? { vstol: true } : {}),
    ...(has(/^stolchassismod$/i) ? { stol: true } : {}),
  };
}

export function tryAdaptAerospaceUnit(
  fullUnit: IFullUnit,
  options: IAdaptUnitOptions,
): IAdaptedUnit | undefined {
  const supported: readonly string[] =
    UNIT_DEFINITION_FAMILIES.aerospace.unitTypes;
  if (!supported.includes(fullUnit.unitType)) {
    if (options.family === 'aerospace')
      throw new TypeError('Expected an aerospace definition');
    return undefined;
  }
  if (options.family && options.family !== 'aerospace')
    throw new TypeError('Aerospace definition does not match requested family');
  const definition = UnitContract.parse(fullUnit);
  const unitType =
    fullUnit.unitType === 'SmallCraft' ||
    fullUnit.unitType === UnitType.SMALL_CRAFT
      ? UnitType.SMALL_CRAFT
      : fullUnit.unitType === 'ConventionalFighter' ||
          fullUnit.unitType === UnitType.CONVENTIONAL_FIGHTER
        ? UnitType.CONVENTIONAL_FIGHTER
        : UnitType.AEROSPACE;
  const subType =
    unitType === UnitType.SMALL_CRAFT
      ? AerospaceSubType.SMALL_CRAFT
      : unitType === UnitType.CONVENTIONAL_FIGHTER
        ? AerospaceSubType.CONVENTIONAL_FIGHTER
        : AerospaceSubType.AEROSPACE_FIGHTER;
  const { tonnage, armor: sourceArmor } = definition;
  const safeThrust = definition.movement?.safeThrust;
  if (
    safeThrust === undefined ||
    definition.fuel === undefined ||
    !definition.heatSinks ||
    !sourceArmor?.byArc ||
    tonnage === undefined
  )
    throw new TypeError(`Missing aerospace construction facts: ${fullUnit.id}`);
  const maxThrust = calculateMaxThrust(safeThrust);
  const maxSI = aerospaceStructuralIntegrity({
    aerospaceSubType: subType,
    isFixedWingSupport: definition.subType === 'FixedWingSupport',
    tonnage,
    safeThrust,
    structuralIntegrity: definition.structuralIntegrity,
  });
  const armor: Record<string, number> = {};
  for (const [key, points] of Object.entries(sourceArmor.byArc)) {
    const arc = normalizeArcLocation(resolveAerospaceContractArc(key));
    if (!arc || arc === AerospaceArc.FUSELAGE)
      throw new TypeError(`Invalid aerospace armor arc: ${key}`);
    armor[arcArmorKey(arc)] = points;
  }
  if (armor.nose === undefined || armor.aft === undefined)
    throw new TypeError('Missing nose/aft armor');
  applyInitialDamageToArmor(armor, options.initialDamage ?? {});
  const armorByArc: IAerospaceArcArmor = {
    ...armor,
    nose: armor.nose,
    aft: armor.aft,
  };
  const heatSinks = hydrateHeatSinksFromFullUnit(fullUnit);
  const bombCapacity = bombPlaces(definition, unitType, tonnage);
  const bayCapacity = bayPlaces(definition);
  const aerospaceInit = {
    maxSI,
    armorByArc,
    heatSinks: calculateHeatDissipation(
      mapHeatSinkType(definition.heatSinks.type),
      heatSinks.count,
    ),
    fuelPoints: definition.fuel,
    ...fuelRate(definition, unitType),
    safeThrust,
    maxThrust,
    // Aero.java:3154 (MegaMek 48fcb2f64): an aircraft starts at altitude 5.
    altitude: 5,
    ...(/spheroid/i.test(definition.motionType ?? '')
      ? { spheroid: true as const }
      : {}),
    ...runwayGear(fullUnit, definition),
    ...(bombCapacity ? { bombCapacity } : {}),
    ...(bayCapacity ? { bayCapacity } : {}),
  };
  const source = {
    ...definition,
    tonnage,
    armor: sourceArmor,
    unitType,
    structuralIntegrity: maxSI,
    movement: { safeThrust, maxThrust },
  };
  const bv = calculateBattleValueForUnit(contractUnitToBVUnit(source), options);
  if (bv?.kind !== 'aerospace')
    throw new TypeError('Expected aerospace BV dispatch');
  const weapons = extractWeapons(
    definition.equipment ?? [],
    fullUnit.id,
    {
      ...definition,
      unitType,
    },
    { secret: options.secret },
  ).map(withAirReach);
  const ammoState = {
    ...hydrateAmmoStateFromFullUnit(fullUnit),
    ...oneShotAmmoState(weapons),
  };
  // Any CASE halves what an exploding gun takes (Aero.java:1951-1961), and a
  // Clan fighter has it wherever something can explode (Aero.java:1914-1945).
  const hasCase =
    (definition.equipment ?? []).some((item) =>
      /^(is|cl)case/i.test(item.id),
    ) ||
    (definition.techBase === 'CLAN' && unitType !== UnitType.SMALL_CRAFT);
  const ammo = ammoFromWeapons(weapons, ammoState);
  const side = options.side ?? GameSide.Player;
  return {
    id: fullUnit.id,
    unitType,
    side,
    position: options.position ?? { q: 0, r: 0 },
    facing:
      options.facing ??
      (side === GameSide.Player ? Facing.North : Facing.South),
    heat: 0,
    heatSinks: heatSinks.count,
    heatSinkType: heatSinks.kind,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor,
    // An aircraft has one armor type, on every arc.
    ...recordedArmorTypes(
      sourceArmor.type
        ? Object.fromEntries(
            Object.keys(armor).map((arc) => [arc, sourceArmor.type]),
          )
        : undefined,
    ),
    structure: { si: maxSI },
    startingInternalStructure: { si: maxSI },
    aerospaceInit,
    bv: bv.breakdown.final,
    destroyedLocations: [],
    destroyedEquipment: [],
    ...(hasCase && {
      caseProtection: Object.fromEntries(
        Object.keys(armor).map((arc) => [arc, 'case' as const]),
      ),
    }),
    ammo,
    ammoState,
    ammoConstruction: ammoConstructionFromState(ammoState, weapons),
    ...OPENING_PILOT_STATE,
    tonnage,
    // Large craft have no such seat (SmallCraft.java:148, Jumpship.java:292).
    ...(unitType !== UnitType.SMALL_CRAFT && { autoEject: true as const }),
    unitHeight: unitHeightFromUnitData(fullUnit),
    weapons: battleWeapons(weapons),
    // A weapon critical picks a gun of the struck arc and explodes it by name.
    weaponFirepowerById: weaponFirepowerFromWeapons(weapons, ammo, (weapon) =>
      aerospaceMountArc(weapon.location),
    ),
    walkMP: safeThrust,
    runMP: maxThrust,
    jumpMP: 0,
    // Entity.java:3997-4055 (MegaMek 48fcb2f64a1b): only 'Mechs heat by moving.
    movementHeatProfile: 'none',
  };
}
