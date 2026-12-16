/**
 * Aerospace Equipment Tab Component
 *
 * Equipment browser and management for aerospace fighters.
 * Equipment is mounted by firing arc (Nose, Wings, Aft).
 *
 * @spec openspec/changes/add-multi-unit-type-support/tasks.md Phase 4.2.3
 */

import React, { useCallback } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import {
  useAerospaceStore,
  useAerospaceStoreApi,
} from '@/stores/useAerospaceStore';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { IEquipmentItem } from '@/types/equipment';
import { IAerospaceMountedEquipment } from '@/types/unit/AerospaceInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { EquipmentBrowser } from '../equipment/EquipmentBrowser';
import { customizerStyles as cs } from '../styles';
import {
  AEROSPACE_ARC_OPTIONS,
  SMALL_CRAFT_ARC_OPTIONS,
} from './aerospaceLocationLabels';

// =============================================================================
// Constants
// =============================================================================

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
      <div className="min-h-0 flex-1" data-testid="aerospace-equipment-browser">
        <EquipmentBrowser
          viewOwner={viewOwner}
          unitType={unitType}
          onAddEquipment={handleAddEquipment}
          className="h-full"
        />
      </div>

      {/* Mounted Equipment Section */}
      <div className={cs.panel.main} data-testid="aerospace-mounted-equipment">
        <div className="mb-3 flex items-center justify-between">
          <h3 className={cs.text.sectionTitle.replace('mb-4', 'mb-0')}>
            Mounted Equipment (
            <span data-testid="aerospace-equipment-count">
              {equipment.length}
            </span>
            )
          </h3>
          {equipment.length > 0 && !readOnly && (
            <button
              onClick={handleClearAll}
              className={`${cs.button.action} bg-red-600 hover:bg-red-500`}
              data-testid="aerospace-equipment-clear-all"
            >
              Clear All
            </button>
          )}
        </div>

        {equipment.length === 0 ? (
          <div
            className={cs.panel.empty}
            data-testid="aerospace-equipment-empty"
          >
            <p className="text-text-theme-secondary">No equipment mounted</p>
            <p className="text-text-theme-secondary/70 mt-1 text-xs">
              Add equipment from the browser above
            </p>
          </div>
        ) : (
          <div
            className="max-h-64 space-y-2 overflow-auto"
            data-testid="aerospace-equipment-list"
          >
            {equipment.map((item) => (
              <MountedEquipmentRow
                key={item.id}
                item={item}
                options={
                  unitType === UnitType.SMALL_CRAFT
                    ? SMALL_CRAFT_ARC_OPTIONS
                    : AEROSPACE_ARC_OPTIONS
                }
                readOnly={readOnly}
                onArcChange={handleArcChange}
                onRemove={handleRemoveEquipment}
              />
            ))}
          </div>
        )}
      </div>

      {readOnly && (
        <div className={cs.panel.notice}>
          This aerospace fighter is in read-only mode. Changes cannot be made.
        </div>
      )}
    </div>
  );
}

// =============================================================================
// Mounted Equipment Row
// =============================================================================

interface MountedEquipmentRowProps {
  item: IAerospaceMountedEquipment;
  options: typeof AEROSPACE_ARC_OPTIONS;
  readOnly: boolean;
  onArcChange: (instanceId: string, arc: AerospaceLocation) => void;
  onRemove: (instanceId: string) => void;
}

function MountedEquipmentRow({
  item,
  options,
  readOnly,
  onArcChange,
  onRemove,
}: MountedEquipmentRowProps): React.ReactElement {
  return (
    <div
      className="bg-surface-raised/50 border-border-theme-subtle flex items-center gap-2 rounded border p-2"
      data-testid={`aerospace-equipment-row-${item.id}`}
    >
      {/* Equipment Name */}
      <div className="min-w-0 flex-1">
        <span
          className="text-text-theme-primary block truncate text-sm"
          data-testid={`aerospace-equipment-name-${item.id}`}
        >
          {item.name}
        </span>
      </div>

      {/* Arc Selector */}
      <select
        aria-label={`Location for ${item.name}`}
        value={item.location}
        onChange={(e) =>
          onArcChange(item.id, e.target.value as AerospaceLocation)
        }
        disabled={readOnly}
        className={`${cs.select.inline} w-28`}
        data-testid={`aerospace-equipment-arc-${item.id}`}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>

      {/* Remove Button */}
      <button
        onClick={() => onRemove(item.id)}
        disabled={readOnly}
        className="rounded p-1 text-red-400 transition-colors hover:bg-red-900/30 hover:text-red-300 disabled:opacity-50"
        aria-label={`Remove ${item.name}`}
        title="Remove"
        data-testid={`aerospace-equipment-remove-${item.id}`}
      >
        <AppIcon name="close" size="inline" aria-hidden="true" />
      </button>
    </div>
  );
}

export default AerospaceEquipmentTab;
