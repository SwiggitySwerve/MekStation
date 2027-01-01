/**
 * A select whose list can say why an entry is off, which the browser's own
 * cannot. An entry with a reason stays in the list, takes the marker of the
 * arrow keys and does nothing when pressed.
 */
import React, { useId, useLayoutEffect, useRef, useState } from 'react';

import { AppIcon } from './AppIcon';
import {
  accentFocusClasses,
  controlClasses,
  Field,
  useFieldIds,
  variantClasses,
} from './Input';

export interface IReasonOption {
  readonly value: string;
  readonly label: string;
  /** One sentence: the entry cannot be chosen. */
  readonly reason?: string;
}

interface IReasonSelectProps {
  readonly label: string;
  readonly options: readonly IReasonOption[];
  /** The chosen entry. */
  readonly value: string;
  /** What the closed field reads, where that is not the entry's label. */
  readonly shown?: string;
  /** A small word after it, and the sentence that explains it in the list. */
  readonly note?: { readonly word: string; readonly text: string };
  readonly disabled?: boolean;
  readonly onChange: (value: string) => void;
}

const GAP = 4;

/** Where the list opens, and how high it may be there. */
export interface IListPlace {
  readonly above: boolean;
  readonly toLeft: boolean;
  readonly height: number;
}

/**
 * Below the field where the whole list fits, else on the side with more room,
 * in the part of the page that is in view and over no bar marked
 * `data-menu-avoid`.
 */
export function placeOfList(
  field: HTMLElement,
  wanted: { readonly width: number; readonly height: number },
): IListPlace {
  const at = field.getBoundingClientRect();
  const main = (
    field.closest('main') ?? document.documentElement
  ).getBoundingClientRect();
  let top = Math.max(0, main.top);
  let bottom = Math.min(window.innerHeight, main.bottom);
  for (const bar of Array.from(
    document.querySelectorAll('[data-menu-avoid]'),
  )) {
    const box = bar.getBoundingClientRect();
    if (box.height === 0 || box.right <= at.left || box.left >= at.right)
      continue;
    if (box.top >= at.bottom) bottom = Math.min(bottom, box.top);
    if (box.bottom <= at.top) top = Math.max(top, box.bottom);
  }
  const below = bottom - at.bottom - 2 * GAP;
  const over = at.top - top - 2 * GAP;
  const above = wanted.height > below && over > below;
  return {
    above,
    toLeft: at.left + wanted.width > Math.min(window.innerWidth, main.right),
    height: Math.max(0, above ? over : below),
  };
}

export function ReasonSelect({
  label,
  options,
  value,
  shown,
  note,
  disabled,
  onChange,
}: IReasonSelectProps): React.ReactElement {
  const id = useId();
  const noteId = `${id}-note`;
  const optionId = (at: number) => `${id}-${at}`;
  const ids = useFieldIds({ label }, undefined, note && noteId);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<IListPlace>();
  const field = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });

  useLayoutEffect(() => {
    if (!open || !field.current || !popup.current) return;
    const { offsetWidth: width, scrollHeight: height } = popup.current;
    setPlace(placeOfList(field.current, { width, height }));
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !place) return;
    // Only the list scrolls, never the page.
    const list = popup.current;
    const entry = list?.querySelector<HTMLElement>('[data-active]');
    if (!list || !entry) return;
    const { offsetTop, offsetHeight } = entry;
    if (offsetTop < list.scrollTop) list.scrollTop = offsetTop;
    else if (offsetTop + offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = offsetTop + offsetHeight - list.clientHeight;
  }, [open, place, active]);

  const chosen = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const show = () => {
    setPlace(undefined);
    setActive(chosen);
    setOpen(true);
  };
  const choose = (option: IReasonOption | undefined) => {
    if (!option || option.reason) return;
    setOpen(false);
    if (option.value !== value) onChange(option.value);
  };
  /** The next entry that begins with the letters typed in a row. */
  const find = (letter: string) => {
    const now = Date.now();
    const { text, at } = typed.current;
    typed.current = {
      text: (now - at < 700 ? text : '') + letter.toLowerCase(),
      at: now,
    };
    const wanted = typed.current.text;
    const from = wanted.length > 1 ? active : active + 1;
    const order = options.map((_, i) => (from + i) % options.length);
    const found = order.find((i) =>
      options[i]!.label.toLowerCase().startsWith(wanted),
    );
    if (found !== undefined) setActive(found);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const { key } = event;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!open) {
      if (!['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) return;
      event.preventDefault();
      show();
      return;
    }
    const last = options.length - 1;
    const to = {
      ArrowDown: Math.min(last, active + 1),
      ArrowUp: Math.max(0, active - 1),
      Home: 0,
      End: last,
    }[key];
    if (to !== undefined) setActive(to);
    else if (key === 'Enter' || key === ' ') choose(options[active]);
    else if (key === 'Escape') {
      // Only the list closes, not a dialog round it.
      event.stopPropagation();
      setOpen(false);
    } else if (key.length === 1) find(key);
    else return;
    event.preventDefault();
  };

  return (
    <Field texts={{ label }} ids={ids} compact={false}>
      <div className="relative">
        <button
          ref={field}
          {...ids.control}
          type="button"
          role="combobox"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? `${id}-list` : undefined}
          aria-activedescendant={open ? optionId(active) : undefined}
          data-value={value}
          onClick={() => {
            // Safari gives a pressed button no focus.
            field.current?.focus();
            if (open) setOpen(false);
            else show();
          }}
          onKeyDown={onKeyDown}
          onBlur={() => setOpen(false)}
          className={`${controlClasses} ${variantClasses.default} ${accentFocusClasses.amber} focus-visible:ring-accent/30 flex items-center gap-2 !pr-2 text-left text-sm font-normal focus-visible:ring-2`}
        >
          {/* In a narrow field the word goes under the value. */}
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span className="max-w-full truncate">
              {shown ?? options[chosen]?.label}
            </span>
            {note && (
              <span className="text-text-theme-secondary text-xs">
                {note.word}
              </span>
            )}
          </span>
          <AppIcon name="chevron-down" size="inline" className="ml-auto" />
        </button>
        {note && (
          <span id={noteId} className="sr-only">
            {note.text}
          </span>
        )}
        {open && (
          <div
            ref={popup}
            style={{ maxHeight: place?.height }}
            className={`border-edge-box bg-surface-raised rounded-control absolute z-30 w-max max-w-[min(20rem,calc(100vw-2rem))] min-w-full overflow-y-auto border py-1 text-sm shadow-xl ${place?.above ? 'bottom-full mb-1' : 'top-full mt-1'} ${place?.toLeft ? 'right-0' : 'left-0'} ${place ? '' : 'invisible'}`}
          >
            {note && (
              <p
                aria-hidden="true"
                className="text-text-theme-secondary border-edge-box mb-1 border-b px-3 pt-1 pb-2 text-xs"
              >
                {note.text}
              </p>
            )}
            <ul id={`${id}-list`} role="listbox" aria-label={label}>
              {options.map((option, at) => (
                // The field keeps the focus and takes the keys.
                // eslint-disable-next-line jsx-a11y/click-events-have-key-events
                <li
                  key={option.value}
                  id={optionId(at)}
                  role="option"
                  aria-selected={at === chosen}
                  aria-disabled={option.reason ? true : undefined}
                  aria-label={
                    option.reason && `${option.label}. ${option.reason}`
                  }
                  data-active={at === active || undefined}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActive(at)}
                  onClick={() => {
                    setActive(at);
                    choose(option);
                  }}
                  className={`flex min-h-8 items-start gap-2 px-3 py-1 pointer-coarse:min-h-11 pointer-coarse:py-3 ${option.reason ? 'cursor-not-allowed' : 'cursor-pointer'} ${at === active ? 'bg-surface-base' : ''}`}
                >
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block ${option.reason ? 'text-text-theme-secondary' : 'text-text-theme-primary'}`}
                    >
                      {option.label}
                    </span>
                    {option.reason && (
                      <span className="text-text-theme-secondary block text-xs">
                        {option.reason}
                      </span>
                    )}
                  </span>
                  {at === chosen && (
                    <AppIcon
                      name="check"
                      size="inline"
                      className="text-accent mt-0.5"
                    />
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Field>
  );
}
