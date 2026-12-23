import React from 'react';

import { InfantryBVWeaponField } from '@/stores/infantryState';
import { TechBase } from '@/types/enums/TechBase';
import { smallUnitEquipmentName } from '@/utils/construction/smallUnitEquipmentName';

import { customizerStyles as cs } from '../styles';
import {
  MOTIVE_OPTIONS,
  type useInfantryIdentityControls,
  type useInfantryPlatoonControls,
  useInfantryWeaponControls,
} from './InfantryBuildTab.logic';

type IdentityControls = ReturnType<typeof useInfantryIdentityControls>;
type PlatoonControls = ReturnType<typeof useInfantryPlatoonControls>;

interface ReadOnlyProps {
  readOnly: boolean;
}

export function InfantryIdentitySection({
  readOnly,
  controls,
}: ReadOnlyProps & {
  controls: IdentityControls;
}): React.ReactElement {
  const chassis = React.useId(),
    model = React.useId(),
    tech = React.useId();
  return (
    <div className={cs.panel.main}>
      <h3 className={cs.text.sectionTitle}>Identity</h3>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div>
          <label htmlFor={chassis} className={cs.text.label}>
            Unit Name
          </label>
          <input
            id={chassis}
            type="text"
            value={controls.chassis}
            onChange={controls.handleChassisChange}
            disabled={readOnly}
            className={cs.input.full}
          />
        </div>
        <div>
          <label htmlFor={model} className={cs.text.label}>
            Variant
          </label>
          <input
            id={model}
            type="text"
            value={controls.model}
            onChange={controls.handleModelChange}
            disabled={readOnly}
            className={cs.input.full}
          />
        </div>
        <div>
          <label htmlFor={tech} className={cs.text.label}>
            Tech Base
          </label>
          <select
            id={tech}
            value={controls.techBase}
            onChange={controls.handleTechBaseChange}
            disabled={readOnly}
            className={cs.select.full}
          >
            <option value={TechBase.INNER_SPHERE}>Inner Sphere</option>
            <option value={TechBase.CLAN}>Clan</option>
          </select>
        </div>
      </div>
    </div>
  );
}

export function InfantryPlatoonConfigurationSection({
  readOnly,
  controls,
}: ReadOnlyProps & {
  controls: PlatoonControls;
}): React.ReactElement {
  const motive = React.useId(),
    squads = React.useId(),
    size = React.useId(),
    sizeRefusal = `${size}-refusal`;
  return (
    <div className={cs.panel.main}>
      <h3 className={cs.text.sectionTitle}>Platoon Configuration</h3>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <div>
          <label htmlFor={motive} className={cs.text.label}>
            Motive Type
          </label>
          <select
            id={motive}
            data-build-field="inf-motive"
            value={controls.infantryMotive}
            onChange={controls.handleMotiveChange}
            disabled={readOnly}
            className={cs.select.full}
          >
            {MOTIVE_OPTIONS.map((motive) => (
              <option key={motive} value={motive}>
                {motive}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={squads} className={cs.text.label}>
            Squads
          </label>
          <input
            id={squads}
            data-build-field="inf-squads"
            type="number"
            value={controls.platoonComposition.squads}
            onChange={controls.handleSquadsChange}
            disabled={readOnly}
            min={1}
            max={10}
            className={cs.input.full}
          />
        </div>
        <div>
          <label htmlFor={size} className={cs.text.label}>
            Troopers / Squad
          </label>
          <input
            id={size}
            data-build-field="inf-troopers-per-squad"
            type="number"
            value={controls.platoonComposition.troopersPerSquad}
            onChange={controls.handleTroopersPerSquadChange}
            disabled={readOnly}
            min={1}
            max={10}
            aria-describedby={
              controls.troopersPerSquadRefusal ? sizeRefusal : undefined
            }
            className={cs.input.full}
          />
          {controls.troopersPerSquadRefusal && (
            <p
              id={sizeRefusal}
              className="text-warning mt-1 text-sm"
              role="alert"
            >
              {controls.troopersPerSquadRefusal}
            </p>
          )}
        </div>
        <div>
          <label className={cs.text.label}>Platoon Strength</label>
          <div className="bg-surface-raised border-border-theme text-text-theme-primary rounded border px-3 py-2 text-sm">
            {controls.platoonStrength} soldiers
          </div>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label className={cs.text.label}>Ground MP</label>
          <div className="bg-surface-raised border-border-theme text-text-theme-primary rounded border px-3 py-2 text-sm">
            {controls.groundMP}
          </div>
        </div>
        <div>
          <label className={cs.text.label}>Jump MP</label>
          <div className="bg-surface-raised border-border-theme text-text-theme-primary rounded border px-3 py-2 text-sm">
            {controls.jumpMP}
          </div>
        </div>
      </div>
    </div>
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
          const id = prefix + kind;
          const bvNoteId = `${id}-bv`;
          const refusalId = `${id}-refusal`;
          const refusal = primary ? undefined : controls.secondaryPickRefusal;
          const countNote = primary ? undefined : controls.secondaryCountNote;
          const bvUnavailable =
            Boolean(value) &&
            controls.bvUnavailableField ===
              (primary
                ? InfantryBVWeaponField.Primary
                : InfantryBVWeaponField.Secondary);
          const describedBy =
            [refusal && refusalId, bvUnavailable && bvNoteId]
              .filter(Boolean)
              .join(' ') || undefined;
          return (
            <div className="min-w-0" key={kind}>
              <label htmlFor={id} className={cs.text.label}>
                {primary ? 'Primary Weapon' : 'Secondary Weapon (Optional)'}
              </label>
              <select
                id={id}
                data-build-field={primary ? 'inf-primary-weapon' : undefined}
                value={value}
                onChange={
                  primary
                    ? controls.handlePrimaryWeaponChange
                    : controls.handleSecondaryWeaponChange
                }
                disabled={readOnly}
                aria-describedby={describedBy}
                className={cs.select.full}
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
                    {controls.canPriceOption(weapon) ? '' : ' (no BV)'}
                  </option>
                ))}
              </select>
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
              {refusal && (
                <p
                  id={refusalId}
                  className="text-warning mt-1 text-sm"
                  role="alert"
                >
                  {refusal}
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
