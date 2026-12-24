import React, { useState } from 'react';

import type { IQuirkCatalogEntry } from '@/utils/gameplay/quirkModifiers';

import { Button } from '@/components/ui/Button';
import { UnitQuirkSummary } from '@/components/units/UnitQuirkSummary';

export const SELECT_CLASS =
  'border-border-theme bg-surface-base text-text-theme-primary min-h-11 w-full min-w-0 rounded border px-2 text-sm';

/** A labelled choice of quirks with its Add button. */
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
  const selected = quirks.find((quirk) => quirk.id === chosen);
  return (
    <div className="min-w-0 space-y-1">
      <label className="text-text-theme-secondary block min-w-0 text-xs">
        {label}
        <select
          className={SELECT_CLASS}
          value={selected?.id ?? ''}
          onChange={(event) => setChosen(event.target.value)}
        >
          <option value="">Choose a quirk</option>
          {quirks.map((quirk) => (
            <option key={quirk.id} value={quirk.id}>
              {quirk.name} ({quirk.isPositive ? 'Good' : 'Bad'})
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <p className="text-text-theme-secondary text-xs">
          {selected.combatEffect}
        </p>
      )}
      <Button
        size="sm"
        variant="secondary"
        className="min-h-11"
        aria-label={`Add ${label}`}
        disabled={!selected}
        onClick={() => {
          if (selected) onAdd(selected.id);
          setChosen('');
        }}
      >
        Add
      </Button>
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
  note,
}: {
  readonly className?: string;
  readonly readOnly: boolean;
  readonly quirks: readonly string[];
  readonly weaponQuirks?: Readonly<Record<string, readonly string[]>>;
  readonly weaponLabel?: (key: string) => string | undefined;
  /** What the unit quirk picker lists. */
  readonly offered: readonly IQuirkCatalogEntry[];
  readonly onAdd: (id: string) => void;
  readonly onRemove: (index: number) => void;
  /** Absent where weapon quirks cannot be removed. */
  readonly onRemoveWeapon?: (key: string, index: number) => void;
  /** Sits beside the unit quirk picker. */
  readonly weaponControls?: React.ReactNode;
  /** Says something about the lists; shown when read-only too. */
  readonly note?: string;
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
      {note || !readOnly ? (
        <>
          {note && (
            <p className="text-text-theme-secondary mt-2 text-xs">{note}</p>
          )}
          {!readOnly && (
            <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
              <QuirkPicker label="Unit Quirk" quirks={offered} onAdd={onAdd} />
              {weaponControls}
            </div>
          )}
        </>
      ) : null}
    </UnitQuirkSummary>
  );
}
