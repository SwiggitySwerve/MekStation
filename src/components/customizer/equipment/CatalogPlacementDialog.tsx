import React, { useMemo, useState } from 'react';

import type { IEquipmentItem } from '@/types/equipment';

import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Select } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import { previewCatalogEquipmentPlacement } from '@/stores/unit/catalogEquipmentPlacement';
import { useUnitStore } from '@/stores/useUnitStore';
import { MechLocation } from '@/types/construction';
import { plainRoundNote } from '@/utils/equipment/roundBattleNote';
import { formatTons } from '@/utils/formatting';

interface CatalogPlacementDialogProps {
  readonly equipment: IEquipmentItem;
  readonly readOnly: boolean;
  readonly onClose: () => void;
  readonly onPlaced: (message: string) => void;
}

export function CatalogPlacementDialog({
  equipment,
  readOnly,
  onClose,
  onPlaced,
}: CatalogPlacementDialogProps): React.ReactElement {
  const unit = useUnitStore((state) => state);
  const [location, setLocation] = useState<MechLocation | ''>('');
  const [error, setError] = useState<string | null>(null);
  const preview = useMemo(
    () => previewCatalogEquipmentPlacement(equipment, unit, readOnly),
    [equipment, unit, readOnly],
  );
  const plainNote = plainRoundNote(
    getEquipmentLoader().getAmmunitionById(equipment.id)?.variant,
  );
  const option = preview.locations.find(
    (candidate) => candidate.location === location,
  );
  const confirm = (): void => {
    if (readOnly || !location) return;
    const result = unit.addEquipmentAtLocation(equipment, location);
    if (!result.success) {
      setError(result.error);
      return;
    }
    onPlaced(
      `${equipment.name} added to ${location}. Undo reverses the whole addition.`,
    );
  };
  return (
    <Dialog
      isOpen
      onClose={onClose}
      title="Add and Place Equipment"
      subtitle={equipment.name}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={confirm}
            disabled={readOnly || !option?.canFit || Boolean(preview.error)}
          >
            Add and Place
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {preview.equipment && (
          <p className="text-text-theme-primary text-sm">
            Weight change: +{formatTons(preview.weightChange)} ·{' '}
            {preview.equipment.criticalSlots} critical slots
          </p>
        )}
        {plainNote && (
          <p className="text-text-theme-secondary text-sm">{plainNote}</p>
        )}
        {preview.error ? (
          <Notice>{preview.error}</Notice>
        ) : (
          <>
            <Select
              variant="compact"
              label="Location"
              aria-label="Equipment location"
              value={location}
              onChange={(event) => {
                setLocation(event.target.value as MechLocation | '');
                setError(null);
              }}
              placeholder="Choose a location…"
              options={preview.locations.map((candidate) => ({
                value: candidate.location,
                label: `${candidate.location} · ${candidate.availableSlots} free${candidate.canFit ? '' : ` — ${candidate.reason}`}`,
                disabled: !candidate.canFit,
              }))}
            />
            <p className="text-text-theme-secondary text-xs">
              Choose a legal location. Existing equipment stays in place. Cancel
              leaves the unit unchanged.
            </p>
            {!preview.locations.some((candidate) => candidate.canFit) && (
              <Notice>
                No legal location has enough contiguous space. You can add it
                unassigned and adjust the loadout in Critical Slots.
              </Notice>
            )}
            {location && !option?.canFit && (
              <Notice>
                {option?.reason ?? 'This location is no longer available.'}
              </Notice>
            )}
          </>
        )}
        <Notice>{error}</Notice>
      </div>
    </Dialog>
  );
}
