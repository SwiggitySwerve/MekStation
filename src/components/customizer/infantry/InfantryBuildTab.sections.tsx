import React from 'react';

import { Input, Select } from '@/components/ui/Input';
import { InfantryBVWeaponField } from '@/unit-editor/infantryState';
import { smallUnitEquipmentName } from '@/utils/construction/smallUnitEquipmentName';

import { DerivedValue, EditorCard } from '../shared/EditorParts';
import { customizerStyles as cs } from '../styles';
import {
  MOTIVE_OPTIONS,
  type useInfantryPlatoonControls,
  useInfantryWeaponControls,
} from './InfantryBuildTab.logic';

type PlatoonControls = ReturnType<typeof useInfantryPlatoonControls>;

interface ReadOnlyProps {
  readOnly: boolean;
}

export function InfantryPlatoonConfigurationSection({
  readOnly,
  controls,
}: ReadOnlyProps & {
  controls: PlatoonControls;
}): React.ReactElement {
  return (
    <EditorCard title="Platoon Configuration">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Select
          variant="compact"
          label="Motive Type"
          data-build-field="inf-motive"
          value={controls.infantryMotive}
          onChange={controls.handleMotiveChange}
          disabled={readOnly}
          options={MOTIVE_OPTIONS.map((value) => ({ value, label: value }))}
        />
        <Input
          variant="compact"
          label="Squads"
          data-build-field="inf-squads"
          type="number"
          value={controls.platoonComposition.squads}
          onChange={controls.handleSquadsChange}
          disabled={readOnly}
          min={1}
          max={10}
        />
        <Input
          variant="compact"
          label="Troopers / Squad"
          data-build-field="inf-troopers-per-squad"
          type="number"
          value={controls.platoonComposition.troopersPerSquad}
          onChange={controls.handleTroopersPerSquadChange}
          disabled={readOnly}
          min={1}
          max={10}
          error={controls.troopersPerSquadRefusal}
        />
        <DerivedValue label="Platoon Strength">
          {controls.platoonStrength} soldiers
        </DerivedValue>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <DerivedValue label="Ground MP">{controls.groundMP}</DerivedValue>
        <DerivedValue label="Jump MP">{controls.jumpMP}</DerivedValue>
      </div>
    </EditorCard>
  );
}

export function InfantryWeaponsSection({
  readOnly,
  focus = 'both',
}: ReadOnlyProps & {
  focus?: 'primary' | 'secondary' | 'both';
}): React.ReactElement {
  const controls = useInfantryWeaponControls(readOnly);
  const prefix = React.useId();
  const fields = ['primary', 'secondary'] as const;
  return (
    <div className={cs.panel.main}>
      {focus === 'both' && <h3 className={cs.text.sectionTitle}>Weapons</h3>}
      <div
        className={
          focus === 'both' ? 'grid grid-cols-1 gap-4 md:grid-cols-2' : ''
        }
      >
        {fields.map((kind) => {
          if (focus !== 'both' && focus !== kind) return null;
          const primary = kind === 'primary';
          const name = primary
            ? controls.primaryWeapon
            : controls.secondaryWeapon;
          const selectedId = primary
            ? controls.primaryWeaponId
            : controls.secondaryWeaponId;
          const options = primary
            ? controls.primaryWeaponOptions
            : controls.secondaryWeaponOptions;
          const value = selectedId || name || '';
          const imported =
            value && !options.some((option) => option.id === value);
          const bvNoteId = `${prefix}${kind}-bv`;
          const refusal = primary ? undefined : controls.secondaryPickRefusal;
          const countNote = primary ? undefined : controls.secondaryCountNote;
          const bvUnavailable =
            Boolean(value) &&
            controls.bvUnavailableField ===
              (primary
                ? InfantryBVWeaponField.Primary
                : InfantryBVWeaponField.Secondary);
          return (
            <div className="min-w-0" key={kind}>
              <Select
                variant="compact"
                label={
                  primary ? 'Primary Weapon' : 'Secondary Weapon (Optional)'
                }
                error={refusal}
                data-build-field={primary ? 'inf-primary-weapon' : undefined}
                value={value}
                onChange={
                  primary
                    ? controls.handlePrimaryWeaponChange
                    : controls.handleSecondaryWeaponChange
                }
                disabled={readOnly}
                aria-describedby={bvUnavailable ? bvNoteId : undefined}
              >
                <option disabled={primary} value="">
                  {primary ? 'Select primary weapon…' : 'None'}
                </option>
                {imported && (
                  <option disabled value={value}>
                    {smallUnitEquipmentName(name || value, selectedId)}
                  </option>
                )}
                {options.map((weapon) => (
                  <option key={weapon.id} value={weapon.id}>
                    {weapon.name}
                    {weapon.isHeavy ? ' (Heavy)' : ''}
                  </option>
                ))}
              </Select>
              {!primary && value && (
                <p
                  className="text-text-theme-secondary mt-1 text-sm"
                  role="status"
                >
                  {controls.secondaryWeaponCount} per squad
                </p>
              )}
              {!primary && value && countNote && (
                <p className="text-text-theme-secondary mt-1 text-sm">
                  {countNote}
                </p>
              )}
              {bvUnavailable && (
                <p
                  id={bvNoteId}
                  className="text-warning mt-1 text-sm"
                  role="note"
                >
                  BV unavailable:{' '}
                  {smallUnitEquipmentName(name || value, selectedId)} has no BV
                  for this platoon. Choose a {kind} weapon with BV
                  {primary ? '.' : ' or select None.'}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
