/** The list of mounted equipment under the catalog of a unit type. */
import React from 'react';

import type { UnitType } from '@/types/unit/BattleMechInterfaces';

import { TechBaseBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Select } from '@/components/ui/Input';
import { equipmentRowName } from '@/utils/equipment/equipmentTechSide';

import type { SelectOption } from '../tabs/SelectOptions';

import { mountedTechTwin } from '../equipment/mountedTechTwin';
import { ClearButton, EditorCard } from './EditorParts';

export function MountedEquipmentCard({
  count,
  emptyHint = 'Add equipment from the browser above',
  onClearAll,
  children,
  footer,
  className,
  testIdPrefix,
  'data-testid': testId,
}: {
  count: number;
  emptyHint?: string;
  /** Left out while the unit is read-only. */
  onClearAll?: () => void;
  /** `MountedEquipmentRow`s. */
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  /** For example "aerospace-equipment". */
  testIdPrefix?: string;
  'data-testid'?: string;
}): React.ReactElement {
  const id = (name: string) => testIdPrefix && `${testIdPrefix}-${name}`;
  return (
    <EditorCard
      className={className}
      data-testid={testId}
      title={
        <>
          Mounted Equipment (<span data-testid={id('count')}>{count}</span>)
        </>
      }
      action={
        count > 0 &&
        onClearAll && (
          <ClearButton onClick={onClearAll} data-testid={id('clear-all')}>
            Clear All
          </ClearButton>
        )
      }
    >
      {count === 0 ? (
        <EmptyState
          title="No equipment mounted"
          message={emptyHint}
          data-testid={id('empty')}
        />
      ) : (
        <ul
          className="max-h-64 space-y-1 overflow-auto max-sm:max-h-96"
          data-testid={id('list')}
        >
          {children}
        </ul>
      )}
      {footer}
    </EditorCard>
  );
}

export function MountedEquipmentRow<Location extends string>({
  name,
  catalog,
  tags,
  location,
  locations,
  onLocationChange,
  onRemove,
  removeLabel,
  readOnly,
  children,
  testIds,
}: {
  name: string;
  /** Which record the row mounts, so that a name two technologies share says which. */
  catalog?: { unitType: UnitType; equipmentId: string };
  /** Coloured words under the name, such as Turret. */
  tags?: React.ReactNode;
  location?: Location;
  /** Without them the row has no location field. */
  locations?: readonly SelectOption<Location>[];
  onLocationChange?: (location: Location) => void;
  onRemove: () => void;
  removeLabel?: string;
  readOnly: boolean;
  /** Further controls, before the remove button. */
  children?: React.ReactNode;
  testIds?: { row?: string; name?: string; location?: string; remove?: string };
}): React.ReactElement {
  const twin =
    catalog && mountedTechTwin(catalog.unitType, catalog.equipmentId, name);
  const rowName = equipmentRowName(name, twin);
  return (
    <li
      className="bg-surface-raised/50 border-border-theme-subtle flex flex-wrap items-center gap-2 rounded border px-2 py-1"
      data-testid={testIds?.row}
    >
      {/* On a phone the whole name has a line of its own above the controls. */}
      <div className={`min-w-0 flex-1 ${locations ? 'max-sm:basis-full' : ''}`}>
        <span
          className="text-text-theme-primary block text-sm max-sm:[overflow-wrap:anywhere] sm:truncate"
          title={name}
          data-testid={testIds?.name}
        >
          {name}
        </span>
        {twin && (
          <TechBaseBadge
            techBase={twin.techBase}
            sharedTechBase={twin.sharedTechBase}
          />
        )}
        {tags && <div className="flex items-center gap-2 text-xs">{tags}</div>}
      </div>
      {locations && (
        <div className="w-32 shrink-0 max-sm:flex-1">
          <Select
            variant="compact"
            aria-label={`Location of ${rowName}`}
            value={location}
            onChange={(event) =>
              onLocationChange?.(event.target.value as Location)
            }
            disabled={readOnly}
            data-testid={testIds?.location}
          >
            {locations.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
      )}
      {children}
      <IconButton
        icon="trash"
        iconSize="inline"
        label={removeLabel ?? `Remove ${rowName}`}
        onClick={onRemove}
        disabled={readOnly}
        data-testid={testIds?.remove}
      />
    </li>
  );
}
