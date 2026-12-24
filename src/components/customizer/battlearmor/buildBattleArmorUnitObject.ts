/**
 * buildBattleArmorUnitObject — battle armor store → record-sheet unit object
 *
 * Pure builder mapping the battle armor store's fields onto the
 * `IBattleArmorRecordSheetUnitInput` shape consumed by
 * `RecordSheetService.extractData`. The `unitType` hint resolves via
 * `dispatchTargetFromUnit` to the `'battlearmor'` dispatch kind.
 */

import type { IBattleArmorRecordSheetUnitInput } from '@/services/printing/recordsheet/dispatchTarget';
import type { ManipulatorType } from '@/types/unit/PersonnelInterfaces';
import type { BattleArmorState } from '@/unit-editor/battleArmorState';

import { battleArmorInventory } from '@/services/printing/recordsheet/battleArmorInventory';
import { getJavaArmorTechProgression } from '@/types/construction/ArmorIntroduction';
import { TechBase } from '@/types/enums';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  resolveBattleArmorArmorSelection,
  resolveBattleArmorSourceArmorTech,
} from '@/utils/construction/battlearmor/armorSelection';
import { battleArmorCapabilities } from '@/utils/construction/battlearmor/battleArmorCapabilities';
import { battleArmorManipulatorSheetNames } from '@/utils/construction/battlearmor/manipulators';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import { mountedSourceQuirks } from '@/utils/serialization/designQuirks';
import { smallUnitQuirks } from '@/utils/serialization/smallUnitQuirks';

import {
  buildRecordSheetUnitIdentity,
  type RecordSheetUnitIdentityInput,
} from '../preview/recordSheetUnitIdentity';

/** Store fields the battle armor unit-object builder reads. */
export interface BattleArmorUnitObjectInput extends RecordSheetUnitIdentityInput {
  source?: BattleArmorState;
  squadSize: number;
  armorPerTrooper: number;
  leftManipulator: ManipulatorType;
  rightManipulator: ManipulatorType;
  groundMP: number;
  jumpMP: number;
  umuMP: number;
}

/**
 * Build the discriminated battle armor unit object for the record-sheet
 * service.
 *
 * One synthetic trooper entry is emitted per squad member, each carrying the
 * uniform per-trooper armor value from the store. The canonical default
 * transport tonnage is the squad size (pinned BattleArmor.getWeight).
 */
export function buildBattleArmorUnitObject(
  input: BattleArmorUnitObjectInput,
): IBattleArmorRecordSheetUnitInput {
  const source = input.source;
  const bv = source
    ? calculateBattleValueForUnit({
        unitType: source.unitType,
        editorState: source,
      })
    : undefined;
  if (source && bv?.kind !== 'battlearmor')
    throw new TypeError('Expected battle armor BV');
  const troopers = Array.from({ length: input.squadSize }, (_, i) => ({
    index: i + 1,
    armorPips: input.armorPerTrooper,
    maximumArmorPips: input.armorPerTrooper,
  }));

  return {
    ...buildRecordSheetUnitIdentity({ ...input, tonnage: input.squadSize }),
    ...mountedSourceQuirks(
      source && smallUnitQuirks(source),
      source?.equipment ?? [],
    ),
    battleValue: bv?.breakdown.final,
    // Dispatch hint — resolves to the 'battlearmor' kind.
    unitType: 'battlearmor',
    squadSize: input.squadSize,
    troopers,
    armorType: source && armorLabel(source),
    capabilities: source && battleArmorCapabilities(source),
    equipment: source && battleArmorInventory(source.equipment),
    manipulators: battleArmorManipulatorSheetNames({
      leftManipulator: input.leftManipulator,
      rightManipulator: input.rightManipulator,
      equipment: source?.equipment ?? [],
    }),
    walkMP: input.groundMP,
    jumpMP: input.jumpMP,
    umuMP: input.umuMP,
    movementMode: source && toMovementMode(source.motionType),
  };
}

// MegaMekLab 62bf1936, PrintBattleArmor.java:135-137. The numeric
// selection distinguishes native variants collapsed by the editor enum.
function armorLabel(source: BattleArmorState): string | undefined {
  const { armorTypeCode, armorEdited } = resolveBattleArmorArmorSelection(
    source,
    { normalizeLegacyZeroToStandard: true },
  );
  const tech = resolveBattleArmorSourceArmorTech(source, armorEdited);
  const clan =
    tech === undefined
      ? source.techBase === TechBase.CLAN
      : isClanTechLevel(tech);
  return getJavaArmorTechProgression(armorTypeCode, clan)?.name.replace(
    /^BA /,
    '',
  );
}

/**
 * The squad's movement mode for the sheet's second movement line. MML switches
 * on the entity's movement mode, not on which MP values are non-zero, so a
 * ground-mode squad with jump MP prints no line and a VTOL squad prints "VTOL".
 */
function toMovementMode(
  motionType: SquadMotionType,
): NonNullable<IBattleArmorRecordSheetUnitInput['movementMode']> {
  switch (motionType) {
    case SquadMotionType.JUMP:
      return 'jump';
    case SquadMotionType.VTOL:
      return 'vtol';
    case SquadMotionType.UMU:
      return 'umu';
    default:
      return 'ground';
  }
}
