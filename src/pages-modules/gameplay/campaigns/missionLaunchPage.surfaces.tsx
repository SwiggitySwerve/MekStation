import Link from 'next/link';
import React from 'react';

import type { BreadcrumbItem } from '@/components/ui';
import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { ArrivalOf } from '@/lib/campaign/readiness/useMissionArrivals';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { CampaignAvailabilityFooter } from '@/components/campaign/CampaignAvailabilityFooter';
import { CampaignFactList } from '@/components/campaign/CampaignFactList';
import { CampaignNavigation } from '@/components/campaign/CampaignNavigation';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { SettleCoopBattleButton } from '@/components/campaign/coop/SettleCoopBattleButton';
import { SharedBattleRulesPanelConnected } from '@/components/campaign/coop/SharedBattleRulesPanelConnected';
import { Button, Notice, PageLayout } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  type ICoopLaunchReadiness,
  type CoopCampaign,
} from '@/lib/campaign/coop/coopMissionLaunchAttempt';
import { getCoopMatchId } from '@/lib/campaign/coop/coopRuntimeSession';
import { buildCampaignCustomizerHref } from '@/lib/campaign/customizer/campaignCustomizerRoute';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { titleWords } from '@/utils/formatting/titleWords';
import { generateUUID } from '@/utils/uuid';

import {
  arrivalWords,
  MissionReadinessPanel,
} from '../../../components/campaign/missionLaunchReadinessPanel';
import { battleFacts } from './missionContractDisplay';
import { groundWords, MissionGroundControl } from './MissionGroundControl';
import { type MissionGround, missionMap } from './missionLaunchPage.helpers';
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
  /** The battle's air leaves the player nobody to send. */
  readonly nobodyCanFight: boolean;
  /** Absent when everybody starts on the map. */
  readonly arrivalOf?: ArrivalOf;
}

interface ICoopMissionLaunchSurfaceProps {
  readonly battle?: IContractBattle;
  /** The ground the host chose; null: the mission's own. */
  readonly ground: MissionGround | null;
  readonly onGroundChange: (ground: MissionGround | null) => void;
  /** For a guest: the words of the ground the host chose, if any. */
  readonly hostGround?: string;
  readonly breadcrumbs: BreadcrumbItem[];
  readonly isLaunching: boolean;
  readonly dayAdvanceInFlight: boolean;
  readonly launchError: string | null;
  readonly loadedCampaign: CoopCampaign;
  /** The panel where the players pick their forces. */
  readonly children: React.ReactNode;
  readonly missionDisplayName: string;
  readonly onLaunch: () => void;
  /** Launches the mission and lets the server fight it. */
  readonly onSettle: () => Promise<void>;
  readonly readiness: ICoopLaunchReadiness;
  /** The name of a player who has not picked yet, when it is known. */
  readonly waitingFor?: string;
  /** Plain-language server refusal of this player's last pick. */
  readonly participationRefusal?: string | null;
  /** True while the server has not confirmed this player's pick. */
  readonly participationUnconfirmed?: boolean;
  /** True while it is read whom the battle's air would kill. */
  readonly checkingAir: boolean;
  /** A picked force holds a unit the battle's air would kill. */
  readonly airBarsForce: boolean;
  readonly nobodyCanFight: boolean;
  /** Changes when the shared rules should be read again. */
  readonly rulesPrompts?: number;
}

/** Where to go when the air of a battle leaves nobody to send. */
function NobodyCanFight({
  campaign,
}: {
  readonly campaign: ICampaign;
}): React.ReactElement {
  return (
    <Notice tone="warning" data-testid="launch-nobody-can-fight">
      None of your units can fight in the air of this battle.{' '}
      {campaign.coopSession?.mode === 'guest' ? (
        'The host can decline the battle.'
      ) : (
        <>
          Decline the battle on the{' '}
          <Link
            prefetch={false}
            className="text-accent underline"
            href={`/gameplay/campaigns/${encodeURIComponent(campaign.id)}/missions`}
          >
            Missions Page
          </Link>
          , or bring a unit that can.
        </>
      )}
    </Notice>
  );
}

/** How many of the chosen units arrive when, the late ones last. */
function arrivalSummary(
  { selectedRosterUnitIds }: IMissionReadinessProjection,
  arrivalOf: ArrivalOf,
): string {
  const turnOf = (arrival: ReturnType<ArrivalOf>) =>
    typeof arrival === 'object' ? arrival.turn : arrival === 'start' ? 0 : 99;
  const counts = new Map<string, number>();
  for (const arrival of selectedRosterUnitIds
    .map(arrivalOf)
    .toSorted((a, b) => turnOf(a) - turnOf(b))) {
    const words = arrivalWords(arrival);
    counts.set(words, (counts.get(words) ?? 0) + 1);
  }
  return Array.from(counts, ([words, count]) => `${count} ${words}`).join(', ');
}

function directLaunchButtonLabel({
  isLaunching,
  warningCount,
}: {
  readonly isLaunching: boolean;
  readonly warningCount: number;
}): string {
  if (isLaunching) return 'Launching Mission...';
  return warningCount > 0 ? 'Launch With Warnings' : 'Launch Mission';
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
  nobodyCanFight,
  arrivalOf,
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
          {nobodyCanFight && <NobodyCanFight campaign={loadedCampaign} />}

          <MissionReadinessPanel
            arrivalOf={arrivalOf}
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
          <CampaignPanel title="Mission Briefing">
            <CampaignFactList
              facts={[
                { label: 'Mission', value: missionDisplayName },
                { label: 'Company', value: loadedCampaign.name },
                {
                  label: 'Units Selected',
                  value: `${readinessProjection.selectedUnits.length} / ${readinessProjection.units.length}`,
                },
                ...(arrivalOf
                  ? [
                      {
                        label: 'Arrival',
                        value: arrivalSummary(readinessProjection, arrivalOf),
                      },
                    ]
                  : []),
                ...(battle ? battleFacts(battle, loadedCampaign.forces) : []),
              ]}
            />
            {readinessProjection.selectedRosterUnitIds.some(
              (unitId) => arrivalOf && arrivalOf(unitId) !== 'start',
            ) && (
              <p className="text-text-theme-secondary mt-3 text-sm">
                Units from outside the battle&apos;s force arrive later. The
                part of the enemy that answers them comes later too.
              </p>
            )}
            <Notice className="mt-3" data-testid="mission-launch-error">
              {launchError}
            </Notice>
            <Button
              variant="primary"
              fullWidth
              className="mt-4"
              data-testid="launch-mission-direct"
              disabled={!readinessProjection.canLaunch}
              isLoading={isLaunching}
              leftIcon={
                readinessProjection.warnings.length > 0 && (
                  <AppIcon name="warning" size="inline" />
                )
              }
              onClick={onLaunch}
            >
              {directLaunchButtonLabel({
                isLaunching,
                warningCount: readinessProjection.warnings.length,
              })}
            </Button>
          </CampaignPanel>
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
  ground,
  onGroundChange,
  hostGround,
  breadcrumbs,
  isLaunching,
  dayAdvanceInFlight,
  launchError,
  loadedCampaign,
  children,
  missionDisplayName,
  onLaunch,
  onSettle,
  readiness,
  waitingFor,
  participationRefusal = null,
  participationUnconfirmed = false,
  checkingAir,
  airBarsForce,
  nobodyCanFight,
  rulesPrompts,
}: ICoopMissionLaunchSurfaceProps): React.ReactElement {
  const { allChosen, canLaunch, noDeploy, tooManyDeploy } = readiness;
  const sessionId = getCoopMatchId(loadedCampaign.coopSession);
  const guest = loadedCampaign.coopSession.mode === 'guest';
  const ownGround = titleWords(missionMap(battle).terrain);
  const chosenGround = guest ? hostGround : ground && groundWords(ground);
  const groundText =
    chosenGround ??
    (guest ? `${ownGround}, Unless the Host Changes It` : ownGround);
  const disabled =
    isLaunching ||
    (!guest &&
      (!canLaunch ||
        dayAdvanceInFlight ||
        participationUnconfirmed ||
        checkingAir ||
        airBarsForce));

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
          <CampaignFactList
            className="max-w-xl"
            data-testid="coop-launch-battle"
            facts={battleFacts(battle, loadedCampaign.forces, () => groundText)}
          />
        )}
        {guest && !battle && (
          <p
            data-testid="coop-guest-ground"
            className="border-border-theme-subtle text-text-theme-secondary max-w-xl rounded border px-3 py-2 text-sm font-medium"
          >
            Ground · {groundText}
          </p>
        )}
        {!guest && (
          <MissionGroundControl
            ground={ground}
            own={ownGround}
            disabled={isLaunching}
            onChange={onGroundChange}
          />
        )}
        {nobodyCanFight && <NobodyCanFight campaign={loadedCampaign} />}
        {children}

        {airBarsForce ? (
          <Notice tone="warning" data-testid="coop-launch-air-bars-force">
            A deploying force holds a unit that cannot fight in this
            battle&apos;s air. Pick another force, or move the unit out.
          </Notice>
        ) : null}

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
          <Notice tone="warning" data-testid="coop-launch-zero-deploy-block">
            No player chose to deploy - the mission cannot launch (at least one
            player must take the field).
          </Notice>
        ) : null}

        {tooManyDeploy ? (
          <Notice tone="warning" data-testid="coop-launch-too-many-deploy">
            Only three players can deploy on one mission. Somebody has to stay
            in Command HQ.
          </Notice>
        ) : null}

        <Notice data-testid="coop-participation-refusal">
          {participationRefusal}
        </Notice>

        <Notice data-testid="coop-launch-error">{launchError}</Notice>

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
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button
            variant="primary"
            data-testid={guest ? 'coop-join-mission' : 'coop-launch-mission'}
            disabled={disabled}
            isLoading={isLaunching}
            aria-busy={isLaunching}
            onClick={onLaunch}
          >
            {isLaunching
              ? guest
                ? 'Joining Mission...'
                : 'Launching Mission...'
              : guest
                ? 'Join Mission'
                : 'Launch Mission'}
          </Button>
          {!guest && (
            <SettleCoopBattleButton disabled={disabled} onSettle={onSettle} />
          )}
        </div>
      </div>
      <CampaignAvailabilityFooter
        campaignId={loadedCampaign.id}
        coopSession={loadedCampaign.coopSession}
      />
    </PageLayout>
  );
}
