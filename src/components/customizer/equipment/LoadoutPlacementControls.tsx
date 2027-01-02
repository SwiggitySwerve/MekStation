import React from 'react';

import { CONTROL_HEIGHT } from '@/components/ui/controlSize';
import { Select } from '@/components/ui/Input';
import { MechLocation } from '@/types/construction';

import type {
  AvailableLocation,
  LoadoutEquipmentItem,
} from './GlobalLoadoutTray.types';

import { isFixedSystem } from './GlobalLoadoutTray.helpers';

interface LoadoutPlacementControlsProps {
  item: LoadoutEquipmentItem;
  locations: AvailableLocation[];
  isOmni: boolean;
  onAssign?: (id: string, location: MechLocation) => void;
  onUnassign?: (id: string) => void;
  onCancel: () => void;
}

export function LoadoutPlacementControls({
  item,
  locations,
  isOmni,
  onAssign,
  onUnassign,
  onCancel,
}: LoadoutPlacementControlsProps): React.ReactElement {
  const fixed = isFixedSystem(item, isOmni);
  return (
    <section
      aria-label="Equipment placement"
      tabIndex={-1}
      data-equipment-placement={item.instanceId}
      className="border-edge-box bg-surface-raised/50 focus:outline-text-theme-primary shrink-0 border-b p-2 focus:outline-2 focus:outline-offset-[-2px]"
    >
      <p
        className="text-text-theme-primary truncate text-xs font-semibold"
        title={item.name}
      >
        {item.name} · {item.criticalSlots} cr
      </p>
      <div className="mt-1 flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <Select
            variant="compact"
            aria-label="Place selected equipment"
            disabled={fixed || !onAssign}
            value=""
            onChange={(event) => {
              if (event.target.value)
                onAssign?.(item.instanceId, event.target.value as MechLocation);
            }}
            className="disabled:opacity-50"
            placeholder={fixed ? 'Fixed Equipment' : 'Choose location…'}
            options={locations.map((option) => ({
              value: option.location,
              label: `${option.label}${option.canFit ? '' : ` — ${option.reason}`}`,
              disabled: !option.canFit,
            }))}
          />
        </div>
        <button
          type="button"
          aria-label="Cancel selection"
          onClick={onCancel}
          className={`${CONTROL_HEIGHT} text-text-theme-secondary hover:bg-surface-base focus-visible:outline-text-theme-primary rounded-control min-w-11 px-1 py-0 text-sm focus-visible:outline-2`}
        >
          Cancel
        </button>
      </div>
      {item.location && onUnassign && (
        <button
          type="button"
          disabled={fixed}
          onClick={() => onUnassign(item.instanceId)}
          className={`${CONTROL_HEIGHT} border-edge-press text-accent focus-visible:outline-text-theme-primary hover:bg-surface-base rounded-control mt-1 w-full border px-2 py-0 text-sm focus-visible:outline-2 disabled:opacity-40`}
        >
          Unassign Selected Equipment
        </button>
      )}
    </section>
  );
}
