/**
 * Aerospace Structure Tab — Option Constants
 *
 * Static option arrays consumed by the Structure Tab section components.
 * Extracted from AerospaceStructureTab.tsx during section decomposition.
 *
 * @spec openspec/changes/add-aerospace-construction/specs/aerospace-unit-system/spec.md
 */

import {
  AEROSPACE_TONNAGE,
  CONVENTIONAL_FIGHTER_TONNAGE,
  SMALL_CRAFT_TONNAGE,
} from '@/services/construction/constructionConstants';
import { EngineType } from '@/types/construction/EngineType';
import {
  AerospaceCockpitType,
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';

function tonnages({
  min,
  max,
  step,
}: {
  min: number;
  max: number;
  step: number;
}): number[] {
  return Array.from(
    { length: Math.floor((max - min) / step) + 1 },
    (_, index) => min + index * step,
  );
}

export const TONNAGE_OPTIONS = tonnages(AEROSPACE_TONNAGE);
const CONVENTIONAL_TONNAGE_OPTIONS = tonnages(CONVENTIONAL_FIGHTER_TONNAGE);
// Retain the editor's existing ten-ton choices for ordinary small craft.
export const SMALL_CRAFT_TONNAGE_OPTIONS = tonnages({
  ...SMALL_CRAFT_TONNAGE,
  step: 10,
});

const TONNAGES_BY_TYPE = {
  [AerospaceSubType.AEROSPACE_FIGHTER]: TONNAGE_OPTIONS,
  [AerospaceSubType.CONVENTIONAL_FIGHTER]: CONVENTIONAL_TONNAGE_OPTIONS,
  [AerospaceSubType.SMALL_CRAFT]: SMALL_CRAFT_TONNAGE_OPTIONS,
};

/** Imported craft can be outside the editor presets, including the 5 t Life Boat. */
export function getAerospaceTonnageOptions(
  subType: AerospaceSubType,
  current: number,
): number[] {
  const choices = TONNAGES_BY_TYPE[subType];
  return choices.includes(current) ? choices : [current, ...choices];
}

export const SUBTYPE_OPTIONS: { value: AerospaceSubType; label: string }[] = [
  {
    value: AerospaceSubType.AEROSPACE_FIGHTER,
    label: 'Aerospace Fighter (ASF)',
  },
  {
    value: AerospaceSubType.CONVENTIONAL_FIGHTER,
    label: 'Conventional Fighter',
  },
  { value: AerospaceSubType.SMALL_CRAFT, label: 'Small Craft' },
];

export const AEROSPACE_ENGINE_TYPE_OPTIONS: {
  value: AerospaceEngineType;
  label: string;
}[] = [
  { value: AerospaceEngineType.FUSION, label: 'Fusion (Standard)' },
  { value: AerospaceEngineType.XL, label: 'XL Fusion' },
  { value: AerospaceEngineType.COMPACT_FUSION, label: 'Compact Fusion' },
  { value: AerospaceEngineType.ICE, label: 'ICE (Combustion)' },
  { value: AerospaceEngineType.FUEL_CELL, label: 'Fuel Cell' },
];

export const LEGACY_ENGINE_TYPE_OPTIONS: {
  value: EngineType;
  label: string;
}[] = [
  { value: EngineType.STANDARD, label: 'Standard Fusion' },
  { value: EngineType.XL_IS, label: 'XL Engine (IS)' },
  { value: EngineType.XL_CLAN, label: 'XL Engine (Clan)' },
  { value: EngineType.LIGHT, label: 'Light Engine' },
  { value: EngineType.COMPACT, label: 'Compact Engine' },
];

export const COCKPIT_TYPE_OPTIONS: {
  value: AerospaceCockpitType;
  label: string;
}[] = [
  { value: AerospaceCockpitType.STANDARD, label: 'Standard' },
  { value: AerospaceCockpitType.SMALL, label: 'Small' },
  { value: AerospaceCockpitType.PRIMITIVE, label: 'Primitive' },
  { value: AerospaceCockpitType.COMMAND_CONSOLE, label: 'Command Console' },
];
