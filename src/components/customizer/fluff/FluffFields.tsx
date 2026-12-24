/**
 * Fluff form primitives
 *
 * Shared field pieces for the Fluff tab cards: label, auto-growing textarea,
 * plain text field, and the name + value row used by the Manufacturing card.
 */

import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

import { customizerStyles as cs } from '@/components/customizer/styles';
import { AppIcon } from '@/components/ui/AppIcon';
import { Input, Textarea } from '@/components/ui/Input';

/** Stable DOM id for a field name or label. */
export function fieldId(name: string): string {
  return `fluff-${name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`;
}

/**
 * System names arrive as data keys (often all caps, e.g. "CHASSIS"). Show
 * them as ordinary field labels; the stored key is never changed. Short
 * all-caps tokens (ECM, CASE) stay as acronyms.
 */
export function formatSystemLabel(system: string): string {
  if (system !== system.toUpperCase()) return system;
  return system
    .split(' ')
    .map((word) =>
      word.length <= 3 ? word : word.charAt(0) + word.slice(1).toLowerCase(),
    )
    .join(' ');
}

const DISABLED_FIELD = 'disabled:cursor-not-allowed disabled:opacity-60';

const OPTIONAL_TAG = 'text-text-theme-muted text-sm';

/**
 * Field label with a muted "(Optional)" tag while an optional field is empty,
 * the same marker the Overview form uses.
 * `section` uses the small-caps section-label style the rest of the
 * customizer uses for sub-section headings.
 */
export function FieldLabel({
  htmlFor,
  label,
  showOptional,
  variant = 'plain',
}: {
  htmlFor: string;
  label: string;
  showOptional: boolean;
  variant?: 'plain' | 'section';
}): React.ReactElement {
  return (
    <div className="mb-1.5 flex items-baseline gap-2">
      <label
        className={variant === 'section' ? cs.text.subsection : cs.text.label}
        htmlFor={htmlFor}
      >
        {label}
      </label>
      {showOptional && <span className={OPTIONAL_TAG}>(Optional)</span>}
    </div>
  );
}

/**
 * Textarea that always grows to show its full content, so what you see is
 * what you edit. The caller's min-height sets the three-line minimum. It
 * measures again after edits and width changes (re-wrapping).
 */
export function AutoSizeTextarea({
  className = '',
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>): React.ReactElement {
  const ref = useRef<HTMLTextAreaElement>(null);

  const resize = useCallback((): void => {
    const textarea = ref.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    // scrollHeight leaves out the border, which the set height includes.
    const border = textarea.offsetHeight - textarea.clientHeight;
    textarea.style.height = `${textarea.scrollHeight + border}px`;
  }, []);

  useLayoutEffect(resize, [props.value, resize]);

  useEffect(() => {
    const textarea = ref.current;
    if (!textarea || typeof ResizeObserver === 'undefined') return undefined;
    let width = textarea.clientWidth;
    const observer = new ResizeObserver(() => {
      if (textarea.clientWidth === width) return;
      width = textarea.clientWidth;
      resize();
    });
    observer.observe(textarea);
    return () => observer.disconnect();
  }, [resize]);

  return (
    <Textarea
      ref={ref}
      {...props}
      className={`block overflow-y-hidden ${DISABLED_FIELD} ${className}`}
    />
  );
}

/**
 * The side-label grid every right-column field uses (Combat Role, the
 * Manufacturing rows and the new-system rows): label left, control right.
 */
export const SIDE_LABEL_ROW =
  'grid grid-cols-[minmax(5.5rem,7.5rem)_minmax(0,1fr)] items-center gap-x-3';

/**
 * Remove button for a row. On fine hover pointers it stays invisible until
 * the row is hovered or holds focus; on coarse pointers it is always visible.
 * It keeps its 44px target and sits inside the input's trailing edge.
 */
const REMOVE_BUTTON = [
  'text-text-theme-muted focus-visible:text-text-theme-primary focus-visible:ring-accent',
  'absolute top-0 right-0 flex h-11 w-11 items-center justify-center rounded-r transition-[opacity,color,background-color]',
  'hover:bg-red-950 hover:text-white focus-visible:ring-2 focus-visible:ring-inset focus-visible:outline-none',
  '[@media(hover:hover)_and_(pointer:fine)]:opacity-0',
  '[@media(hover:hover)_and_(pointer:fine)]:group-focus-within/row:opacity-100',
  '[@media(hover:hover)_and_(pointer:fine)]:group-hover/row:opacity-100',
].join(' ');

/** One "name | value" row of the Manufacturing list. */
export function NameValueRow({
  id,
  label,
  optional = false,
  placeholder,
  value,
  disabled,
  onChange,
  onRemove,
  removeLabel,
  removeTitle,
}: {
  id: string;
  label: string;
  /** Show an "(Optional)" tag while the value is empty. */
  optional?: boolean;
  placeholder?: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
  onRemove?: () => void;
  removeLabel?: string;
  removeTitle?: string;
}): React.ReactElement {
  const showOptional = optional && !disabled && value === '';
  return (
    <div className={`group/row ${SIDE_LABEL_ROW}`}>
      <div className="min-w-0">
        <label htmlFor={id} className={`${cs.text.label} break-words`}>
          {label}
        </label>
        {showOptional && (
          <span className={`${OPTIONAL_TAG} block`}>(Optional)</span>
        )}
      </div>
      <div className="relative min-w-0">
        <Input
          variant="compact"
          id={id}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className={`placeholder:text-text-theme-muted scroll-mt-20 ${onRemove ? 'pr-11' : ''} ${DISABLED_FIELD}`}
        />
        {onRemove && (
          <button
            type="button"
            aria-label={removeLabel}
            title={removeTitle}
            onClick={onRemove}
            className={REMOVE_BUTTON}
          >
            <AppIcon name="trash" size="inline" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
