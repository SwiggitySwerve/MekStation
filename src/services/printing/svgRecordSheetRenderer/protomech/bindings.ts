/**
 * ProtoMech family — template bindings.
 *
 * Pure function mapping an `IProtoMechRecordSheetData` to the
 * `{ texts, pips }` structure consumed by `TemplateRecordSheetRenderer`.
 * Text targets are keyed against the Phase-0 `PROTOMECH_TEMPLATE_IDS`
 * catalog; pip groups carry a typed `PipCounts` contract covering both
 * armor and internal structure per location.
 *
 * Wave-1 renders one ProtoMech per page (the customizer's single-unit
 * context), so bindings consume the first proto in the point.
 *
 * Internal structure is derived from the canonical Total Warfare
 * ProtoMech IS table by tonnage (mirroring MegaMek `ProtoMek`
 * `headStructure` / `legStructure` / `autoSetInternal`) — the
 * record-sheet data carries only armor, not structure.
 *
 * No I/O, no DOM, no asset access — a deterministic pure function.
 *
 * @spec openspec/changes/add-templated-vehicle-aero-proto-record-sheets/specs/record-sheet-export/spec.md
 *   (Requirement: Per-Family Record Sheet Adapters)
 */

import type { IProtoMechRecordSheetData } from '@/types/printing';

import { ProtoMechLocation } from '@/types/construction/UnitLocation';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { computeProtoStructure } from '@/utils/construction/protomech';
import { composeUnitName } from '@/utils/unit/composeUnitName';

import type { PipFill, TextBindings } from '../templateRecordSheetRenderer';

import { formatSheetBattleValue } from '../battleValueText';
import { PROTOMECH_TEMPLATE_IDS } from '../templateElementIds';
import { protoMechMovementText } from './movement';

/**
 * Per-location armor + structure pip counts for a ProtoMech.
 *
 * Keys are the canonical template location codes (HD / T / L / LA /
 * RA / MG). Arm entries (LA / RA) are absent for quad ProtoMechs.
 */
export interface ProtoMechPipCounts {
  /** Head armor / structure points. */
  readonly HD: { readonly armor: number; readonly structure: number };
  /** Torso armor / structure points. */
  readonly T: { readonly armor: number; readonly structure: number };
  /** Legs armor / structure points (combined location). */
  readonly L: { readonly armor: number; readonly structure: number };
  /** Left-arm armor / structure points (biped / glider only). */
  readonly LA?: { readonly armor: number; readonly structure: number };
  /** Right-arm armor / structure points (biped / glider only). */
  readonly RA?: { readonly armor: number; readonly structure: number };
  /** Main-gun armor / structure points (when a main gun is equipped). */
  readonly MG?: { readonly armor: number; readonly structure: number };
}

/** The result of binding a ProtoMech to its canonical template. */
export interface ProtoMechBindings {
  readonly hiddenIds: readonly string[];
  readonly continuation: readonly [string, string];
  readonly inventory: IProtoMechRecordSheetData['equipment'];
  /** Text injections keyed by template element ID. */
  readonly texts: TextBindings;
  /** Pip-group fills keyed by template pip-group element ID. */
  readonly pips: readonly PipFill[];
  /** Typed per-location armor + structure counts (the fidelity gate). */
  readonly pipCounts: ProtoMechPipCounts;
}

/**
 * Compute the per-location armor + structure pip counts for a
 * ProtoMech. Armor comes from the first proto's `armorByLocation`;
 * structure is derived from the canonical TW table by tonnage. Arm
 * locations are omitted for quad ProtoMechs.
 *
 * The fidelity gate asserts the rendered pip-element count per
 * location matches these values exactly.
 */
export function computeProtoMechPipCounts(
  data: IProtoMechRecordSheetData,
): ProtoMechPipCounts {
  const proto = data.protos[0];
  const tonnage = data.header.tonnage;
  const isQuad = data.isQuad ?? false;
  const armor = proto?.armorByLocation;

  const hasMainGun = data.hasMainGun ?? Boolean(data.mainGun);
  const structure = computeProtoStructure(
    tonnage,
    isQuad ? ProtoChassis.QUAD : ProtoChassis.BIPED,
    hasMainGun,
  );
  const headIS = structure[ProtoMechLocation.HEAD];
  const counts: ProtoMechPipCounts = {
    HD: { armor: armor?.Head?.current ?? 0, structure: headIS },
    T: {
      armor: armor?.Torso?.current ?? 0,
      structure: structure[ProtoMechLocation.TORSO],
    },
    L: {
      armor: armor?.Legs?.current ?? 0,
      structure: structure[ProtoMechLocation.LEGS],
    },
  };
  const mutable = counts as {
    -readonly [K in keyof ProtoMechPipCounts]: ProtoMechPipCounts[K];
  };

  if (!isQuad) {
    mutable.LA = {
      armor: armor?.['Left Arm']?.current ?? 0,
      structure: structure[ProtoMechLocation.LEFT_ARM],
    };
    mutable.RA = {
      armor: armor?.['Right Arm']?.current ?? 0,
      structure: structure[ProtoMechLocation.RIGHT_ARM],
    };
  }

  if (hasMainGun) {
    mutable.MG = {
      armor: armor?.['Main Gun']?.current ?? 0,
      structure: structure[ProtoMechLocation.MAIN_GUN],
    };
  }

  return counts;
}

/** Template armor pip-group element ID per location code. */
const ARMOR_PIP_GROUP: Record<string, string> = {
  HD: PROTOMECH_TEMPLATE_IDS.armorPipsHD,
  T: PROTOMECH_TEMPLATE_IDS.armorPipsT,
  L: PROTOMECH_TEMPLATE_IDS.armorPipsL,
  LA: PROTOMECH_TEMPLATE_IDS.armorPipsLA,
  RA: PROTOMECH_TEMPLATE_IDS.armorPipsRA,
  MG: PROTOMECH_TEMPLATE_IDS.armorPipsMG,
};

/** Template structure pip-group element ID per location code. */
const STRUCTURE_PIP_GROUP: Record<string, string> = {
  HD: PROTOMECH_TEMPLATE_IDS.structurePipsHD,
  T: PROTOMECH_TEMPLATE_IDS.structurePipsT,
  L: PROTOMECH_TEMPLATE_IDS.structurePipsL,
  LA: PROTOMECH_TEMPLATE_IDS.structurePipsLA,
  RA: PROTOMECH_TEMPLATE_IDS.structurePipsRA,
  MG: PROTOMECH_TEMPLATE_IDS.structurePipsMG,
};

/**
 * Bind a ProtoMech unit to its canonical template. Produces header /
 * movement text injections and the per-location armor + structure pip
 * fills. Only catalogued template IDs are referenced.
 */
export function bindProtoMech(
  data: IProtoMechRecordSheetData,
): ProtoMechBindings {
  const { header } = data;
  const pipCounts = computeProtoMechPipCounts(data);
  const movement = protoMechMovementText(data);

  // --- Text bindings (catalogued IDs only) ---
  const texts: Record<string, string> = {
    [PROTOMECH_TEMPLATE_IDS.type]: composeUnitName(
      header.chassis,
      header.model,
    ),
    [PROTOMECH_TEMPLATE_IDS.type2]: '',
    // MegaMekLab 62bf1936, PrintProtoMek.java:91-108. Sheet indices are one-based.
    [PROTOMECH_TEMPLATE_IDS.protomekIndex]: `PROTOMEK ${data.protos[0]?.index ?? 1}`,
    [PROTOMECH_TEMPLATE_IDS.gunnerySkill0]: data.pilot
      ? String(data.pilot.gunnery)
      : '',
    [PROTOMECH_TEMPLATE_IDS.tonnage]: String(header.tonnage),
    [PROTOMECH_TEMPLATE_IDS.techBase]: header.techBase,
    [PROTOMECH_TEMPLATE_IDS.rulesLevel]: header.rulesLevel,
    [PROTOMECH_TEMPLATE_IDS.role]: header.role ?? '',
    [PROTOMECH_TEMPLATE_IDS.bv]: formatSheetBattleValue(header.battleValue),
    [PROTOMECH_TEMPLATE_IDS.mpWalk]: String(data.walkMP),
    [PROTOMECH_TEMPLATE_IDS.mpRun]: movement.run ?? '-',
    [PROTOMECH_TEMPLATE_IDS.mpJump]: movement.secondaryMP,
  };
  if (movement.ground) texts[PROTOMECH_TEMPLATE_IDS.mpGround] = movement.ground;
  if (data.hasUMU)
    texts[PROTOMECH_TEMPLATE_IDS.lblJump] = movement.secondaryLabel;

  // The artwork supplies the Main Gun label. The installed equipment name
  // belongs in the inventory. Keep empty mounts with structure visible.
  const ids = PROTOMECH_TEMPLATE_IDS;
  const hiddenIds = pipCounts.MG
    ? []
    : [ids.armor_MG, ids.shadow_MG, ids.text_MG];

  // --- Pip fills — armor + structure per location ---
  const pips: PipFill[] = [];
  for (const code of Object.keys(pipCounts) as (keyof ProtoMechPipCounts)[]) {
    const entry = pipCounts[code];
    if (!entry) {
      continue;
    }
    const armorGroup = ARMOR_PIP_GROUP[code];
    if (armorGroup && entry.armor > 0) {
      pips.push({
        groupId: armorGroup,
        count: entry.armor,
        className: 'pip armor',
      });
    }
    const structureGroup = STRUCTURE_PIP_GROUP[code];
    if (structureGroup && entry.structure > 0) {
      pips.push({
        groupId: structureGroup,
        count: entry.structure,
        className: 'pip structure',
      });
    }
  }

  return {
    texts,
    pips,
    pipCounts,
    inventory: data.equipment,
    hiddenIds,
    continuation: [ids.type, ids.type2],
  };
}
