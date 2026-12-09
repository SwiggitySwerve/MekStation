/**
 * Aerospace Status Bar Component
 *
 * Displays key aerospace statistics in a compact bar format.
 * Shows tonnage, thrust, fuel, armor, and heat tracking.
 *
 * @spec openspec/changes/add-multi-unit-type-support/tasks.md Phase 4.4
 */

import React, { useMemo } from 'react';

import { getTotalAerospaceArmor } from '@/stores/aerospaceState';
import { useAerospaceStore } from '@/stores/useAerospaceStore';
import { getArmorDefinition } from '@/types/construction/ArmorType';
import { getEngineDefinition } from '@/types/construction/EngineType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { aerospaceBVUnitFromState } from '@/utils/construction/aerospace/aerospaceBVUnitAdapter';
import { smallCraftArmor } from '@/utils/construction/aerospace/armor';
import { getAerospaceWeightClass } from '@/utils/construction/aerospace/weightClass';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import { calculateHeatDissipation } from '@/utils/construction/heatSinkCalculations';
import { formatTons } from '@/utils/formatting';

import { StatusItem } from '../tabs/StatusItem';

// =============================================================================
// Types
// =============================================================================

interface AerospaceStatusBarProps {
  className?: string;
  compact?: boolean;
}

// =============================================================================
// Main Component
// =============================================================================

export function AerospaceStatusBar({
  className = '',
  compact = false,
}: AerospaceStatusBarProps): React.ReactElement {
  // Get state from store
  const tonnage = useAerospaceStore((s) => s.tonnage);
  const safeThrust = useAerospaceStore((s) => s.safeThrust);
  const maxThrust = useAerospaceStore((s) => s.maxThrust);
  // Hard-cutover policy (PR2 cluster K): the legacy `fuel` field was
  // removed in favor of computed `fuelPoints` (fuelTons × points/ton).
  const fuel = useAerospaceStore((s) => s.fuelPoints);
  const structuralIntegrity = useAerospaceStore((s) => s.structuralIntegrity);
  const armorType = useAerospaceStore((s) => s.armorType);
  const armorTypeByArc = useAerospaceStore((s) => s.armorTypeByArc);
  const aerospaceSubType = useAerospaceStore((s) => s.aerospaceSubType);
  const smallCraftArmorType = useAerospaceStore((s) => s.smallCraftArmorType);
  const motionType = useAerospaceStore((s) => s.motionType);
  const armorTonnage = useAerospaceStore((s) => s.armorTonnage);
  const armorAllocation = useAerospaceStore((s) => s.armorAllocation);
  const heatSinks = useAerospaceStore((s) => s.heatSinks);
  const doubleHeatSinks = useAerospaceStore((s) => s.doubleHeatSinks);
  const equipment = useAerospaceStore((s) => s.equipment);
  const engineType = useAerospaceStore((s) => s.engineType);
  const engineRating = useAerospaceStore((s) => s.engineRating);
  const unitType = useAerospaceStore((s) => s.unitType);
  const isFixedWingSupport = useAerospaceStore((s) => s.isFixedWingSupport);
  const barRating = useAerospaceStore((s) => s.barRating);
  const techBase = useAerospaceStore((s) => s.techBase);
  const year = useAerospaceStore((s) => s.year);

  const weightClass = getAerospaceWeightClass(tonnage, {
    unitType,
    subType: aerospaceSubType,
    isFixedWingSupport,
  });

  // Calculate weight breakdown
  const weightBreakdown = useMemo(() => {
    const engineDef = getEngineDefinition(engineType);
    const engineWeight = engineDef
      ? Math.ceil(engineRating / 25) * 0.5 * engineDef.weightMultiplier
      : 0;

    // Simplified equipment weight
    const equipmentWeight = equipment.length * 1;

    // Cockpit weight (~3 tons for standard)
    const cockpitWeight = 3;

    // Structure weight (roughly 10% of tonnage)
    const structureWeight = tonnage * 0.1;

    const totalUsed =
      engineWeight +
      armorTonnage +
      equipmentWeight +
      cockpitWeight +
      structureWeight;
    const remaining = tonnage - totalUsed;

    return {
      engine: engineWeight,
      armor: armorTonnage,
      equipment: equipmentWeight,
      total: totalUsed,
      remaining,
    };
  }, [tonnage, engineType, engineRating, armorTonnage, equipment.length]);

  // Calculate armor stats
  const armorStats = useMemo(() => {
    const allocated = getTotalAerospaceArmor(armorAllocation);
    const armorDef = getArmorDefinition(armorType);
    const pointsPerTon = armorDef?.pointsPerTon ?? 16;
    const available =
      aerospaceSubType === AerospaceSubType.SMALL_CRAFT
        ? smallCraftArmor({
            tonnage,
            structuralIntegrity,
            motionType,
            techBase,
            armorType,
            smallCraftArmorType,
            armorTonnage,
          }).availablePoints
        : Math.floor(armorTonnage * pointsPerTon);

    return {
      allocated,
      available,
      unallocated: available - allocated,
    };
  }, [
    armorAllocation,
    armorType,
    armorTonnage,
    aerospaceSubType,
    smallCraftArmorType,
    motionType,
    tonnage,
    structuralIntegrity,
    techBase,
  ]);

  // Heat dissipation
  const heatDissipation = calculateHeatDissipation(
    doubleHeatSinks ? HeatSinkType.DOUBLE_IS : HeatSinkType.SINGLE,
    heatSinks,
  );

  // Live BV breakdown (TechManual BV 2.0 aerospace path)
  const bv = useMemo(() => {
    const bvInput = aerospaceBVUnitFromState({
      unitType,
      isFixedWingSupport,
      barRating,
      techBase,
      year,
      tonnage,
      structuralIntegrity,
      safeThrust,
      maxThrust,
      heatSinks,
      doubleHeatSinks,
      armorType,
      armorAllocation,
      armorTypeByArc,
      equipment,
    });
    const result = calculateBattleValueForUnit(bvInput);
    if (!result || result.kind !== 'aerospace')
      throw new TypeError('Expected aerospace BV');
    return result.breakdown;
  }, [
    unitType,
    isFixedWingSupport,
    barRating,
    techBase,
    year,
    tonnage,
    structuralIntegrity,
    safeThrust,
    maxThrust,
    heatSinks,
    doubleHeatSinks,
    armorType,
    armorAllocation,
    armorTypeByArc,
    equipment,
  ]);

  // Locate the highest-contribution arc for status-bar display
  const primaryArcLabel = useMemo(() => {
    if (!bv.primaryArc) return '—';
    const labels: Record<string, string> = {
      Nose: 'Nose',
      LeftWing: 'L Wing',
      RightWing: 'R Wing',
      LeftSide: 'L Side',
      RightSide: 'R Side',
      Aft: 'Aft',
    };
    return labels[bv.primaryArc] ?? bv.primaryArc;
  }, [bv.primaryArc]);

  // Status indicators
  const weightStatus =
    weightBreakdown.remaining < 0
      ? 'error'
      : weightBreakdown.remaining === 0
        ? 'success'
        : 'normal';
  const armorStatus =
    armorStats.unallocated < 0
      ? 'error'
      : armorStats.unallocated > 0
        ? 'warning'
        : 'success';

  if (compact) {
    return (
      <div
        className={`bg-surface-base border-border-theme-subtle flex items-center justify-between gap-2 border-b px-3 py-1.5 text-xs ${className}`}
      >
        <span className="text-text-theme-primary font-medium">
          {formatTons(tonnage)} · {weightClass}
        </span>
        <span className="text-text-theme-secondary">
          {safeThrust}/{maxThrust} Thrust
        </span>
        <span className="text-text-theme-secondary">{fuel} Fuel</span>
        <span
          className={
            armorStatus === 'error'
              ? 'text-red-400'
              : 'text-text-theme-secondary'
          }
        >
          {armorStats.allocated} armor
        </span>
        <span
          className={
            weightStatus === 'error'
              ? 'text-red-400'
              : 'text-text-theme-secondary'
          }
        >
          {formatTons(weightBreakdown.remaining)} free
        </span>
        <span className="text-text-theme-primary font-medium">
          BV {bv.final}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`bg-surface-base border-border-theme-subtle flex items-center justify-between border-b ${className}`}
    >
      {/* Tonnage & Weight Class */}
      <StatusItem
        label="Tonnage"
        value={formatTons(tonnage)}
        subValue={weightClass}
      />

      {/* Weight Available */}
      <StatusItem
        label="Weight Free"
        value={formatTons(weightBreakdown.remaining)}
        subValue={`${((weightBreakdown.remaining / tonnage) * 100).toFixed(0)}%`}
        status={weightStatus}
      />

      {/* Thrust */}
      <StatusItem
        label="Thrust"
        value={`${safeThrust}/${maxThrust}`}
        subValue="Safe/Max"
      />

      {/* Fuel */}
      <StatusItem label="Fuel" value={fuel} subValue="points" />

      {/* Structural Integrity */}
      <StatusItem label="SI" value={structuralIntegrity} />

      {/* Armor */}
      <StatusItem
        label="Armor"
        value={armorStats.allocated}
        subValue={
          armorStats.unallocated !== 0
            ? `${armorStats.unallocated > 0 ? '+' : ''}${armorStats.unallocated}`
            : 'allocated'
        }
        status={armorStatus}
      />

      {/* Heat */}
      <StatusItem
        label="Heat"
        value={heatDissipation}
        subValue={doubleHeatSinks ? 'DHS' : 'SHS'}
      />

      {/* Equipment Count */}
      <StatusItem label="Equipment" value={equipment.length} subValue="items" />

      {/* Battle Value */}
      <StatusItem
        label="Battle Value"
        value={bv.final}
        subValue={`D ${Math.round(bv.defensive)} / O ${Math.round(bv.offensive)}`}
      />

      {/* Primary Arc */}
      <StatusItem
        label="Primary Arc"
        value={primaryArcLabel}
        subValue={`SF ×${bv.speedFactor.toFixed(2)}`}
      />
    </div>
  );
}

export default AerospaceStatusBar;
