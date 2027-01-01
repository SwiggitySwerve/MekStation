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

import { Button, Notice } from '@/components/ui';
import { ActionLedger } from '@/lib/interventions/ActionLedger';
import { registerGmCampaignInterventionImplementers } from '@/lib/interventions/GmCampaignInterventionImplementer';
import {
  prepareGmCascadeApproval,
  recordGmCascadeApproval,
} from '@/lib/interventions/GmCascadePreviewPipeline';
import { registerGmTimeCascadeInterventionImplementer } from '@/lib/interventions/GmTimeCascadeInterventionImplementer';
import { projectTimeCascadeEffectsForRecord } from '@/lib/interventions/GmTimeCascadeProjection';
import { InterventionLedger } from '@/lib/interventions/InterventionLedger';
import { travelDaysTo } from '@/lib/starmap/travelDays';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';

import { BattleCorrectionHistory } from './BattleCorrectionHistory';
import { BattleCorrectionPanel } from './BattleCorrectionPanel';
import { gmFixTargets } from './GmCampaignBaseFixCommands';
import {
  GmCampaignInterventionActions,
  type GmCorrectionRequest,
} from './GmCampaignInterventionActions';
import {
  buildPersistedCampaignEventRows,
  mergeLedgerRows,
  refreshLedgerRows,
  uniqueSuffix,
  type GmCampaignPreview,
  type GmCampaignUpdate,
  type GmLedgerPreview,
  type GmLedgerRow,
  type GmTimeCascadePreview,
  type PlayerLedgerRow,
} from './GmCampaignInterventionControlPlane.helpers';
import {
  GmLedgerProjection,
  LedgerProjection,
} from './GmCampaignLedgerProjection';
import { GmCampaignLedgerStatusCards } from './GmCampaignLedgerStatusCards';
import { GmPreviewPanel, type IGmPreviewBase } from './GmCampaignPreviewPanels';
import { useGmControlPlane, viewGmControl } from './gmControlPlaneState';
import { buildGmLedgerPreview } from './gmLedgerPreview';
import { useTimeJumpReads, type ITimeJumpWait } from './useTimeJumpReads';

const READS: Readonly<Record<ITimeJumpWait['what'], string>> = {
  'star map': 'star map',
  pilots: 'pilots',
  salvage: 'salvage of the last battle',
  values: 'Battle Values',
};

/** A preview not on the screen: it waits for what its days read, or it failed. */
type MissingPreview =
  | { readonly kind: 'waiting'; readonly request: GmCorrectionRequest }
  | { readonly kind: 'failed'; readonly reason: string };

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * What became of an approval: a string is why it was refused with nothing
 * applied, `unconfirmed` is what to do while nobody knows, and anything else
 * says that it was applied.
 */
type GmApplyAnswer = string | null | void | { readonly unconfirmed: string };

interface GmCampaignInterventionControlPlaneProps {
  readonly campaign: ICampaign;
  /** Applies an approval's campaign update. */
  readonly onApplyCampaignUpdate: (
    updates: GmCampaignUpdate,
  ) => void | Promise<GmApplyAnswer>;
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
  // Preview and approve are one token-guarded state (K11):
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
  const { starMap, wait, retry } = useTimeJumpReads(campaign);
  const here = campaign.currentSystemId ?? 'terra';
  const systems = useMemo(
    () =>
      starMap
        ? starMap
            .systemsOn(campaign.currentDate)
            .filter(({ id }) => id !== here)
        : [],
    [starMap, campaign.currentDate, here],
  );

  // Balance and date the current preview was computed from; the panel shows
  // them as "before", also after the campaign has moved on.
  const [previewBase, setPreviewBase] = useState<IGmPreviewBase>({
    balanceCents: 0,
    date: '',
    transactions: [],
  });

  const [missing, setMissing] = useState<MissingPreview | null>(null);

  /** Puts the preview on the screen, or the reason there is none. */
  const showPreview = (request: GmCorrectionRequest): void => {
    try {
      const next = buildGmLedgerPreview(request, {
        campaign,
        campaignLedger,
        timeLedger,
        now,
      });
      setMissing(null);
      setPreviewBase({
        balanceCents: campaign.finances.balance.centsValue,
        date: campaign.currentDate.toISOString(),
        transactions: campaign.finances.transactions,
        unitMaxStates: campaign.unitMaxStates,
      });
      dispatch({ type: 'preview-generated', preview: next });
    } catch (error) {
      // An older preview must not stay there to be approved.
      dispatch({ type: 'inputs-changed' });
      setMissing({ kind: 'failed', reason: messageOf(error) });
    }
  };

  // A time jump's preview waits for everything its days read.
  const handlePreview = (request: GmCorrectionRequest): void => {
    if (request.type !== 'time' || !wait) {
      showPreview(request);
      return;
    }
    dispatch({ type: 'inputs-changed' });
    setMissing({ kind: 'waiting', request });
    if (wait.failed) retry();
  };
  // Runs after each render, so the preview is of the campaign as it is then.
  useEffect(() => {
    if (!wait && missing?.kind === 'waiting') showPreview(missing.request);
  });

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
   * applied does `record` run. Any other answer, or a throw anywhere, is told
   * under the same token, so nothing escapes the click. Answers whether the
   * approval was applied.
   */
  const runApproval = async <TState extends GmCampaignUpdate>(
    token: number,
    prepare: () => GmCascadeApprovalPreparation<TState>,
    apply: (
      approved: IGmCascadePreparedApproval<TState>,
    ) => GmApplyAnswer | Promise<GmApplyAnswer>,
    record: (applied: IGmCascadePreparedApproval<TState>) => void,
  ): Promise<boolean> => {
    let prepared: GmCascadeApprovalPreparation<TState>;
    try {
      prepared = prepare();
    } catch (error) {
      dispatch({ type: 'approve-blocked', token, reason: messageOf(error) });
      return false;
    }
    if (prepared.status === 'blocked') {
      dispatch({ type: 'approve-blocked', token, reason: prepared.reason });
      return false;
    }
    if (!dispatch({ type: 'approve-started', token })) return false;
    try {
      const answer = await apply(prepared);
      if (typeof answer === 'string') {
        dispatch({ type: 'approve-refused', token, reason: answer });
        return false;
      }
      if (answer) {
        const reason = answer.unconfirmed;
        dispatch({ type: 'approve-unconfirmed', token, reason });
        return false;
      }
      record(prepared);
      dispatch({ type: 'approve-applied', token });
      return true;
    } catch (error) {
      dispatch({
        type: 'approve-failed',
        token,
        reason: messageOf(error),
      });
      return false;
    }
  };

  /**
   * Approves the current preview under a fresh intervention id (the preview's
   * id, the time in base 36 and six random base-36 characters), so each
   * approval is its own ledger record and row. The approval is prepared
   * without touching any ledger and run through `runApproval`; a time jump
   * is played by the campaign store, everything else is an update.
   */
  const handleApprove = async (): Promise<boolean> => {
    if (control.kind !== 'previewed' && control.kind !== 'refused') {
      return false;
    }
    const { token } = control;
    const approvedAt = now();
    const approval = {
      ...control.preview,
      interventionId: `${control.preview.interventionId}-${uniqueSuffix()}`,
    };
    if (approval.domain === 'time') {
      return runApproval(
        token,
        () =>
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
    }

    return runApproval(
      token,
      () =>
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
        tripDaysTo={(id) => (starMap ? travelDaysTo(campaign, id) : undefined)}
        transactions={campaign.finances.transactions}
        fixTargets={gmFixTargets(campaign, rosterUnits)}
        canGenerate={view.canGenerate}
        canApprove={view.canApprove}
        onPreview={handlePreview}
        onInputsChanged={() => {
          dispatch({ type: 'inputs-changed' });
          setMissing(null);
        }}
        onApprove={handleApprove}
      />

      {missing?.kind === 'failed' ? (
        <Notice data-testid="gm-ledger-preview-missing">
          The preview could not be made: {missing.reason}
        </Notice>
      ) : null}
      {missing?.kind === 'waiting' && wait ? (
        wait.failed ? (
          <Notice
            data-testid="gm-ledger-preview-missing"
            action={
              <Button variant="secondary" onClick={retry}>
                Try Again
              </Button>
            }
          >
            The {READS[wait.what]} could not be loaded, and a time jump needs{' '}
            {wait.what === 'pilots' ? 'them' : 'it'}. Check the connection and
            try again.
          </Notice>
        ) : (
          <Notice tone="info" data-testid="gm-ledger-preview-missing">
            Loading the {READS[wait.what]}. The preview follows by itself.
          </Notice>
        )
      ) : null}

      {preview && !missing ? (
        <GmPreviewPanel
          preview={preview}
          base={previewBase}
          approvalReason={view.reason}
          approvedApplied={view.approvedApplied}
        />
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
