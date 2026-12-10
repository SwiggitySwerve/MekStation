/**
 * Bottom Sheet Tray Component
 *
 * Mobile-optimized equipment tray with two states:
 * 1. Collapsed: Loadout bar with equipment count (the unit header owns the stats)
 * 2. Expanded: Full-screen equipment list with category filters
 *
 * Features:
 * - Always-visible loadout bar at bottom
 * - Full-screen expansion for detailed equipment management
 * - Category filtering (Energy, Ballistic, Missile, etc.)
 * - Only shows removable equipment (filters structural items)
 * - Touch-friendly 44px row heights
 *
 * @spec c:\Users\wroll\.cursor\plans\mobile_loadout_full-screen_redesign_00a59d27.plan.md
 */

import React, { useMemo, useCallback, useEffect } from 'react';

import { useDeviceType } from '@/hooks/useDeviceType';
import { usePersistedState, STORAGE_KEYS } from '@/hooks/usePersistedState';
import { MechLocation } from '@/types/construction';

import type {
  LoadoutEquipmentItem,
  AvailableLocation,
} from './GlobalLoadoutTray';

import workbenchStyles from '../CustomizerWorkbench.module.css';
import {
  MobileLoadoutHeader,
  MobileLoadoutList,
  MobileLoadoutStats,
  MobileEquipmentItem,
} from '../mobile';

// =============================================================================
// Types
// =============================================================================

interface BottomSheetTrayProps {
  openRequest?: number;
  equipment: LoadoutEquipmentItem[];
  equipmentCount: number;
  onRemoveEquipment: (instanceId: string) => void;
  onRemoveAllEquipment: () => void;
  selectedEquipmentId?: string | null;
  onSelectEquipment?: (instanceId: string | null) => void;
  onUnassignEquipment?: (instanceId: string) => void;
  onQuickAssign?: (instanceId: string, location: MechLocation) => void;
  availableLocations?: AvailableLocation[];
  /** Function to get available locations for any equipment item */
  getAvailableLocationsForEquipment?: (
    instanceId: string,
  ) => AvailableLocation[];
  isOmni?: boolean;
  /** Unit stats for the status bar */
  stats?: MobileLoadoutStats;
  className?: string;
}

// =============================================================================
// Default Stats (fallback when not provided)
// =============================================================================

const DEFAULT_STATS: MobileLoadoutStats = {
  weightUsed: 0,
  weightMax: 0,
  slotsUsed: 0,
  slotsMax: 78,
  // Heat and BV are not computed here: unavailable, never a stand-in 0.
  heatGenerated: undefined,
  heatUnavailable: true,
  heatDissipation: 10,
  battleValue: undefined,
  equipmentCount: 0,
  unassignedCount: 0,
};

// =============================================================================
// Main Component
// =============================================================================

export function BottomSheetTray({
  openRequest = 0,
  equipment,
  equipmentCount,
  onRemoveEquipment,
  onRemoveAllEquipment,
  selectedEquipmentId,
  onSelectEquipment,
  onUnassignEquipment,
  onQuickAssign,
  availableLocations = [],
  getAvailableLocationsForEquipment,
  isOmni = false,
  stats: providedStats,
  className = '',
}: BottomSheetTrayProps): React.ReactElement {
  const { isMobile } = useDeviceType();
  // Persist expanded state to localStorage
  const [isExpanded, setIsExpanded] = usePersistedState(
    STORAGE_KEYS.LOADOUT_SHEET_EXPANDED,
    false,
  );

  useEffect(() => {
    if (openRequest > 0) setIsExpanded(true);
  }, [openRequest, setIsExpanded]);

  // Compute stats from equipment if not provided
  const computedStats: MobileLoadoutStats = useMemo(() => {
    if (providedStats) return providedStats;

    const unassignedCount = equipment.filter((e) => !e.isAllocated).length;
    const slotsUsed = equipment.reduce((sum, e) => sum + e.criticalSlots, 0);
    const weightUsed = equipment.reduce((sum, e) => sum + e.weight, 0);

    return {
      ...DEFAULT_STATS,
      weightUsed,
      slotsUsed,
      equipmentCount,
      unassignedCount,
    };
  }, [providedStats, equipment, equipmentCount]);

  // Convert LoadoutEquipmentItem to MobileEquipmentItem
  const mobileEquipment: MobileEquipmentItem[] = useMemo(() => {
    return equipment.map((item) => ({
      instanceId: item.instanceId,
      name: item.name,
      category: item.category,
      weight: item.weight,
      criticalSlots: item.criticalSlots,
      heat: item.heat,
      damage: item.damage,
      ranges: item.ranges,
      isAllocated: item.isAllocated,
      location: item.location,
      isRemovable: item.isRemovable,
      isOmniPodMounted: item.isOmniPodMounted,
      targetingComputerCompatible: item.targetingComputerCompatible,
    }));
  }, [equipment]);

  // Toggle expanded/collapsed
  const handleToggle = () => {
    setIsExpanded(!isExpanded);
  };

  // Close full-screen view
  const handleClose = () => {
    setIsExpanded(false);
  };

  // Get available locations for a specific equipment item
  const getAvailableLocationsForItem = useCallback(
    (instanceId: string) => {
      // Use the dedicated function if provided (more accurate, checks per-item restrictions)
      if (getAvailableLocationsForEquipment) {
        const locations = getAvailableLocationsForEquipment(instanceId);
        return locations.map((loc) => ({
          location: loc.location as string,
          label: loc.label,
          availableSlots: loc.availableSlots,
          canFit: loc.canFit,
          reason: loc.reason,
        }));
      }

      // Fallback: Filter available locations based on equipment size
      const item = equipment.find((e) => e.instanceId === instanceId);
      if (!item) return [];

      return availableLocations.map((loc) => ({
        location: loc.location as string,
        label: loc.label,
        availableSlots: loc.availableSlots,
        canFit: loc.canFit && loc.availableSlots >= item.criticalSlots,
        reason: loc.reason,
      }));
    },
    [equipment, availableLocations, getAvailableLocationsForEquipment],
  );

  // Handle quick assign with MechLocation type
  const handleQuickAssign = useCallback(
    (instanceId: string, location: string) => {
      if (onQuickAssign) {
        onQuickAssign(instanceId, location as MechLocation);
      }
    },
    [onQuickAssign],
  );

  return (
    <>
      {/* Collapsed State: Status Bar */}
      <div
        className={`${workbenchStyles.mobileLoadoutDock} fixed right-0 left-0 z-40 ${className}`}
      >
        <MobileLoadoutHeader
          stats={computedStats}
          isExpanded={isExpanded}
          onToggle={handleToggle}
          showStats={false}
        />
      </div>

      {/* Expanded State: Full-Screen List */}
      {isExpanded && isMobile && (
        <MobileLoadoutList
          equipment={mobileEquipment}
          stats={computedStats}
          isOmni={isOmni}
          selectedEquipmentId={selectedEquipmentId}
          onSelectEquipment={onSelectEquipment}
          onRemoveEquipment={onRemoveEquipment}
          onRemoveAllEquipment={onRemoveAllEquipment}
          onUnassignEquipment={onUnassignEquipment}
          onQuickAssign={onQuickAssign ? handleQuickAssign : undefined}
          getAvailableLocations={getAvailableLocationsForItem}
          onClose={handleClose}
        />
      )}
    </>
  );
}

export default BottomSheetTray;
