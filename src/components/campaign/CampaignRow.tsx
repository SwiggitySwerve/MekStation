import React from 'react';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

interface CampaignRowProps {
  readonly title: React.ReactNode;
  /** `CampaignFact`s: they share one line and wrap. */
  readonly facts?: React.ReactNode;
  /** What needs a line of its own under the facts. */
  readonly children?: React.ReactNode;
  /** The children take the width of the row, also under its actions. */
  readonly wide?: boolean;
  /** Badges and buttons at the right edge; below the text on a phone. */
  readonly actions?: React.ReactNode;
  /** Short actions stay beside the name on a phone too. */
  readonly inline?: boolean;
  /** One below the heading the row stands under. */
  readonly level?: 3 | 4 | 5;
  readonly className?: string;
  /** Opens this entry: the title becomes a button and the whole row reacts. */
  readonly onSelect?: () => void;
  readonly selected?: boolean;
  readonly 'data-testid'?: string;
}

/** One person, unit, offer or part in a campaign list: a direct child of a `<ul>`. */
export function CampaignRow({
  title,
  facts,
  children,
  wide = false,
  actions,
  inline = false,
  level = 3,
  className = '',
  onSelect,
  selected = false,
  'data-testid': testId,
}: CampaignRowProps): React.ReactElement {
  const Heading = `h${level}` as 'h3' | 'h4' | 'h5';
  return (
    <li
      data-testid={testId}
      onClick={onSelect}
      className={`bg-surface-raised/40 rounded-control flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2 ${onSelect ? 'hover:bg-surface-raised cursor-pointer' : ''} ${selected ? 'ring-accent ring-2 ring-inset' : ''} ${className}`}
    >
      <div className={`min-w-0 flex-1 ${inline ? 'basis-24' : 'basis-60'}`}>
        <Heading className="text-text-theme-primary text-sm font-semibold [overflow-wrap:anywhere]">
          {onSelect ? (
            // The click reaches the row, which opens the entry once.
            <button
              type="button"
              aria-pressed={selected}
              className="focus-visible:ring-accent rounded-control p-0 text-left focus-visible:ring-2 focus-visible:outline-none"
            >
              {title}
            </button>
          ) : (
            title
          )}
        </Heading>
        {facts && (
          <div className="text-text-theme-secondary mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs">
            {facts}
          </div>
        )}
        {!wide && children}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
      {wide && <div className="basis-full empty:hidden">{children}</div>}
    </li>
  );
}

interface CampaignFactProps {
  readonly icon: AppIconName;
  /** What the value is: read out, and shown as a tooltip. */
  readonly word: string;
  readonly children: React.ReactNode;
  readonly className?: string;
  readonly 'data-testid'?: string;
}

/** A value whose name is an icon. */
export function CampaignFact({
  icon,
  word,
  children,
  className = '',
  'data-testid': testId,
}: CampaignFactProps): React.ReactElement {
  return (
    <span
      title={word}
      data-testid={testId}
      className={`inline-flex min-w-0 items-center gap-1 ${className}`}
    >
      <AppIcon name={icon} size="inline" className="shrink-0" />
      <span className="sr-only">{word}: </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </span>
  );
}
