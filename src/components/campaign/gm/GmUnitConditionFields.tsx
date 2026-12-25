/** The form's fields for a unit's armor, structure, ammunition, readiness. */
import React from 'react';

import { Checkbox, Input } from '@/components/ui';
import { unitLocationDisplayLabel } from '@/lib/campaign/repair/repairLabels';
import {
  type IUnitConditionValue,
  UNIT_CONDITION_KINDS,
} from '@/lib/campaign/repair/unitConditionCorrection';

import type {
  GmUnitCondition,
  IGmFixTarget,
} from './GmCampaignBaseFixCommands';

type Condition = NonNullable<IGmFixTarget['condition']>;

/** What the GM typed, by value; a field without an entry shows the record. */
export interface ConditionDraft {
  readonly texts?: Readonly<Record<string, string>>;
  readonly setReady?: boolean;
}

const fieldId = (kind: string, key: string): string => `${kind}:${key}`;

/** The typed values. An empty field is no number, so the preview refuses it. */
export function conditionOf(
  { texts = {}, setReady }: ConditionDraft,
  { values, ready }: Condition,
): GmUnitCondition {
  const typed = (kind: (typeof UNIT_CONDITION_KINDS)[number]) =>
    Object.fromEntries(
      values.flatMap((value) => {
        const text = texts[fieldId(value.kind, value.key)];
        return value.kind !== kind || text === undefined
          ? []
          : [[value.key, text.trim() ? Number(text) : NaN]];
      }),
    );
  return {
    armor: typed('armor'),
    structure: typed('structure'),
    ammo: typed('ammo'),
    setReady: !ready && setReady,
  };
}

/** Under the heading of its location a field needs no place. */
function fieldLabel({ kind, key, label, place }: IUnitConditionValue): string {
  if (kind === 'structure') return 'Structure';
  if (kind === 'ammo') return label;
  return key === place ? 'Armor' : 'Rear Armor';
}

export function GmUnitConditionFields({
  condition: { values, ready },
  draft,
  onChange,
}: {
  readonly condition: Condition;
  readonly draft: ConditionDraft;
  readonly onChange: (draft: ConditionDraft) => void;
}): React.ReactElement {
  const places = Array.from(new Set(values.map(({ place }) => place)));
  return (
    <div className="w-full space-y-4" data-testid="gm-ledger-unit-condition">
      <div className="grid gap-x-6 gap-y-4 md:grid-cols-2 xl:grid-cols-4">
        {places.map((place) => (
          <fieldset
            key={place}
            className={place ? undefined : 'md:col-span-2 xl:col-span-4'}
          >
            <legend className="text-text-theme-primary mb-1 text-sm font-semibold">
              {place ? unitLocationDisplayLabel(place) : 'Ammunition'}
            </legend>
            <div
              className={
                place
                  ? 'grid grid-cols-3 gap-2'
                  : 'grid grid-cols-2 items-end gap-3 md:grid-cols-4 xl:grid-cols-6'
              }
            >
              {values
                .filter((value) => value.place === place)
                .map((value) => {
                  const id = fieldId(value.kind, value.key);
                  return (
                    <Input
                      key={id}
                      label={fieldLabel(value)}
                      aria-label={value.label}
                      title={`of ${value.full}`}
                      variant="compact"
                      inputMode="numeric"
                      suffix={`/ ${value.full}`}
                      value={draft.texts?.[id] ?? String(value.now)}
                      onChange={(event) =>
                        onChange({
                          ...draft,
                          texts: { ...draft.texts, [id]: event.target.value },
                        })
                      }
                      data-testid={`gm-ledger-condition-${value.kind}-${value.key}`}
                    />
                  );
                })}
            </div>
          </fieldset>
        ))}
      </div>
      {values.length === 0 ? (
        <p className="text-text-theme-secondary text-sm">
          The full values of this unit are not known, so only its readiness can
          be set.
        </p>
      ) : null}
      {ready ? null : (
        <Checkbox
          label="Set Ready For Battle"
          description="Without this the unit still cannot fight, whatever its values are."
          checked={draft.setReady ?? false}
          onChange={(setReady) => onChange({ ...draft, setReady })}
          data-testid="gm-ledger-set-ready"
        />
      )}
    </div>
  );
}
