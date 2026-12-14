/**
 * Phase 4 deployment surface of the solo operation desk. It proposes an
 * operation, shows the server's review and hands launch, cancel and open
 * requests to the caller. Presentational only: no fetches, routes or
 * credentials, and every guard is the server's.
 *
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import type { ReactElement } from 'react';

import type { SoloLaunch } from '@/types/campaign/SoloEncounter';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { Button } from '@/components/ui';

import type { SoloPrepareInput } from './soloDeploymentModel';

import { SoloDeploymentForm } from './SoloDeploymentForm';
import { SoloDeploymentReview } from './SoloDeploymentReview';
import { DeploymentFrame } from './SoloDeploymentSections';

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
      <DeploymentFrame title="Deployment" testId="solo-deploy-panel">
        <SoloDeploymentForm
          key={desk.campaignId}
          desk={desk}
          busy={busy}
          onPrepare={onPrepare}
        />
      </DeploymentFrame>
    );

  switch (operation.kind) {
    case 'review':
      return (
        <DeploymentFrame title="Review deployment" testId="solo-deploy-review">
          <SoloDeploymentReview
            desk={desk}
            status={operation}
            busy={busy}
            onLaunch={onLaunch}
            onCancel={onCancel}
          />
        </DeploymentFrame>
      );
    case 'unavailable':
      return (
        <DeploymentFrame
          title="Deployment unavailable"
          testId="solo-deploy-unavailable"
        >
          <p role="alert" className="mt-2 text-sm text-red-400">
            {operation.reason}
          </p>
          <Button
            className="mt-3"
            disabled={busy}
            onClick={() => onCancel(operation.launchId)}
            data-testid="solo-deploy-cancel"
          >
            Cancel deployment
          </Button>
        </DeploymentFrame>
      );
    case 'playing':
    case 'ended': {
      const playing = operation.kind === 'playing';
      return (
        <DeploymentFrame
          title={playing ? 'Battle in progress' : 'Battle ended'}
          testId={`solo-deploy-${operation.kind}`}
        >
          <p className="text-text-theme-secondary mt-2 text-sm">
            {`${operation.name}, turn ${operation.turn}`}
          </p>
          <Button
            className="mt-3"
            variant="primary"
            disabled={busy}
            onClick={() => onOpen(operation.matchId)}
            data-testid="solo-deploy-open"
          >
            {playing ? 'Resume battle' : 'Review battle'}
          </Button>
        </DeploymentFrame>
      );
    }
  }
}
