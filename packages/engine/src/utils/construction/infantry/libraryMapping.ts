import { z } from 'zod';

import type { IUnitContract } from '@/types/contracts';
import type { InfantryState } from '@/unit-editor/infantryState';

import {
  mapRulesLevel,
  mapTechBase,
  mapUnitTechBaseIdentity,
} from '@/services/units/unitLoaderService/componentMappers';
import { infantryEditorSchema } from '@/types/unit/SmallUnitSerialization';

import { type InfantryStateLike } from './infantryBVAdapter';
import {
  type EffectiveInfantryFacts,
  resolveEffectiveInfantryFacts,
} from './infantryEffectiveFacts';
import {
  mapFieldGunAssignmentsFromInstallations,
  resolveEffectiveInfantryMotion,
  syncMountedInstallationsArmorKit,
} from './infantryMotionFacts';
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
  mapSourceArmorKit,
  mapSourceMotion,
  mapSourceSpecialization,
  sourceBeastMount,
} from './libraryMappingHelpers';

export interface PlatoonMovement {
  readonly groundMP: number;
  readonly jumpMP: number;
  readonly umuMP: number;
}

/** The movement points typed in by hand, else those that follow the design. */
function movementPoints(
  state: InfantryState,
  derived: EffectiveInfantryFacts['movement'],
): PlatoonMovement {
  const umuMP = state.umuMP ?? 0;
  if (state.manualMPOverride)
    return { groundMP: state.groundMP, jumpMP: state.jumpMP, umuMP };
  return {
    groundMP: derived.runMP ?? state.groundMP,
    jumpMP: derived.jumpMP ?? state.jumpMP,
    umuMP: derived.umuMP ?? umuMP,
  };
}

/**
 * The movement points to show for an editor platoon, and how many of them its
 * support weapons cost. A platoon whose motion, mount or weapon names nothing
 * shows its stored points.
 */
export function platoonMovement(
  state: InfantryState,
): PlatoonMovement & { readonly supportWeaponCost: PlatoonMovement } {
  const points = (secondaryWeaponCount: number) =>
    movementPoints(
      state,
      resolveEffectiveInfantryFacts({ ...state, secondaryWeaponCount })
        .movement,
    );
  try {
    if (!resolveEffectiveInfantryMotion(state).ok) return storedMovement(state);
    const shown = points(state.secondaryWeaponCount);
    const unburdened = points(0);
    return {
      ...shown,
      supportWeaponCost: {
        groundMP: unburdened.groundMP - shown.groundMP,
        jumpMP: unburdened.jumpMP - shown.jumpMP,
        umuMP: unburdened.umuMP - shown.umuMP,
      },
    };
  } catch {
    return storedMovement(state);
  }
}

function storedMovement(state: InfantryState) {
  return {
    groundMP: state.groundMP,
    jumpMP: state.jumpMP,
    umuMP: state.umuMP ?? 0,
    supportWeaponCost: { groundMP: 0, jumpMP: 0, umuMP: 0 },
  };
}

/**
 * The pinned MegaMek BV inputs of an editor platoon, new or from the library:
 * native source modifiers with authoritative live editor overrides.
 */
export function infantryLibraryBVInput(
  state: InfantryState,
): InfantryStateLike {
  const effective = resolveEffectiveInfantryFacts(state);
  const {
    groundMP: runMP,
    jumpMP,
    umuMP,
  } = movementPoints(state, effective.movement);

  const movement = {
    ...effective.movement,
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

const infantrySourceSchema = z.object({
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
});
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

  const source = infantrySourceSchema.parse(definition);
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
