/** Text fields and selects. `Field` is the one frame: label, hint and error. */
import React, { useId } from 'react';

import { CONTROL_HEIGHT } from './controlSize';

type InputAccent = 'amber' | 'cyan';
type InputVariant = 'default' | 'large' | 'compact';

interface FieldTexts {
  label?: string;
  /** One line: under the label, or under a `compact` field. */
  description?: React.ReactNode;
  error?: string;
}

/** For the parts of this folder that stand among the fields. */
export const accentFocusClasses: Record<InputAccent, string> = {
  amber: 'focus:border-accent',
  cyan: 'focus:border-cyan-500',
};

/** A wrong value stays red while its field has the focus. */
const errorClasses =
  '!border-red-500 focus:!shadow-[0_0_0_3px_rgb(239_68_68/0.3)]';

/** `compact` is for dense editors and as high as a button. */
export const variantClasses: Record<InputVariant, string> = {
  default: `px-3 py-0.5 rounded-control ${CONTROL_HEIGHT}`,
  large: 'px-4 py-3 rounded-control min-h-[44px]',
  compact: `px-2 py-1 rounded-control text-sm ${CONTROL_HEIGHT}`,
};

export const controlClasses =
  'w-full bg-surface-raised/50 border border-[var(--field-border,var(--border-default))] hover:border-border-theme-strong disabled:hover:border-[var(--field-border,var(--border-default))] text-text-theme-primary placeholder-text-theme-secondary focus:outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-60';

/** The ids and ARIA links between a control and the texts around it. */
export function useFieldIds(
  { label, description, error }: FieldTexts,
  id: string | undefined,
  describedBy: string | undefined,
): {
  readonly descriptionId: string;
  readonly errorId: string;
  readonly control: Pick<
    React.AriaAttributes & { id?: string },
    'id' | 'aria-describedby' | 'aria-invalid'
  >;
} {
  const generated = useId();
  const controlId = id || (label ? generated : undefined);
  const descriptionId = `${generated}-description`;
  const errorId = `${generated}-error`;
  const links = [
    describedBy,
    description && descriptionId,
    error && errorId,
  ].filter(Boolean);
  return {
    descriptionId,
    errorId,
    control: {
      id: controlId,
      'aria-describedby': links.length ? links.join(' ') : undefined,
      'aria-invalid': error ? true : undefined,
    },
  };
}

export function Field({
  texts: { label, description, error },
  compact,
  ids,
  children,
}: {
  texts: FieldTexts;
  compact: boolean;
  ids: ReturnType<typeof useFieldIds>;
  children: React.ReactNode;
}): React.ReactElement {
  const hint = description && (
    <p
      id={ids.descriptionId}
      className={`text-text-theme-secondary text-xs ${compact ? 'mt-1' : 'mb-2'}`}
    >
      {description}
    </p>
  );
  return (
    <div className="w-full">
      {label && (
        <label
          htmlFor={ids.control.id}
          className="text-text-theme-secondary mb-1 block text-sm"
        >
          {label}
        </label>
      )}
      {!compact && hint}
      {children}
      {compact && hint}
      {error && (
        <p id={ids.errorId} role="alert" className="mt-1 text-sm text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}

interface InputProps extends React.ComponentPropsWithRef<'input'>, FieldTexts {
  accent?: InputAccent;
  variant?: InputVariant;
  /** A unit or limit at the end of the field, for example "t" or "/ 24". */
  suffix?: React.ReactNode;
}

export function Input({
  accent = 'amber',
  variant = 'default',
  label,
  description,
  error,
  suffix,
  className = '',
  id,
  'aria-describedby': describedBy,
  ...props
}: InputProps): React.ReactElement {
  const texts = { label, description, error };
  const ids = useFieldIds(texts, id || props.name, describedBy);
  return (
    <Field texts={texts} ids={ids} compact={variant === 'compact'}>
      {suffix ? (
        // The frame is drawn around both, so a field with a unit is as wide
        // and as high as one without.
        <div
          className={`${controlClasses} focus-within:border-accent rounded-control flex items-center has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 ${error ? errorClasses : ''}`}
        >
          <input
            {...ids.control}
            className={`text-text-theme-primary -my-px min-w-0 flex-1 !border-0 !bg-transparent focus:outline-none disabled:cursor-not-allowed ${variantClasses[variant]} ${className}`}
            {...props}
          />
          <span className="text-text-theme-secondary shrink-0 pr-2 text-xs">
            {suffix}
          </span>
        </div>
      ) : (
        <input
          {...ids.control}
          className={`${controlClasses} ${variantClasses[variant]} ${accentFocusClasses[accent]} ${error ? errorClasses : ''} ${className}`}
          {...props}
        />
      )}
    </Field>
  );
}

interface SelectProps
  extends React.ComponentPropsWithRef<'select'>, FieldTexts {
  accent?: InputAccent;
  variant?: InputVariant;
  /** Or give `<option>`s as children, for groups. */
  options?: ReadonlyArray<{ value: string; label: string; disabled?: boolean }>;
  placeholder?: string;
}

export function Select({
  accent = 'amber',
  variant = 'default',
  label,
  description,
  error,
  options = [],
  placeholder,
  className = '',
  id,
  'aria-describedby': describedBy,
  children,
  ...props
}: SelectProps): React.ReactElement {
  const texts = { label, description, error };
  const ids = useFieldIds(texts, id || props.name, describedBy);
  // The arrow needs its room on the right, so a long choice never runs under it.
  return (
    <Field texts={texts} ids={ids} compact={variant === 'compact'}>
      <select
        {...ids.control}
        className={`${controlClasses} ${variantClasses[variant]} ${accentFocusClasses[accent]} truncate pr-9 ${error ? errorClasses : ''} ${className}`}
        {...props}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option
            key={option.value}
            value={option.value}
            disabled={option.disabled}
          >
            {option.label}
          </option>
        ))}
        {children}
      </select>
    </Field>
  );
}

interface TextareaProps
  extends React.ComponentPropsWithRef<'textarea'>, FieldTexts {
  accent?: InputAccent;
}

export function Textarea({
  accent = 'amber',
  label,
  description,
  error,
  className = '',
  id,
  'aria-describedby': describedBy,
  ...props
}: TextareaProps): React.ReactElement {
  const texts = { label, description, error };
  const ids = useFieldIds(texts, id || props.name, describedBy);
  return (
    <Field texts={texts} ids={ids} compact={false}>
      <textarea
        {...ids.control}
        className={`${controlClasses} ${variantClasses.default} resize-none ${accentFocusClasses[accent]} ${error ? errorClasses : ''} ${className}`}
        {...props}
      />
    </Field>
  );
}
