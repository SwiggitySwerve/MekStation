/** The cards, read-only values and messages the unit editors share. */
import React from 'react';

import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { TechBase } from '@/types/enums/TechBase';

import { customizerStyles as cs } from '../styles';

/** A titled card of an editor tab, with an optional action beside the title. */
export function EditorCard({
  title,
  action,
  children,
  className = '',
  'data-testid': testId,
}: {
  title: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  'data-testid'?: string;
}): React.ReactElement {
  return (
    <section className={`${cs.panel.main} ${className}`} data-testid={testId}>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h3 className="text-text-theme-primary text-sm font-semibold tracking-wide">
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A value the design works out: its name above it, and no field around it. */
export function DerivedValue({
  label,
  note,
  children,
  'data-testid': testId,
}: {
  label: React.ReactNode;
  /** Small text behind the value. */
  note?: React.ReactNode;
  children: React.ReactNode;
  'data-testid'?: string;
}): React.ReactElement {
  return (
    <div>
      <div className={cs.text.label}>{label}</div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className={cs.text.value} data-testid={testId}>
          {children}
        </span>
        {note && <span className={cs.text.secondary}>{note}</span>}
      </div>
    </div>
  );
}

/** Everything that is wrong in this card; nothing is drawn without errors. */
export function ErrorList({
  errors,
  'data-testid': testId,
}: {
  errors: readonly string[];
  'data-testid'?: string;
}): React.ReactElement | null {
  if (errors.length === 0) return null;
  return (
    <Notice className="mt-4" data-testid={testId}>
      <ul className="space-y-1">
        {errors.map((error) => (
          <li key={error}>{error}</li>
        ))}
      </ul>
    </Notice>
  );
}

export function ReadOnlyNotice({
  unit,
  className,
}: {
  /** For example "vehicle". */
  unit: string;
  className?: string;
}): React.ReactElement {
  return (
    <Notice tone="info" className={className}>
      This {unit} is in read-only mode. Changes cannot be made.
    </Notice>
  );
}

/** Clears a list or an allocation. */
export function ClearButton({
  children = 'Clear',
  ...props
}: Pick<
  React.ComponentProps<typeof Button>,
  'children' | 'onClick' | 'disabled'
> & { 'data-testid'?: string }): React.ReactElement {
  return (
    <Button type="button" size="compact" variant="danger" {...props}>
      {children}
    </Button>
  );
}

/** Name, model and, where it can change, tech base. */
export function UnitIdentityCard({
  chassis,
  model,
  techBase,
  readOnly,
  onChassisChange,
  onModelChange,
  onTechBaseChange,
}: {
  chassis: string;
  model: string;
  techBase?: TechBase;
  readOnly: boolean;
  onChassisChange: (chassis: string) => void;
  onModelChange: (model: string) => void;
  /** Without it the tech base is not offered. */
  onTechBaseChange?: (techBase: TechBase) => void;
}): React.ReactElement {
  return (
    <EditorCard title="Identity">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Input
          variant="compact"
          label="Chassis"
          value={chassis}
          onChange={(event) => onChassisChange(event.target.value)}
          disabled={readOnly}
        />
        <Input
          variant="compact"
          label="Model"
          value={model}
          onChange={(event) => onModelChange(event.target.value)}
          disabled={readOnly}
        />
        {onTechBaseChange && (
          <Select
            variant="compact"
            label="Tech Base"
            value={techBase}
            onChange={(event) =>
              onTechBaseChange(event.target.value as TechBase)
            }
            disabled={readOnly}
            options={[TechBase.INNER_SPHERE, TechBase.CLAN].map((value) => ({
              value,
              label: value,
            }))}
          />
        )}
      </div>
    </EditorCard>
  );
}
