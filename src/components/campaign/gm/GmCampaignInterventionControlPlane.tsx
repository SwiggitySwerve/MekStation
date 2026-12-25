import React, { useEffect, useMemo, useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  GmCascadeApprovalPreparation,
  IGmCampaignInterventionDomainPayload,
  IGmCampaignInterventionState,
  IGmCampaignPublicEffect,
  IGmCascadePreparedApproval,
  IGmPrivateMetadata,
  IGmTimeCascadeInterventionDomainPayload,
  IGmTimeCascadeInterventionState,
  IGmTimeCascadePublicEffect,
} from '@/types/interventions';

import { useStarMap } from '@/components/campaign/useStarMap';
import { loadPilotVaultFor } from '@/lib/campaign/processors/pilotVaultReadiness';
import { ActionLedger } from '@/lib/interventions/ActionLedger';
import { registerGmCampaignInterventionImplementers } from '@/lib/interventions/GmCampaignInterventionImplementer';
import {
  createGmCascadePreview,
  prepareGmCascadeApproval,
  recordGmCascadeApproval,
} from '@/lib/interventions/GmCascadePreviewPipeline';
import { registerGmTimeCascadeInterventionImplementer } from '@/lib/interventions/GmTimeCascadeInterventionImplementer';
import { projectTimeCascadeEffectsForRecord } from '@/lib/interventions/GmTimeCascadeProjection';
import { InterventionLedger } from '@/lib/interventions/InterventionLedger';
import { travelDaysTo } from '@/lib/starmap/starmapTravelPreview';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';
import { withBattleQueueAttached } from '@/stores/campaign/useCampaignStore.persistence';

import { BattleCorrectionHistory } from './BattleCorrectionHistory';
import { BattleCorrectionPanel } from './BattleCorrectionPanel';
import {
  buildRepairCompletionCommand,
  buildSalvageProcessedCommand,
  buildUnitReloadReconciliationCommand,
  REPAIR_COMPLETION_ID,
  gmFixTargets,
  SALVAGE_PROCESSED_ID,
  UNIT_RELOAD_RECONCILIATION_ID,
} from './GmCampaignBaseFixCommands';
import {
  GmCampaignInterventionActions,
  type GmCorrectionRequest,
} from './GmCampaignInterventionActions';
import {
  buildFundsReversalCommand,
  buildTimeCascadeCommand,
  GM_ACTOR_ID,
  FUNDS_REVERSAL_ID,
  TIME_CASCADE_ID,
  buildPersistedCampaignEventRows,
  mergeLedgerRows,
  refreshLedgerRows,
  uniqueSuffix,
  type GmCampaignPreview,
  type GmCampaignUpdate,
  type GmLedgerPreview,
  type GmLedgerPublicEffect,
  type GmLedgerRow,
  type GmTimeCascadePreview,
  type PlayerLedgerRow,
} from './GmCampaignInterventionControlPlane.helpers';
import {
  GmLedgerProjection,
  LedgerProjection,
} from './GmCampaignLedgerProjection';
import { GmCampaignLedgerStatusCards } from './GmCampaignLedgerStatusCards';
import {
  GmPreviewPanel,
  ManualTakeoverPanel,
  type IGmPreviewBase,
} from './GmCampaignPreviewPanels';
import { useGmControlPlane, viewGmControl } from './gmControlPlaneState';

interface GmCampaignInterventionControlPlaneProps {
  readonly campaign: ICampaign;
  /**
   * Applies an approval's campaign update. Resolving to a string reports that
   * the update was refused and nothing was applied (the string is the reason);
   * resolving to anything else reports it applied.
   */
  readonly onApplyCampaignUpdate: (
    updates: GmCampaignUpdate,
  ) => void | Promise<string | null | void>;
  readonly now?: () => string;
}

export function GmCampaignInterventionControlPlane({
  campaign,
  onApplyCampaignUpdate,
  now = () => new Date().toISOString(),
}: GmCampaignInterventionControlPlaneProps): React.ReactElement {
  const campaignLedger = useMemo(() => {
    const next = new InterventionLedger<IGmCampaignInterventionState>();
    registerGmCampaignInterventionImplementers(next);
    return next;
  }, []);
  const timeLedger = useMemo(() => {
    const next = new InterventionLedger<IGmTimeCascadeInterventionState>();
    registerGmTimeCascadeInterventionImplementer(next, campaignDayStores);
    return next;
  }, []);
  const actionLedger = useMemo(() => new ActionLedger(), []);
  const persistedRows = useMemo(
    () =>
      buildPersistedCampaignEventRows(
        campaign.gmInterventionEvents,
        campaign.timeCascadeEvents,
        campaign.updatedAt,
      ),
    [
      campaign.gmInterventionEvents,
      campaign.timeCascadeEvents,
      campaign.updatedAt,
    ],
  );
  // Preview, approve and manual takeover are one token-guarded state (K11):
  // a stale or duplicate control action is refused by `dispatch`.
  const [{ control }, dispatch] = useGmControlPlane();
  const view = viewGmControl(control);
  const preview = control.kind === 'idle' ? null : control.preview;
  // This session's ledger rows; the shown rows merge them with the persisted
  // rows by intervention id, so saved history never drops out of view.
  const [sessionPlayerRows, setSessionPlayerRows] = useState<
    readonly PlayerLedgerRow[]
  >([]);
  const [sessionGmRows, setSessionGmRows] = useState<readonly GmLedgerRow[]>(
    [],
  );
  const playerRows = useMemo(
    () => mergeLedgerRows(persistedRows.playerRows, sessionPlayerRows),
    [persistedRows, sessionPlayerRows],
  );
  const gmRows = useMemo(
    () => mergeLedgerRows(persistedRows.gmRows, sessionGmRows),
    [persistedRows, sessionGmRows],
  );
  const rosterUnits = useCampaignRosterStore((state) => state.units);
  const { map: starMap } = useStarMap();
  const hasMap = typeof starMap === 'object';
  const here = campaign.currentSystemId ?? 'terra';
  const systems = useMemo(
    () =>
      typeof starMap === 'object'
        ? starMap
            .systemsOn(campaign.currentDate)
            .filter(({ id }) => id !== here)
        : [],
    [starMap, campaign.currentDate, here],
  );
  // A queued battle is applied on the next day and needs the pilot records;
  // load them now so the preview applies it as the jump will.
  useEffect(() => {
    void loadPilotVaultFor(
      campaign,
      getCampaignStore().getState().pendingBattleOutcomes,
      campaignDayStores,
    );
  }, [campaign]);

  // Balance and date the current preview was computed from; the panel shows
  // them as "before", also after the campaign has moved on.
  const [previewBase, setPreviewBase] = useState<IGmPreviewBase>({
    balanceCents: 0,
    date: '',
    transactions: [],
  });

  const handlePreview = (request: GmCorrectionRequest): void => {
    const authority = {
      actorId: GM_ACTOR_ID,
      role: 'gm' as const,
      gameId: `campaign:${campaign.id}:gm-ledger`,
      campaignId: campaign.id,
      ownedStateRefs: [`campaign:${campaign.id}`],
    };
    const campaignPreview = (
      command: ReturnType<typeof buildFundsReversalCommand>,
      interventionId: string,
    ): GmCampaignPreview =>
      createGmCascadePreview({
        ledger: campaignLedger,
        command,
        state: campaign as IGmCampaignInterventionState,
        authority,
        interventionId,
        now,
      }) as GmCampaignPreview;
    const build = (): GmLedgerPreview => {
      const base = {
        actorId: GM_ACTOR_ID,
        campaign,
        reason: request.reason,
      };
      switch (request.type) {
        case 'funds':
          return campaignPreview(
            buildFundsReversalCommand({
              ...base,
              entry: request.entry,
              amountCents: request.amountCents,
            }),
            FUNDS_REVERSAL_ID,
          );
        case 'repair':
          return campaignPreview(
            buildRepairCompletionCommand({
              ...base,
              ticketId: request.target.id,
              label: request.target.label,
            }),
            REPAIR_COMPLETION_ID,
          );
        case 'salvage':
          return campaignPreview(
            buildSalvageProcessedCommand({
              ...base,
              matchId: request.target.id,
              label: request.target.label,
            }),
            SALVAGE_PROCESSED_ID,
          );
        case 'unit-reload':
          return campaignPreview(
            buildUnitReloadReconciliationCommand({
              ...base,
              unitId: request.target.id,
              label: request.target.label,
              now,
            }),
            UNIT_RELOAD_RECONCILIATION_ID,
          );
        case 'time':
          return createGmCascadePreview({
            ledger: timeLedger,
            command: buildTimeCascadeCommand({
              ...base,
              days: request.days,
              destinationSystemId: request.destinationSystemId,
              now,
            }),
            state: withBattleQueue(campaign),
            authority,
            interventionId: TIME_CASCADE_ID,
            now,
          }) as GmLedgerPreview;
      }
    };

    setPreviewBase({
      balanceCents: campaign.finances.balance.centsValue,
      date: campaign.currentDate.toISOString(),
      transactions: campaign.finances.transactions,
    });
    dispatch({ type: 'preview-generated', preview: build() });
  };

  const refreshSessionRows = (): void =>
    refreshLedgerRows(actionLedger, setSessionPlayerRows, setSessionGmRows);

  /** Records an approval whose update was applied (S14: never before). */
  const recordApplied = <TState,>(
    ledger: InterventionLedger<TState>,
    approval: GmLedgerPreview,
    prepared: IGmCascadePreparedApproval<TState>,
  ): void => {
    recordGmCascadeApproval({
      ledger,
      actionLedger,
      preview: approval,
      prepared,
    });
    refreshSessionRows();
  };

  /**
   * Runs one prepared approval under the preview's token. A blocked
   * preparation is reported; otherwise `approve-started` must be accepted
   * (a duplicate or stale approve is refused here, before anything is
   * applied), `apply` makes the change, and only once it
   * applied does `record` run. A refusal, or a throw anywhere after the
   * start, is answered under the same token, so nothing escapes the click.
   */
  const runApproval = async <TState extends GmCampaignUpdate>(
    token: number,
    prepared: GmCascadeApprovalPreparation<TState>,
    apply: (
      approved: IGmCascadePreparedApproval<TState>,
    ) => void | string | null | Promise<string | null | void>,
    record: (applied: IGmCascadePreparedApproval<TState>) => void,
  ): Promise<void> => {
    if (prepared.status === 'blocked') {
      dispatch({ type: 'approve-blocked', token, reason: prepared.reason });
      return;
    }
    if (!dispatch({ type: 'approve-started', token })) return;
    try {
      const refusal = await apply(prepared);
      if (typeof refusal === 'string') {
        dispatch({ type: 'approve-refused', token, reason: refusal });
        return;
      }
      record(prepared);
      dispatch({ type: 'approve-applied', token });
    } catch (error) {
      dispatch({
        type: 'approve-failed',
        token,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  };

  /**
   * Approves the current preview under a fresh intervention id (the preview's
   * id, the time in base 36 and six random base-36 characters), so each
   * approval is its own ledger record and row. The approval is prepared
   * without touching any ledger and run through `runApproval`; a time jump
   * is played by the campaign store, everything else is an update.
   */
  const handleApprove = async (): Promise<void> => {
    if (control.kind !== 'previewed' && control.kind !== 'refused') return;
    const { token } = control;
    const approvedAt = now();
    const approval = {
      ...control.preview,
      interventionId: `${control.preview.interventionId}-${uniqueSuffix()}`,
    };
    if (approval.domain === 'time') {
      await runApproval(
        token,
        prepareGmCascadeApproval<
          IGmTimeCascadeInterventionState,
          IGmPrivateMetadata,
          IGmTimeCascadePublicEffect,
          IGmTimeCascadeInterventionDomainPayload
        >({
          ledger: timeLedger,
          actionLedger,
          preview: approval as GmTimeCascadePreview,
          state: campaign as IGmTimeCascadeInterventionState,
          approvedAt,
          createdAt: approvedAt,
        }),
        ({ record }) => {
          const [effect] = projectTimeCascadeEffectsForRecord(
            record as Parameters<typeof projectTimeCascadeEffectsForRecord>[0],
          );
          return effect
            ? getCampaignStore().getState().jumpTime(effect)
            : 'The jump has no days to play.';
        },
        (prepared) => recordApplied(timeLedger, approval, prepared),
      );
      return;
    }

    await runApproval(
      token,
      prepareGmCascadeApproval<
        IGmCampaignInterventionState,
        IGmPrivateMetadata,
        IGmCampaignPublicEffect,
        IGmCampaignInterventionDomainPayload
      >({
        ledger: campaignLedger,
        actionLedger,
        preview: approval as GmCampaignPreview,
        state: campaign as IGmCampaignInterventionState,
        approvedAt,
        createdAt: approvedAt,
      }),
      ({ state }) => onApplyCampaignUpdate(state),
      (prepared) => recordApplied(campaignLedger, approval, prepared),
    );
  };

  /**
   * Records one manual takeover for a conflicted preview. The dispatch is the
   * guard: once it is accepted the preview is in `manual`, so a repeat click
   * is refused before anything is appended.
   */
  const handleManualTakeover = (): void => {
    if (control.kind !== 'previewed') return;
    const { token, preview } = control;
    if (!preview.privateMetadata || !preview.publicEffect) return;
    const accepted = dispatch({
      type: 'manual-recorded',
      token,
      conflicts: preview.conflicts.map((conflict) => conflict.message),
    });
    if (!accepted) return;
    const createdAt = now();
    const targetLedger =
      preview.domain === 'time' ? timeLedger : campaignLedger;
    const manualRecord = targetLedger.appendApprovedRecord({
      // The canned preview id repeats across previews; the token does not.
      id: `${preview.interventionId}:manual:${token}`,
      domain: preview.domain,
      kind: preview.kind,
      status: 'manual',
      actorId: preview.actorId,
      targetRefs: preview.targetRefs,
      causedBy: preview.causedBy,
      supersedes: preview.supersedes,
      privateMetadata: {
        ...preview.privateMetadata,
        manualTakeoverNotes:
          'Manual takeover selected because projected effects conflict with the current cascade state.',
      },
      publicEffect: buildManualPublicEffect(preview.publicEffect, campaign),
      domainPayload: preview.domainPayload,
      createdAt,
      approvedAt: createdAt,
    });

    actionLedger.appendGmInterventionRecord(manualRecord);
    refreshSessionRows();
  };

  return (
    <section
      className="space-y-6"
      data-testid="gm-ledger-control-plane"
      aria-label="GM campaign ledger"
    >
      <GmCampaignLedgerStatusCards
        balanceLabel={campaign.finances.balance.format()}
        approvalStatus={view.status}
      />

      <GmCampaignInterventionActions
        systems={systems}
        tripDaysTo={(id) => (hasMap ? travelDaysTo(campaign, id) : undefined)}
        transactions={campaign.finances.transactions}
        fixTargets={gmFixTargets(campaign, rosterUnits)}
        canGenerate={view.canGenerate}
        canApprove={view.canApprove}
        canTakeManualControl={view.canTakeManualControl}
        onPreview={handlePreview}
        onInputsChanged={() => dispatch({ type: 'inputs-changed' })}
        onApprove={handleApprove}
        onManualTakeover={handleManualTakeover}
      />

      {preview ? (
        <GmPreviewPanel
          preview={preview}
          base={previewBase}
          approvalReason={view.reason}
          approvedApplied={view.approvedApplied}
        />
      ) : null}

      {view.manualTakeover ? (
        <ManualTakeoverPanel manualTakeover={view.manualTakeover} />
      ) : null}

      <BattleCorrectionPanel campaign={campaign} />
      {campaign.battleCorrections?.length ? (
        <BattleCorrectionHistory corrections={campaign.battleCorrections} />
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <LedgerProjection
          title="Player Action Log"
          rows={playerRows}
          testId="gm-ledger-player-log"
        />
        <GmLedgerProjection rows={gmRows} />
      </div>
    </section>
  );
}

/** `campaign` as the next day would start from it: with the store's queue. */
function withBattleQueue(campaign: ICampaign): IGmTimeCascadeInterventionState {
  const live = getCampaignStore().getState();
  return live.campaign?.id === campaign.id
    ? withBattleQueueAttached(
        campaign,
        live.pendingBattleOutcomes,
        live.processedBattleIds,
      )
    : campaign;
}

/** The logged effect of a manual takeover: the correction's family, no change. */
function buildManualPublicEffect(
  { family }: GmLedgerPublicEffect,
  campaign: ICampaign,
): GmLedgerPublicEffect {
  if (family === 'time-advance') {
    const currentDate = campaign.currentDate.toISOString();
    return {
      summary: 'GM manual review opened. No campaign state changed.',
      family,
      days: 0,
      fromDate: currentDate,
      toDate: currentDate,
      fromSystemId: campaign.currentSystemId,
      toSystemId: campaign.currentSystemId,
      changedStateRefs: [],
    };
  }

  return {
    summary: 'GM manual review opened. No campaign state changed.',
    family,
    changedStateRefs: [],
  };
}
