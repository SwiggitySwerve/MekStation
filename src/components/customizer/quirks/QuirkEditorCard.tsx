import React, { useId, useState } from 'react';

import type { IQuirkCatalogEntry } from '@/utils/gameplay/quirkModifiers';

import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Input';
import { UnitQuirkSummary } from '@/components/units/UnitQuirkSummary';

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
  const hintId = useId();
  const selected = quirks.find((quirk) => quirk.id === chosen);
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Select
            variant="compact"
            label={label}
            value={selected?.id ?? ''}
            onChange={(event) => setChosen(event.target.value)}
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
          onClick={() => {
            if (selected) onAdd(selected.id);
            setChosen('');
          }}
        >
          Add
        </Button>
      </div>
      <p id={hintId} className="text-text-theme-secondary text-xs">
        {selected ? selected.combatEffect : 'Pick one from the list to add it.'}
      </p>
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
