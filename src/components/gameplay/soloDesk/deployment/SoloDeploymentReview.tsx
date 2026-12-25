/**
 * Review of a prepared solo operation: both lineups, the battle settings,
 * the offered terms and the campaign's current rules. Launch sends back the
 * server's own request unchanged.
 */
import { useId, type ComponentProps, type ReactElement } from 'react';

import type { SoloLaunch } from '@/types/campaign/SoloEncounter';
import type {
  ISoloOperationDesk,
  SoloOperationStatus,
} from '@/types/campaign/SoloOperations';

import { CampaignFactList } from '@/components/campaign/CampaignFactList';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { BattleRulesSummary } from '@/components/gameplay/campaignRules/BattleRulesSummary';
import { Button } from '@/components/ui';
import { describeBattleConditions } from '@/constants/scenario/battleConditions';

import {
  objectiveLabel,
  opponentLabel,
  pilotNameFor,
  TERRAIN_LABEL,
} from './soloDeploymentModel';
import { OfferTerms } from './SoloDeploymentSections';

const DEPLOYMENT_RULES_TITLE = 'Rules for This Battle';

type ReviewStatus = Extract<SoloOperationStatus, { kind: 'review' }>;

export interface ISoloDeploymentReviewProps {
  readonly desk: ISoloOperationDesk;
  readonly status: ReviewStatus;
  readonly busy: boolean;
  readonly onLaunch: (input: SoloLaunch) => void;
  readonly onCancel: (launchId: string) => void;
}

function Lineup({
  title,
  items,
}: {
  readonly title: string;
  readonly items: readonly { key: string; name: string; detail?: string }[];
}): ReactElement {
  return (
    <CampaignPanel level={3} title={title}>
      {items.length === 0 ? (
        <p className="text-text-theme-secondary text-sm">No units</p>
      ) : (
        <ul aria-label={title} className="space-y-1 text-sm">
          {items.map((item) => (
            <li key={item.key} className="text-text-theme-primary">
              {item.name}
              {item.detail && (
                <span className="text-text-theme-secondary">{`, ${item.detail}`}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </CampaignPanel>
  );
}

export function SoloDeploymentReview({
  desk,
  status,
  busy,
  onLaunch,
  onCancel,
}: ISoloDeploymentReviewProps): ReactElement {
  const noRulesId = useId();
  const { settings, offer, request, opponents } = status;
  const player = settings.rosterUnitIds.map((unitId) => {
    const unit = desk.units.find((item) => item.unit.unitId === unitId)?.unit;
    return unit
      ? {
          key: unitId,
          name: unit.unitName,
          detail: pilotNameFor(desk, unit.pilotId),
        }
      : { key: unitId, name: unitId, detail: 'Not on the current roster' };
  });
  const forceName =
    desk.forces.find((force) => force.id === settings.forceId)?.name ??
    settings.forceId;
  const rows: ComponentProps<typeof CampaignFactList>['facts'] = [
    { label: 'Force', value: forceName },
    { label: 'Objective', value: objectiveLabel(settings) },
    { label: 'Terrain', value: TERRAIN_LABEL[settings.terrain] },
    { label: 'Map Radius', value: `${settings.radius} hexes` },
    {
      label: 'Turn Limit',
      value: `Ends when turn ${settings.turnLimit} begins`,
    },
    { label: 'Opponent', value: opponentLabel(settings.opponentRef) },
    ...(settings.conditions
      ? [
          {
            label: 'Conditions',
            value: describeBattleConditions(settings.conditions),
          },
        ]
      : []),
    ...(settings.minefields
      ? [
          {
            label: 'Minefields',
            value: `${settings.minefields.count} hidden`,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Lineup title="Your Lineup" items={player} />
        <Lineup
          title="Opposing Lineup"
          items={opponents.map((ref, index) => ({
            key: `${index}-${ref}`,
            name: opponentLabel(ref),
          }))}
        />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <CampaignPanel level={3} title="Battle Settings">
          <CampaignFactList facts={rows} />
        </CampaignPanel>
        <OfferTerms offer={offer} />
      </div>
      {desk.rules && (
        <BattleRulesSummary
          title={DEPLOYMENT_RULES_TITLE}
          rules={desk.rules.recorded}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => onCancel(request.launchId)}
          data-testid="solo-deploy-cancel"
        >
          Cancel Deployment
        </Button>
        <Button
          variant="primary"
          disabled={busy || !desk.rules}
          aria-describedby={desk.rules ? undefined : noRulesId}
          onClick={() => onLaunch(request)}
          data-testid="solo-deploy-launch"
        >
          Launch Battle
        </Button>
        {!desk.rules && (
          <p id={noRulesId} className="text-text-theme-secondary text-sm">
            Confirm the battle rules before launching.
          </p>
        )}
      </div>
    </div>
  );
}
