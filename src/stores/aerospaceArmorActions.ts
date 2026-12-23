import {
  createEmptyAerospaceArmorAllocation,
  type AerospaceActions,
  type AerospaceStore,
  type AerospaceStoreSet,
  type IAerospaceArmorAllocation,
} from '@/stores/aerospaceState';
import { modifiedPatch } from '@/stores/unitStoreIdentityActions';
/** Single store boundary for aerospace armor and support rating edits. */
import {
  editSupportArmorType,
  editSupportBarMaterialRating,
  editSupportProtectionRating,
} from '@/types/construction/supportArmorEdit';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { smallCraftArmor } from '@/utils/construction/aerospace/armor';
import { fighterArmor } from '@/utils/construction/aerospace/armorArcCalculations';
import { projectAerospaceEditorMassDocument } from '@/utils/construction/aerospace/editorMassDocument';
import { isValidTechRating } from '@/utils/construction/aerospace/editorMassMappings';
import {
  isFwsArmorStatePatchwork,
  isFwsStateUsingBarArmor,
} from '@/utils/construction/aerospace/fwsArmorIdentity';
import {
  autoAllocateFwsArmor,
  getFwsArmorEditorFigures,
} from '@/utils/construction/aerospace/fwsEditorArmor';
import { resolveAerospaceSourceArmor } from '@/utils/construction/aerospace/sourceArmor';
import { getSupportArmorBarRating } from '@/utils/construction/vehicle/armor';

/** Single-owner patchwork check shared across aerospace armor actions. */
export function isPatchworkAerospaceArmor(
  state: Pick<AerospaceStore, 'armorType' | 'armorTypeByArc'>,
): boolean {
  return isFwsArmorStatePatchwork(state);
}

/**
 * Resolve patchwork fighter armor tonnage through the single pinned-Java owner
 * (`projectAerospaceEditorMassDocument` -> `resolveAerospaceSourceArmor`,
 * `TestAero.java:1105-1107`, `TestEntity.java:600-616`, `ASStructureTab.java:751-753`).
 */
export function resolvePatchworkAerospaceArmorTonnage(
  state: AerospaceStore,
  armorAllocation: IAerospaceArmorAllocation,
): number | undefined {
  if (state.isFixedWingSupport) return undefined;
  const projected = projectAerospaceEditorMassDocument({
    ...state,
    armorAllocation,
  });
  if (!projected.document) return undefined;
  const resolved = resolveAerospaceSourceArmor(projected.document);
  return resolved.supported && Number.isFinite(resolved.weight)
    ? resolved.weight
    : undefined;
}

/**
 * Resolve uniform fighter/FWS maximum useful armor tonnage after an armor type
 * change (`ASStructureTab.java:481-484`, `SVArmorTab.java:141-144`).
 */
export function resolveUniformAerospaceMaxArmorTonnage(
  state: AerospaceStore,
): number | undefined {
  if (isPatchworkAerospaceArmor(state)) return undefined;
  if (state.aerospaceSubType === AerospaceSubType.SMALL_CRAFT) {
    // DSStructureTab.java:355-363: SmallCraft max armor tonnage depends on SI/motionType, not armorType.
    return undefined;
  }
  if (state.isFixedWingSupport) {
    const { maximumTonnage } = getFwsArmorEditorFigures(state);
    return maximumTonnage !== undefined && Number.isFinite(maximumTonnage)
      ? maximumTonnage
      : undefined;
  }
  const { maximumTonnage } = fighterArmor({
    tonnage: state.tonnage,
    conventional:
      state.aerospaceSubType === AerospaceSubType.CONVENTIONAL_FIGHTER,
    armorType: state.armorType,
    armorTonnage: state.armorTonnage,
  });
  return Number.isFinite(maximumTonnage) ? maximumTonnage : undefined;
}

function createAutoAllocatedAerospaceArmorPatch(
  state: AerospaceStore,
): Partial<AerospaceStore> {
  if (isPatchworkAerospaceArmor(state)) {
    return state;
  }
  if (state.isFixedWingSupport) {
    const armorAllocation = autoAllocateFwsArmor(state);
    return armorAllocation === null
      ? state
      : modifiedPatch({ armorAllocation });
  }
  const rawTotalPoints =
    state.aerospaceSubType === AerospaceSubType.SMALL_CRAFT
      ? smallCraftArmor(state).availablePoints
      : fighterArmor({
          tonnage: state.tonnage,
          conventional:
            state.aerospaceSubType === AerospaceSubType.CONVENTIONAL_FIGHTER,
          armorType: state.armorType,
          armorTonnage: state.armorTonnage,
        }).availablePoints;
  const totalPoints = Number.isFinite(rawTotalPoints) ? rawTotalPoints : 0;
  return modifiedPatch({
    armorAllocation: {
      [AerospaceLocation.NOSE]: Math.floor(totalPoints * 0.35),
      [AerospaceLocation.LEFT_WING]: Math.floor(totalPoints * 0.25),
      [AerospaceLocation.RIGHT_WING]: Math.floor(totalPoints * 0.25),
      [AerospaceLocation.AFT]: Math.floor(totalPoints * 0.15),
    },
  });
}

function supportArmorFacts(state: AerospaceStore) {
  return {
    isSupport: state.isFixedWingSupport === true,
    armorType: state.armorType,
    barRating: state.barRating,
    barMaterialRating: state.barMaterialRating,
    usesBarArmor: isFwsStateUsingBarArmor(state),
    hasPatchworkDetails: state.armorTypeByArc !== undefined,
  };
}

export function createAerospaceArmorActions(
  set: AerospaceStoreSet,
): Pick<
  AerospaceActions,
  | 'setSupportRating'
  | 'setArmorType'
  | 'setArmorTonnage'
  | 'setArcArmor'
  | 'autoAllocateArmor'
  | 'clearAllArmor'
> {
  return {
    setSupportRating: (field, value) =>
      set((state) => {
        if (!state.isFixedWingSupport) return state;
        if (field === 'barMaterialRating') {
          const patch = editSupportBarMaterialRating(
            supportArmorFacts(state),
            value,
          );
          return patch === null
            ? state
            : modifiedPatch({
                ...patch,
                ...(patch.usesBarArmor
                  ? {
                      armorTypeByArc: undefined,
                      smallCraftArmorType: undefined,
                      smallCraftArmorTechBase: undefined,
                    }
                  : {}),
              });
        }
        if (field === 'barRating') {
          const patch = editSupportProtectionRating(
            supportArmorFacts(state),
            value,
          );
          return patch === null ? state : modifiedPatch(patch);
        }
        if (
          value === state[field] ||
          (value !== undefined && !isValidTechRating(value))
        )
          return state;
        if (
          field === 'armorTechRating' &&
          state.armorTechRating === undefined &&
          value !== undefined &&
          state.armorTonnage === 0 &&
          isFwsStateUsingBarArmor(state)
        ) {
          // A catalog record with unpriced installed armor first becomes measurable.
          const { installedTonnage } = getFwsArmorEditorFigures({
            ...state,
            armorTechRating: value,
          });
          return modifiedPatch({
            armorTechRating: value,
            armorTonnage: installedTonnage ?? state.armorTonnage,
          });
        }
        return modifiedPatch({ [field]: value });
      }),
    setArmorType: (armorType) =>
      set((state) => {
        const patch = editSupportArmorType(
          {
            isSupport: state.isFixedWingSupport === true,
            armorType: state.armorType,
            usesBarArmor: state.usesBarArmor,
            barRating: state.barRating,
            barMaterialRating: state.barMaterialRating,
            hasExtraArmorMetadata:
              state.armorTypeByArc !== undefined ||
              state.smallCraftArmorType !== undefined ||
              state.smallCraftArmorTechBase !== undefined,
          },
          armorType,
          getSupportArmorBarRating,
        );
        if (patch === null) return state;
        const nextArmorPatch = {
          ...patch,
          armorTypeByArc: undefined,
          smallCraftArmorType: undefined,
          smallCraftArmorTechBase: undefined,
        };
        const maxUsefulTonnage = resolveUniformAerospaceMaxArmorTonnage({
          ...state,
          ...nextArmorPatch,
        });
        return modifiedPatch({
          ...nextArmorPatch,
          ...(maxUsefulTonnage !== undefined &&
          state.armorTonnage > maxUsefulTonnage
            ? { armorTonnage: maxUsefulTonnage }
            : {}),
        });
      }),
    setArmorTonnage: (tonnage) => {
      if (!Number.isFinite(tonnage)) return;
      set((state) => {
        if (isPatchworkAerospaceArmor(state)) return state;
        return modifiedPatch({ armorTonnage: Math.max(0, tonnage) || 0 });
      });
    },
    setArcArmor: (arc, points) => {
      if (!Number.isSafeInteger(points)) return;
      set((state) => {
        const armorAllocation = {
          ...state.armorAllocation,
          [arc]: Math.max(0, points),
        };
        const patchworkTonnage = isPatchworkAerospaceArmor(state)
          ? resolvePatchworkAerospaceArmorTonnage(state, armorAllocation)
          : undefined;
        return modifiedPatch({
          armorAllocation,
          ...(patchworkTonnage !== undefined
            ? { armorTonnage: patchworkTonnage }
            : {}),
        });
      });
    },
    autoAllocateArmor: () =>
      set((state) => createAutoAllocatedAerospaceArmorPatch(state)),
    clearAllArmor: () =>
      set((state) => {
        const armorAllocation = createEmptyAerospaceArmorAllocation();
        return modifiedPatch({
          armorAllocation,
          ...(isPatchworkAerospaceArmor(state)
            ? {
                armorTonnage:
                  resolvePatchworkAerospaceArmorTonnage(
                    state,
                    armorAllocation,
                  ) ?? 0,
              }
            : {}),
        });
      }),
  };
}
