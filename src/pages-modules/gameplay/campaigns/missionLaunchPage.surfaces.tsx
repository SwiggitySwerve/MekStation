import Link from 'next/link';
import React from 'react';

import type { BreadcrumbItem } from '@/components/ui';
import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { ArrivalOf } from '@/lib/campaign/readiness/useMissionArrivals';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { CoopParticipationChoice } from '@/types/campaign/CoopCampaign';

import { CampaignAvailabilityFooter } from '@/components/campaign/CampaignAvailabilityFooter';
import { CampaignFactList } from '@/components/campaign/CampaignFactList';
import { CampaignNavigation } from '@/components/campaign/CampaignNavigation';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CoopAccessEndedNotice } from '@/components/campaign/coop/CoopAccessEndedNotice';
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
import { battleSetup } from '@/lib/campaign/encounter/buildEncounterFromScenario';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { titleWords } from '@/utils/formatting/titleWords';
import { generateUUID } from '@/utils/uuid';

import { MissionReadinessPanel } from '../../../components/campaign/missionLaunchReadinessPanel';
import { ArrivalNotes, arrivalSummary, chanceFacts } from './ArrivalNotes';
import { battleFacts, battleGround } from './missionContractDisplay';
import { groundWords, MissionGroundControl } from './MissionGroundControl';
import {
  MissionHiddenControl,
  MissionHiddenWords,
} from './MissionHiddenControl';
import {
  type MissionGround,
  missionMap,
  unitsOnMap,
} from './missionLaunchPage.helpers';
import { MissionRefitReturnStatus } from './MissionRefitReturnStatus';
import { GROUND_ID, GroundLink } from './MissionSitePanel';
import { WaitingForMap } from './WaitingForMap';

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
  /** `MissionSitePanel` of a battle that names its site. */
  readonly site?: React.ReactNode;
  /** The launch waits for the map of the site. */
  readonly waitingForMap: boolean;
  /** Absent when everybody starts on the map. */
  readonly arrivalOf?: ArrivalOf;
  /** The chosen forces that have yet to roll as reinforcements. */
  readonly toRoll: Parameters<typeof chanceFacts>[0];
  /** The reinforcement rolls the player has yet to read. */
  readonly rollResults?: React.ReactNode;
}

interface ICoopMissionLaunchSurfaceProps {
  readonly localChoice: CoopParticipationChoice;
  readonly battle?: IContractBattle;
  /** The ground the host chose; null: the mission's own. */
  readonly ground: MissionGround | null;
  readonly onGroundChange: (ground: MissionGround | null) => void;
  /** Units the players send, 0 until all have picked. */
  readonly playerUnits: number;
  /** What the battle hides; empty for nothing. */
  readonly hidden: string;
  readonly onHiddenChange: (hidden: string) => void;
  /** The control of who starts on the map, or for a guest the host's choice. */
  readonly arrival?: React.ReactNode;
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
  /** The units of the picked forces that the battle's air would kill, each
   * named once. */
  readonly barredUnits: readonly string[];
  readonly nobodyCanFight: boolean;
  /** `MissionSitePanel`, in place of the ground control. */
  readonly site?: React.ReactNode;
  /** The launch waits for the map of the site. */
  readonly waitingForMap: boolean;
  /** Changes when the shared rules should be read again. */
  readonly rulesPrompts?: number;
  /** For a guest: what became of the mission's last launch, if anything. */
  readonly battleNotice?: React.ReactNode;
  /** For a guest: the mission is launched, so there is nothing to wait for. */
  readonly battleOpen: boolean;
}

/** What a switched-off launch button names as its reason. */
const WAITING_FOR_MAP_ID = 'launch-waiting-for-map';
const BARRED_ID = 'coop-launch-barred';

/** Leads to the host's climate, which bars units that the offer did not. */
export const ClimateLink = ({
  children,
}: {
  readonly children: string;
}): React.ReactElement => (
  <a className="text-accent underline" href={`#${GROUND_ID}`}>
    {children}
  </a>
);

/** Where to go when the air of a battle leaves nobody to send. */
function NobodyCanFight({
  campaign,
  otherClimate = false,
}: {
  readonly campaign: ICampaign;
  /** The host chose the climate, and can choose another. */
  readonly otherClimate?: boolean;
}): React.ReactElement {
  return (
    <Notice tone="warning" data-testid="launch-nobody-can-fight">
      None of your units can fight in the air of this battle.{' '}
      {campaign.coopSession?.mode === 'guest' ? (
        'The host can decline the battle.'
      ) : otherClimate ? (
        <>
          <ClimateLink>Choose another climate</ClimateLink>, or bring a unit
          that can.
        </>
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
  site,
  waitingForMap,
  arrivalOf,
  toRoll,
  rollResults,
}: ISinglePlayerMissionLaunchSurfaceProps): React.ReactElement {
  const facts = battle ? battleFacts(battle, loadedCampaign) : [];
  return (
    <PageLayout
      title="Mission Launch"
      subtitle={`${loadedCampaign.name} - ${missionDisplayName}`}
      breadcrumbs={breadcrumbs}
      hideBreadcrumbsOnPhone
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
          {rollResults}

          <MissionReadinessPanel
            arrivalOf={arrivalOf}
            projection={readinessProjection}
            waitingForMap={waitingForMap}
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
          className={`lg:sticky lg:top-6 lg:self-start ${site ? 'lg:col-start-3 lg:row-span-2 lg:row-start-1' : ''}`}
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
                ...chanceFacts(toRoll),
                ...(site
                  ? facts
                      .filter(({ label }) => label !== 'Ground')
                      .map(({ label, value }) => ({
                        label,
                        value:
                          label === 'Goal' ? (
                            <>
                              {value}
                              <GroundLink />
                            </>
                          ) : (
                            value
                          ),
                      }))
                  : facts),
              ]}
            />
            <ArrivalNotes
              arrivals={readinessProjection.selectedRosterUnitIds.map(
                (unitId) => arrivalOf?.(unitId) ?? 'start',
              )}
            />
            <Notice className="mt-3" data-testid="mission-launch-error">
              {launchError}
            </Notice>
            <Button
              variant="primary"
              fullWidth
              className="mt-4"
              data-testid="launch-mission-direct"
              disabled={!readinessProjection.canLaunch || waitingForMap}
              aria-describedby={waitingForMap ? WAITING_FOR_MAP_ID : undefined}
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
            {waitingForMap && <WaitingForMap id={WAITING_FOR_MAP_ID} />}
          </CampaignPanel>
        </aside>
        {site && <div className="min-w-0 lg:col-span-2">{site}</div>}
      </div>
      <CampaignAvailabilityFooter
        campaignId={loadedCampaign.id}
        coopSession={loadedCampaign.coopSession}
      />
    </PageLayout>
  );
}

export function CoopMissionLaunchSurface({
  localChoice,
  battle,
  ground,
  onGroundChange,
  playerUnits,
  hidden,
  onHiddenChange,
  arrival,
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
  barredUnits,
  nobodyCanFight,
  site,
  waitingForMap,
  rulesPrompts,
  battleNotice,
  battleOpen,
}: ICoopMissionLaunchSurfaceProps): React.ReactElement {
  const { allChosen, canLaunch, noDeploy, tooManyDeploy } = readiness;
  const sessionId = getCoopMatchId(loadedCampaign.coopSession);
  const guest = loadedCampaign.coopSession.mode === 'guest';
  const climateChosen = !guest && !!ground && 'climate' in ground;
  const ownGround = battle
    ? battleGround(battle)
    : titleWords(missionMap(battle).terrain);
  const chosenGround = guest
    ? hostGround
    : ground && !('climate' in ground)
      ? groundWords(ground)
      : undefined;
  const groundText =
    chosenGround ??
    (guest ? `${ownGround}, Unless the Host Changes It` : ownGround);
  const facts = battle
    ? battleFacts(battle, loadedCampaign, () => groundText).filter(
        // The panel of the site says it.
        ({ label }) => !site || label !== 'Ground',
      )
    : [];
  const launchGoal = battleOpen
    ? undefined
    : facts.find(({ label }) => label === 'Goal');
  const disabled =
    isLaunching ||
    (!guest &&
      (!canLaunch ||
        dayAdvanceInFlight ||
        participationUnconfirmed ||
        checkingAir ||
        waitingForMap ||
        barredUnits.length > 0));
  const reasonId =
    barredUnits.length > 0
      ? BARRED_ID
      : !guest && waitingForMap
        ? WAITING_FOR_MAP_ID
        : undefined;

  return (
    <PageLayout
      title="Co-op Mission Launch"
      subtitle={`${loadedCampaign.name} - ${missionDisplayName}`}
      breadcrumbs={breadcrumbs}
      hideBreadcrumbsOnPhone
    >
      <CampaignNavigation
        campaignId={loadedCampaign.id}
        currentPage="missions"
        missionLaunch
        coopSession={loadedCampaign.coopSession}
      />
      <CoopAccessEndedNotice coopSession={loadedCampaign.coopSession} />

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,36rem)] lg:grid-rows-[auto_1fr] lg:gap-x-6">
        <div className="min-w-0 empty:hidden lg:col-start-2 lg:row-start-1">
          {sessionId && (
            <SharedBattleRulesPanelConnected
              campaignId={loadedCampaign.id}
              sessionId={sessionId}
              refreshKey={rulesPrompts}
              missionLaunch
            />
          )}
        </div>
        <div className="min-w-0 space-y-3 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          {nobodyCanFight && (
            <NobodyCanFight
              campaign={loadedCampaign}
              otherClimate={climateChosen}
            />
          )}
          {children}
          {guest ? (
            <MissionHiddenWords hidden={battleOpen ? '' : hidden} />
          ) : (
            <MissionHiddenControl
              hidden={hidden}
              disabled={isLaunching}
              onChange={onHiddenChange}
            />
          )}
          {barredUnits.length > 0 ? (
            <Notice tone="warning" data-testid="coop-launch-air-bars-force">
              <p id={BARRED_ID}>
                {site
                  ? barredUnits.join(', ')
                  : 'A deploying force holds a unit that'}{' '}
                cannot fight in this battle&apos;s air. Pick another force,{' '}
                {climateChosen && (
                  <>
                    <ClimateLink>choose another climate</ClimateLink>,{' '}
                  </>
                )}
                or move the unit out.
              </p>
            </Notice>
          ) : null}

          {!allChosen ? (
            <p
              data-testid="coop-launch-waiting"
              className="text-text-theme-secondary text-sm [overflow-wrap:anywhere]"
            >
              Waiting for {waitingFor ?? 'the other player'}&apos;s pick
              {guest
                ? '.'
                : ' - the launch button enables once every player chooses.'}
            </p>
          ) : null}

          {noDeploy ? (
            <Notice tone="warning" data-testid="coop-launch-zero-deploy-block">
              No player chose to deploy - the mission cannot launch (at least
              one player must take the field).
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

          {battleNotice}
          {dayAdvanceInFlight && !guest ? (
            <p role="status" className="text-text-theme-secondary text-sm">
              The campaign clock is advancing.
            </p>
          ) : null}
          {!battleOpen && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {(guest || launchGoal) && (
                <div
                  id="coop-launch-context"
                  className={`min-w-0 text-sm [overflow-wrap:anywhere] ${guest ? 'flex-[1_1_12rem]' : 'basis-full sm:flex-1'}`}
                >
                  {launchGoal && (
                    <p className="text-text-theme-primary">
                      <strong>{launchGoal.label}</strong> ·{' '}
                      <span>{launchGoal.value}</span>
                      {site && !(guest && hostGround) && <GroundLink />}
                    </p>
                  )}
                  {guest && (
                    <p
                      id="coop-join-guidance"
                      className="text-text-theme-secondary mt-1"
                    >
                      <span>The host starts this mission.</span>{' '}
                      {localChoice === 'deploy'
                        ? 'Join opens the battle if it’s ready.'
                        : 'Join returns you to the campaign.'}
                    </p>
                  )}
                </div>
              )}
              {!guest && waitingForMap && (
                <WaitingForMap id={WAITING_FOR_MAP_ID} />
              )}
              {!guest && (
                <SettleCoopBattleButton
                  disabled={disabled}
                  reasonId={reasonId}
                  onSettle={onSettle}
                />
              )}
              <Button
                variant="primary"
                data-testid={
                  guest ? 'coop-join-mission' : 'coop-launch-mission'
                }
                disabled={disabled}
                isLoading={isLaunching}
                aria-busy={isLaunching}
                aria-describedby={
                  [reasonId, (guest || launchGoal) && 'coop-launch-context']
                    .filter(Boolean)
                    .join(' ') || undefined
                }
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
            </div>
          )}
        </div>
        <div className="min-w-0 space-y-3 lg:col-start-2 lg:row-start-2">
          {battle && (
            <CampaignPanel title="Mission Briefing">
              <CampaignFactList
                className="[overflow-wrap:anywhere] sm:[&_dd]:text-left sm:[&>div]:grid sm:[&>div]:grid-cols-[8rem_minmax(0,1fr)]"
                data-testid="coop-launch-battle"
                facts={facts.filter((fact) => fact !== launchGoal)}
              />
            </CampaignPanel>
          )}
          {guest && !battle && (
            <p
              data-testid="coop-guest-ground"
              className="border-edge-box text-text-theme-secondary rounded-control max-w-xl border px-3 py-2 text-sm font-normal"
            >
              Ground · {groundText}
            </p>
          )}
          {arrival}
          {site}
          {!guest && !site && (
            <MissionGroundControl
              ground={ground}
              own={ownGround}
              map={missionMap(battle, ground, playerUnits)}
              mission={
                battle &&
                battleSetup(battle).victoryConditions.find(
                  (condition) => condition.mission,
                )?.mission
              }
              hidden={hidden}
              units={unitsOnMap(battle, playerUnits)}
              disabled={isLaunching}
              onChange={onGroundChange}
            />
          )}
        </div>
      </div>
    </PageLayout>
  );
}
