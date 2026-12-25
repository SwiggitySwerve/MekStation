import { useRouter } from 'next/router';
/**
 * Co-op Mission Launch Page
 *
 * The `/gameplay/campaigns/[id]/missions/[missionId]/launch` route added
 * by `wire-coop-campaign-route` (Wave 6.1, task 3.1). The route is the
 * pre-launch handshake for co-op missions: each player picks `deploy`
 * or `command-hq`, and the launch button stays gated until both have
 * picked. The zero-`deploy` rule from `add-coop-campaign-play` (Wave 5)
 * blocks the launch if neither player chose to deploy.
 *
 * For a single-player (non-co-op) campaign the route SHALL skip the
 * picker and launch directly (existing single-player behavior is
 * preserved - spec scenario "non-co-op mission skips the picker and
 * launches directly").
 *
 * `useMissionForces` holds who brings which force; the launch waits until
 * every player has picked.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { CoopBattleNotice } from '@/components/campaign/coop/CoopBattleNotice';
import { useCoopBattles } from '@/components/campaign/coop/useCoopBattles';
import {
  coopMemberName,
  useCoopParticipants,
} from '@/components/campaign/coop/useCoopParticipants';
import { selectRepairBay } from '@/lib/campaign/bays/campaignBaySelectors';
import { battleToFight } from '@/lib/campaign/contracts/contractBattles';
import {
  coopLaunchReadiness,
  hasCoopSession,
} from '@/lib/campaign/coop/coopMissionLaunchAttempt';
import { whyCampaignUnitStaysHome } from '@/lib/campaign/coop/missionForces';
import { battleLastTurn } from '@/lib/campaign/encounter/buildEncounterFromScenario';
import { forcesToRoll } from '@/lib/campaign/encounter/missionArrivals';
import { useDayAdvanceInFlight } from '@/lib/campaign/hooks/useDayAdvanceInFlight';
import { useHostsCoopSession } from '@/lib/campaign/hooks/useHostsCoopSession';
import { harmfulBattleAir } from '@/lib/campaign/readiness/airReadiness';
import { buildMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import { useAirRefusals } from '@/lib/campaign/readiness/useAirRefusals';
import { useAssignedDesignAdmissions } from '@/lib/campaign/readiness/useAssignedDesignAdmissions';
import { useCombatCatalog } from '@/lib/campaign/readiness/useCombatCatalog';
import { useMissionArrivals } from '@/lib/campaign/readiness/useMissionArrivals';
import { useReadinessAuthority } from '@/lib/campaign/readiness/useReadinessAuthority';
import {
  getLoadedCampaign,
  renderPendingCampaignPage,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import {
  type IMissionPlayer,
  MissionForcesPanel,
} from '@/pages-modules/gameplay/campaigns/MissionForcesPanel';
import { groundWords } from '@/pages-modules/gameplay/campaigns/MissionGroundControl';
import {
  missionGroundKey,
  readMissionGround,
  readMissionHidden,
  saveMissionGround,
  saveMissionHidden,
} from '@/pages-modules/gameplay/campaigns/missionGroundDraft';
import {
  battleKeyFromRouter,
  customizerResultFromRouter,
  type MissionGround,
  missionKeyFromRouter,
} from '@/pages-modules/gameplay/campaigns/missionLaunchPage.helpers';
import {
  launchMissionFromPage,
  missionForCampaign,
} from '@/pages-modules/gameplay/campaigns/missionLaunchPage.launch';
import {
  CoopMissionLaunchSurface,
  SinglePlayerMissionLaunchSurface,
} from '@/pages-modules/gameplay/campaigns/missionLaunchPage.surfaces';
import { ReinforcementResults } from '@/pages-modules/gameplay/campaigns/ReinforcementResults';
import { nextRosterUnitSelection } from '@/pages-modules/gameplay/campaigns/rosterUnitSelection';
import { useGuestForces } from '@/pages-modules/gameplay/campaigns/useGuestForces';
import { useMissionForces } from '@/pages-modules/gameplay/campaigns/useMissionForces';
import { useReinforcementTerms } from '@/pages-modules/gameplay/campaigns/useReinforcementTerms';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { ForceRole } from '@/types/campaign/enums';

export default function CoopMissionLaunchPage(): React.ReactElement {
  const router = useRouter();
  const catalog = useCombatCatalog(router.asPath);
  const shell = useCampaignPageShell('Mission Launch');
  const campaignKey = shell.routeCampaignId;
  const missionKey = missionKeyFromRouter(router);
  const battleKey = battleKeyFromRouter(router);
  const customizerResult = customizerResultFromRouter(router);

  const store = shell.store;
  const dayAdvanceInFlight = useDayAdvanceInFlight();
  const campaign = shell.campaign;
  const readinessAuthority = useReadinessAuthority(campaign?.id, campaign);
  const groundKey = missionGroundKey(campaignKey, missionKey, battleKey);
  const [ground, setGround] = useState<MissionGround | null>(null);
  const [hidden, setHidden] = useState('');
  const {
    matchId,
    localPlayerId,
    localPick,
    records,
    refusal,
    unconfirmed,
    rulesPrompts,
    battlePrompts,
    choose,
  } = useMissionForces(
    campaign,
    missionKey,
    ground ? groundWords(ground) : undefined,
  );
  useGuestForces(campaign);
  // A guest waits here for the launch; the host's page goes on by itself.
  const guestSession =
    campaign?.coopSession?.mode === 'guest' ? campaign.coopSession : undefined;
  const { battles, refresh: readBattles } = useCoopBattles(
    campaign?.id,
    guestSession,
  );
  useEffect(() => {
    if (battlePrompts > 0) void readBattles();
  }, [battlePrompts, readBattles]);
  const launched = battles.find(({ missionId }) => missionId === missionKey);
  const isGameMaster = useHostsCoopSession(campaign?.coopSession);
  const { list: members } = useCoopParticipants(matchId ?? undefined);
  const rosterUnits = useCampaignRosterStore((state) => state.units);
  const rosterPilots = useCampaignRosterStore((state) => state.pilots);
  const assignedDesigns = useAssignedDesignAdmissions(
    campaign?.id,
    rosterUnits,
    catalog,
  );
  const mission = missionForCampaign(campaign, missionKey);
  // The forces whose reinforcement roll the player has yet to read, and the
  // battle they rolled for: a roll can add a more urgent one.
  const [rolled, setRolled] = useState<{
    readonly battleId: string;
    readonly forces: readonly string[];
  } | null>(null);
  const battle = battleToFight(mission, battleKey ?? rolled?.battleId);
  const battleId = battle?.id;
  const airRefusals = useAirRefusals(rosterUnits, harmfulBattleAir(battle));
  const { terms, unreachable, committed } = useReinforcementTerms(
    campaign,
    missionKey,
    battle,
    rosterUnits,
  );
  const [selectedRosterUnitIds, setSelectedRosterUnitIds] = useState<
    readonly string[] | null
  >(null);
  const readinessProjection = useMemo(
    () =>
      buildMissionReadinessProjection({
        catalog,
        assignedDesigns,
        airRefusals,
        campaignId: campaign?.id ?? campaignKey ?? 'campaign-pending',
        mission,
        today: campaign?.currentDate,
        units: rosterUnits,
        campaign,
        authority: readinessAuthority,
        pilots: rosterPilots,
        repairBay: selectRepairBay(campaign ?? null),
        selectedRosterUnitIds: selectedRosterUnitIds ?? undefined,
        present: terms?.present,
        unreachable,
        committed,
        baseCampaignHref: campaign
          ? `/gameplay/campaigns/${encodeURIComponent(campaign.id)}`
          : undefined,
      }),
    [
      airRefusals,
      assignedDesigns,
      campaign,
      campaignKey,
      readinessAuthority,
      catalog,
      mission,
      rosterPilots,
      rosterUnits,
      selectedRosterUnitIds,
      terms,
      unreachable,
      committed,
    ],
  );
  const arrivalOf = useMissionArrivals(
    // Everybody in the battle of an intercepted force starts there.
    battle?.interceptedFrom ? undefined : terms,
    rosterUnits,
    readinessProjection.selectedRosterUnitIds,
    battle && battleLastTurn(battle),
  );

  const [launchError, setLaunchError] = useState<string | null>(null);
  const [isLaunching, setIsLaunching] = useState(false);

  useEffect(() => {
    setRolled(null);
    setSelectedRosterUnitIds(null);
    setGround(readMissionGround(groundKey));
    setHidden(readMissionHidden(groundKey));
  }, [groundKey]);

  const handleToggleRosterUnit = useCallback(
    (unitId: string) => {
      setLaunchError(null);
      const selected = readinessProjection.selectedRosterUnitIds;
      setSelectedRosterUnitIds(nextRosterUnitSelection(selected, unitId));
    },
    [readinessProjection.selectedRosterUnitIds],
  );

  const others = useMemo<readonly IMissionPlayer[]>(() => {
    const names = new Map(
      (members?.participants ?? [])
        .filter(
          (member) =>
            !member.isGameMaster && member.participantId !== localPlayerId,
        )
        .map((member) => [member.participantId, coopMemberName(member)]),
    );
    const picked = records.filter(
      (record) => record.playerId !== localPlayerId,
    );
    for (const record of picked)
      if (!names.has(record.playerId))
        names.set(
          record.playerId,
          record.role === 'host' ? 'The Game Master' : 'The Other Player',
        );
    return Array.from(names, ([playerId, name]) => ({
      playerId,
      name,
      record: picked.find((record) => record.playerId === playerId),
    }));
  }, [localPlayerId, members, records]);
  const readiness = coopLaunchReadiness([
    localPick.choice,
    ...others.map((player) => player.record?.choice),
  ]);
  const contributions = useMemo(
    () =>
      campaign && readiness.allChosen
        ? [
            {
              playerId: localPlayerId,
              role: campaign.coopSession?.mode ?? 'host',
              ...localPick,
            },
            ...others.flatMap((player) => player.record ?? []),
          ].flatMap(({ playerId, role, choice, forceId }) => {
            const force = forceId ? campaign.forces.get(forceId) : undefined;
            return force
              ? [{ playerId, role, participation: choice, force }]
              : [];
          })
        : undefined,
    [campaign, localPick, localPlayerId, others, readiness.allChosen],
  );

  const changeGround = useCallback(
    (next: MissionGround | null) => {
      setGround(next);
      saveMissionGround(groundKey, next);
    },
    [groundKey],
  );

  const changeHidden = useCallback(
    (next: string) => {
      setHidden(next);
      saveMissionHidden(groundKey, next);
    },
    [groundKey],
  );

  const launch = useCallback(
    async (settle: boolean) => {
      await launchMissionFromPage({
        settle,
        campaign,
        campaignKey,
        contributions,
        localChoice: localPick.choice,
        matchId,
        missionKey,
        battleKey: battleId ?? battleKey,
        ground,
        hidden,
        readinessProjection,
        router,
        setIsLaunching,
        setLaunchError,
        store,
        onReinforcementsRolled: (forces) => {
          if (battleId) setRolled({ battleId, forces });
        },
        // A contract's next battle can have the same link, and its own choices.
        onLaunched: () => {
          changeGround(null);
          changeHidden('');
        },
      });
    },
    [
      campaign,
      campaignKey,
      contributions,
      localPick.choice,
      matchId,
      missionKey,
      battleKey,
      battleId,
      ground,
      changeGround,
      hidden,
      changeHidden,
      readinessProjection,
      router,
      store,
    ],
  );
  const handleLaunch = useCallback(() => void launch(false), [launch]);

  const pending = renderPendingCampaignPage(shell, {
    title: 'Mission Launch',
    subtitle: 'Loading mission launch surface...',
  });
  if (pending) return pending;

  const loadedCampaign = getLoadedCampaign(shell);
  const missionDisplayName = mission?.name ?? 'Selected mission';
  const whyStaysHome = (unitId: string) =>
    whyCampaignUnitStaysHome(loadedCampaign, unitId) ??
    airRefusals?.get(unitId);

  if (!hasCoopSession(loadedCampaign)) {
    return (
      <SinglePlayerMissionLaunchSurface
        arrivalOf={arrivalOf}
        toRoll={
          terms
            ? forcesToRoll(
                terms,
                readinessProjection.selectedRosterUnitIds,
              ).map((id) => ({
                name: loadedCampaign.forces.get(id)?.name ?? 'Reinforcements',
                chances: terms.chancesOf(id),
              }))
            : []
        }
        rollResults={
          <ReinforcementResults
            forces={rolled?.forces ?? []}
            battle={battle}
            campaign={loadedCampaign}
            arrivalOf={arrivalOf}
            units={readinessProjection.units}
            canLaunch={readinessProjection.canLaunch}
            battleHref={(id) =>
              `/gameplay/campaigns/${encodeURIComponent(loadedCampaign.id)}/missions/${encodeURIComponent(missionKey ?? '')}/launch?battle=${encodeURIComponent(id)}`
            }
            onClose={() => setRolled((last) => last && { ...last, forces: [] })}
            onLaunch={handleLaunch}
          />
        }
        breadcrumbs={shell.breadcrumbs}
        battle={battle}
        customizerResult={customizerResult}
        isLaunching={isLaunching}
        launchError={launchError}
        loadedCampaign={loadedCampaign}
        missionDisplayName={missionDisplayName}
        missionKey={missionKey}
        onLaunch={handleLaunch}
        onToggleRosterUnit={handleToggleRosterUnit}
        readinessProjection={readinessProjection}
        nobodyCanFight={
          !!airRefusals?.size &&
          readinessProjection.blockedUnitIds.length === rosterUnits.length
        }
      />
    );
  }

  const deploying = (contributions ?? []).filter(
    ({ participation }) => participation === 'deploy',
  );
  return (
    <CoopMissionLaunchSurface
      battle={battle}
      ground={ground}
      onGroundChange={(next) => {
        setLaunchError(null);
        changeGround(next);
      }}
      playerUnits={deploying.reduce(
        (sum, { force }) => sum + force.unitIds.length,
        0,
      )}
      hidden={hidden}
      onHiddenChange={(next) => {
        setLaunchError(null);
        changeHidden(next);
      }}
      hostGround={records.find((record) => record.role === 'host')?.ground}
      breadcrumbs={shell.breadcrumbs}
      isLaunching={isLaunching}
      dayAdvanceInFlight={dayAdvanceInFlight}
      launchError={launchError}
      loadedCampaign={loadedCampaign}
      missionDisplayName={missionDisplayName}
      onLaunch={handleLaunch}
      onSettle={() => launch(true)}
      readiness={readiness}
      checkingAir={airRefusals === null}
      airBarsForce={deploying.some(({ force }) =>
        force.unitIds.some((unitId) => airRefusals?.has(unitId)),
      )}
      nobodyCanFight={
        !!airRefusals?.size &&
        rosterUnits.every(({ unitId }) => whyStaysHome(unitId))
      }
      waitingFor={others.find((player) => !player.record)?.name}
      participationRefusal={refusal}
      participationUnconfirmed={unconfirmed}
      rulesPrompts={rulesPrompts}
      battleOpen={!!launched && launched.state !== 'no-result'}
      battleNotice={
        launched && (
          <CoopBattleNotice
            campaignId={loadedCampaign.id}
            sessionId={matchId ?? undefined}
            battle={launched}
            isHost={false}
            onRecorded={readBattles}
          />
        )
      }
    >
      <MissionForcesPanel
        campaignId={loadedCampaign.id}
        forces={Array.from(loadedCampaign.forces.values()).filter(
          (force) =>
            force.unitIds.length > 0 && force.forceType !== ForceRole.SECURITY,
        )}
        localPlayerId={localPlayerId}
        localPick={localPick}
        others={others}
        isGameMaster={isGameMaster}
        whyStaysHome={(unitId) => {
          const why = whyStaysHome(unitId);
          if (!why) return undefined;
          const unit = rosterUnits.find((entry) => entry.unitId === unitId);
          return `${unit?.unitName ?? unitId}: ${why}`;
        }}
        onChoose={(playerId, pick) => {
          setLaunchError(null);
          choose(playerId, pick);
        }}
      />
    </CoopMissionLaunchSurface>
  );
}
