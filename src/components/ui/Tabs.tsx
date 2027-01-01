import React, { useEffect, useRef } from 'react';

import { useTabKeyboardNavigation } from '@/hooks/useKeyboardNavigation';

import { AppIcon, type AppIconName } from './AppIcon';

export interface TabItem<Id extends string = string> {
  id: Id;
  label: string;
  icon?: AppIconName;
  /** How many entries the tab holds. */
  count?: number;
  /** Off: it stays in the row, for a page that says why. */
  disabled?: boolean;
  'data-testid'?: string;
}

interface TabsProps<Id extends string> {
  /** Joins the tabs to their `TabPanel`s; unique on the page. */
  idBase: string;
  /** Names the row of tabs for a screen reader. */
  label: string;
  tabs: readonly TabItem<Id>[];
  active: Id;
  onChange: (id: Id) => void;
  className?: string;
}

/** One row of tabs. Arrow keys, Home and End move; the row scrolls sideways. */
export function Tabs<Id extends string>({
  idBase,
  label,
  tabs,
  active,
  onChange,
  className = '',
}: TabsProps<Id>): React.ReactElement {
  const row = useRef<HTMLDivElement>(null);
  const onKeyDown = useTabKeyboardNavigation(
    tabs.filter((tab) => !tab.disabled),
    active,
    (id) => onChange(id as Id),
  );
  useEffect(() => {
    const list = row.current;
    const selected = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!list || !selected) return;
    // The keys move the selection, so the focus follows it.
    if (list.contains(document.activeElement)) selected.focus();
    // Only the row moves: scrollIntoView would scroll a page that opens above
    // its tabs down to them.
    const shown = list.getBoundingClientRect();
    const tab = selected.getBoundingClientRect();
    if (tab.left < shown.left) list.scrollLeft -= shown.left - tab.left;
    else if (tab.right > shown.right)
      list.scrollLeft += tab.right - shown.right;
  }, [active]);

  return (
    <div
      ref={row}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={`border-edge-box flex overflow-x-auto border-b ${className}`}
    >
      {tabs.map((tab) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${idBase}-tab-${tab.id}`}
            aria-selected={selected}
            aria-disabled={tab.disabled || undefined}
            aria-controls={`${idBase}-panel`}
            tabIndex={selected ? 0 : -1}
            onClick={() => {
              if (!tab.disabled) onChange(tab.id);
            }}
            data-testid={tab['data-testid']}
            className={`focus-visible:ring-accent flex min-h-[44px] shrink-0 items-center gap-2 rounded-none border-b-2 px-3 py-1 whitespace-nowrap focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset md:pointer-fine:min-h-9 ${
              tab.disabled
                ? 'text-text-theme-secondary cursor-not-allowed border-transparent opacity-50'
                : selected
                  ? 'border-accent text-accent'
                  : 'text-text-theme-secondary hover:text-text-theme-primary border-transparent'
            }`}
          >
            {tab.icon && <AppIcon name={tab.icon} size="inline" />}
            {tab.label}
            {tab.count !== undefined && (
              <span className="text-text-theme-secondary text-xs tabular-nums">
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** What the chosen tab shows. One panel, whose content changes. */
export function TabPanel({
  idBase,
  active,
  children,
  className,
  'data-testid': testId,
}: {
  idBase: string;
  active: string;
  children: React.ReactNode;
  className?: string;
  'data-testid'?: string;
}): React.ReactElement {
  return (
    <div
      role="tabpanel"
      id={`${idBase}-panel`}
      aria-labelledby={`${idBase}-tab-${active}`}
      className={className}
      data-testid={testId}
    >
      {children}
    </div>
  );
}
