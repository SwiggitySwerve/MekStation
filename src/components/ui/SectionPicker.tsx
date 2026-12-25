import React, { useEffect, useId, useRef, useState } from 'react';

import { AppIcon } from './AppIcon';
import styles from './SectionPicker.module.css';

/** What the list of sections needs; spread `props` on its element. */
export interface SectionList {
  /** Whether the list is open as a menu on a phone. */
  readonly open: boolean;
  /** Closes the menu and gives the focus back to its button. */
  readonly close: () => void;
  readonly props: {
    readonly id: string;
    readonly ref: React.RefObject<HTMLDivElement | null>;
    readonly 'data-sections-open': boolean;
  };
  /** The look of the menu on a phone; add the classes for wider screens. */
  readonly className: string;
}

interface SectionPickerProps {
  /** The current section. */
  label: string;
  /** Its place in the list, from 1. */
  position: number;
  total: number;
  /** Whether the button also shows "3 of 7"; its name always says it. */
  showPosition?: boolean;
  /** Counts and warnings of the current section, visible while closed. */
  marks?: React.ReactNode;
  /** The element that spells the marks out. */
  describedBy?: string;
  disabled?: boolean;
  onOpen?: () => void;
  /** The menu opens below the nearest positioned element. */
  className?: string;
  listRef?: React.RefObject<HTMLDivElement | null>;
  children: (list: SectionList) => React.ReactNode;
}

/**
 * Sections of a page: on a phone one button that names the current section and
 * opens the list as a menu, on wider screens the list alone.
 */
export function SectionPicker({
  label,
  position,
  total,
  showPosition = true,
  marks,
  describedBy,
  disabled,
  onOpen,
  className = '',
  listRef,
  children,
}: SectionPickerProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const ownList = useRef<HTMLDivElement>(null);
  const list = listRef ?? ownList;
  const listId = useId();

  const close = (): void => {
    setOpen(false);
    trigger.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    list.current
      ?.querySelector<HTMLElement>(
        '[aria-selected="true"], [aria-current="page"]',
      )
      ?.focus();
    const handleOutside = (event: PointerEvent): void => {
      if (
        event.target instanceof Node &&
        !root.current?.contains(event.target)
      ) {
        // Focus the trigger before hiding its focused entry. A pointer target
        // that accepts focus will then receive it through the browser default.
        if (list.current?.contains(document.activeElement))
          trigger.current?.focus();
        setOpen(false);
      }
    };
    const handleResize = (): void => {
      if (window.innerWidth >= 640) setOpen(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('resize', handleResize);
    };
  }, [open, list]);

  return (
    <div
      ref={root}
      className={className}
      onBlur={(event) => {
        // Safari gives a pressed link no focus, so its blur names no target. The
        // click still has to find the open menu.
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={styles.trigger}
        aria-label={`Section: ${label}, ${position} of ${total}`}
        aria-expanded={open}
        aria-controls={listId}
        aria-describedby={describedBy}
        disabled={disabled}
        onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}
      >
        <span className={styles.current}>
          <span>{label}</span>
          {showPosition && (
            <span className="text-text-theme-secondary">
              · {position} of {total}
            </span>
          )}
        </span>
        {marks}
        <AppIcon
          name={open ? 'chevron-up' : 'chevron-down'}
          size="inline"
          className="ml-auto shrink-0"
        />
      </button>
      {children({
        open,
        close,
        props: { id: listId, ref: list, 'data-sections-open': open },
        className: styles.list,
      })}
    </div>
  );
}
