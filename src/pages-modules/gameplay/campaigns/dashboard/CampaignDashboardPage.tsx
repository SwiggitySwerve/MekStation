import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';

import { CampaignAvailabilityFooter } from '@/components/campaign/CampaignAvailabilityFooter';
import { CampaignNavigation } from '@/components/campaign/CampaignNavigation';
import {
  DamagedCampaignPage,
  forgetDeletedCampaign,
} from '@/components/campaign/CampaignRepair';
import {
  CampaignCoopRouteSurfaceConnected,
  CoopSessionControls,
} from '@/components/campaign/coop';
import { CampaignHomeDoor } from '@/components/campaign/coop/CampaignHomeDoor';
import { CoopBattleNotice } from '@/components/campaign/coop/CoopBattleNotice';
import { CoopPlayersPanel } from '@/components/campaign/coop/CoopPlayersPanel';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { useCoopBattles } from '@/components/campaign/coop/useCoopBattles';
import { CampaignDashboard } from '@/components/campaign/dashboard/CampaignDashboard';
import { ForceCounts } from '@/components/campaign/dashboard/CampaignDashboardCards';
import { DayReportPanel } from '@/components/campaign/DayReportPanel';
import { CampaignSharePanelConnected } from '@/components/campaign/share';
import { Button, Notice, PageLayout } from '@/components/ui';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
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
import {
  CampaignLoadingState,
  useCampaignRouteLoader,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { syncLaunchedMission } from '@/pages-modules/gameplay/campaigns/missionLaunchPage.launch';
import { installCampaignPersistenceWiring } from '@/stores/campaign/campaignPersistenceWiring';
import { useCampaignDamageStore } from '@/stores/campaign/campaignRepair';
import { generateId } from '@/stores/campaign/campaignRosterStore.helpers';
import { withRoomAdvice } from '@/stores/campaign/campaignStorageFull';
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

import type { CampaignRosterUnit } from './CampaignDashboardPage.types';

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
  CampaignHeaderContent,
  CampaignNotFoundState,
  CampaignOperationsCard,
  CampaignRosterCard,
} from './CampaignDashboardPage.sections';
import { finishedMissionCount } from './CampaignDashboardPage.utils';
import { CampaignSaveStatusCard } from './CampaignSaveStatusCard';
import { DailyBattleAuditFeed } from './DailyBattleAuditFeed';
import { LegacyCombatStateFlagsBanner } from './LegacyCombatStateFlagsBanner';
import {
  hasRecoveredResults,
  PendingOutcomesBanner,
} from './PendingOutcomesBanner';

export default function CampaignDashboardPage(): React.ReactElement {
  const router = useRouter();
  const store = useCampaignStore();
  const rosterStore = useCampaignRosterStore;

  const liveCampaign = useStore(store, (state) => state.campaign);
  const rosterUnits = rosterStore(
    (state) => state.units as CampaignRosterUnit[],
  );
  const pilots = rosterStore((state) => state.pilots);
  const missions = rosterStore((state) => state.getMissionHistory());
  const missionCount = rosterStore((state) => state.missionCount);
  const isAdvancing = useDayAdvanceInFlight();

  const isClient = useClientReady();
  const [resyncs, setResyncs] = useState(0);
  const launchHead = useCampaignLaunchHead(liveCampaign?.id, resyncs);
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

  // Install the campaign-store -> persistence-store dirty bridge once the
  // client is hydrated. Idempotent — a remount is a no-op. This is what
  // re-arms the auto-save debounce on day advancement and edits (D6).
  useEffect(() => {
    if (isClient) {
      installCampaignPersistenceWiring();
    }
  }, [isClient]);

  const pendingOutcomes = usePendingOutcomes();
  const auditEntries = useDailyBattleAudit();
  const applyErrors = useOutcomeApplyErrors();
  const [catalog, setCatalog] = useState<CanonicalCombatCatalogSnapshot>({
    status: 'loading',
  });
  const [isGenerating, setIsGenerating] = useState(false);
  const untilLeft = useLeaveSignal(readOnly ? null : campaign?.id);
  const untilDeleted = useLeaveSignal(readOnly ? null : campaign?.id);
  const [missionGenerationError, setMissionGenerationError] = useState<
    string | null
  >(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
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
  const missionReadinessSummary = missionReadinessProjection.canLaunch
    ? `${missionReadinessProjection.selectedUnits.length} roster unit${
        missionReadinessProjection.selectedUnits.length === 1 ? '' : 's'
      } selected for generated mission.`
    : (missionReadinessProjection.unresolvedBlockers[0]?.message ??
      'Resolve roster readiness before generating a mission.');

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
      if (blocked()) return;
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

      if (blocked()) return;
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
      if (blocked()) return;
      rosterStore
        .getState()
        .createMission(
          missionName,
          deployedUnitIds,
          result.encounterId,
          missionId,
        );
      await syncLaunchedMission(
        launchCampaign,
        missionId,
        result.encounterId,
        store,
      );

      if (left.aborted) return;
      await router.push(
        buildEncounterPreBattleHref(result.encounterId, {
          campaignId: currentCampaign.id,
          missionId,
        }),
      );
    } catch (error) {
      if (left.aborted) return;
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

  const handleDeleteCampaign = async () => {
    if (!campaign || readOnly || deletingId !== campaign.id) return;
    const left = untilDeleted();
    setDeleteError(null);
    try {
      await deleteCampaign();
      if (left.aborted || store.getState().campaign?.id !== campaign.id) return;
      forgetDeletedCampaign(campaign.id);
      setDeletingId(null);
      await router.push('/gameplay/campaigns');
    } catch (error) {
      if (left.aborted) return;
      const message =
        error instanceof Error ? error.message : 'failed to delete campaign';
      setDeleteError(`Campaign could not be deleted: ${message}`);
    }
  };

  if (!isClient || routeLoader.isLoadingCampaign) {
    return (
      <CampaignLoadingState title="Campaign" subtitle="Loading campaign..." />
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

  /*
   * Share surface (task 2.2). Reads the campaign's STORED authority,
   * so a replica shows the shared-copy notice rather than share
   * controls that the server would refuse anyway. The local co-op
   * role goes with it: on a shared server a guest reads the HOST's
   * record, so the authority alone cannot tell the two browsers
   * apart, and only the mode keeps a guest from asking for the GM's
   * grant list.
   */
  // Only the browser that hosts a co-op campaign can list or revoke access.
  const sharePanel =
    readOnly || (campaign.coopSession && !hostsSession) ? null : (
      <CampaignSharePanelConnected
        campaignId={campaign.id}
        coopMode={campaign.coopSession?.mode}
        matchId={getCoopMatchId(campaign.coopSession)}
      >
        {!campaign.coopSession && <CoopSessionControls />}
      </CampaignSharePanelConnected>
    );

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
      backLink={readOnly || repair ? '/gameplay/campaigns' : undefined}
      backLabel="Back to Campaigns"
      subtitle={`Faction: ${factionName(campaign.factionId)}`}
      maxWidth="wide"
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
              className="flex min-w-0 flex-col gap-3 max-sm:w-full"
            >
              {dayControls}
              {results}
            </div>
          ) : (
            dayControls
          )}
        </>
      }
    >
      {!reviewWithDay && results}
      <CampaignNavigation
        deleteOriginal={deleteCampaign}
        campaignId={campaign.id}
        currentPage="dashboard"
        coopSession={campaign.coopSession}
      />

      {battles
        .filter(({ state }) => state === 'fighting')
        .map((battle) => (
          <CoopBattleNotice
            key={battle.matchId}
            campaignId={campaign.id}
            sessionId={getCoopMatchId(campaign.coopSession)}
            battle={battle}
            isHost={campaign.coopSession?.mode === 'host'}
            missionName={campaign.missions.get(battle.missionId)?.name}
            onRecorded={readBattles}
          />
        ))}

      {/*
       * Co-op route surface mount (`wire-coop-campaign-route` task 2.1).
       * Renders <HostGmReviewSurface> on the dashboard when this campaign
       * is a host-mode co-op session with `host-review` arbitration.
       * Renders nothing on single-player or guest-mode (the guest sees
       * proposal overlays on mutation routes, not on the dashboard).
       * The connected co-op surface subscribes to the opened runtime
       * session so host-review proposals are visible from the dashboard.
       */}
      <CampaignCoopRouteSurfaceConnected
        campaign={campaign}
        routeId="dashboard"
        dashboardMount
        onBattleNews={readBattles}
      />
      {campaign.coopSession && (
        <CoopSessionControls coopSession={campaign.coopSession} />
      )}
      <CoopPlayersPanel coopSession={campaign.coopSession} />
      <CampaignHomeDoor coopSession={campaign.coopSession} />

      {campaign.coopSession && sharePanel}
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
        readOnly={readOnly}
        pendingInBanner={pendingOutcomes.length > 0}
      />

      <CampaignOperationsCard
        finishedCount={finishedMissionCount(missions, liveCampaign?.missions)}
        missions={missions}
        isGenerating={isGenerating}
        isGenerateDisabled={
          isGenerating || !missionReadinessProjection.canLaunch
        }
        readinessSummary={missionReadinessSummary}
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

      <HostOnly evenDamaged>
        <CampaignSaveStatusCard
          readOnly={readOnly}
          onResynced={() => setResyncs((count) => count + 1)}
        />
      </HostOnly>

      {!campaign.coopSession && sharePanel}

      <Notice className="my-4" data-testid="delete-campaign-error">
        {deleteError}
      </Notice>

      <div className="border-border-theme-subtle mt-6 flex flex-wrap items-center justify-between gap-4 border-t pt-6">
        <p className="text-text-theme-secondary text-sm">
          Created {new Date(campaign.createdAt).toLocaleDateString()}
        </p>
        <HostOnly to="delete this campaign">
          <Button
            variant="danger"
            onClick={() => setDeletingId(campaign.id)}
            data-testid="delete-campaign-btn"
          >
            Delete Campaign
          </Button>
        </HostOnly>
      </div>
      <ConfirmDialog
        isOpen={!readOnly && deletingId === campaign.id}
        title="Delete Campaign?"
        confirmLabel="Delete Campaign"
        onCancel={() => setDeletingId(null)}
        onConfirm={handleDeleteCampaign}
      >
        This will permanently delete &quot;{campaign.name}&quot; and all its
        progress. This action cannot be undone.
      </ConfirmDialog>
      <CampaignAvailabilityFooter
        campaignId={campaign.id}
        coopSession={campaign.coopSession}
      />
    </PageLayout>
  );
}
