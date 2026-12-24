/**
 * Phase 4 deployment surface of the solo operation desk. It proposes an
 * operation, shows the server's review and hands launch, cancel and open
 * requests to the caller. Presentational only: no fetches, routes or
 * credentials, and every guard is the server's.
 */
import type { ReactElement } from 'react';

import type { SoloLaunch } from '@/types/campaign/SoloEncounter';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { Button, Notice } from '@/components/ui';

import type { SoloPrepareInput } from './soloDeploymentModel';

import { SoloDeploymentForm } from './SoloDeploymentForm';
import { SoloDeploymentReview } from './SoloDeploymentReview';

export interface ISoloDeploymentPanelProps {
  readonly desk: ISoloOperationDesk;
  readonly busy: boolean;
  readonly onPrepare: (input: SoloPrepareInput) => void;
  readonly onLaunch: (input: SoloLaunch) => void;
  readonly onCancel: (launchId: string) => void;
  readonly onOpen: (matchId: string) => void;
}

export function SoloDeploymentPanel({
  desk,
  busy,
  onPrepare,
  onLaunch,
  onCancel,
  onOpen,
}: ISoloDeploymentPanelProps): ReactElement {
  const operation = desk.operation;
  if (operation === null)
    return (
      <CampaignPanel title="Prepare Deployment" data-testid="solo-deploy-panel">
        <SoloDeploymentForm
          key={desk.campaignId}
          desk={desk}
          busy={busy}
          onPrepare={onPrepare}
        />
      </CampaignPanel>
    );

  switch (operation.kind) {
    case 'review':
      return (
        <CampaignPanel
          title="Review Deployment"
          data-testid="solo-deploy-review"
        >
          <SoloDeploymentReview
            desk={desk}
            status={operation}
            busy={busy}
            onLaunch={onLaunch}
            onCancel={onCancel}
          />
        </CampaignPanel>
      );
    case 'unavailable':
      return (
        <CampaignPanel
          title="Deployment Unavailable"
          data-testid="solo-deploy-unavailable"
        >
          <Notice>{operation.reason}</Notice>
          <Button
            className="mt-3"
            variant="ghost"
            disabled={busy}
            onClick={() => onCancel(operation.launchId)}
            data-testid="solo-deploy-cancel"
          >
            Cancel Deployment
          </Button>
        </CampaignPanel>
      );
    case 'playing':
    case 'ended': {
      const playing = operation.kind === 'playing';
      return (
        <CampaignPanel
          title={playing ? 'Battle in Progress' : 'Battle Ended'}
          data-testid={`solo-deploy-${operation.kind}`}
        >
          <p className="text-text-theme-secondary text-sm">
            {`${operation.name}, turn ${operation.turn}`}
          </p>
          <Button
            className="mt-3"
            variant="primary"
            disabled={busy}
            onClick={() => onOpen(operation.matchId)}
            data-testid="solo-deploy-open"
          >
            {playing ? 'Resume Battle' : 'Review Battle'}
          </Button>
        </CampaignPanel>
      );
    }
  }
}
