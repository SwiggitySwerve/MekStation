import type { ICustomUnitRecord } from '@/types/persistence/UnitPersistence';

/**
 * Server-side eligibility of one saved custom design for combat and for a
 * new Solo campaign.
 *
 * Neither verdict is decided here. Combat asks the same reader the combat
 * catalog lists from (`readServerCustomCombatDefinition`); Solo runs the
 * design through enrollment's own check (`soloEnrollmentDesignRefusal`), with
 * the reference, revision, name and tonnage the Solo wizard sends. This
 * module only explains a refusal: it reads the unit type and configuration
 * the combat snapshot schemas accept from those schemas themselves.
 */
import { soloEnrollmentDesignRefusal } from '@/lib/campaign/authority/soloEnrollment';
import { isCustomCombatReference } from '@/services/units/customCombatDefinition';
import {
  customCombatBattleRefusal,
  readServerCustomCombatDefinition,
} from '@/services/units/serverCustomCombatDefinition';
import {
  customCombatSnapshotFamily,
  isSuperheavyTripodDesign,
  recordedCustomCombatSnapshotSchema,
  type CustomCombatSnapshot,
} from '@/types/contracts/CustomCombatSnapshot';
import { campaignFieldsFamily } from '@/types/unit/CombatUnitFamily';
import {
  SavedDesignEligibilityReason,
  type ISavedDesignEligibility,
  type ISavedDesignVerdict,
} from '@/types/unit/SavedDesignEligibility';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';
import {
  formatUnitReference,
  parseUnitReference,
} from '@/types/unit/UnitIndex';

import { getUnitRepository } from './UnitRepository';

interface IDiscriminant {
  readonly safeParse: (value: unknown) => { readonly success: boolean };
  /** A literal states `values`; an enum states `options`. */
  readonly values?: ReadonlySet<unknown>;
  readonly options?: readonly unknown[];
}

/** Unit type and configuration each recorded combat snapshot accepts. */
const COMBAT_DISCRIMINANTS = recordedCustomCombatSnapshotSchema.options.map(
  (option) => {
    const shape = option.shape as Readonly<
      Record<string, IDiscriminant | undefined>
    >;
    return { unitType: shape.unitType!, configuration: shape.configuration };
  },
);

/**
 * Eligibility of the saved library design `id`, or null when `id` is not a
 * plain saved-design id in this library.
 */
export function readSavedDesignEligibility(
  id: string,
): ISavedDesignEligibility | null {
  const record = readSavedRecord(id);
  if (!record) return null;
  const data = readRecordData(record);
  const unitType =
    typeof data?.unitType === 'string' ? data.unitType : record.unitType;
  const name = `${record.chassis} ${record.variant}`;
  const snapshot = readServerCustomCombatDefinition(record.id);
  const battleRefusal = snapshot && customCombatBattleRefusal(snapshot);
  const combat: ISavedDesignVerdict = !snapshot
    ? combatRefusal(data, unitType)
    : battleRefusal
      ? refused(
          SavedDesignEligibilityReason.SIX_ARMOR_SIDES,
          battleRefusal,
          'Make the vehicle light enough for four armor sides and save it.',
        )
      : {
          eligible: true,
          message: 'The combat engine accepts this design.',
        };
  return {
    designId: record.id,
    name,
    unitType,
    currentVersion: record.currentVersion,
    combat,
    solo: soloVerdict(record, name, unitType, snapshot, combat),
  };
}

function readSavedRecord(id: string): ICustomUnitRecord | null {
  try {
    if (!isCustomCombatReference(id) || parseUnitReference(id).family)
      return null;
  } catch {
    return null;
  }
  const record = getUnitRepository().getById(id);
  return record && record.id === id ? record : null;
}

function readRecordData(
  record: ICustomUnitRecord,
): Record<string, unknown> | null {
  try {
    const data: unknown = JSON.parse(record.data);
    return data !== null && typeof data === 'object' && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function refused(
  reason: SavedDesignEligibilityReason,
  message: string,
  nextStep: string,
): ISavedDesignVerdict {
  return { eligible: false, reason, message, nextStep };
}

/** Explain why the combat reader refused this saved construction. */
function combatRefusal(
  data: Record<string, unknown> | null,
  unitType: string,
): ISavedDesignVerdict {
  if (!data)
    return refused(
      SavedDesignEligibilityReason.INVALID_CONSTRUCTION,
      "The saved design record can't be read.",
      'Open it in the customizer and save it again to rewrite the record.',
    );
  const typed = COMBAT_DISCRIMINANTS.filter(
    (option) => option.unitType.safeParse(unitType).success,
  );
  if (typed.length === 0)
    return refused(
      SavedDesignEligibilityReason.UNSUPPORTED_UNIT_TYPE,
      `Saved ${unitType} designs can't enter combat yet.`,
      'Combat has no rules for this unit type, so no change to this design will make it deployable.',
    );
  const configuration = data.configuration;
  const configured = typed.filter(
    (option) =>
      !option.configuration ||
      option.configuration.safeParse(configuration).success,
  );
  if (configured.length === 0) {
    const accepted = typed
      .flatMap(({ configuration: stated }) => [
        ...(stated?.options ?? stated?.values ?? []),
      ])
      .map(String);
    return refused(
      SavedDesignEligibilityReason.UNSUPPORTED_CONFIGURATION,
      `Saved ${String(configuration)} ${unitType} designs can't enter combat yet.`,
      accepted.length > 0
        ? `Combat accepts saved ${unitType} designs only as ${accepted.join(' or ')}. Build the design in that configuration and save it.`
        : `Combat doesn't accept this configuration. Build the design in another configuration and save it.`,
    );
  }
  if (isSuperheavyTripodDesign(data))
    return refused(
      SavedDesignEligibilityReason.UNSUPPORTED_CONFIGURATION,
      `Saved superheavy Tripod ${unitType} designs can't enter combat yet.`,
      'Build a Tripod of 100 tons or less, or use the catalog unit.',
    );
  return refused(
    SavedDesignEligibilityReason.INVALID_CONSTRUCTION,
    "The saved construction doesn't pass the combat check.",
    'Open it in the customizer, fix the validation errors it shows, and save a new version.',
  );
}

function soloVerdict(
  record: ICustomUnitRecord,
  name: string,
  unitType: string,
  snapshot: CustomCombatSnapshot | null,
  combat: ISavedDesignVerdict,
): ISavedDesignVerdict {
  const version = record.currentVersion;
  const refusal = soloEnrollmentDesignRefusal({
    id: 'eligibility-check',
    // A saved non-'Mech is named with its family, as the combat catalog does.
    unitRef: snapshot
      ? formatUnitReference(record.id, customCombatSnapshotFamily(snapshot))
      : record.id,
    unitSource: 'custom',
    sourceVersion: version,
    name,
    tonnage: record.tonnage,
  });
  if (refusal === null)
    return {
      eligible: true,
      message: `Can join a new Solo campaign at saved version ${version}.`,
    };
  if (!isSavedDesignVersion(version))
    return refused(
      SavedDesignEligibilityReason.NO_SAVED_VERSION,
      refusal,
      'Open it in the customizer and save it to the library.',
    );
  if (!combat.eligible)
    return refused(
      SavedDesignEligibilityReason.NOT_COMBAT_ELIGIBLE,
      'Solo campaigns enroll only designs that can enter combat.',
      combat.nextStep,
    );
  if (snapshot && !campaignFieldsFamily(customCombatSnapshotFamily(snapshot)))
    return refused(
      SavedDesignEligibilityReason.FAMILY_NOT_ENROLLABLE,
      `Solo campaigns don't enroll saved ${unitType} designs yet.`,
      'Use a saved BattleMech, vehicle or aircraft to start a Solo campaign.',
    );
  return refused(
    SavedDesignEligibilityReason.ENROLLMENT_REFUSED,
    refusal,
    'Open it in the customizer, save it again, and recheck.',
  );
}
