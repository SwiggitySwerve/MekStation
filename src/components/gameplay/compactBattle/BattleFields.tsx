import React from 'react';
import { createPortal } from 'react-dom';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

import {
  BattleAction,
  BattleRow,
  BattleSection,
  BattleWindow,
} from './BattleWindow';
import styles from './BattleWindow.module.css';

/** The number typed, or NaN for an empty field. */
export const whole = (text: string): number =>
  text.trim() === '' ? Number.NaN : Number(text);

interface IField {
  readonly name: string;
  readonly label: string;
  readonly hideLabel?: boolean;
  readonly value: string;
  readonly onEdit: (value: string) => void;
}

/** A short press steps on click. After a hold, consume the release click. */
function Step({
  label,
  up,
  disabled,
  onStep,
}: {
  readonly label: string;
  readonly up: boolean;
  readonly disabled: boolean;
  readonly onStep: () => void;
}): React.ReactElement {
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const repeated = React.useRef(false);
  const latest = React.useRef(onStep);
  React.useLayoutEffect(() => {
    latest.current = onStep;
  });
  const stop = React.useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
  }, []);
  React.useEffect(() => {
    if (disabled) stop();
    window.addEventListener('blur', stop);
    return () => {
      stop();
      window.removeEventListener('blur', stop);
    };
  }, [disabled, stop]);
  return (
    <BattleAction
      label={(up ? 'Increase ' : 'Decrease ') + label}
      data-repeat=""
      icon={up ? 'add' : 'remove'}
      disabled={disabled}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        stop();
        repeated.current = false;
        const repeat = () => {
          repeated.current = true;
          latest.current();
          timer.current = setTimeout(repeat, 110);
        };
        timer.current = setTimeout(repeat, 420);
      }}
      onLostPointerCapture={stop}
      onPointerCancel={stop}
      onPointerUp={stop}
      onClick={(event) => {
        if (!repeated.current || event.detail === 0) onStep();
        repeated.current = false;
      }}
    />
  );
}

/** One correction at a time owns the two step buttons. Flight and other
 * player orders use BattleCount and keep their immediate controls. */
export const CorrectionSteps = React.createContext<{
  readonly open: string | null;
  readonly setOpen: (id: string | null) => void;
} | null>(null);

function Adjustment({
  trigger,
  label,
  id,
  close,
  children,
}: React.PropsWithChildren<{
  readonly trigger: React.RefObject<HTMLButtonElement | null>;
  readonly label: string;
  readonly id: string;
  readonly close: (id: null) => void;
}>): React.ReactElement {
  const bubble = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const opener = trigger.current!;
    const menu = bubble.current!;
    // The native top layer escapes the scroll frame without moving the
    // buttons out of the correction's tab order or its focus boundary.
    menu.showPopover?.();
    const row = opener.getBoundingClientRect();
    // The pencil is on the outer edge opposite the dock. Never open
    // inward across the label or the number, even on a wide screen.
    const first = !!opener.closest('[data-gm-preview-status]');
    const left =
      !first && row.right + menu.offsetWidth + 12 <= window.innerWidth;
    const right = first && row.left >= menu.offsetWidth + 12;
    const edge = left ? 'left' : right ? 'right' : 'bottom';
    menu.dataset.tail = edge;
    menu.style.left =
      (left
        ? row.right + 8
        : right
          ? row.left - menu.offsetWidth - 8
          : Math.max(4, row.right - menu.offsetWidth)) + 'px';
    menu.style.top =
      (edge === 'bottom'
        ? row.top - menu.offsetHeight - 8
        : row.top + (row.height - menu.offsetHeight) / 2) + 'px';
    const dismiss = () => close(null);
    const outside = (event: Event) => {
      if (
        event.target instanceof Node &&
        !menu.contains(event.target) &&
        !opener.contains(event.target)
      )
        dismiss();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      event.preventDefault();
      dismiss();
      opener.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    window.addEventListener('keydown', escape, true);
    window.addEventListener('resize', dismiss);
    document.addEventListener('scroll', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('resize', dismiss);
      document.removeEventListener('scroll', outside, true);
    };
  }, [close, trigger]);
  return (
    <BattleWindow
      at="tools"
      popover="manual"
      ref={bubble}
      id={id}
      className={styles.adjustment}
      role="group"
      aria-label={'Adjust ' + label}
    >
      {children}
    </BattleWindow>
  );
}

export function NumberField({
  name,
  label,
  labelHost,
  value,
  min,
  max,
  hideLabel,
  onEdit,
  before,
  disabled = false,
  describedBy,
  onFinish,
}: IField & {
  /** A choice can label a single value while its options use the full panel. */
  readonly labelHost?: React.Ref<HTMLDivElement>;
  readonly disabled?: boolean;
  readonly describedBy?: string;
  readonly onFinish?: () => void;
  readonly min?: number;
  readonly max?: number;
  readonly before?: string;
}): React.ReactElement {
  const editor = React.useContext(CorrectionSteps);
  const id = React.useId();
  const pencil = React.useRef<HTMLButtonElement>(null);
  const adjusting = editor?.open === id;
  const changed =
    before !== undefined && before !== '' && whole(before) !== whole(value);
  const step = (direction: number) =>
    onEdit(
      String(
        Math.max(
          min ?? -Infinity,
          Math.min(max ?? Infinity, (Number(value) || 0) + direction),
        ),
      ),
    );
  const minus = (
    <Step
      label={label}
      up={false}
      disabled={disabled || (min !== undefined && whole(value) <= min)}
      onStep={() => step(-1)}
    />
  );
  const plus = (
    <Step
      label={label}
      up
      disabled={disabled || (max !== undefined && whole(value) >= max)}
      onStep={() => step(1)}
    />
  );
  return (
    <BattleRow
      className={styles.number}
      data-gm-number={editor ? '' : undefined}
    >
      {labelHost ? (
        <div className={styles.numberChoice} ref={labelHost} />
      ) : (
        !hideLabel && <span>{label}</span>
      )}
      {!editor && minus}
      <input
        type="number"
        data-changed={changed || undefined}
        disabled={disabled}
        aria-describedby={describedBy}
        onBlur={onFinish}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onFinish?.();
        }}
        inputMode={min !== undefined && min >= 0 ? 'numeric' : 'text'}
        step={1}
        min={min}
        max={max}
        aria-label={label}
        value={value}
        onChange={(event) => onEdit(event.target.value)}
        data-testid={'gm-value-' + name}
      />
      {editor ? (
        <>
          <BattleAction
            ref={pencil}
            icon="edit"
            label={'Adjust ' + label}
            data-testid={'gm-adjust-' + name}
            disabled={disabled}
            aria-expanded={adjusting}
            aria-controls={adjusting ? id : undefined}
            onClick={() => editor.setOpen(adjusting ? null : id)}
          />
          {adjusting && (
            <Adjustment
              trigger={pencil}
              id={id}
              label={label}
              close={editor.setOpen}
            >
              {minus}
              {plus}
            </Adjustment>
          )}
        </>
      ) : (
        plus
      )}
    </BattleRow>
  );
}

export const LocationHost = React.createContext<HTMLDivElement | null>(null);

/** Keep choices in the window and return focus to the changed row. */
export function ChoiceField({
  name,
  label,
  value,
  options,
  hideLabel,
  onEdit,
  testId,
  triggerHost,
  triggerIcon,
  triggerLabel,
  openLabel,
  disclosure,
  editOnReselect,
}: IField & {
  /** The displayed default can itself be an action, such as targeting a pod. */
  readonly editOnReselect?: boolean;
  /** A pinned control opens its list among the scrolling fields. */
  readonly triggerHost?: HTMLDivElement | null;
  readonly triggerIcon?: AppIconName;
  readonly triggerLabel?: string;
  /** Replace a long value while its checked row is visible in the list. */
  readonly openLabel?: string;
  /** A form can lend the space below the trigger to the open list. */
  readonly disclosure?: readonly [boolean, (open: boolean) => void];
  readonly options: ReadonlyArray<{
    value: string;
    label: string;
    /** A short reading on the trigger. The picker and tooltip retain the full label. */
    shortLabel?: string;
    turn?: number;
  }>;
  readonly wide?: boolean;
  readonly testId?: string;
}): React.ReactElement {
  const choicesId = React.useId();
  const local = React.useState(false);
  const [open, setOpen] = disclosure ?? local;
  const trigger = React.useRef<HTMLButtonElement>(null);
  const host = React.useContext(LocationHost);
  const inHeading = name === 'location' && host;
  const chosen = options.find((option) => option.value === value);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const render = (option: typeof chosen) => (
    <>
      {option?.turn !== undefined && (
        <AppIcon
          name="arrow-up"
          size="inline"
          style={{ transform: 'rotate(' + option.turn + 'deg)' }}
        />
      )}
      {option?.label}
    </>
  );
  const button = (
    <button
      type="button"
      ref={trigger}
      aria-label={label}
      title={chosen?.label ?? label}
      data-testid={testId ?? 'gm-value-' + name}
      aria-expanded={open}
      aria-controls={open ? choicesId : undefined}
      value={value}
      onClick={() => {
        setOpen(!open);
        if (inHeading || triggerHost)
          trigger.current
            ?.closest('[data-battle-question], [data-correction-form]')
            ?.querySelector('[data-battle-scroll]')
            ?.scrollTo?.(0, 0);
      }}
    >
      {!hideLabel && !inHeading && <span>{triggerLabel ?? label}</span>}
      {triggerIcon ? (
        <AppIcon name={triggerIcon} size="control" />
      ) : (
        <strong>
          {open && openLabel
            ? openLabel
            : (chosen?.shortLabel ?? render(chosen))}
        </strong>
      )}
      <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size="inline" />
    </button>
  );
  return (
    <div
      className={styles.choice}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.stopPropagation();
          event.preventDefault();
          close();
        }
      }}
    >
      {triggerHost
        ? createPortal(
            <div className={styles.choice}>{button}</div>,
            triggerHost,
          )
        : inHeading
          ? createPortal(button, inHeading)
          : button}
      {open && (
        <BattleSection
          id={choicesId}
          role="group"
          aria-label={label + ' choices'}
        >
          {options.map((option) => (
            <button
              type="button"
              key={option.value}
              value={option.value}
              aria-pressed={option.value === value}
              onClick={() => {
                if (option.value !== value || editOnReselect)
                  onEdit(option.value);
                close();
              }}
            >
              {option.value === value && <AppIcon name="check" size="inline" />}
              {render(option)}
            </button>
          ))}
        </BattleSection>
      )}
    </div>
  );
}

export function BattleCheck({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  readonly label: string;
  readonly description?: React.ReactNode;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly onChange: (value: boolean) => void;
}): React.ReactElement {
  const id = React.useId();
  return (
    <label className="flex min-h-11 items-center gap-2 py-1 text-sm">
      <input
        type="checkbox"
        aria-label={label}
        aria-describedby={description ? id : undefined}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        {label}
        {description && (
          <small id={id} className="block text-xs">
            {description}
          </small>
        )}
      </span>
    </label>
  );
}

export function BattleSelect({
  label,
  hideLabel = false,
  options,
  ...props
}: React.ComponentPropsWithoutRef<'select'> & {
  readonly label: string;
  readonly hideLabel?: boolean;
  readonly options: readonly { value: string; label: string }[];
}): React.ReactElement {
  return (
    <label className="flex min-h-11 w-full min-w-0 items-center gap-2 text-sm">
      {!hideLabel && <span className="shrink-0">{label}</span>}
      <select
        aria-label={label}
        className="min-h-11 min-w-0 flex-1 truncate bg-transparent text-right"
        {...props}
      >
        {options.map((option) => (
          <option value={option.value} key={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function BattleCount({
  label,
  min,
  max,
  value,
  onChange,
  hideLabel,
  disabled,
  describedBy,
}: {
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly value: number;
  readonly onChange: (count: number) => void;
  readonly hideLabel?: boolean;
  readonly disabled?: boolean;
  readonly describedBy?: string;
}): React.ReactElement {
  // Let a player clear the number and type several digits. Only valid
  // counts reach the order, even while a prefix is outside its range.
  const [draft, setDraft] = React.useState<string | null>(null);
  return (
    <NumberField
      name={React.useId()}
      label={label}
      hideLabel={hideLabel}
      disabled={disabled}
      describedBy={describedBy}
      min={min}
      max={max}
      value={draft ?? String(value)}
      onFinish={() => {
        if (draft === null) return;
        const count = whole(draft);
        if (Number.isFinite(count))
          onChange(Math.min(max, Math.max(min, Math.round(count))));
        setDraft(null);
      }}
      onEdit={(text) => {
        const count = whole(text);
        const valid = Number.isInteger(count) && count >= min && count <= max;
        setDraft(valid ? null : text);
        if (valid) onChange(count);
      }}
    />
  );
}
