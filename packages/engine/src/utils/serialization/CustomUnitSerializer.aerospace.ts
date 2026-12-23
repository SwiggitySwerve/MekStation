import type { AerospaceState } from '@/unit-editor/aerospaceState';

import { editorArmorComponentFields } from '@/services/conversion/editorArmorIdentity';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { serializeAerospaceArmorIdentity } from '@/types/unit/AerospaceSerialization';
import { serializeAerospacePaidArmorFields } from '@/utils/construction/aerospace/aerospacePaidArmorIdentity';

export interface IAerospaceSupportMetadata {
  readonly structuralTechRating?: number;
  readonly engineTechRating?: number;
  readonly armorTechRating?: number;
  readonly baseChassisFireConWeight?: number;
}

/** Canonical support metadata; ordinary aerospace payloads keep their shape. */
export function aerospaceSupportSaveFields(
  state: AerospaceState,
  armorType: string,
): {
  metadata: IAerospaceSupportMetadata;
  armor: ReturnType<typeof serializeAerospaceArmorIdentity> & {
    readonly paidTonnage?: number;
  };
} {
  return {
    metadata: state.isFixedWingSupport
      ? {
          ...(state.structuralTechRating !== undefined
            ? { structuralTechRating: state.structuralTechRating }
            : {}),
          ...(state.engineTechRating !== undefined
            ? { engineTechRating: state.engineTechRating }
            : {}),
          ...(state.armorTechRating !== undefined
            ? { armorTechRating: state.armorTechRating }
            : {}),
          ...(state.baseChassisFireConWeight !== undefined
            ? { baseChassisFireConWeight: state.baseChassisFireConWeight }
            : {}),
        }
      : {},
    armor: {
      ...serializeAerospaceArmorIdentity(armorType, state),
      ...serializeAerospacePaidArmorFields(state),
    },
  };
}

/**
 * Optional contract-level aerospace facts retained across custom save/reload
 * without widening `aerospaceEditorSchema`. Absent facts stay omitted.
 */
export function aerospaceContractExtraFields(
  state: AerospaceState,
): Record<string, unknown> {
  const isSmallCraft = state.aerospaceSubType === AerospaceSubType.SMALL_CRAFT;

  return {
    ...(state.transporters !== undefined &&
    (isSmallCraft || state.transporters.length > 0)
      ? { transporters: [...state.transporters] }
      : {}),
    ...(state.omniPodHeatSinks !== undefined
      ? { omniPodHeatSinks: state.omniPodHeatSinks }
      : {}),
    ...(state.vstol !== undefined ? { vstol: state.vstol } : {}),
    ...(isSmallCraft
      ? {
          ...(state.lifeBoats !== undefined
            ? { lifeBoats: state.lifeBoats }
            : {}),
          ...(state.escapePods !== undefined
            ? { escapePods: state.escapePods }
            : {}),
          ...(state.originalBuildYear !== undefined
            ? { originalBuildYear: state.originalBuildYear }
            : {}),
          ...(state.designType !== undefined
            ? { designType: state.designType }
            : {}),
        }
      : {}),
    ...(state.armorTypeByArc === undefined
      ? editorArmorComponentFields(state)
      : {}),
  };
}
