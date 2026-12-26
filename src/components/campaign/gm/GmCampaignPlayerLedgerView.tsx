import React, { useMemo } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { Card } from '@/components/ui';

import { BattleCorrectionHistory } from './BattleCorrectionHistory';
import { buildPersistedCampaignEventRows } from './GmCampaignInterventionControlPlane.helpers';
import { LedgerProjection } from './GmCampaignLedgerProjection';

interface GmCampaignPlayerLedgerViewProps {
  readonly campaign: ICampaign;
}

export function GmCampaignPlayerLedgerView({
  campaign,
}: GmCampaignPlayerLedgerViewProps): React.ReactElement {
  const playerRows = useMemo(
    () =>
      buildPersistedCampaignEventRows(
        campaign.gmInterventionEvents,
        campaign.timeCascadeEvents,
        campaign.updatedAt,
      ).playerRows,
    [
      campaign.gmInterventionEvents,
      campaign.timeCascadeEvents,
      campaign.updatedAt,
    ],
  );

  return (
    <section
      className="space-y-6"
      data-testid="gm-ledger-player-only-view"
      aria-label="Player campaign ledger"
    >
      <Card className="p-4" data-testid="gm-ledger-player-only-notice">
        <p className="text-text-theme-secondary text-xs uppercase">
          GM authority required
        </p>
        <p className="text-text-theme-primary mt-2 text-sm">
          GM controls are available only to the campaign owner or co-op host.
          This mirror shows player-visible ledger effects only.
        </p>
      </Card>

      {campaign.battleCorrections?.length ? (
        <BattleCorrectionHistory corrections={campaign.battleCorrections} />
      ) : null}

      <LedgerProjection
        title="Player Action Log"
        rows={playerRows}
        testId="gm-ledger-player-log"
      />
    </section>
  );
}
