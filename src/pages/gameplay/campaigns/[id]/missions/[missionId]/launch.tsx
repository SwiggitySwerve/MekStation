import { useRouter } from 'next/router';
/**
 * A co-op launch waits for every player's pick and needs one who deploys; a
 * solo campaign has no pick.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { CoopBattleNotice } from '@/components/campaign/coop/CoopBattleNotice';
import { useCoopBattles } from '@/components/campaign/coop/useCoopBattles';
import {
  coopMemberName,
  useCoopParticipants,
} from '@/components/campaign/coop/useCoopParticipants';
import { useStarMap } from '@/components/campaign/useStarMap';
import { useLeaveSignal } from '@/hooks/useLeaveSignal';
import { selectRepairBay } from '@/lib/campaign/bays/campaignBaySelectors';
import {
  battleToFight,
  isSameBattle,
} from '@/lib/campaign/contracts/contractBattles';
import {
  coopLaunchReadiness,
  hasCoopSession,
} from '@/lib/campaign/coop/coopMissionLaunchAttempt';
import { customMissionObjective } from '@/lib/campaign/coop/coopMissionMatchConfig';
import { whyCampaignUnitStaysHome } from '@/lib/campaign/coop/missionForces';
import {
  battleLastTurn,
  battleSetup,
} from '@/lib/campaign/encounter/buildEncounterFromScenario';
import {
  forcesToRoll,
  forceStaysOut,
} from '@/lib/campaign/encounter/missionArrivals';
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
  CoopReinforcements,
  type IDeployment,
} from '@/pages-modules/gameplay/campaigns/CoopReinforcements';
import {
  arrivalChoiceWords,
  MissionArrivalControl,
} from '@/pages-modules/gameplay/campaigns/MissionArrivalControl';
import { launchedBattleName } from '@/pages-modules/gameplay/campaigns/missionContractDisplay';
import {
  type IMissionPlayer,
  MissionForcesPanel,
} from '@/pages-modules/gameplay/campaigns/MissionForcesPanel';
import { groundWords } from '@/pages-modules/gameplay/campaigns/MissionGroundControl';
import {
  missionGroundKey,
  readMissionGround,
  readMissionHidden,
  readMissionLater,
  saveMissionGround,
  saveMissionHidden,
  saveMissionLater,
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
import { useHostRolls } from '@/pages-modules/gameplay/campaigns/useHostRolls';
import {
  type MissionForcePick,
  useMissionForces,
} from '@/pages-modules/gameplay/campaigns/useMissionForces';
import {
  useArrivalsToTell,
  useReinforcementTerms,
} from '@/pages-modules/gameplay/campaigns/useReinforcementTerms';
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
  const [chosenLater, setChosenLater] = useState(false);
  const mission = missionForCampaign(campaign, missionKey);
  // A refusal names the contract's system, from the map once it is here.
  const { map } = useStarMap(!!mission?.systemId);
  // The forces whose reinforcement roll the player has yet to read, and the
  // battle they rolled for: a roll can add a more urgent one.
  const [rolled, setRolled] = useState<{
    readonly battleId: string;
    readonly forces: readonly string[];
  } | null>(null);
  const hosting = campaign?.coopSession?.mode === 'host';
  const ownBattle = battleToFight(mission, battleKey ?? rolled?.battleId);
  const rolledCount = Object.keys(ownBattle?.reinforcements ?? {}).length;
  const laterAllowed = !!campaign?.options.reinforcementsArriveLater;
  const toTell = useArrivalsToTell(
    campaign,
    missionKey,
    ownBattle,
    chosenLater,
  );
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
  } = useMissionForces(campaign, missionKey, {
    ground: ground ? groundWords(ground) : undefined,
    later: toTell,
  });
  const hostRecord = records.find((record) => record.role === 'host');
  const hostLater = hosting ? undefined : hostRecord?.later;
  const battle =
    hostLater && !battleKey
      ? battleToFight(mission, hostLater.battleId)
      : ownBattle;
  useHostRolls(campaign, battle, hostLater);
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
  // Several battles of a contract can run at once. A guest who picked none is
  // told about another one too; it does not stand in for the one shown.
  const ofMission = battles.filter(({ missionId }) => missionId === missionKey);
  const ofThisPage = ofMission.find(({ scenarioId }) =>
    isSameBattle(mission, scenarioId, battle?.id),
  );
  const launched = ofThisPage ?? (battleKey ? undefined : ofMission[0]);
  const isGameMaster = useHostsCoopSession(campaign?.coopSession);
  const { list: members } = useCoopParticipants(matchId ?? undefined);
  const rosterUnits = useCampaignRosterStore((state) => state.units);
  const rosterPilots = useCampaignRosterStore((state) => state.pilots);
  const assignedDesigns = useAssignedDesignAdmissions(
    campaign?.id,
    rosterUnits,
    catalog,
  );
  const battleId = battle?.id;
  const airRefusals = useAirRefusals(rosterUnits, harmfulBattleAir(battle));
  const told =
    battle && hostLater?.battleId === battle.id ? hostLater : undefined;
  const { terms, unreachable, committed } = useReinforcementTerms(
    campaign,
    missionKey,
    battle,
    rosterUnits,
    hosting ? chosenLater : !!told,
    told,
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
      map,
    ],
  );
  const others = useMemo<readonly IMissionPlayer[]>(() => {
    const names = new Map(
      (members?.participants ?? [])
        .filter(
          (member) =>
            member.participantId !== localPlayerId &&
            (!member.isGameMaster || guestSession),
        )
        .map((member) => [
          member.participantId,
          member.isGameMaster
            ? member.displayName
              ? `${member.displayName} (Host)`
              : 'Host'
            : coopMemberName(member),
        ]),
    );
    const picked = records.filter(
      (record) => record.playerId !== localPlayerId,
    );
    for (const record of picked)
      if (!names.has(record.playerId))
        names.set(
          record.playerId,
          record.role === 'host' ? 'Host' : 'The Other Player',
        );
    return Array.from(names, ([playerId, name]) => ({
      playerId,
      name,
      record: picked.find((record) => record.playerId === playerId),
    }));
  }, [guestSession, localPlayerId, members, records]);
  const deployments = useMemo<readonly IDeployment[]>(
    () =>
      [
        { ...localPick, name: undefined },
        ...others.map(({ name, record }) => ({ ...record, name })),
      ].flatMap(({ choice, forceId, name }) => {
        const force = forceId ? campaign?.forces.get(forceId) : undefined;
        return choice === 'deploy' && force ? [{ name, force }] : [];
      }),
    [campaign, localPick, others],
  );
  const sent = useMemo(
    () =>
      matchId
        ? deployments.flatMap(({ force }) => force.unitIds)
        : readinessProjection.selectedRosterUnitIds,
    [deployments, matchId, readinessProjection.selectedRosterUnitIds],
  );
  const arrivalOf = useMissionArrivals(
    // Everybody in the battle of an intercepted force starts there.
    battle?.interceptedFrom ? undefined : terms,
    rosterUnits,
    sent,
    battle && battleLastTurn(battle),
  );

  const [launchError, setLaunchError] = useState<string | null>(null);
  const [isLaunching, setIsLaunching] = useState(false);
  const untilLeft = useLeaveSignal(`${missionKey} ${battleKey}`);

  useEffect(() => {
    setRolled(null);
    setSelectedRosterUnitIds(null);
    setGround(readMissionGround(groundKey));
    setHidden(readMissionHidden(groundKey));
    setChosenLater(readMissionLater(groundKey));
  }, [groundKey]);

  const handleToggleRosterUnit = useCallback(
    (unitId: string) => {
      setLaunchError(null);
      const selected = readinessProjection.selectedRosterUnitIds;
      setSelectedRosterUnitIds(nextRosterUnitSelection(selected, unitId));
    },
    [readinessProjection.selectedRosterUnitIds],
  );

  /** What a pick comes to: a force that cannot come leaves its player at HQ. */
  const choiceOf = useCallback(
    (pick: MissionForcePick | undefined) => {
      const force = pick?.forceId && campaign?.forces.get(pick.forceId);
      return force && forceStaysOut(terms, force.unitIds)
        ? ('command-hq' as const)
        : pick?.choice;
    },
    [campaign, terms],
  );
  const localChoice = choiceOf(localPick) ?? localPick.choice;
  const readiness = coopLaunchReadiness([
    localChoice,
    ...others.map((player) => choiceOf(player.record)),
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
          ].flatMap((pick) => {
            const { playerId, role, forceId } = pick;
            const force = forceId ? campaign.forces.get(forceId) : undefined;
            const participation = choiceOf(pick);
            return force && participation
              ? [{ playerId, role, participation, force }]
              : [];
          })
        : undefined,
    [campaign, choiceOf, localPick, localPlayerId, others, readiness.allChosen],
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

  const changeLater = useCallback(
    (next: boolean) => {
      setChosenLater(next);
      saveMissionLater(groundKey, next);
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
        localChoice,
        matchId,
        missionKey,
        battleKey: battleId ?? battleKey,
        ground,
        hidden,
        forcesArriveLater: laterAllowed && chosenLater,
        readinessProjection,
        router,
        setIsLaunching,
        setLaunchError,
        store,
        left: untilLeft(),
        onReinforcementsRolled: (forces) => {
          if (battleId) setRolled({ battleId, forces });
        },
        // A contract's next battle can have the same link, and its own choices.
        onLaunched: () => {
          changeGround(null);
          changeHidden('');
          changeLater(false);
        },
      });
    },
    [
      campaign,
      campaignKey,
      contributions,
      localChoice,
      matchId,
      missionKey,
      battleKey,
      battleId,
      ground,
      changeGround,
      hidden,
      changeHidden,
      laterAllowed,
      chosenLater,
      changeLater,
      readinessProjection,
      router,
      store,
      untilLeft,
    ],
  );
  const handleLaunch = useCallback(() => void launch(false), [launch]);

  const pending = renderPendingCampaignPage(shell, {
    title: 'Mission Launch',
    subtitle: 'Loading mission launch surface...',
  });
  if (pending) return pending;

  const loadedCampaign = getLoadedCampaign(shell);
  const battleHref = (id: string) =>
    `/gameplay/campaigns/${encodeURIComponent(loadedCampaign.id)}/missions/${encodeURIComponent(missionKey ?? '')}/launch?battle=${encodeURIComponent(id)}`;
  const missionDisplayName = mission?.name ?? 'Selected mission';
  const whyStaysHome = (unitId: string) =>
    whyCampaignUnitStaysHome(loadedCampaign, unitId) ??
    airRefusals?.get(unitId);

  const rollResults = (
    <ReinforcementResults
      forces={rolled?.forces ?? []}
      battle={battle}
      campaign={loadedCampaign}
      arrivalOf={arrivalOf}
      units={readinessProjection.units}
      canLaunch={matchId ? readiness.canLaunch : readinessProjection.canLaunch}
      battleHref={battleHref}
      onClose={() => setRolled((last) => last && { ...last, forces: [] })}
      onLaunch={handleLaunch}
    />
  );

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
        rollResults={rollResults}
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

  const battleOpen = !!ofThisPage && ofThisPage.state !== 'no-result';
  const deploying = (contributions ?? []).filter(
    ({ participation }) => participation === 'deploy',
  );
  return (
    <CoopMissionLaunchSurface
      localChoice={localChoice}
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
      arrival={
        battle &&
        !battle.interceptedFrom &&
        (hosting ? (
          <MissionArrivalControl
            later={terms !== undefined}
            allowed={laterAllowed}
            rolled={rolledCount > 0}
            disabled={isLaunching}
            onChange={(next) => {
              setLaunchError(null);
              changeLater(next);
            }}
          />
        ) : (
          <p
            data-testid="coop-guest-arrival"
            className="border-edge-box text-text-theme-secondary rounded-control max-w-xl border px-3 py-2 text-sm font-normal"
          >
            Arrival · {arrivalChoiceWords(terms !== undefined)}
          </p>
        ))
      }
      hostGround={hostRecord?.ground}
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
      battleOpen={battleOpen}
      battleNotice={
        launched && (
          <CoopBattleNotice
            campaignId={loadedCampaign.id}
            sessionId={matchId ?? undefined}
            battle={launched}
            isHost={false}
            name={
              ofThisPage
                ? undefined
                : launchedBattleName(
                    mission,
                    launched.scenarioId,
                    loadedCampaign.forces,
                  )
            }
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
        hostChoice={
          guestSession && !battleOpen ? choiceOf(hostRecord) : undefined
        }
        hidden={hidden}
        customObjective={
          !!battle &&
          !!customMissionObjective(battleSetup(battle).victoryConditions)
        }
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
      {terms && battle && !battle.interceptedFrom && (
        <CoopReinforcements
          deployments={deployments}
          terms={terms}
          battle={battle}
          campaign={loadedCampaign}
          arrivalOf={arrivalOf}
          numbersKnown={hosting || !!told}
          units={readinessProjection.units}
          battleHref={battleHref}
        />
      )}
      {rollResults}
    </CoopMissionLaunchSurface>
  );
}
