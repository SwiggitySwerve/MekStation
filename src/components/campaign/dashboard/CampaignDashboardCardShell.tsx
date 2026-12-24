import React from 'react';

import { CampaignPanel } from '../CampaignPanel';

/** The activity log card's frame. Every other card uses `CampaignPanel`. */
export function DashboardCard({
  title,
  testid,
  children,
  footer,
  headerNote,
  headerNoteTestId,
}: {
  readonly title: string;
  readonly testid: string;
  readonly children: React.ReactNode;
  readonly footer?: React.ReactNode;
  /** Honest origin text: solo FIFO is not the shared log. */
  readonly headerNote?: string;
  readonly headerNoteTestId?: string;
}): React.ReactElement {
  return (
    <CampaignPanel
      level={3}
      title={title}
      data-testid={testid}
      footer={footer}
      note={
        headerNote && <span data-testid={headerNoteTestId}>{headerNote}</span>
      }
    >
      {children}
    </CampaignPanel>
  );
}
