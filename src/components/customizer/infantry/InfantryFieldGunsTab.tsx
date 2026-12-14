/**
 * Infantry Field Guns Tab
 *
 * Focused editor for the optional field-gun construction state.
 *
 * @spec openspec/changes/add-infantry-construction/specs/infantry-unit-system/spec.md
 */

import React, { useCallback } from 'react';

import { useInfantryStore } from '@/stores/useInfantryStore';

import { customizerStyles as cs } from '../styles';
import {
  getFieldGunAssignmentRowKey,
  useInfantryFieldGunControls,
} from './infantryFieldGuns.helpers';

export interface InfantryFieldGunsTabProps {
  readOnly?: boolean;
  className?: string;
}

export function InfantryFieldGunsTab({
  readOnly = false,
  className = '',
}: InfantryFieldGunsTabProps): React.ReactElement {
  const infantryMotive = useInfantryStore((s) => s.infantryMotive);
  const {
    canUseFieldGuns,
    fieldGuns,
    addedFieldGunIds,
    catalog,
    handleAddFieldGun,
    handleRemoveFieldGun,
    handleFieldGunAmmo,
  } = useInfantryFieldGunControls(readOnly, infantryMotive);

  const handleSelectFieldGun = useCallback(
    (event: React.ChangeEvent<HTMLSelectElement>) => {
      if (readOnly || !canUseFieldGuns || !event.target.value) return;
      handleAddFieldGun(event.target.value);
      event.target.value = '';
    },
    [canUseFieldGuns, handleAddFieldGun, readOnly],
  );

  return (
    <div
      className={`space-y-4 ${className}`}
      data-testid="infantry-field-guns-tab"
    >
      <div className={cs.panel.main}>
        <h3 className={cs.text.sectionTitle}>Field Guns</h3>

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
                className="bg-surface-raised border-border-theme flex flex-wrap items-center gap-3 rounded border px-3 py-2"
              >
                <div className="min-w-48 flex-1">
                  <div className="text-text-theme-primary text-sm font-medium">
                    {gun.name}
                  </div>
                  <div className="text-text-theme-secondary text-xs">
                    Crew {gun.crewCount}
                  </div>
                </div>

                <label className="text-text-theme-secondary flex items-center gap-2 text-xs">
                  Ammo
                  <input
                    type="number"
                    value={gun.ammoRounds}
                    min={0}
                    disabled={readOnly}
                    onChange={(event) => handleFieldGunAmmo(index, event)}
                    className="bg-surface-base border-border-theme text-text-theme-primary w-20 rounded border px-2 py-1 text-sm"
                  />
                </label>

                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => handleRemoveFieldGun(gun)}
                    className="text-xs text-red-400 hover:text-red-300"
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-text-theme-secondary text-xs">
            No field guns assigned.
          </p>
        )}

        {!readOnly && (
          <div className="mt-4">
            <label className={cs.text.label}>Add Field Gun</label>
            <select
              className={cs.select.full}
              defaultValue=""
              disabled={!canUseFieldGuns}
              onChange={handleSelectFieldGun}
            >
              <option value="">Select field gun to add...</option>
              {catalog.map((gun) => (
                <option
                  key={gun.id}
                  value={gun.id}
                  disabled={addedFieldGunIds.has(gun.id)}
                >
                  {gun.name} (crew {gun.crewRequired}, ammo{' '}
                  {gun.defaultAmmoRounds})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    </div>
  );
}

export default InfantryFieldGunsTab;
