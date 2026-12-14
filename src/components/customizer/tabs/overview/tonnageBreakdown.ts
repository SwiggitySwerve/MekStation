/**
 * Tonnage breakdown segments
 *
 * Arranges the component weights already computed by `useUnitCalculations`
 * and the payload weight from `useEquipmentCalculations` into labelled bar
 * segments. It only regroups those numbers; the weights themselves come from
 * their owners, with the overall total measured independently of segment formatting.
 */

import type { UnitCalculations } from '@/hooks/useUnitCalculations';

import { roundTonnage, tonnageDifference } from '@/utils/physical/tonnage';

export type TonnageSegmentId =
  | 'structure'
  | 'engine'
  | 'gyro'
  | 'cockpit'
  | 'heatSinks'
  | 'jumpJets'
  | 'conversion'
  | 'retained'
  | 'armor'
  | 'equipment';

export interface TonnageSegment {
  readonly id: TonnageSegmentId;
  readonly label: string;
  readonly tons: number;
  /** Swatch/fill class for the bar segment and its legend key. */
  readonly colorClass: string;
}

export interface TonnageBreakdown {
  readonly segments: readonly TonnageSegment[];
  readonly used: number;
  readonly max: number;
  /** Unused tonnage; zero when overweight. */
  readonly free: number;
  /** Tons above the maximum; zero when in budget. */
  readonly over: number;
}

/**
 * Systems use their critical-slot family colours (slotColors.ts and
 * equipmentColors.ts); structure, armor and equipment use neutral greys.
 * Equipment, the payload, is a warm mid stone, at least 10 OKLab units from
 * every other segment, so it separates from the cool slate structure, cockpit
 * and light armor on narrow segments and never reads as free space. The Structure tab's weight
 * strip reuses these as its dots.
 */
export const TONNAGE_SEGMENT_COLORS: Record<TonnageSegmentId, string> = {
  structure: 'bg-slate-600',
  engine: 'bg-orange-400',
  gyro: 'bg-purple-400',
  cockpit: 'bg-slate-400',
  heatSinks: 'bg-cyan-400',
  jumpJets: 'bg-emerald-600',
  conversion: 'bg-indigo-500',
  retained: 'bg-rose-400',
  armor: 'bg-slate-300',
  equipment: 'bg-stone-500',
};

type AdditionalSystems = Pick<
  UnitCalculations,
  'conversionWeight' | 'retainedEquipmentWeight'
>;

export function getAdditionalSystemWeights(
  calculations: AdditionalSystems,
): readonly [TonnageSegmentId, string, number][] {
  return [
    ['conversion', 'Conversion Gear', calculations.conversionWeight],
    ['retained', 'Other Systems', calculations.retainedEquipmentWeight],
  ];
}

export function getTonnageBreakdown(
  calculations: Pick<
    UnitCalculations,
    | 'structureWeight'
    | 'engineWeight'
    | 'gyroWeight'
    | 'cockpitWeight'
    | 'heatSinkWeight'
    | 'jumpJetWeight'
    | 'armorWeight'
  > &
    AdditionalSystems,
  equipmentWeight: number,
  weight: {
    readonly used: number;
    readonly max: number;
    readonly remaining: number;
  },
): TonnageBreakdown {
  const entries: ReadonlyArray<[TonnageSegmentId, string, number]> = [
    ['structure', 'Structure', calculations.structureWeight],
    ['engine', 'Engine', calculations.engineWeight],
    ['gyro', 'Gyro', calculations.gyroWeight],
    ['cockpit', 'Cockpit', calculations.cockpitWeight],
    ['heatSinks', 'Heat Sinks', calculations.heatSinkWeight],
    ['jumpJets', 'Jump Jets', calculations.jumpJetWeight],
    ...getAdditionalSystemWeights(calculations),
    ['armor', 'Armor', calculations.armorWeight],
    ['equipment', 'Equipment', equipmentWeight],
  ];
  const segments = entries
    .map(([id, label, tons]) => ({
      id,
      label,
      tons: roundTonnage(tons),
      colorClass: TONNAGE_SEGMENT_COLORS[id],
    }))
    .filter(({ tons }) => tons > 0);
  const remaining = tonnageDifference(weight.max, weight.used);
  return {
    segments,
    used: roundTonnage(weight.used),
    max: roundTonnage(weight.max),
    free: Math.max(remaining, 0),
    over: Math.max(-remaining, 0),
  };
}
