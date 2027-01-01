import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';

import { CampaignNavigation } from '@/components/campaign/CampaignNavigation';
import { DamagedCampaignPage } from '@/components/campaign/CampaignRepair';
import { CampaignCoopRouteSurfaceConnected } from '@/components/campaign/coop';
import { CampaignHomeDoor } from '@/components/campaign/coop/CampaignHomeDoor';
import { CoopBattleNotice } from '@/components/campaign/coop/CoopBattleNotice';
import { CoopPlayersPanel } from '@/components/campaign/coop/CoopPlayersPanel';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { useCoopBattles } from '@/components/campaign/coop/useCoopBattles';
import { CampaignDashboard } from '@/components/campaign/dashboard/CampaignDashboard';
import { ForceCounts } from '@/components/campaign/dashboard/CampaignDashboardCards';
import { DayReportPanel } from '@/components/campaign/DayReportPanel';
import { Notice, PageLayout } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { useLeaveSignal } from '@/hooks/useLeaveSignal';
import { selectRepairBay } from '@/lib/campaign/bays/campaignBaySelectors';
import { canUseCampaignGmControls } from '@/lib/campaign/campaignAuthority';
import { getCoopMatchId } from '@/lib/campaign/coop/coopRuntimeSession';
import { materializeCampaignMissionEncounter } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter';
import { factionName } from '@/lib/campaign/factionName';
import { extractForceSnapshot } from '@/lib/campaign/hooks/useCampaignDashboardSummary';
import { useDayAdvanceInFlight } from '@/lib/campaign/hooks/useDayAdvanceInFlight';
import { useHostsCoopSession } from '@/lib/campaign/hooks/useHostsCoopSession';
import { getDeviceId } from '@/lib/campaign/persistence/deviceId';
import { canLoadCampaignDashboard } from '@/lib/campaign/persistence/serializeCampaign';
import { readLaunchAssignedDesigns } from '@/lib/campaign/readiness/assignedDesignAdmission';
import {
  type CanonicalCombatCatalogSnapshot,
  admitCampaignLaunch,
  fetchCanonicalCatalogSnapshot,
} from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import {
  buildMissionReadinessProjection,
  selectedRosterUnitsForLaunch,
} from '@/lib/campaign/readiness/missionReadinessProjection';
import { useAssignedDesignAdmissions } from '@/lib/campaign/readiness/useAssignedDesignAdmissions';
import { useReadinessAuthority } from '@/lib/campaign/readiness/useReadinessAuthority';
import { buildEncounterPreBattleHref } from '@/lib/encounters/encounterRouteIdentity';
import { CampaignLoadFailurePage } from '@/pages-modules/gameplay/campaigns/CampaignLoadFailure';
import { useCampaignRouteLoader } from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { requireReadyUnits } from '@/pages-modules/gameplay/campaigns/missionLaunchPage.guards';
import { withLaunchedEncounter } from '@/pages-modules/gameplay/campaigns/missionLaunchPage.helpers';
import { syncLaunchedMission } from '@/pages-modules/gameplay/campaigns/missionLaunchPage.launch';
import { useCampaignDamageStore } from '@/stores/campaign/campaignRepair';
import { generateId } from '@/stores/campaign/campaignRosterStore.helpers';
import { withRoomAdvice } from '@/stores/campaign/campaignStorageFull';
import { whileStaying } from '@/stores/campaign/campaignVisit';
import {
  coopRecordAuthHeaders,
  readSaveRefusal,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import {
  legacyCombatStateFlagKey,
  pendingQuarantineKey,
} from '@/types/campaign/LegacyCombatStateMigration';
import { createMission as createCampaignMission } from '@/types/campaign/Mission';

import { BattleLossOffers } from './BattleLossOffers';
import {
  useCampaignDayReports,
  useCampaignLaunchHead,
  useClientReady,
  useDailyBattleAudit,
  useOutcomeApplyErrors,
  usePendingOutcomes,
} from './CampaignDashboardPage.hooks';
import {
  classifyLaunchFailure,
  resolveDashboardLaunchForces,
} from './CampaignDashboardPage.launch';
import {
  CampaignAccessRow,
  CampaignHeaderContent,
  CampaignNotFoundState,
  CampaignOperationsCard,
  CampaignRosterCard,
} from './CampaignDashboardPage.sections';
import { finishedMissionCount } from './CampaignDashboardPage.utils';
import {
  dashboardFooter,
  dashboardRowFigures,
  dashboardRowReason,
  dashboardRowValue,
} from './CampaignDashboardRow';
import { CampaignDeleteButton } from './CampaignDeleteButton';
import { CampaignSaveStatusCard } from './CampaignSaveStatusCard';
import { DailyBattleAuditFeed } from './DailyBattleAuditFeed';
import { LegacyCombatStateFlagsBanner } from './LegacyCombatStateFlagsBanner';
import { missionReason } from './missionReason';
import {
  hasRecoveredResults,
  PendingOutcomesBanner,
} from './PendingOutcomesBanner';
import { rosterCanCrew } from './rosterCanCrew';

export default function CampaignDashboardPage(): React.ReactElement {
  const router = useRouter();
  const store = useCampaignStore();
  const rosterStore = useCampaignRosterStore;

  const liveCampaign = useStore(store, (state) => state.campaign);
  const rosterUnits = rosterStore((state) => state.units);
  const pilots = rosterStore((state) => state.pilots);
  const missions = rosterStore((state) => state.getMissionHistory());
  const missionCount = rosterStore((state) => state.missionCount);
  const isAdvancing = useDayAdvanceInFlight();

  const isClient = useClientReady();
  const launchHead = useCampaignLaunchHead(liveCampaign?.id);
  const rehydratedCampaignId = useStore(
    store,
    (state) => state.rehydratedCampaignId,
  );
  const routeLoader = useCampaignRouteLoader({
    campaign: liveCampaign,
    isClient,
    router,
    rehydratedCampaignId,
  });
  // A browser cache can render before the server validates its contents.
  const campaign =
    routeLoader.campaign && canLoadCampaignDashboard(routeLoader.campaign)
      ? routeLoader.campaign
      : null;
  const hostsSession = useHostsCoopSession(campaign?.coopSession);
  const readOnly = useCampaignDamageStore(({ damaged }) =>
    campaign ? !!damaged[campaign.id] : false,
  );
  const repair = campaign?.battleCorrections?.findLast(
    (entry) => 'repairOf' in entry && entry.repairOf,
  );
  const repairedAt = repair?.correctedAt;
  // The app scrolls its main pane, which survives navigation between campaigns.
  useEffect(() => {
    if (repairedAt && !router.asPath?.includes('#')) {
      const main = document.querySelector('main');
      if (main) main.scrollTop = 0;
    }
  }, [campaign?.id, repairedAt, router.asPath]);
  const { battles, refresh: readBattles } = useCoopBattles(
    campaign?.id,
    campaign?.coopSession,
  );

  const readinessAuthority = useReadinessAuthority(campaign?.id, campaign);

  const pendingOutcomes = usePendingOutcomes();
  const auditEntries = useDailyBattleAudit();
  const applyErrors = useOutcomeApplyErrors();
  const [catalog, setCatalog] = useState<CanonicalCombatCatalogSnapshot>({
    status: 'loading',
  });
  const [isGenerating, setIsGenerating] = useState(false);
  const untilLeft = useLeaveSignal(readOnly ? null : campaign?.id);
  const [missionGenerationError, setMissionGenerationError] = useState<
    string | null
  >(null);
  const reportLaunchConflict = useCampaignPersistenceStore(
    (s) => s.reportLaunchConflict,
  );
  const clearLaunchConflict = useCampaignPersistenceStore(
    (s) => s.clearLaunchConflict,
  );

  useEffect(() => {
    let cancelled = false;
    void fetchCanonicalCatalogSnapshot().then((snapshot) => {
      if (!cancelled) setCatalog(snapshot);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const assignedDesigns = useAssignedDesignAdmissions(
    campaign?.id,
    rosterUnits,
    catalog,
  );
  const missionReadinessProjection = useMemo(
    () =>
      buildMissionReadinessProjection({
        campaignId: campaign?.id ?? 'campaign-pending',
        mission: undefined,
        units: rosterUnits,
        pilots,
        campaign,
        authority: readinessAuthority,
        repairBay: selectRepairBay(campaign),
        catalog,
        assignedDesigns,
        baseCampaignHref: campaign
          ? `/gameplay/campaigns/${encodeURIComponent(campaign.id)}`
          : undefined,
      }),
    [
      assignedDesigns,
      campaign,
      catalog,
      pilots,
      rosterUnits,
      readinessAuthority,
    ],
  );
  const units = missionReadinessProjection.units.map((entry) => entry.unit);

  const {
    dayReports,
    setDayReports,
    handleAdvanceDay,
    handleAdvanceWeek,
    handleAdvanceMonth,
    dayWarningDialog,
  } = useCampaignDayReports({
    dayReportNotificationsEnabled:
      campaign?.options.enableDayReportNotifications,
    onAdvanceDay: (...choice) => store.getState().advanceDay(...choice),
    onAdvanceDays: (...run) => store.getState().advanceDays(...run),
  });

  const handleGenerateMission = useCallback(async () => {
    const currentCampaign = store.getState().campaign;
    if (!currentCampaign) return;
    // A healthy launch still records its result after leaving the page.
    // A newly blocked campaign must stop before the next write.
    const blocked = () =>
      useCampaignDamageStore.getState().damaged[currentCampaign.id];
    if (blocked()) return;
    const isHere = whileStaying(currentCampaign.id);
    const left = untilLeft();
    setIsGenerating(true);
    setMissionGenerationError(null);
    clearLaunchConflict();

    try {
      if (!missionReadinessProjection.canLaunch) {
        return;
      }

      const deployableUnits = selectedRosterUnitsForLaunch(
        missionReadinessProjection,
      );
      // Re-read the stored copies now; the readiness view's answer may be stale.
      const launchDesigns = await readLaunchAssignedDesigns(
        currentCampaign.id,
        deployableUnits,
      );
      if (blocked() || !isHere()) return;
      const launchGate = admitCampaignLaunch({
        snapshot: {
          campaignId: currentCampaign.id,
          catalog,
          assignedDesigns: launchDesigns,
        },
        expected: { campaignId: currentCampaign.id },
        selectedUnits: deployableUnits,
      });
      if (!launchGate.admitted) {
        setMissionGenerationError(launchGate.blocker.message);
        return;
      }
      const deployedUnitIds = deployableUnits.map((unit) => unit.unitId);
      const missionNumber = missionCount + 1;
      const missionName = `Mission ${missionNumber}`;
      const missionId = `mission-${generateId()}`;
      const mission = createCampaignMission({
        id: missionId,
        name: missionName,
        description: `Campaign mission ${missionNumber}`,
      });
      const launchCampaign: ICampaign = {
        ...currentCampaign,
        missions: new Map(currentCampaign.missions).set(missionId, mission),
      };
      const ownedForces = await resolveDashboardLaunchForces({
        campaignId: currentCampaign.id,
        missionId,
        launchHead,
        ...(currentCampaign.coopSession?.matchId === undefined
          ? {}
          : { sessionId: currentCampaign.coopSession.matchId }),
      });

      if (blocked() || !isHere()) return;
      const result = await materializeCampaignMissionEncounter({
        campaign: launchCampaign,
        missionId,
        rosterUnits: deployableUnits,
        readinessContext: {
          campaign: currentCampaign,
          pilots: rosterStore.getState().pilots,
          rosterUnits: rosterStore.getState().units,
          authority: readinessAuthority,
        },
        catalog,
        assignedDesigns: launchDesigns,
        ...(ownedForces === undefined ? {} : { ownedForces }),
        onSilent: setMissionGenerationError,
        left,
      });
      if (blocked()) {
        await result.withdraw?.();
        return;
      }
      await syncLaunchedMission({
        store,
        isHere,
        withdraw: result.withdraw,
        change: (open) => {
          requireReadyUnits(
            deployableUnits,
            currentCampaign,
            open,
            readinessAuthority,
          );
          return withLaunchedEncounter(mission, result.encounterId);
        },
        changeRoster: () =>
          rosterStore
            .getState()
            .createMission(
              missionName,
              deployedUnitIds,
              result.encounterId,
              missionId,
            ),
      });

      if (left.aborted) return;
      await router.push(
        buildEncounterPreBattleHref(result.encounterId, {
          campaignId: currentCampaign.id,
          missionId,
        }),
      );
    } catch (error) {
      // The conflict card is about the open campaign.
      if (left.aborted || !isHere()) return;
      const failure = classifyLaunchFailure(error);
      if (failure.kind === 'conflict') {
        reportLaunchConflict(failure.conflict);
        return;
      }
      setMissionGenerationError(withRoomAdvice(failure.message));
    } finally {
      setIsGenerating(false);
    }
  }, [
    catalog,
    clearLaunchConflict,
    launchHead,
    missionCount,
    missionReadinessProjection,
    readinessAuthority,
    reportLaunchConflict,
    rosterStore,
    router,
    store,
    untilLeft,
  ]);

  const deleteCampaign = async () => {
    if (!campaign) throw new Error('The campaign is no longer open.');
    const response = await fetch(
      `/api/campaigns/${encodeURIComponent(campaign.id)}`,
      { method: 'DELETE', headers: coopRecordAuthHeaders(campaign) },
    );
    if (!response.ok) {
      const refusal = readSaveRefusal(await response.json().catch(() => null));
      throw new Error(
        refusal?.message ?? `MekStation answered with error ${response.status}`,
      );
    }
  };

  if (!isClient || routeLoader.isLoadingCampaign) {
    return (
      <PageLayout
        title={isClient && campaign ? campaign.name : 'Opening Campaign'}
        backLink="/gameplay/campaigns"
        backLabel="Back to Campaigns"
        compact
      >
        <div
          role="status"
          data-testid="command-loading"
          className="border-t-2 border-sky-400 pt-3"
        >
          <div className="text-text-theme-primary text-card flex items-center gap-2">
            <AppIcon
              name="loader"
              size="inline"
              className="text-sky-400 motion-safe:animate-spin"
            />
            Checking the server save…
          </div>
          <div
            aria-hidden="true"
            className="mt-3 flex gap-4 motion-safe:animate-pulse"
          >
            <div className="bg-surface-raised rounded-control h-3 w-24" />
            <div className="bg-surface-raised rounded-control h-3 w-40" />
          </div>
        </div>
      </PageLayout>
    );
  }

  if (!campaign && routeLoader.campaign) {
    return <DamagedCampaignPage campaignId={routeLoader.campaign.id} />;
  }

  if (!campaign && routeLoader.loadFailure?.missing === false) {
    return <CampaignLoadFailurePage failure={routeLoader.loadFailure} />;
  }

  if (!campaign) {
    return (
      <CampaignNotFoundState
        onCreateCampaign={() => router.push('/gameplay/campaigns/create')}
      />
    );
  }

  const access = {
    campaignId: campaign.id,
    coopSession: campaign.coopSession,
    hostsSession,
    readOnly,
  };

  // Keep the actions on the same side when a long title wraps the date row.
  const guest = campaign.coopSession?.mode === 'guest';
  const reviewWithDay =
    repair &&
    !readOnly &&
    !guest &&
    hasRecoveredResults(pendingOutcomes, repair.lost.recountedBattleIds);
  const dayControls = (
    <CampaignHeaderContent
      currentDate={campaign.currentDate}
      onAdvanceDay={handleAdvanceDay}
      onAdvanceWeek={handleAdvanceWeek}
      onAdvanceMonth={handleAdvanceMonth}
      isAdvancing={isAdvancing}
    />
  );
  const results = (
    <PendingOutcomesBanner
      outcomes={pendingOutcomes}
      recoveredIds={repair?.lost.recountedBattleIds}
      applyErrors={applyErrors}
      readOnly={readOnly}
      guest={guest}
    />
  );

  return (
    <PageLayout
      title={campaign.name}
      backLink="/gameplay/campaigns"
      backLabel="Back to Campaigns"
      subtitle={`Faction: ${factionName(campaign.factionId)}${campaign.coopSession ? '' : ' · Single-player'}`}
      headerContent={
        <>
          {repair && !readOnly && (
            <p
              role="status"
              className="order-last flex w-full flex-wrap items-center gap-x-3 text-sm max-sm:order-none"
            >
              Playable copy. The original was kept unchanged.{' '}
              {canUseCampaignGmControls(campaign.coopSession, hostsSession) && (
                <Link
                  prefetch={false}
                  className="inline-flex min-h-11 items-center text-sky-400 underline md:pointer-fine:min-h-8"
                  href={`/gameplay/campaigns/${encodeURIComponent(campaign.id)}/gm-ledger`}
                >
                  View Repair Details
                </Link>
              )}
            </p>
          )}
          {reviewWithDay ? (
            <div
              role="group"
              aria-label="Advance and Review"
              className="flex min-w-0 grow flex-col gap-3 max-sm:w-full"
            >
              {dayControls}
              {results}
            </div>
          ) : (
            dayControls
          )}
        </>
      }
      compact
    >
      {!reviewWithDay && results}
      <CampaignNavigation
        deleteOriginal={deleteCampaign}
        campaignId={campaign.id}
        currentPage="dashboard"
        coopSession={campaign.coopSession}
        availabilityInPage
        // The repair notice of a damaged campaign pushes the save bar down.
        saveStatusInPage={!readOnly}
      />
      <HostOnly evenDamaged>
        <CampaignSaveStatusCard readOnly={readOnly} />
      </HostOnly>
      <CampaignAccessRow {...access}>
        {battles
          .filter(({ state }) => state === 'fighting')
          .map((battle) => (
            <CoopBattleNotice
              key={battle.matchId}
              campaignId={campaign.id}
              sessionId={getCoopMatchId(campaign.coopSession)}
              battle={battle}
              isHost={campaign.coopSession?.mode === 'host'}
              name={campaign.missions.get(battle.missionId)?.name}
              onRecorded={readBattles}
            />
          ))}

        <CampaignCoopRouteSurfaceConnected
          campaign={campaign}
          routeId="dashboard"
          dashboardMount
          onBattleNews={readBattles}
        >
          {/* A guest waits for the host's answer, so proposals come first: one
              line while there are none. Then inviting and who came, before the
              long rules. The order never depends on who is here: moving a
              panel would restart it. */}
          <div className="mb-4 flex flex-wrap gap-4 empty:hidden">
            <CampaignHomeDoor coopSession={campaign.coopSession} />
            <CoopPlayersPanel coopSession={campaign.coopSession} />
          </div>
        </CampaignCoopRouteSurfaceConnected>
      </CampaignAccessRow>

      {!readOnly && dayWarningDialog}

      {liveCampaign && (
        <BattleLossOffers campaign={liveCampaign} isAdvancing={isAdvancing} />
      )}

      <LegacyCombatStateFlagsBanner
        flags={liveCampaign?.legacyCombatStateFlags}
        currentDeviceId={getDeviceId()}
        pendingQuarantineKeys={
          new Set(
            (liveCampaign?.pendingQuarantineRecords ?? []).map(
              pendingQuarantineKey,
            ),
          )
        }
        onDismiss={(dismissed) =>
          // The store's flags at click time, not this render's snapshot.
          store.getState().updateCampaign({
            legacyCombatStateFlags: (
              store.getState().campaign?.legacyCombatStateFlags ?? []
            ).filter(
              (flag) =>
                legacyCombatStateFlagKey(flag) !==
                legacyCombatStateFlagKey(dismissed),
            ),
          })
        }
      />

      {dayReports.length > 0 && (
        <DayReportPanel
          reports={dayReports}
          onDismiss={() => setDayReports([])}
        />
      )}

      <CampaignDashboard
        readOnly={readOnly || guest}
        pendingInBanner={pendingOutcomes.length > 0}
      />

      <CampaignOperationsCard
        guest={guest}
        finishedCount={finishedMissionCount(missions, liveCampaign?.missions)}
        missions={missions}
        isGenerating={isGenerating}
        isGenerateDisabled={
          isGenerating || !missionReadinessProjection.canLaunch
        }
        readinessSummary={missionReason(missionReadinessProjection, (unit) =>
          rosterCanCrew(unit, campaign, pilots),
        )}
        unitMarketHref={
          units.length === 0
            ? `/gameplay/campaigns/${encodeURIComponent(campaign.id)}/unit-market`
            : undefined
        }
        onGenerateMission={handleGenerateMission}
      />

      <Notice className="my-4" data-testid="generate-mission-error">
        {missionGenerationError}
      </Notice>

      <CampaignRosterCard
        counts={
          <ForceCounts
            campaignId={campaign.id}
            snapshot={extractForceSnapshot(campaign, units, pilots)}
          />
        }
        units={units}
        hirePilotHref={(unit) =>
          rosterCanCrew(unit, campaign, pilots)
            ? undefined
            : `/gameplay/campaigns/${encodeURIComponent(campaign.id)}/hiring`
        }
        readinessByUnitId={
          new Map(
            missionReadinessProjection.units.map((entry) => [
              entry.unit.unitId,
              entry,
            ]),
          )
        }
      />
      <DailyBattleAuditFeed
        entries={auditEntries}
        contracts={liveCampaign?.missions}
      />

      {!campaign.coopSession && <CampaignAccessRow {...access} />}

      <footer className={dashboardFooter}>
        <p
          className={`text-text-theme-secondary whitespace-nowrap ${guest ? 'max-sm:col-span-full' : 'sm:col-span-2'}`}
        >
          Created{' '}
          <time dateTime={campaign.createdAt} className="whitespace-nowrap">
            {new Date(campaign.createdAt).toLocaleDateString(undefined, {
              dateStyle: 'medium',
            })}
          </time>
        </p>
        {guest && (
          <div className={`${dashboardRowValue} ${dashboardRowFigures}`}>
            <div className={dashboardRowReason}>
              <HostOnly to="delete this campaign" />
            </div>
          </div>
        )}
        <HostOnly>
          <CampaignDeleteButton
            key={campaign.id}
            campaign={campaign}
            remove={deleteCampaign}
          />
        </HostOnly>
      </footer>
    </PageLayout>
  );
}
