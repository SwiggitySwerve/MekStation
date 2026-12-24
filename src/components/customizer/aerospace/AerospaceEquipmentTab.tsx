/**
 * Aerospace Equipment Tab Component
 *
 * Equipment browser and management for aerospace fighters.
 * Equipment is mounted by firing arc (Nose, Wings, Aft).
 */

import React, { useCallback } from 'react';

import {
  useAerospaceStore,
  useAerospaceStoreApi,
} from '@/stores/useAerospaceStore';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { IEquipmentItem } from '@/types/equipment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { EquipmentBrowser } from '../equipment/EquipmentBrowser';
import { ReadOnlyNotice } from '../shared/EditorParts';
import {
  MountedEquipmentCard,
  MountedEquipmentRow,
} from '../shared/MountedEquipment';
import {
  AEROSPACE_ARC_OPTIONS,
  SMALL_CRAFT_ARC_OPTIONS,
} from './aerospaceLocationLabels';

// =============================================================================
// Types
// =============================================================================

interface AerospaceEquipmentTabProps {
  readOnly?: boolean;
  className?: string;
}

// =============================================================================
// Component
// =============================================================================

export function AerospaceEquipmentTab({
  readOnly = false,
  className = '',
}: AerospaceEquipmentTabProps): React.ReactElement {
  // Get state from store
  const viewOwner = useAerospaceStoreApi();
  const equipment = useAerospaceStore((s) => s.equipment);
  const unitType = useAerospaceStore((s) => s.unitType);

  // Get actions
  const addEquipment = useAerospaceStore((s) => s.addEquipment);
  const removeEquipment = useAerospaceStore((s) => s.removeEquipment);
  const updateEquipmentArc = useAerospaceStore((s) => s.updateEquipmentArc);
  const clearAllEquipment = useAerospaceStore((s) => s.clearAllEquipment);

  // Handlers
  const handleAddEquipment = useCallback(
    (item: IEquipmentItem) => {
      if (readOnly) return;
      addEquipment(item, AerospaceLocation.NOSE);
    },
    [addEquipment, readOnly],
  );

  const handleRemoveEquipment = useCallback(
    (instanceId: string) => {
      if (readOnly) return;
      removeEquipment(instanceId);
    },
    [removeEquipment, readOnly],
  );

  const handleArcChange = useCallback(
    (instanceId: string, newArc: AerospaceLocation) => {
      if (readOnly) return;
      updateEquipmentArc(instanceId, newArc);
    },
    [updateEquipmentArc, readOnly],
  );

  const handleClearAll = useCallback(() => {
    if (readOnly) return;
    clearAllEquipment();
  }, [clearAllEquipment, readOnly]);

  return (
    <div
      className={`flex h-full flex-col gap-4 ${className}`}
      data-testid="aerospace-equipment-tab"
    >
      {/* Equipment Browser */}
      <div
        className="min-h-[26rem] flex-1"
        data-testid="aerospace-equipment-browser"
      >
        <EquipmentBrowser
          viewOwner={viewOwner}
          unitType={unitType}
          onAddEquipment={handleAddEquipment}
          className="h-full"
        />
      </div>

      <MountedEquipmentCard
        count={equipment.length}
        onClearAll={readOnly ? undefined : handleClearAll}
        testIdPrefix="aerospace-equipment"
        data-testid="aerospace-mounted-equipment"
      >
        {equipment.map((item) => (
          <MountedEquipmentRow
            key={item.id}
            name={item.name}
            catalog={{ unitType, equipmentId: item.equipmentId }}
            location={item.location}
            locations={
              unitType === UnitType.SMALL_CRAFT
                ? SMALL_CRAFT_ARC_OPTIONS
                : AEROSPACE_ARC_OPTIONS
            }
            onLocationChange={(arc) => handleArcChange(item.id, arc)}
            onRemove={() => handleRemoveEquipment(item.id)}
            readOnly={readOnly}
            testIds={{
              row: `aerospace-equipment-row-${item.id}`,
              name: `aerospace-equipment-name-${item.id}`,
              location: `aerospace-equipment-arc-${item.id}`,
              remove: `aerospace-equipment-remove-${item.id}`,
            }}
          />
        ))}
      </MountedEquipmentCard>

      {readOnly && <ReadOnlyNotice unit="aerospace fighter" />}
    </div>
  );
}
