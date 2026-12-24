import type { IProtoMech } from '@/types/unit/PersonnelInterfaces';
import type { ProtoMechState } from '@/unit-editor/protoMechState';

import { ProtoMechLocation } from '@/types/construction/UnitLocation';
import { getProtoMainGunTopologyError } from '@/utils/construction/protomech';
import { PROTO_ARMOR_CODES } from '@/utils/construction/protomech/armorType';

import type { IBlkExportResult } from './BlkExportServiceCore.types';

import {
  exportAerospaceUnit,
  type ExportableAerospaceUnit,
} from './BlkExportAerospace';
import {
  exportBattleArmorUnit,
  type ExportableBattleArmorUnit,
} from './BlkExportBattleArmor';
import {
  extractBlkIdentity,
  formatBlkTypeHeader,
  writeBlkCommonHeader,
} from './BlkExportCommon';
import {
  exportInfantryUnit,
  type ExportableInfantryUnit,
} from './BlkExportInfantry';
import {
  formatProtoMechArmor,
  formatProtoMechMotion,
} from './BlkExportServiceCore.formatters';
import { tag, writeProtoMechEquipment } from './BlkExportServiceCore.writers';
import {
  exportVehicleUnit,
  type ExportableVehicleUnit,
} from './BlkExportVehicle';
import { getBlkProtoEquipmentExportErrors } from './BlkProtoEquipment';

export function exportVehicle(unit: ExportableVehicleUnit): IBlkExportResult {
  return exportVehicleUnit(unit);
}

export function exportAerospace(
  unit: ExportableAerospaceUnit,
): IBlkExportResult {
  return exportAerospaceUnit(unit);
}

export function exportBattleArmor(
  unit: ExportableBattleArmorUnit,
): IBlkExportResult {
  return exportBattleArmorUnit(unit);
}

export function exportInfantry(unit: ExportableInfantryUnit): IBlkExportResult {
  return exportInfantryUnit(unit);
}

/**
 * The armor tech level to write (BLKFile.java:1950-1958 reads it): the parsed
 * unit's own, or the loaded definition's while its armor type is unchanged.
 */
function protoArmorTechLevel(
  unit: ProtoMechState | IProtoMech,
): number | undefined {
  if ('sourceArmorTech' in unit) return unit.sourceArmorTech;
  const source =
    'librarySource' in unit ? unit.librarySource?.armor : undefined;
  const code = Object.entries(PROTO_ARMOR_CODES).find(
    ([name]) => name === source?.type,
  )?.[1];
  return code === unit.armorType ? source?.sourceTechLevel : undefined;
}

export function exportProtoMech(
  unit: ProtoMechState | IProtoMech,
): IBlkExportResult {
  const errors: string[] = [];
  const lines: string[] = [];

  try {
    const identity = extractBlkIdentity(unit);
    const sourceType = formatBlkTypeHeader(identity);
    const topologyError = getProtoMainGunTopologyError(
      unit.hasMainGun,
      unit.equipment.map((item) => item.location),
      unit.armorByLocation[ProtoMechLocation.MAIN_GUN] ?? 0,
    );
    if (topologyError) return { success: false, errors: [topologyError] };
    errors.push(
      ...getBlkProtoEquipmentExportErrors(
        unit.equipment,
        unit.hasMainGun,
        unit.hasMyomerBooster,
        sourceType,
      ),
    );
    if (errors.length > 0) return { success: false, errors };

    writeBlkCommonHeader(lines, 'ProtoMek', identity, { includeRole: false });

    const tonnage = 'weightPerUnit' in unit ? unit.weightPerUnit : unit.tonnage;
    lines.push(tag('Tonnage', tonnage.toString()));
    lines.push(tag('cruiseMP', unit.cruiseMP.toString()));
    if (unit.jumpMP > 0) {
      lines.push(tag('jumpingMP', unit.jumpMP.toString()));
    }
    lines.push('');

    lines.push(tag('motion_type', formatProtoMechMotion(unit.chassisType)));
    if (unit.armorType !== undefined && unit.armorType !== 0) {
      lines.push(tag('armor_type', unit.armorType.toString()));
    }
    const armorTechLevel = protoArmorTechLevel(unit);
    if (armorTechLevel !== undefined) {
      lines.push(tag('armor_tech_level', armorTechLevel.toString()));
    }
    lines.push(tag('armor', formatProtoMechArmor(unit)));
    lines.push('');

    writeProtoMechEquipment(lines, unit);

    return {
      success: true,
      content: lines.join('\n'),
      errors,
    };
  } catch (e) {
    errors.push(`ProtoMech export error: ${e}`);
    return { success: false, errors };
  }
}
