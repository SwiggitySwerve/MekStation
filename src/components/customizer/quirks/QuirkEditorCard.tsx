import React, { useId, useState } from 'react';

import type { IQuirkCatalogEntry } from '@/utils/gameplay/quirkModifiers';

import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Input';
import { UnitQuirkSummary } from '@/components/units/UnitQuirkSummary';
import {
  defaultMountLocations,
  mountLocationsValue,
  obsoleteYearsValue,
  quirkDetailKind,
} from '@/utils/serialization/quirkDetail';

import { QuirkDetailFields } from './QuirkDetailFields';

/**
 * A labelled choice of quirks with its Add button. `onAdd` gets the chosen id,
 * followed by `:detail` for a quirk that carries one.
 */
export function QuirkPicker({
  label,
  quirks,
  onAdd,
}: {
  readonly label: string;
  readonly quirks: readonly IQuirkCatalogEntry[];
  readonly onAdd: (id: string) => void;
}): React.ReactElement {
  const [chosen, setChosen] = useState('');
  const [years, setYears] = useState('');
  const [locations, setLocations] = useState<readonly string[]>([]);
  const [error, setError] = useState<string>();
  const hintId = useId();
  const selected = quirks.find((quirk) => quirk.id === chosen);
  const kind = selected && quirkDetailKind(selected.id);
  const choose = (id: string) => {
    setChosen(id);
    setYears('');
    setLocations(defaultMountLocations(id));
    setError(undefined);
  };
  const add = () => {
    if (!selected) return;
    const detail =
      kind === 'years'
        ? obsoleteYearsValue(years)
        : kind === 'locations'
          ? mountLocationsValue(locations)
          : undefined;
    if (detail && 'error' in detail) return setError(detail.error);
    onAdd(detail ? `${selected.id}:${detail.value}` : selected.id);
    choose('');
  };
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Select
            variant="compact"
            label={label}
            value={selected?.id ?? ''}
            onChange={(event) => choose(event.target.value)}
            placeholder="Choose a quirk"
            options={quirks.map((quirk) => ({
              value: quirk.id,
              label: `${quirk.name} (${quirk.isPositive ? 'Good' : 'Bad'})`,
            }))}
          />
        </div>
        <Button
          type="button"
          aria-label={`Add ${label}`}
          aria-describedby={hintId}
          disabled={!selected}
          onClick={add}
        >
          Add
        </Button>
      </div>
      <p id={hintId} className="text-text-theme-secondary text-xs">
        {selected ? selected.combatEffect : 'Pick one from the list to add it.'}
      </p>
      {kind && (
        <QuirkDetailFields
          kind={kind}
          years={years}
          locations={locations}
          error={error}
          onYears={(next) => {
            setYears(next);
            setError(undefined);
          }}
          onLocations={(next) => {
            setLocations(next);
            setError(undefined);
          }}
        />
      )}
    </div>
  );
}

/** A choice of weapon and, once chosen, its quirk picker. */
export function WeaponQuirkControls({
  weapons,
  offered,
  onAdd,
}: {
  readonly weapons: readonly { readonly id: string; readonly label: string }[];
  readonly offered: (weaponId: string) => readonly IQuirkCatalogEntry[];
  readonly onAdd: (weaponId: string, quirkId: string) => void;
}): React.ReactElement {
  const [weaponId, setWeaponId] = useState('');
  const weapon = weapons.find((one) => one.id === weaponId);
  return (
    <div className="min-w-0 space-y-2">
      <Select
        variant="compact"
        label="Weapon"
        value={weapon?.id ?? ''}
        onChange={(event) => setWeaponId(event.target.value)}
        placeholder="Choose a weapon"
        options={weapons.map(({ id, label }) => ({ value: id, label }))}
      />
      {weapon && (
        <QuirkPicker
          label="Weapon Quirk"
          quirks={offered(weapon.id)}
          onAdd={(id) => onAdd(weapon.id, id)}
        />
      )}
    </div>
  );
}

/**
 * The quirk card of every editor: the design's lists with their Remove buttons
 * and the unit quirk picker, or the lists alone when the editor is read-only.
 */
export function QuirkEditorCard({
  className,
  readOnly,
  quirks,
  weaponQuirks,
  weaponLabel,
  offered,
  onAdd,
  onRemove,
  onRemoveWeapon,
  weaponControls,
}: {
  readonly className?: string;
  readonly readOnly: boolean;
  readonly quirks: readonly string[];
  readonly weaponQuirks?: Readonly<Record<string, readonly string[]>>;
  readonly weaponLabel?: (key: string) => string | undefined;
  /** What the unit quirk picker lists; absent where there is no picker. */
  readonly offered?: readonly IQuirkCatalogEntry[];
  readonly onAdd: (id: string) => void;
  readonly onRemove: (index: number) => void;
  /** Absent where weapon quirks cannot be removed. */
  readonly onRemoveWeapon?: (key: string, index: number) => void;
  /** Sits beside the unit quirk picker. */
  readonly weaponControls?: React.ReactNode;
}): React.ReactElement | null {
  return (
    <UnitQuirkSummary
      className={className}
      quirks={quirks}
      weaponQuirks={weaponQuirks}
      weaponLabel={weaponLabel}
      onRemove={readOnly ? undefined : onRemove}
      onRemoveWeapon={readOnly ? undefined : onRemoveWeapon}
    >
      {readOnly || !offered ? null : (
        <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
          <QuirkPicker label="Unit Quirk" quirks={offered} onAdd={onAdd} />
          {weaponControls}
        </div>
      )}
    </UnitQuirkSummary>
  );
}
