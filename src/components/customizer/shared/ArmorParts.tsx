/** The parts of the armor tab that the unit types share. */
import React, { useId } from 'react';

import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

import { customizerStyles as cs } from '../styles';
import { ClearButton } from './EditorParts';

/** Armor weight with the most that is useful behind it. */
export function ArmorMassField({
  maxDisplay,
  testIdPrefix,
  ...input
}: Omit<React.ComponentProps<typeof Input>, 'suffix' | 'variant' | 'type'> & {
  maxDisplay: string;
  /** For example "vehicle-armor". */
  testIdPrefix: string;
}): React.ReactElement {
  return (
    <Input
      {...input}
      type="number"
      variant="compact"
      min={0}
      data-testid={`${testIdPrefix}-tonnage-input`}
      suffix={
        <span data-testid={`${testIdPrefix}-max-tonnage`}>
          / {maxDisplay} max
        </span>
      }
    />
  );
}

export interface ArmorFigure {
  readonly label: string;
  readonly value: React.ReactNode;
  readonly tone?: 'error' | 'warning';
  readonly testId?: string;
}

const figureTones = {
  error: cs.text.valueNegative,
  warning: cs.text.valueWarning,
};

/** Points left to place: red when too many are placed, amber when some are left. */
export function unallocatedTone(
  points: number,
  known: boolean,
): ArmorFigure['tone'] {
  if (!known || points === 0) return undefined;
  return points < 0 ? 'error' : 'warning';
}

/** The points and limits of the design, one name and number per line; warnings go below. */
export function ArmorFigures({
  figures,
  children,
  'data-testid': testId,
}: {
  figures: readonly ArmorFigure[];
  children?: React.ReactNode;
  'data-testid'?: string;
}): React.ReactElement {
  return (
    <div className={`${cs.panel.summary} mb-4`} data-testid={testId}>
      <dl className="grid gap-1 text-sm">
        {figures.map(({ label, value, tone, testId: figureTestId }) => (
          <div key={label} className="flex justify-between gap-2">
            <dt className={cs.text.label}>{label}</dt>
            <dd
              className={`text-right tabular-nums ${tone ? figureTones[tone] : cs.text.value}`}
              data-testid={figureTestId}
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {children}
    </div>
  );
}

export function ArmorActions({
  onAutoAllocate,
  onMaximize,
  onClear,
  canAutoAllocate = true,
  canMaximize = true,
  offReason,
  readOnly,
  testIds,
}: {
  onAutoAllocate: () => void;
  onMaximize: () => void;
  onClear: () => void;
  canAutoAllocate?: boolean;
  canMaximize?: boolean;
  /** Why Auto-Allocate is off: a sentence to show, or the id of a visible one. */
  offReason?: { text: string } | { id: string };
  readOnly: boolean;
  testIds?: { autoAllocate?: string; maximize?: string; clear?: string };
}): React.ReactElement {
  const noteId = useId();
  const off = !readOnly && !canAutoAllocate ? offReason : undefined;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        onClick={onAutoAllocate}
        disabled={readOnly || !canAutoAllocate}
        aria-describedby={off && ('id' in off ? off.id : noteId)}
        data-testid={testIds?.autoAllocate}
      >
        Auto-Allocate
      </Button>
      <Button
        type="button"
        onClick={onMaximize}
        disabled={readOnly || !canMaximize}
        data-testid={testIds?.maximize}
      >
        Maximize
      </Button>
      <ClearButton
        onClick={onClear}
        disabled={readOnly}
        data-testid={testIds?.clear}
      />
      {off && 'text' in off && (
        <p id={noteId} className={cs.text.label}>
          {off.text}
        </p>
      )}
    </div>
  );
}

/** One location: a slider where the scale has an end, and the number. */
export function ArmorLocationRow({
  label,
  value,
  max,
  sliderMax = max,
  readOnly,
  onChange,
  testIds,
}: {
  label: string;
  value: number;
  /** null: the rules set no limit for this location. */
  max: number | null;
  /** The end of the slider when it is not `max`; null leaves it out. */
  sliderMax?: number | null;
  readOnly: boolean;
  /** Gets NaN while the field is empty. */
  onChange: (points: number) => void;
  testIds?: { row?: string; slider?: string; input?: string };
}): React.ReactElement {
  const disabled = readOnly || max === 0;
  const change = (event: React.ChangeEvent<HTMLInputElement>) =>
    onChange(event.currentTarget.valueAsNumber);
  return (
    <div className="flex min-w-0 items-center gap-2" data-testid={testIds?.row}>
      <span className={`${cs.text.label} w-24 shrink-0`}>{label}</span>
      {sliderMax !== null && (
        <input
          type="range"
          aria-label={`${label} armor slider`}
          value={value}
          onChange={change}
          min={0}
          max={sliderMax}
          disabled={disabled}
          className="min-w-0 flex-1"
          data-testid={testIds?.slider}
        />
      )}
      <div className="shrink-0">
        <Input
          type="number"
          variant="compact"
          aria-label={`${label} armor allocation`}
          value={value}
          onChange={change}
          min={0}
          max={max ?? undefined}
          disabled={disabled}
          className={`text-center max-md:min-h-11 ${max === null ? '!w-20' : '!w-14'}`}
          suffix={max !== null && `/ ${max}`}
          data-testid={testIds?.input}
        />
      </div>
    </div>
  );
}
