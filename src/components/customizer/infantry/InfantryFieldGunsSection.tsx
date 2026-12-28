import React from 'react';

import type { IFieldGunCatalogEntry } from '@/types/unit/InfantryInterfaces';

import { Input, Select } from '@/components/ui/Input';
import { useInfantryStore } from '@/stores/useInfantryStore';
import {
  fieldArtilleryKind,
  maxFieldGunRounds,
  resolveMountedFieldGunEntry,
} from '@/utils/construction/infantry/fieldGuns';
import { unknownFieldGunInstallations } from '@/utils/construction/infantry/infantrySourceMounts';

import {
  ClearButton,
  CountField,
  EditorCard,
  FieldGrid,
} from '../shared/EditorParts';
import {
  getFieldGunAssignmentRowKey,
  useInfantryFieldGunControls,
} from './infantryFieldGuns.helpers';

/** MegaMekLab's three kinds (CIFieldGunTableView.java:94-96). */
const GROUPS = [
  [undefined, 'Field Guns'],
  ['piece', 'Artillery'],
  ['cannon', 'Artillery Cannons'],
] as const;

/** The field guns of the platoon: the Build view and the Field Guns tab. */
export function InfantryFieldGunsSection({
  readOnly,
}: {
  readOnly: boolean;
}): React.ReactElement {
  const {
    fieldGuns,
    catalog,
    troopers,
    crews,
    selectedType,
    maxCount,
    reachableCount,
    handleFieldGunType,
    handleFieldGunCount,
    handleRemoveFieldGun,
    handleFieldGunAmmo,
  } = useInfantryFieldGunControls(readOnly);
  // Lines of a loaded file the catalog lacks: no weight or BV stands with them.
  const installations = useInfantryStore((s) => s.mountedInstallations);
  const removeInstallation = useInfantryStore(
    (s) => s.removeMountedInstallation,
  );
  const unknown = unknownFieldGunInstallations(installations);

  // A loaded platoon may carry a gun the list does not offer.
  const unlisted =
    selectedType && !catalog.some((gun) => gun.id === selectedType.id);
  const option = (gun: IFieldGunCatalogEntry) => (
    <option key={gun.id} value={gun.id}>
      {gun.label ?? gun.name} (Crew {gun.crewRequired}, Ammo{' '}
      {gun.defaultAmmoRounds})
    </option>
  );
  const groups = GROUPS.map(([kind, label]) => ({
    label,
    guns: catalog
      .filter(
        (gun) => fieldArtilleryKind({ id: gun.id, name: gun.name }) === kind,
      )
      .sort((a, b) =>
        a.label!.localeCompare(b.label!, undefined, { numeric: true }),
      ),
  }));

  const countNote = selectedType
    ? `Crew ${selectedType.crewRequired} each, up to ${maxCount} for this platoon.`
    : undefined;

  return (
    <EditorCard title="Field Guns">
      {!readOnly && (
        <div className="mb-4">
          <FieldGrid>
            <Select
              variant="compact"
              label="Field Gun Type"
              placeholder={
                fieldGuns.length > 0 && !selectedType
                  ? 'Mixed types: choose one'
                  : 'Select a field gun...'
              }
              value={fieldGuns.length > 0 ? (selectedType?.id ?? '') : ''}
              onChange={(event) => handleFieldGunType(event.target.value)}
            >
              {unlisted && option(selectedType)}
              {groups.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.guns.map(option)}
                </optgroup>
              ))}
            </Select>
            <CountField
              label="Gun Count"
              value={fieldGuns.length}
              min={0}
              max={reachableCount}
              disabled={!selectedType}
              error={
                selectedType && fieldGuns.length > maxCount
                  ? countNote
                  : undefined
              }
              note={
                countNote ??
                (fieldGuns.length > 0
                  ? 'Choose one type to set the count.'
                  : 'Choose a field gun type first.')
              }
              onChange={handleFieldGunCount}
            />
          </FieldGrid>
        </div>
      )}

      {unknown.length > 0 && (
        <div className="mb-2 space-y-2">
          {unknown.map(({ id, name }) => (
            <div
              key={id}
              className="bg-surface-raised border-edge-box rounded-control flex flex-wrap items-center gap-3 border px-3 py-2"
            >
              <div className="min-w-48 flex-1">
                <div className="text-text-theme-primary text-sm font-normal">
                  {name}
                </div>
                <div className="text-text-theme-secondary text-xs">
                  Not in the equipment catalog
                </div>
              </div>
              {!readOnly && (
                <ClearButton
                  aria-label={`Remove ${name}`}
                  onClick={() => removeInstallation(id)}
                >
                  Remove
                </ClearButton>
              )}
            </div>
          ))}
        </div>
      )}

      {fieldGuns.length > 0 ? (
        <div className="space-y-2">
          {fieldGuns.map((gun, index) => (
            <div
              key={getFieldGunAssignmentRowKey(gun, index)}
              data-assignment-id={gun.assignmentId}
              className="bg-surface-raised border-edge-box rounded-control flex flex-wrap items-center gap-3 border px-3 py-2"
            >
              <div className="min-w-48 flex-1">
                <div className="text-text-theme-primary text-sm font-normal">
                  {resolveMountedFieldGunEntry({
                    id: gun.weaponId,
                    name: gun.name,
                  })?.label ?? gun.name}
                </div>
                <div className="text-text-theme-secondary text-xs">
                  Crew {crews[index]}
                </div>
              </div>

              <div className="w-32">
                <Input
                  variant="compact"
                  aria-label="Ammo"
                  suffix="Ammo"
                  type="number"
                  value={gun.ammoRounds}
                  min={0}
                  max={maxFieldGunRounds(gun.weaponId)}
                  disabled={readOnly}
                  onChange={(event) => handleFieldGunAmmo(index, event)}
                />
              </div>

              {!readOnly && (
                <ClearButton onClick={() => handleRemoveFieldGun(index)}>
                  Remove
                </ClearButton>
              )}
            </div>
          ))}
          <p className="text-text-theme-secondary text-xs">
            Field gun crew: {crews.reduce((sum, crew) => sum + crew, 0)} of{' '}
            {troopers} troopers
          </p>
        </div>
      ) : (
        unknown.length === 0 && (
          <p className="text-text-theme-secondary text-xs">
            No field guns assigned.
          </p>
        )
      )}
    </EditorCard>
  );
}
