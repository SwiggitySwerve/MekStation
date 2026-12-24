/** The parts of the armor tab that the unit types share. */
import React from 'react';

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

/** The points and limits of the design, two in a row; warnings go below. */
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
      <dl className="grid grid-cols-2 gap-2 text-sm">
        {figures.map(({ label, value, tone, testId: figureTestId }) => (
          <div key={label} className="flex flex-wrap gap-x-2">
            <dt className={cs.text.label}>{label}</dt>
            <dd
              className={tone ? figureTones[tone] : cs.text.value}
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
  readOnly,
  testIdPrefix,
}: {
  onAutoAllocate: () => void;
  onMaximize: () => void;
  onClear: () => void;
  canAutoAllocate?: boolean;
  canMaximize?: boolean;
  readOnly: boolean;
  testIdPrefix: string;
}): React.ReactElement {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        size="compact"
        variant="primary"
        onClick={onAutoAllocate}
        disabled={readOnly || !canAutoAllocate}
        data-testid={`${testIdPrefix}-auto-allocate`}
      >
        Auto-Allocate
      </Button>
      <Button
        type="button"
        size="compact"
        variant="primary"
        onClick={onMaximize}
        disabled={readOnly || !canMaximize}
        data-testid={`${testIdPrefix}-maximize`}
      >
        Maximize
      </Button>
      <ClearButton
        onClick={onClear}
        disabled={readOnly}
        data-testid={`${testIdPrefix}-clear`}
      />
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
  /** Not called while the field is empty. */
  onChange: (points: number) => void;
  testIds?: { row?: string; slider?: string; input?: string };
}): React.ReactElement {
  const disabled = readOnly || max === 0;
  const change = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (event.target.value.trim() !== '')
      onChange(event.currentTarget.valueAsNumber);
  };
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
          className="!w-14 text-center"
          suffix={max !== null && `/ ${max}`}
          data-testid={testIds?.input}
        />
      </div>
    </div>
  );
}
