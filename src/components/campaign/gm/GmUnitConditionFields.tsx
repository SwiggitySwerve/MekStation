/** The form's fields for a unit's armor, structure, ammunition, readiness. */
import React from 'react';

import { Checkbox, Input } from '@/components/ui';
import { UNIT_CONDITION_KINDS } from '@/lib/campaign/repair/unitConditionCorrection';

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

const HEADINGS = {
  armor: 'Armor',
  structure: 'Structure',
  ammo: 'Ammunition',
} as const;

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

export function GmUnitConditionFields({
  condition: { values, ready },
  draft,
  onChange,
}: {
  readonly condition: Condition;
  readonly draft: ConditionDraft;
  readonly onChange: (draft: ConditionDraft) => void;
}): React.ReactElement {
  return (
    <div className="w-full space-y-4" data-testid="gm-ledger-unit-condition">
      {UNIT_CONDITION_KINDS.map((kind) => {
        const fields = values.filter((value) => value.kind === kind);
        return fields.length === 0 ? null : (
          <fieldset key={kind}>
            <legend className="text-text-theme-primary mb-2 text-sm font-semibold">
              {HEADINGS[kind]}
            </legend>
            <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-4 xl:grid-cols-6">
              {fields.map(({ key, label, now, full }) => {
                const id = fieldId(kind, key);
                return (
                  <Input
                    key={key}
                    label={label}
                    variant="compact"
                    inputMode="numeric"
                    description={`of ${full}`}
                    value={draft.texts?.[id] ?? String(now)}
                    onChange={(event) =>
                      onChange({
                        ...draft,
                        texts: { ...draft.texts, [id]: event.target.value },
                      })
                    }
                    data-testid={`gm-ledger-condition-${kind}-${key}`}
                  />
                );
              })}
            </div>
          </fieldset>
        );
      })}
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
