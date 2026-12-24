import React from 'react';

import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { ProtoMechLocation } from '@/types/construction/UnitLocation';
import { formatOptionalNativeKilograms } from '@/utils/physical/unitMassFormatting';

import {
  ClearButton,
  DerivedValue,
  EditorCard,
  ErrorList,
} from '../shared/EditorParts';
import { SelectOptions } from '../tabs/SelectOptions';
import {
  LOCATION_LABELS,
  PROTO_ARMOR_TYPE_OPTIONS,
  type useProtoMechArmorControls,
} from './ProtoMechStructureTab.logic';

type ArmorControls = ReturnType<typeof useProtoMechArmorControls>;

interface ReadOnlyProps {
  readOnly: boolean;
}

export function ProtoMechArmorAllocationSection({
  readOnly,
  controls,
}: ReadOnlyProps & {
  controls: ArmorControls;
}): React.ReactElement {
  return (
    <EditorCard
      title="Armor Allocation"
      action={
        <div className="flex gap-2">
          <Button
            type="button"
            size="compact"
            variant="primary"
            onClick={controls.handleAutoAllocateArmor}
            disabled={readOnly}
          >
            Auto
          </Button>
          <ClearButton
            onClick={controls.handleClearAllArmor}
            disabled={readOnly}
          />
        </div>
      }
    >
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
        {controls.armorLocations.map((location: ProtoMechLocation) => (
          <Input
            key={location}
            id={`proto-armor-points-${location}`}
            variant="compact"
            label={LOCATION_LABELS[location]}
            aria-label={`${LOCATION_LABELS[location]} armor points`}
            type="number"
            value={controls.armorByLocation[location] ?? 0}
            onChange={(event) =>
              controls.handleLocationArmorChange(location, event)
            }
            disabled={readOnly}
            min={0}
            suffix={
              <span data-testid={`proto-armor-max-${location}`}>
                / {controls.locationLimits[location]}
              </span>
            }
          />
        ))}
      </div>

      <ErrorList
        errors={controls.errors}
        data-testid="protomech-armor-errors"
      />
    </EditorCard>
  );
}

/** Armor identity and mass come from the ProtoMech owner. Tech filtering is deferred. */
export function ProtoMechArmorPanelSection({
  readOnly,
  controls,
}: ReadOnlyProps & {
  controls: ArmorControls;
}): React.ReactElement {
  const armorWeightText =
    formatOptionalNativeKilograms(controls.armorWeight) ?? 'Unavailable';
  return (
    <EditorCard title="Armor">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Select
          id="proto-armor-type"
          variant="compact"
          label="Armor Type"
          aria-label="Armor type"
          value={controls.armorType}
          onChange={controls.handleArmorTypeChange}
          disabled={readOnly}
        >
          <SelectOptions options={PROTO_ARMOR_TYPE_OPTIONS} />
        </Select>
        <DerivedValue label="Armor Points">
          <span data-testid="protomech-armor-total-used">
            {controls.totalArmor}
          </span>
          {' / '}
          <span data-testid="protomech-armor-total-max">
            {controls.totalLimit}
          </span>
        </DerivedValue>
        <DerivedValue label="Armor Weight" data-testid="protomech-armor-weight">
          {armorWeightText}
        </DerivedValue>
      </div>
    </EditorCard>
  );
}
