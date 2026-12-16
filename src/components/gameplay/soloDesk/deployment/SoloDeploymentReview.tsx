/**
 * Review of a prepared solo operation: both lineups, the battle settings,
 * the offered terms and the campaign's current rules. Launch sends back the
 * server's own request unchanged.
 *
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-presets/spec.md
 */
import { useId, type ReactElement } from 'react';

import type { SoloLaunch } from '@/types/campaign/SoloEncounter';
import type {
  ISoloOperationDesk,
  SoloOperationStatus,
} from '@/types/campaign/SoloOperations';

import { BattleRulesSummary } from '@/components/gameplay/campaignRules/BattleRulesSummary';
import { Button } from '@/components/ui';

import {
  opponentLabel,
  pilotNameFor,
  TERRAIN_LABEL,
} from './soloDeploymentModel';
import { OfferTerms, subPanelClass } from './SoloDeploymentSections';

export const DEPLOYMENT_RULES_TITLE = 'Rules for this battle';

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
  const headingId = useId();
  return (
    <div className={subPanelClass}>
      <h3
        id={headingId}
        className="text-text-theme-primary text-sm font-semibold"
      >
        {title}
      </h3>
      {items.length === 0 ? (
        <p className="text-text-theme-secondary mt-2 text-sm">No units</p>
      ) : (
        <ul aria-labelledby={headingId} className="mt-2 space-y-1 text-sm">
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
    </div>
  );
}

export function SoloDeploymentReview({
  desk,
  status,
  busy,
  onLaunch,
  onCancel,
}: ISoloDeploymentReviewProps): ReactElement {
  const settingsId = useId();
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
  const rows: readonly [string, string][] = [
    ['Force', forceName],
    ['Terrain', TERRAIN_LABEL[settings.terrain]],
    ['Map radius', `${settings.radius} hexes`],
    ['Turn limit', `Ends when turn ${settings.turnLimit} begins`],
    ['Opponent', opponentLabel(settings.opponentRef)],
  ];

  return (
    <div className="mt-3 space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Lineup title="Your lineup" items={player} />
        <Lineup
          title="Opposing lineup"
          items={opponents.map((ref, index) => ({
            key: `${index}-${ref}`,
            name: opponentLabel(ref),
          }))}
        />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <section aria-labelledby={settingsId} className={subPanelClass}>
          <h3
            id={settingsId}
            className="text-text-theme-primary text-sm font-semibold"
          >
            Battle settings
          </h3>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-text-theme-muted">{label}</dt>
                <dd className="text-text-theme-primary">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
        <OfferTerms offer={offer} />
      </div>
      {desk.rules && (
        <BattleRulesSummary
          title={DEPLOYMENT_RULES_TITLE}
          rules={desk.rules.recorded}
        />
      )}
      <div className="flex flex-wrap gap-3">
        <Button
          variant="primary"
          disabled={busy || !desk.rules}
          onClick={() => onLaunch(request)}
          data-testid="solo-deploy-launch"
        >
          Launch battle
        </Button>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => onCancel(request.launchId)}
          data-testid="solo-deploy-cancel"
        >
          Cancel deployment
        </Button>
      </div>
    </div>
  );
}
