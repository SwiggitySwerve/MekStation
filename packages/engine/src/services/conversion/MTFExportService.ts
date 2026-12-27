import type { ISerializedUnit } from '@/types/unit/UnitSerialization';

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import { resolveMechOriginalBuildYear } from '@/utils/construction/validationYear';

import type { IMTFParsedUnit } from './MTFParserService';

import { exportedSlotText } from './exportedItemName';
import {
  MTF_SLOTS_PER_LOCATION,
  formatArmorType,
  formatConfig,
  formatCockpitType,
  formatEngineType,
  formatEquipmentName,
  formatGyroType,
  formatHeatSinkType,
  formatRulesLevel,
  formatWeaponQuirkLines,
  formatStructureLines,
  formatTechBase,
  getLocationDisplayName,
  getLocationOrder,
  isFrankenStructure,
  patchworkArmorNames,
  writeArmorValues,
  writeFluff,
  writeLicenseHeader,
} from './MTFExportHelpers';
import { normalizeLocation } from './MTFLocations';
import { unlocatedEquipmentName } from './MTFVocabulary';

export interface IMTFExportResult {
  readonly success: boolean;
  readonly content?: string;
  readonly errors: string[];
}

/** Mek.java:5254-5258: a Mixed unit's engine line names the engine's side. */
function mixedEngineName(unit: ISerializedUnit, engineType: string): string {
  const side = unit.componentTechBases?.engine;
  if (unit.techBase !== 'MIXED' || !side || engineType.includes('(')) {
    return engineType;
  }
  return `${engineType} ${side === 'CLAN' ? '(Clan)' : '(IS)'}`;
}

export class MTFExportService {
  export(unit: ISerializedUnit): IMTFExportResult {
    const errors: string[] = [];

    try {
      // Validate each identity before emitting content so independent failures
      // (for example mixed chassis context and unsupported armor) stay visible.
      const [techBase, engineType, armorType, cockpitType, gyroType] = [
        () => formatTechBase(unit.techBase, unit.componentTechBases?.chassis),
        () => formatEngineType(unit.engine.type),
        () => {
          // Refuses a Patchwork unit with a location whose armor is unknown.
          patchworkArmorNames(unit);
          return formatArmorType(unit.armor.type);
        },
        () => formatCockpitType(unit.cockpit, unit.gyro.type),
        () => formatGyroType(unit.gyro.type),
      ].map((format) => {
        try {
          return format();
        } catch (error) {
          errors.push(`Export error: ${error}`);
          return '';
        }
      });
      if (errors.length > 0) return { success: false, errors };
      const lines: string[] = [];

      writeLicenseHeader(lines);

      lines.push(`chassis:${unit.chassis}`);
      lines.push(`model:${unit.model}`);

      if (unit.clanName) {
        lines.push(`clanname:${unit.clanName}`);
      }

      const extendedUnit = unit as ISerializedUnit &
        Pick<IMTFParsedUnit, 'source' | 'lamType'>;

      if (extendedUnit.mulId) {
        lines.push(`mul id:${extendedUnit.mulId}`);
      }

      const configuration = formatConfig(
        unit.configuration,
        unit.isOmni,
        isFrankenStructure(unit.structure),
      );
      lines.push(`Config:${configuration}`);
      lines.push(`techbase:${techBase}`);
      lines.push(`era:${unit.year}`);

      const originalBuildYear = resolveMechOriginalBuildYear(unit);
      if (originalBuildYear !== undefined) {
        lines.push('original era:' + originalBuildYear);
      }

      if (extendedUnit.source) {
        lines.push(`source:${extendedUnit.source}`);
      }

      lines.push(`rules level:${formatRulesLevel(unit.rulesLevel)}`);

      if (extendedUnit.role) {
        lines.push(`role:${extendedUnit.role}`);
      }

      lines.push('');
      lines.push('');

      const weaponQuirkLines = formatWeaponQuirkLines(unit.weaponQuirks);
      if ((unit.quirks && unit.quirks.length > 0) || weaponQuirkLines.length) {
        for (const quirk of unit.quirks ?? []) {
          lines.push(`quirk:${quirk}`);
        }
        lines.push(...weaponQuirkLines);
        lines.push('');
        lines.push('');
      }

      lines.push(`mass:${unit.tonnage}`);
      lines.push(
        `engine:${unit.engine.rating} ${mixedEngineName(unit, engineType ?? '')}`,
      );
      const locationOrder = getLocationOrder(unit.configuration);
      lines.push(...formatStructureLines(unit, locationOrder));
      lines.push('myomer:Standard');
      if (extendedUnit.lamType) lines.push(`lam:${extendedUnit.lamType}`);
      // Mek.java:5312-5319 writes cockpit and gyro together, or neither.
      if (cockpitType !== undefined) {
        lines.push(`cockpit:${cockpitType}`);
        lines.push(`gyro:${gyroType}`);
      }
      // Mek.java:5321-5325.
      if (unit.fullHeadEjection) {
        lines.push('ejection:Full Head Ejection System');
      }
      if (unit.riscHeatSinkOverrideKit) {
        lines.push('heat sink kit:RISC Heat Sink Override Kit');
      }
      lines.push('');

      lines.push(
        `heat sinks:${unit.heatSinks.count} ${formatHeatSinkType(unit.heatSinks.type, unit.techBase)}`,
      );
      if (unit.isOmni && unit.baseChassisHeatSinks !== undefined) {
        lines.push(`Base Chassis Heat Sinks:${unit.baseChassisHeatSinks}`);
      }
      const listedEquipment = [];
      for (const item of unit.equipment) {
        const native = unlocatedEquipmentName(item);
        if (native) lines.push(`nocrit:${native}:None`);
        else listedEquipment.push(item);
      }
      lines.push(`walk mp:${unit.movement.walk}`);
      lines.push(`jump mp:${unit.movement.jump}`);
      lines.push('');

      lines.push(`armor:${armorType}`);
      writeArmorValues(
        lines,
        unit.armor.allocation,
        unit.configuration,
        patchworkArmorNames(unit),
      );
      lines.push('');

      lines.push(`Weapons:${listedEquipment.length}`);
      for (const eq of listedEquipment) {
        let name = formatEquipmentName(eq.id);
        if (eq.isOmniPodMounted) {
          name = `${name} (omnipod)`;
        }
        const location = getLocationDisplayName(eq.location);
        lines.push(`${name}, ${location}`);
      }
      lines.push('');

      // Catalog grids use LEFT_ARM keys; library saves use MechLocation
      // values ("Left Arm"). Both name the same MTF location.
      const slotsByLocation = new Map<string, readonly (string | null)[]>();
      for (const [key, cells] of Object.entries(unit.criticalSlots)) {
        if (!slotsByLocation.has(normalizeLocation(key)))
          slotsByLocation.set(normalizeLocation(key), cells);
      }
      const placed = unit.equipment.map((item) => ({
        ...item,
        location: normalizeLocation(item.location),
      }));
      for (const location of locationOrder) {
        lines.push(`${getLocationDisplayName(location)}:`);
        const slots = slotsByLocation.get(location) ?? [];

        for (const [index, slot] of slots.entries()) {
          lines.push(
            slot === null
              ? '-Empty-'
              : exportedSlotText(slot, { location, index }, placed),
          );
        }

        for (let i = slots.length; i < MTF_SLOTS_PER_LOCATION; i++) {
          lines.push('-Empty-');
        }
        lines.push('');
      }

      if (unit.fluff) {
        writeFluff(lines, unit.fluff);
      }

      lines.push('');

      return {
        success: true,
        content: lines.join('\n'),
        errors,
      };
    } catch (e) {
      errors.push(`Export error: ${e}`);
      return { success: false, errors };
    }
  }
}

const mtfExportServiceFactory: SingletonFactory<MTFExportService> =
  createSingleton((): MTFExportService => new MTFExportService());

export function getMTFExportService(): MTFExportService {
  return mtfExportServiceFactory.get();
}
