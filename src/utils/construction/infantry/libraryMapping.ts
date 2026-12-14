import { z } from 'zod';

import type { InfantryState } from '@/stores/infantryState';
import type { IUnitContract } from '@/types/contracts';

import {
  mapRulesLevel,
  mapTechBase,
  mapUnitTechBaseIdentity,
} from '@/services/units/unitLoaderService/componentMappers';
import { infantryEditorSchema } from '@/types/unit/SmallUnitSerialization';

import { type InfantryStateLike } from './infantryBVAdapter';
import {
  hasExplicitInfantryCatalogFacts,
  mapFieldGunAssignmentsFromInstallations,
  resolveEffectiveInfantryFacts,
  syncMountedInstallationsArmorKit,
} from './infantryEffectiveFacts';
import {
  hasTroopersAntiMekGear,
  infantryEditedEquipment,
} from './infantrySourceMounts';
import { assertInfantryDeclarationKeys } from './infantrySourceTags';
import {
  explicitCatalogFactsFromDefinition,
  upgradeLegacyInfantryState,
} from './legacyInfantryUpgrade';
import {
  infantryMotiveForMotionType,
  mapSourceArmorKit,
  mapSourceMotion,
  mapSourceSpecialization,
  sourceBeastMount,
} from './libraryMappingHelpers';

export { infantryMotiveForMotionType };

/**
 * Native source modifiers with authoritative live editor overrides.
 * Works identically from explicit editor facts with or without `librarySource`.
 */
export function infantryLibraryBVInput(
  state: InfantryState,
): InfantryStateLike | undefined {
  if (!hasExplicitInfantryCatalogFacts(state)) return undefined;

  const effective = resolveEffectiveInfantryFacts(state);
  const derivedMovement = effective.movement;

  const liveUmu = state.umuMP ?? 0;
  const runMP = state.manualMPOverride
    ? state.groundMP
    : (derivedMovement.runMP ?? state.groundMP);
  const jumpMP = state.manualMPOverride
    ? state.jumpMP
    : (derivedMovement.jumpMP ?? state.jumpMP);
  const umuMP = state.manualMPOverride
    ? liveUmu
    : (derivedMovement.umuMP ?? liveUmu);

  const movement = {
    ...derivedMovement,
    runMP,
    jumpMP,
    umuMP,
    mp: Math.max(runMP, jumpMP, umuMP),
  };

  return {
    ...state,
    hasArmorKit: effective.protection.hasArmorKit,
    hasPheromoneEffuser: effective.protection.hasPheromoneEffuser,
    bvArmorFlags: effective.protection.bvArmorFlags,
    bvOffense: movement,
    damageDivisor: effective.damageDivisor,
  };
}

/** Pure catalog-to-store projection. The loader supplies existing factory identity/timestamps. */
export function mapInfantryDefinition(
  definition: IUnitContract,
): Partial<InfantryState> {
  if (definition.smallUnitEditor !== undefined) {
    const parsed = infantryEditorSchema.parse(definition.smallUnitEditor);
    assertInfantryDeclarationKeys(parsed);
    const techIdentity = mapUnitTechBaseIdentity('infantry', definition);
    // An explicit installation list (including []) owns all editor facts.
    // Reapplying stock defaults here would resurrect deletions after JSON
    // drops cleared optional fields. Verify links before exposing the state.
    if (parsed.mountedInstallations !== undefined) {
      infantryEditedEquipment(parsed, parsed.fieldGuns);
      return { ...parsed, ...techIdentity };
    }

    if (parsed.librarySource) {
      const { state: upgraded, ignoreStateDivisor } =
        upgradeLegacyInfantryState(parsed, definition);
      const effective = resolveEffectiveInfantryFacts(
        upgraded,
        ignoreStateDivisor ? { ignoreStateDivisor: true } : undefined,
      );
      const armorOverride = effective.damageDivisorOverridden
        ? {
            armorKit: mapSourceArmorKit({
              armorKit: undefined,
              customArmorDamageDivisor: effective.customArmorDamageDivisor,
              customArmorName: effective.customArmorName,
              armorFlags: [...effective.armorFlags],
              equipment: effective.equipment,
            }),
            armorKitName: undefined,
            customArmorDamageDivisor: effective.customArmorDamageDivisor,
            customArmorName: effective.customArmorName,
            armorFlags: [...effective.armorFlags],
            mountedInstallations:
              syncMountedInstallationsArmorKit(
                upgraded.mountedInstallations,
                undefined,
              ) ?? upgraded.mountedInstallations,
          }
        : {};
      return {
        ...upgraded,
        ...armorOverride,
        damageDivisor: effective.damageDivisor,
        ...techIdentity,
      };
    }

    // Fresh editor designs use editor weapon IDs and may project field guns.
    // Those rows don't imply the presence of native declarations.
    return { ...parsed, ...techIdentity };
  }

  const source = z
    .object({
      unitType: z.literal('Infantry'),
      chassis: z.string(),
      model: z.string().optional(),
      techBase: z.string(),
      year: z.number(),
      rulesLevel: z.string(),
      platoon: z.object({
        squadSize: z.number().int().positive(),
        squadCount: z.number().int().positive(),
      }),
      primaryWeapon: z.union([
        z.string(),
        z.object({ id: z.string(), name: z.string() }),
      ]),
      secondaryWeapon: z
        .object({ id: z.string(), name: z.string(), count: z.number() })
        .optional(),
      motionType: z.string(),
      motiveType: z.string(),
      damageDivisor: z.number().positive(),
    })
    .parse(definition);
  const motion = mapSourceMotion(source.motionType);
  if (!motion)
    throw new Error('The infantry editor cannot open this movement type yet.');
  const { motionType, infantryMotive } = motion;
  const primary =
    typeof source.primaryWeapon === 'string'
      ? { name: source.primaryWeapon, id: source.primaryWeapon }
      : source.primaryWeapon;
  const beastMount = sourceBeastMount(
    definition.beastMount,
    definition.motiveType,
  );
  const explicitFacts = explicitCatalogFactsFromDefinition(definition);
  const fieldGuns = mapFieldGunAssignmentsFromInstallations(
    explicitFacts.mountedInstallations,
  );

  const config = {
    chassis: source.chassis,
    model: source.model ?? '',
    techBase: mapTechBase(source.techBase),
    techBaseMode: undefined,
    chassisTechBase: undefined,
    rulesLevel: mapRulesLevel(source.rulesLevel),
    year: source.year,
    mulId: String(definition.mulId ?? -1),
    squadSize: source.platoon.squadSize,
    numberOfSquads: source.platoon.squadCount,
    platoonComposition: {
      squads: source.platoon.squadCount,
      troopersPerSquad: source.platoon.squadSize,
    },
    motionType,
    infantryMotive,
    beastMount,
    armorKit: mapSourceArmorKit(definition),
    damageDivisor: source.damageDivisor,
    specialization: mapSourceSpecialization(definition.specializations),
    hasAntiMechTraining: hasTroopersAntiMekGear(
      explicitFacts.mountedInstallations,
    ),
    primaryWeapon: primary.name,
    primaryWeaponId: primary.id,
    secondaryWeapon: source.secondaryWeapon?.name,
    secondaryWeaponId: source.secondaryWeapon?.id,
    secondaryWeaponCount: source.secondaryWeapon?.count ?? 0,
    isAugmented: !!definition.augmentations?.length,
    augmentationType: definition.augmentations?.length
      ? definition.augmentations.join(', ')
      : undefined,
    librarySource: definition,
    fieldGuns,
    ...explicitFacts,
  } satisfies Partial<InfantryState>;

  const effective = resolveEffectiveInfantryFacts(config);

  return {
    ...config,
    groundMP: effective.movement.runMP,
    jumpMP: effective.movement.jumpMP,
    umuMP: effective.movement.umuMP,
    ...mapUnitTechBaseIdentity('infantry', definition),
  };
}
