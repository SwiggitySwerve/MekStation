/** The cards, read-only values and messages the unit editors share. */
import React, { useId } from 'react';

import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { CONTROL_HEIGHT } from '@/components/ui/controlSize';
import { Notice } from '@/components/ui/Notice';
import { Stepper } from '@/components/ui/Stepper';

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
        <h3 className={cs.text.cardTitle}>{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/**
 * The fields of a card. Every card of every tab uses these columns, so fields
 * are equally wide and stand under each other; a phone gets one column.
 */
export function FieldGrid({
  children,
  valuesOnly = false,
}: {
  children: React.ReactNode;
  /** Values without fields need less room: a phone gets two columns. */
  valuesOnly?: boolean;
}): React.ReactElement {
  return (
    <div
      className={`grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] items-start gap-4 ${valuesOnly ? 'max-sm:grid-cols-2' : ''}`}
    >
      {children}
    </div>
  );
}

/** A checkbox among the fields of a `FieldGrid`, level with the controls beside it. */
export function CheckField({
  className = '',
  ...props
}: React.ComponentProps<typeof Checkbox>): React.ReactElement {
  return (
    <div className={`flex items-center sm:mt-6 ${CONTROL_HEIGHT} ${className}`}>
      <Checkbox {...props} />
    </div>
  );
}

/** A count (MP, troopers, heat sinks, ...): a stepper with its name above it. */
export function CountField({
  label,
  note,
  error,
  onChange,
  inputProps,
  noteTestId,
  errorTestId,
  ...stepper
}: Pick<
  React.ComponentProps<typeof Stepper>,
  'value' | 'min' | 'max' | 'disabled' | 'testIds' | 'inputProps' | 'id'
> & {
  label: string;
  /** Small text under the field: its limit, or what follows from it. */
  note?: React.ReactNode;
  /** What is wrong; stands in place of the note. */
  error?: React.ReactNode;
  /** Gets the number from the buttons and from typing. */
  onChange: (next: number) => void;
  noteTestId?: string;
  errorTestId?: string;
}): React.ReactElement {
  const generated = useId();
  const id = stepper.id ?? generated;
  const textId = `${id}-text`;
  return (
    <div>
      <label htmlFor={id} className={`${cs.text.label} mb-1 block`}>
        {label}
      </label>
      <Stepper
        {...stepper}
        id={id}
        label={label}
        className="w-full"
        onChange={onChange}
        onInput={(raw) => onChange(Number(raw))}
        describedBy={error || note ? textId : undefined}
        inputProps={{ ...inputProps, 'aria-invalid': error ? true : undefined }}
      />
      {error ? (
        <p
          id={textId}
          role="alert"
          className="mt-1 text-sm text-red-400"
          data-testid={errorTestId}
        >
          {error}
        </p>
      ) : (
        note && (
          <p
            id={textId}
            className={`${cs.text.secondary} mt-1`}
            data-testid={noteTestId}
          >
            {note}
          </p>
        )
      )}
    </div>
  );
}

/** Says where the values of this card are changed: every choice has one place. */
export function SetOnTab({ tab }: { tab: string }): React.ReactElement {
  return <span className={cs.text.secondary}>Set on the {tab} tab</span>;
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
      <div className="mt-1 flex flex-wrap items-center gap-x-2 sm:min-h-8">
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
    <Button type="button" variant="danger" {...props}>
      {children}
    </Button>
  );
}
