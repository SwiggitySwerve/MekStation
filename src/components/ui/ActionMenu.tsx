import React, { useId, useLayoutEffect, useRef, useState } from 'react';

import { IconButton } from './IconButton';

export interface ActionMenuItem {
  readonly label: string;
  readonly onSelect: () => void;
  /** Red, for something that is lost. */
  readonly danger?: boolean;
}

interface ActionMenuProps {
  /** Whose actions these are, for example "More Actions for Atlas". */
  label: string;
  items: readonly ActionMenuItem[];
  className?: string;
}

/** Below the button if there is room, else above it, else to its left. */
const PLACES = {
  below: 'top-full right-0 mt-1',
  above: 'right-0 bottom-full mb-1',
  beside: 'top-0 right-full mr-1',
} as const;

type Place = keyof typeof PLACES;

const GAP = 4;

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

function overlap(a: Box, b: Box): boolean {
  return (
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  );
}

/**
 * The first place where the menu is wholly in view and covers nothing marked
 * `data-menu-avoid`, such as a bar with the next step.
 */
function choosePlace(trigger: HTMLElement, menu: HTMLElement): Place {
  const at = trigger.getBoundingClientRect();
  const { width, height } = menu.getBoundingClientRect();
  const boxAt = (right: number, top: number): Box => ({
    left: right - width,
    right,
    top,
    bottom: top + height,
  });
  const places: readonly (readonly [Place, Box])[] = [
    ['below', boxAt(at.right, at.bottom + GAP)],
    ['above', boxAt(at.right, at.top - GAP - height)],
    ['beside', boxAt(at.left - GAP, at.top)],
  ];
  const view = (
    trigger.closest('main') ?? document.documentElement
  ).getBoundingClientRect();
  const avoid = Array.from(document.querySelectorAll('[data-menu-avoid]'))
    .filter((el) => !el.contains(trigger))
    .map((el) => el.getBoundingClientRect());
  const free = places.find(
    ([, box]) =>
      box.top >= view.top &&
      box.bottom <= view.bottom &&
      box.left >= view.left &&
      !avoid.some((el) => overlap(box, el)),
  );
  return free?.[0] ?? 'below';
}

/**
 * The rare actions of a row or card behind one "more" button. Arrow keys,
 * Home and End move; Escape closes and gives the focus back. Renders nothing
 * without items.
 */
export function ActionMenu({
  label,
  items,
  className = '',
}: ActionMenuProps): React.ReactElement | null {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<Place>('below');
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !trigger.current || !menu.current) return;
    setPlace(choosePlace(trigger.current, menu.current));
    menu.current
      .querySelector<HTMLElement>('[role="menuitem"]')
      ?.focus({ preventScroll: true });
  }, [open]);

  if (items.length === 0) return null;

  const close = (): void => {
    setOpen(false);
    trigger.current?.focus();
  };

  const onMenuKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    const entries = [
      ...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ??
        []),
    ];
    const at = entries.findIndex((entry) => entry === document.activeElement);
    const next = {
      ArrowDown: (at + 1) % entries.length,
      ArrowUp: (at - 1 + entries.length) % entries.length,
      Home: 0,
      End: entries.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    entries[next]?.focus();
  };

  return (
    <div
      className={`relative ${className}`}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <IconButton
        ref={trigger}
        icon="more"
        label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      />
      {open && (
        <div
          ref={menu}
          id={id}
          role="menu"
          tabIndex={-1}
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          className={`border-border-theme bg-surface-base absolute z-30 min-w-48 overflow-hidden rounded-md border shadow-xl ${PLACES[place]}`}
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                close();
                item.onSelect();
              }}
              className={`hover:bg-surface-raised focus-visible:bg-surface-raised flex min-h-8 w-full items-center !rounded-none !px-3 !py-0 text-left whitespace-nowrap focus-visible:outline-none pointer-coarse:min-h-11 ${item.danger ? 'text-red-400' : 'text-text-theme-primary'}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
