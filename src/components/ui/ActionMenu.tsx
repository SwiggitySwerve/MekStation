import React, { useEffect, useId, useRef, useState } from 'react';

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
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open)
      menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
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
          className="border-border-theme bg-surface-base absolute top-full right-0 z-30 mt-1 min-w-48 rounded-md border py-1 shadow-xl"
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
              className={`hover:bg-surface-raised focus-visible:bg-surface-raised flex min-h-8 w-full items-center !rounded-none !px-3 !py-1 text-left whitespace-nowrap focus-visible:outline-none pointer-coarse:min-h-11 ${item.danger ? 'text-red-400' : 'text-text-theme-primary'}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
