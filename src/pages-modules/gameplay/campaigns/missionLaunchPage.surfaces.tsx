import React from 'react';

import type { BreadcrumbItem } from '@/components/ui';
import type { ICoopLaunchReadiness } from '@/lib/campaign/coop/coopMissionLaunchAttempt';
import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { CampaignAvailabilityFooter } from '@/components/campaign/CampaignAvailabilityFooter';
import { CampaignNavigation } from '@/components/campaign/CampaignNavigation';
import { SharedBattleRulesPanelConnected } from '@/components/campaign/coop/SharedBattleRulesPanelConnected';
import { PageLayout } from '@/components/ui';
import { getCoopMatchId } from '@/lib/campaign/coop/coopRuntimeSession';
import { buildCampaignCustomizerHref } from '@/lib/campaign/customizer/campaignCustomizerRoute';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { generateUUID } from '@/utils/uuid';

import type { CoopCampaign } from './missionLaunchPage.launch';

import { MissionReadinessPanel } from '../../../components/campaign/missionLaunchReadinessPanel';
import { battleFacts } from './missionContractDisplay';
import { MissionRefitReturnStatus } from './MissionRefitReturnStatus';

interface ISinglePlayerMissionLaunchSurfaceProps {
  /** The contract battle this launch fights, if one is open. */
  readonly battle?: IContractBattle;
  readonly breadcrumbs: BreadcrumbItem[];
  readonly customizerResult: string | null;
  readonly isLaunching: boolean;
  readonly launchError: string | null;
  readonly loadedCampaign: ICampaign;
  readonly missionDisplayName: string;
  readonly missionKey: string | null;
  readonly onLaunch: () => void;
  readonly onToggleRosterUnit: (unitId: string) => void;
  readonly readinessProjection: IMissionReadinessProjection;
}

interface ICoopMissionLaunchSurfaceProps {
  readonly battle?: IContractBattle;
  readonly breadcrumbs: BreadcrumbItem[];
  readonly isLaunching: boolean;
  readonly dayAdvanceInFlight: boolean;
  readonly launchError: string | null;
  readonly loadedCampaign: CoopCampaign;
  /** The panel where the players pick their forces. */
  readonly children: React.ReactNode;
  readonly missionDisplayName: string;
  readonly onLaunch: () => void;
  readonly readiness: ICoopLaunchReadiness;
  /** The name of a player who has not picked yet, when it is known. */
  readonly waitingFor?: string;
  /** Plain-language server refusal of this player's last pick. */
  readonly participationRefusal?: string | null;
  /** True while a refusal leaves this player's pick unconfirmed. */
  readonly participationUnconfirmed?: boolean;
  /** Changes when the shared rules should be read again. */
  readonly rulesPrompts?: number;
}

function directLaunchButtonLabel({
  isLaunching,
  warningCount,
}: {
  readonly isLaunching: boolean;
  readonly warningCount: number;
}): string {
  if (isLaunching) return 'Launching mission...';
  return warningCount > 0 ? 'Launch with warnings' : 'Launch mission';
}

function directLaunchButtonClass({
  canLaunch,
  isLaunching,
  warningCount,
}: {
  readonly canLaunch: boolean;
  readonly isLaunching: boolean;
  readonly warningCount: number;
}): string {
  if (isLaunching) {
    return 'cursor-wait rounded-lg border border-border-theme bg-surface-deep/40 px-4 py-2 font-semibold text-text-theme-muted';
  }
  if (!canLaunch) {
    return 'cursor-not-allowed rounded-lg border border-border-theme bg-surface-deep/40 px-4 py-2 font-semibold text-text-theme-muted';
  }
  if (warningCount > 0) {
    return 'rounded-lg border border-amber-500/70 bg-amber-500/15 px-4 py-2 font-semibold text-amber-100';
  }
  return 'rounded-lg border border-sky-500/60 bg-sky-600/20 px-4 py-2 font-semibold text-sky-100';
}

function BattleFactRows({
  battle,
  campaign,
}: {
  readonly battle: IContractBattle | undefined;
  readonly campaign: ICampaign;
}): React.ReactElement | null {
  if (!battle) return null;
  return (
    <>
      {battleFacts(battle, campaign.forces).map(({ label, value }) => (
        <div key={label} className="flex items-center justify-between gap-3">
          <dt className="text-text-theme-secondary">{label}</dt>
          <dd className="text-text-theme-primary text-right font-medium">
            {value}
          </dd>
        </div>
      ))}
    </>
  );
}

export function SinglePlayerMissionLaunchSurface({
  battle,
  breadcrumbs,
  customizerResult,
  isLaunching,
  launchError,
  loadedCampaign,
  missionDisplayName,
  missionKey,
  onLaunch,
  onToggleRosterUnit,
  readinessProjection,
}: ISinglePlayerMissionLaunchSurfaceProps): React.ReactElement {
  return (
    <PageLayout
      title="Mission Launch"
      subtitle={`${loadedCampaign.name} - ${missionDisplayName}`}
      maxWidth="wide"
      breadcrumbs={breadcrumbs}
    >
      <CampaignNavigation
        campaignId={loadedCampaign.id}
        currentPage="missions"
        coopSession={loadedCampaign.coopSession}
      />
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <MissionRefitReturnStatus customizerResult={customizerResult} />

          <MissionReadinessPanel
            projection={readinessProjection}
            onToggleUnit={onToggleRosterUnit}
            buildCustomizeHref={(unitId) =>
              buildCampaignCustomizerHref({
                campaignId: loadedCampaign.id,
                unitId,
                missionId: missionKey ?? undefined,
                returnTo: 'mission-readiness',
                campaignDate: loadedCampaign.currentDate.toISOString(),
                budget: loadedCampaign.finances.balance.amount,
                rulesLevel: RulesLevel.STANDARD,
                refitConstraints: 'campaign-owned-refit',
                editorUnitId: generateUUID(),
              })
            }
          />
        </div>

        <aside
          className="lg:sticky lg:top-6 lg:self-start"
          data-testid="mission-launch-briefing"
        >
          <div className="border-border-theme-subtle bg-surface-base/70 rounded-lg border p-4">
            <h2 className="text-text-theme-primary text-lg font-semibold">
              Mission briefing
            </h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-text-theme-secondary">Mission</dt>
                <dd className="text-text-theme-primary text-right font-medium">
                  {missionDisplayName}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-text-theme-secondary">Company</dt>
                <dd className="text-text-theme-primary text-right font-medium">
                  {loadedCampaign.name}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-text-theme-secondary">Units selected</dt>
                <dd className="text-text-theme-primary text-right font-medium">
                  {readinessProjection.selectedUnits.length} /{' '}
                  {readinessProjection.units.length}
                </dd>
              </div>
              <BattleFactRows battle={battle} campaign={loadedCampaign} />
            </dl>

            {launchError ? (
              <p
                role="alert"
                data-testid="mission-launch-error"
                className="mt-3 text-sm text-rose-300"
              >
                {launchError}
              </p>
            ) : null}

            <button
              type="button"
              data-testid="launch-mission-direct"
              disabled={isLaunching || !readinessProjection.canLaunch}
              onClick={onLaunch}
              className={`mt-4 w-full ${directLaunchButtonClass({
                canLaunch: readinessProjection.canLaunch,
                isLaunching,
                warningCount: readinessProjection.warnings.length,
              })}`}
            >
              {directLaunchButtonLabel({
                isLaunching,
                warningCount: readinessProjection.warnings.length,
              })}
            </button>
          </div>
        </aside>
      </div>
      <CampaignAvailabilityFooter
        campaignId={loadedCampaign.id}
        coopSession={loadedCampaign.coopSession}
      />
    </PageLayout>
  );
}

export function CoopMissionLaunchSurface({
  battle,
  breadcrumbs,
  isLaunching,
  dayAdvanceInFlight,
  launchError,
  loadedCampaign,
  children,
  missionDisplayName,
  onLaunch,
  readiness,
  waitingFor,
  participationRefusal = null,
  participationUnconfirmed = false,
  rulesPrompts,
}: ICoopMissionLaunchSurfaceProps): React.ReactElement {
  const { allChosen, canLaunch, noDeploy, tooManyDeploy } = readiness;
  const sessionId = getCoopMatchId(loadedCampaign.coopSession);
  const guest = loadedCampaign.coopSession.mode === 'guest';
  const disabled =
    isLaunching ||
    (!guest && (!canLaunch || dayAdvanceInFlight || participationUnconfirmed));

  return (
    <PageLayout
      title="Co-op Mission Launch"
      subtitle={`${loadedCampaign.name} - ${missionDisplayName}`}
      maxWidth="wide"
      breadcrumbs={breadcrumbs}
    >
      <CampaignNavigation
        campaignId={loadedCampaign.id}
        currentPage="missions"
        coopSession={loadedCampaign.coopSession}
      />

      <div className="mt-6 space-y-4">
        {sessionId && (
          <SharedBattleRulesPanelConnected
            campaignId={loadedCampaign.id}
            sessionId={sessionId}
            refreshKey={rulesPrompts}
          />
        )}
        {battle && (
          <dl
            className="border-border-theme-subtle bg-surface-base/70 max-w-xl space-y-2 rounded-lg border p-4 text-sm"
            data-testid="coop-launch-battle"
          >
            <BattleFactRows battle={battle} campaign={loadedCampaign} />
          </dl>
        )}
        {children}

        {!allChosen ? (
          <p
            data-testid="coop-launch-waiting"
            className="text-text-theme-secondary text-sm"
          >
            Waiting for {waitingFor ?? 'the other player'}&apos;s pick - the
            launch button enables once every player chooses.
          </p>
        ) : null}

        {noDeploy ? (
          <p
            data-testid="coop-launch-zero-deploy-block"
            className="text-sm text-rose-400"
          >
            No player chose to deploy - the mission cannot launch (at least one
            player must take the field).
          </p>
        ) : null}

        {tooManyDeploy ? (
          <p
            data-testid="coop-launch-too-many-deploy"
            className="text-sm text-rose-400"
          >
            Only two players can deploy on one mission. Somebody has to stay in
            Command HQ.
          </p>
        ) : null}

        {participationRefusal ? (
          <p
            role="alert"
            data-testid="coop-participation-refusal"
            className="text-sm text-rose-300"
          >
            {participationRefusal}
          </p>
        ) : null}

        {launchError ? (
          <p
            role="alert"
            data-testid="coop-launch-error"
            className="text-sm text-rose-300"
          >
            {launchError}
          </p>
        ) : null}

        {guest ? (
          <p className="text-text-theme-secondary text-sm">
            The host starts this mission.
          </p>
        ) : null}
        {dayAdvanceInFlight && !guest ? (
          <p role="status" className="text-text-theme-secondary text-sm">
            The campaign clock is advancing.
          </p>
        ) : null}
        <button
          type="button"
          data-testid={guest ? 'coop-join-mission' : 'coop-launch-mission'}
          disabled={disabled}
          aria-busy={isLaunching}
          onClick={onLaunch}
          className={
            !disabled
              ? 'rounded-lg border border-sky-500/60 bg-sky-600/20 px-4 py-2 font-semibold text-sky-100'
              : 'border-border-theme bg-surface-deep/40 text-text-theme-muted cursor-not-allowed rounded-lg border px-4 py-2 font-semibold'
          }
        >
          {isLaunching
            ? guest
              ? 'Joining Mission...'
              : 'Launching Mission...'
            : guest
              ? 'Join Mission'
              : 'Launch Mission'}
        </button>
      </div>
      <CampaignAvailabilityFooter
        campaignId={loadedCampaign.id}
        coopSession={loadedCampaign.coopSession}
      />
    </PageLayout>
  );
}
