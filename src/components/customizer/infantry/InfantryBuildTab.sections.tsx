import React from 'react';

import { Select } from '@/components/ui/Input';
import { InfantryBVWeaponField } from '@/unit-editor/infantryState';
import { smallUnitEquipmentName } from '@/utils/construction/smallUnitEquipmentName';

import {
  CountField,
  DerivedValue,
  EditorCard,
  FieldGrid,
} from '../shared/EditorParts';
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

/** Why the MP are lower than the motive type gives. */
function supportWeaponNote(cost: number, immobile = false): string | undefined {
  if (cost === 0) return undefined;
  const note = `Support weapons cost ${cost} MP.`;
  // MegaMek 48fcb2f64, MoveStep.java:2580.
  return immobile ? `${note} The platoon can still walk 1 hex a turn.` : note;
}

export function InfantryPlatoonConfigurationSection({
  readOnly,
  controls,
}: ReadOnlyProps & {
  controls: PlatoonControls;
}): React.ReactElement {
  const { groundMP, jumpMP, umuMP, supportWeaponCost } = controls.movement;
  return (
    <EditorCard title="Platoon Configuration">
      <FieldGrid>
        <Select
          variant="compact"
          label="Motive Type"
          data-build-field="inf-motive"
          value={controls.infantryMotive}
          onChange={controls.handleMotiveChange}
          disabled={readOnly}
          options={MOTIVE_OPTIONS.map((value) => ({ value, label: value }))}
        />
        <CountField
          label="Squads"
          value={controls.platoonComposition.squads}
          onChange={controls.handleSquadsChange}
          disabled={readOnly}
          min={1}
          max={10}
          inputProps={{ 'data-build-field': 'inf-squads' }}
        />
        <CountField
          label="Troopers / Squad"
          value={controls.platoonComposition.troopersPerSquad}
          onChange={controls.handleTroopersPerSquadChange}
          disabled={readOnly}
          min={1}
          max={10}
          error={controls.troopersPerSquadRefusal}
          inputProps={{ 'data-build-field': 'inf-troopers-per-squad' }}
        />
        <DerivedValue
          label="Ground MP"
          note={supportWeaponNote(
            supportWeaponCost.groundMP,
            groundMP === 0 && jumpMP === 0 && umuMP === 0,
          )}
        >
          {groundMP}
        </DerivedValue>
        <DerivedValue
          label="Jump MP"
          note={supportWeaponNote(supportWeaponCost.jumpMP)}
        >
          {jumpMP}
        </DerivedValue>
      </FieldGrid>
    </EditorCard>
  );
}

export function InfantryWeaponsSection({
  readOnly,
  focus,
}: ReadOnlyProps & {
  focus: 'primary' | 'secondary';
}): React.ReactElement {
  const controls = useInfantryWeaponControls(readOnly);
  const prefix = React.useId();
  const fields = ['primary', 'secondary'] as const;
  return (
    <div className={cs.panel.main}>
      <FieldGrid>
        {fields.map((kind) => {
          if (focus !== kind) return null;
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
      </FieldGrid>
    </div>
  );
}
