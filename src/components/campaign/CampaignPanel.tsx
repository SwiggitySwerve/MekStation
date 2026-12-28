import React, { createContext, useContext, useId } from 'react';

/** A panel in a panel is a part of it: a line above it, not a second box. */
const InPanel = createContext(false);

interface CampaignPanelProps {
  readonly title: string;
  readonly children?: React.ReactNode;
  /** 3 for a panel that stands under another heading. */
  readonly level?: 2 | 3;
  /** One line under the title. */
  readonly note?: React.ReactNode;
  /** Badges and buttons beside the title. */
  readonly actions?: React.ReactNode;
  /** Links to the page that shows the rest. */
  readonly footer?: React.ReactNode;
  /** For a link that jumps to the title. */
  readonly headingId?: string;
  readonly className?: string;
  readonly 'data-testid'?: string;
}

/** The one titled box of the campaign and solo desk screens. */
export function CampaignPanel({
  title,
  children,
  level = 2,
  note,
  actions,
  footer,
  headingId: jumpId,
  className = '',
  'data-testid': testId,
}: CampaignPanelProps): React.ReactElement {
  const ownId = useId();
  const inner = useContext(InPanel);
  const headingId = jumpId ?? ownId;
  const Heading = `h${level}` as 'h2' | 'h3';
  return (
    <section
      aria-labelledby={headingId}
      data-testid={testId}
      className={`border-edge-box flex min-w-0 flex-col ${inner ? 'border-t pt-3' : 'bg-surface-base/50 rounded-box border p-4'} ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Heading
          id={headingId}
          tabIndex={jumpId ? -1 : undefined}
          className="text-text-theme-primary text-card"
        >
          {title}
        </Heading>
        {actions}
      </div>
      {note && (
        <div className="text-text-theme-secondary mt-1 text-sm">{note}</div>
      )}
      {children && (
        <InPanel.Provider value>
          <div className="mt-3 min-w-0 flex-1">{children}</div>
        </InPanel.Provider>
      )}
      {footer && (
        <div className="border-edge-box mt-3 border-t pt-3 text-sm">
          {footer}
        </div>
      )}
    </section>
  );
}
