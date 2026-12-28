import React from 'react';

import { Input, Select } from '@/components/ui/Input';
import { useInfantryStore } from '@/stores/useInfantryStore';
import { calculatePlatoonStrength } from '@/unit-editor/infantryState';
import { maxFieldGunRounds } from '@/utils/construction/infantry/fieldGuns';

import { ClearButton, EditorCard, FieldGrid } from '../shared/EditorParts';
import {
  getFieldGunAssignmentRowKey,
  useInfantryFieldGunControls,
} from './infantryFieldGuns.helpers';

/** The field guns of the platoon: the Build view and the Field Guns tab. */
export function InfantryFieldGunsSection({
  readOnly,
}: {
  readOnly: boolean;
}): React.ReactElement {
  const infantryMotive = useInfantryStore((s) => s.infantryMotive);
  const platoonStrength = useInfantryStore(calculatePlatoonStrength);
  const {
    canUseFieldGuns,
    fieldGuns,
    addedFieldGunIds,
    catalog,
    handleAddFieldGun,
    handleRemoveFieldGun,
    handleFieldGunAmmo,
  } = useInfantryFieldGunControls(readOnly, infantryMotive);

  return (
    <EditorCard title="Field Guns">
      {!canUseFieldGuns && (
        <p className="mb-4 text-xs text-amber-400">
          Field guns require Foot or Motorized motive.
        </p>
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
                  {gun.name}
                </div>
                <div className="text-text-theme-secondary text-xs">
                  Crew {gun.crewCount}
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
                <ClearButton onClick={() => handleRemoveFieldGun(gun)}>
                  Remove
                </ClearButton>
              )}
            </div>
          ))}
          <p className="text-text-theme-secondary text-xs">
            Field gun crew:{' '}
            {fieldGuns.reduce((sum, gun) => sum + gun.crewCount, 0)} of{' '}
            {platoonStrength} troopers
          </p>
        </div>
      ) : (
        <p className="text-text-theme-secondary text-xs">
          No field guns assigned.
        </p>
      )}

      {!readOnly && (
        <div className="mt-4">
          <FieldGrid>
            <Select
              variant="compact"
              label="Add Field Gun"
              placeholder="Select field gun to add..."
              value=""
              disabled={!canUseFieldGuns}
              onChange={(event) => handleAddFieldGun(event.target.value)}
              options={catalog.map((gun) => ({
                value: gun.id,
                label: `${gun.name} (crew ${gun.crewRequired}, ammo ${gun.defaultAmmoRounds})${addedFieldGunIds.has(gun.id) ? ' - added' : ''}`,
                disabled: addedFieldGunIds.has(gun.id),
              }))}
            />
          </FieldGrid>
        </div>
      )}
    </EditorCard>
  );
}
