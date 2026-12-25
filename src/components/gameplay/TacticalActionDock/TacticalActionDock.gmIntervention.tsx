import React, { useEffect, useRef } from 'react';

import type { GmTacticalCommandId } from '@/lib/interventions';
import type {
  ITacticalCommand,
  ITacticalCommandContext,
} from '@/types/gameplay';
import type {
  GmCombatInterventionCorrection,
  IGmCascadePreview,
  IGmPrivateMetadata,
  IGmPublicEffect,
  IPlayerVisibleInterventionRecord,
} from '@/types/interventions';

import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';

export interface IGmTacticalCommandPreviewRequest {
  readonly commandId: GmTacticalCommandId;
  readonly command: ITacticalCommand;
  readonly ctx: ITacticalCommandContext;
  /** The values the GM entered; absent for the first preview of a command. */
  readonly correction?: GmCombatInterventionCorrection;
}

export interface IGmTacticalInterventionApprovalResult {
  readonly status: 'approved' | 'blocked' | 'unsupported' | 'deferred';
  readonly appended: boolean;
  readonly reason?: string;
}

export interface IGmTacticalInterventionSurface {
  readonly preview: (
    request: IGmTacticalCommandPreviewRequest,
  ) => IGmCascadePreview<IGmPrivateMetadata, IGmPublicEffect>;
  readonly approve?: (
    preview: IGmCascadePreview<IGmPrivateMetadata, IGmPublicEffect>,
  ) => IGmTacticalInterventionApprovalResult;
  readonly cancel?: (
    preview: IGmCascadePreview<IGmPrivateMetadata, IGmPublicEffect>,
  ) => void;
  readonly manualTakeover?: (
    preview: IGmCascadePreview<IGmPrivateMetadata, IGmPublicEffect>,
  ) => void;
  readonly playerLog?: readonly IPlayerVisibleInterventionRecord<IGmPublicEffect>[];
}

export interface IGmPreviewState {
  readonly commandLabel: string;
  readonly request?: IGmTacticalCommandPreviewRequest;
  readonly preview: IGmCascadePreview<IGmPrivateMetadata, IGmPublicEffect>;
  readonly approvalIssue?: string;
}

interface GmInterventionConfirmationPanelProps {
  readonly previewState: IGmPreviewState;
  /** Fields for the values this command sets. */
  readonly children?: React.ReactNode;
  readonly onApprove?: () => void;
  readonly onCancel: () => void;
  readonly onManualTakeover?: () => void;
}

export function GmInterventionConfirmationPanel({
  previewState,
  onApprove,
  onCancel,
  onManualTakeover,
  children,
}: GmInterventionConfirmationPanelProps): React.ReactElement {
  const { commandLabel, preview } = previewState;
  const panel = useRef<HTMLElement>(null);
  // The dock scrolls: a panel opened below its visible part comes into view.
  useEffect(() => {
    panel.current?.scrollIntoView?.({ block: 'nearest' });
  }, [commandLabel]);
  const titleId = `gm-intervention-confirm-title-${preview.interventionId}`;
  const detailId = `gm-intervention-confirm-detail-${preview.interventionId}`;
  // The refusal above already says what a conflict with the same words would.
  const conflicts = preview.conflicts.filter(
    ({ message }) => message !== preview.reason,
  );
  const manualTakeoverRequired =
    preview.status === 'requires-manual-takeover' ||
    preview.conflicts.some((conflict) => conflict.requiresManualTakeover);
  const ready = preview.status === 'ready';
  const approveDisabled = !ready || !onApprove;
  const manualTakeoverDisabled = !manualTakeoverRequired || !onManualTakeover;
  const approvalIssueId = previewState.approvalIssue
    ? `${detailId}-approval-issue`
    : undefined;

  return (
    <section
      ref={panel}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      aria-describedby={
        approvalIssueId ? `${detailId} ${approvalIssueId}` : detailId
      }
      className="border-border-theme bg-surface-raised max-w-md rounded border p-3 text-sm shadow"
      data-testid="gm-intervention-confirmation"
      data-gm-preview-status={preview.status}
    >
      <div className="mb-2 flex items-start justify-between gap-3">
        <h3 id={titleId} className="text-text-theme-primary font-semibold">
          {commandLabel}
        </h3>
        <Button
          variant="ghost"
          type="button"
          onClick={onCancel}
          data-testid="gm-intervention-cancel"
          aria-label="Cancel GM intervention preview"
        >
          Cancel
        </Button>
      </div>

      <div className="space-y-2">
        {children}
        {ready ? (
          <section data-testid="gm-intervention-public-effect">
            <h4 className="text-text-theme-secondary text-xs font-semibold">
              What It Will Do
            </h4>
            <p id={detailId} className="text-text-theme-primary">
              {preview.publicEffect?.summary ?? 'Players see no change.'}
            </p>
          </section>
        ) : (
          <div id={detailId}>
            <Notice
              tone="warning"
              title="Why It Cannot"
              className="!px-2 !py-1 !text-xs"
              data-testid="gm-intervention-refusal"
            >
              {preview.reason ??
                (manualTakeoverRequired
                  ? 'This needs manual takeover.'
                  : 'This cannot be approved.')}
            </Notice>
          </div>
        )}

        <PrivateDetail privateMetadata={preview.privateMetadata} />

        {conflicts.length > 0 && (
          <section data-testid="gm-intervention-conflicts">
            <h4 className="text-text-theme-secondary text-xs font-semibold">
              Conflicts
            </h4>
            <ul className="list-disc pl-4">
              {conflicts.map((conflict) => (
                <li key={`${conflict.code}:${conflict.message}`}>
                  {conflict.message}
                  {conflict.requiresManualTakeover
                    ? ' Manual takeover required.'
                    : ''}
                </li>
              ))}
            </ul>
          </section>
        )}

        {previewState.approvalIssue && (
          <div id={approvalIssueId}>
            <Notice
              tone="warning"
              className="!px-2 !py-1 !text-xs"
              data-testid="gm-intervention-approval-issue"
            >
              {previewState.approvalIssue}
            </Notice>
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          type="button"
          onClick={onApprove}
          disabled={approveDisabled}
          data-testid="gm-intervention-approve"
        >
          Approve
        </Button>
        <Button
          type="button"
          onClick={onManualTakeover}
          disabled={manualTakeoverDisabled}
          data-testid="gm-intervention-manual-takeover"
        >
          Manual Takeover
        </Button>
      </div>
    </section>
  );
}

export function GmInterventionPlayerLog({
  records,
}: {
  readonly records: readonly IPlayerVisibleInterventionRecord<IGmPublicEffect>[];
}): React.ReactElement | null {
  if (records.length === 0) return null;

  return (
    <section
      aria-label="Player-visible GM intervention log"
      className="text-text-theme-secondary max-w-sm text-xs"
      data-testid="gm-intervention-player-log"
    >
      {records.map((record) => (
        <article key={record.id} data-gm-log-record-id={record.id}>
          <span>{record.publicEffect.summary}</span>
        </article>
      ))}
    </section>
  );
}

/**
 * What the preview holds for the GM alone, or nothing. The recorded reason is
 * a stock sentence for each command, so it stays in the ledger.
 */
function PrivateDetail({
  privateMetadata,
}: {
  readonly privateMetadata?: IGmPrivateMetadata;
}): React.ReactElement | null {
  const rows = [
    ['Default Outcome', privateMetadata?.defaultOutcome],
    ['Hidden Notes', privateMetadata?.hiddenNotes],
    ['Manual Takeover', privateMetadata?.manualTakeoverNotes],
  ].filter((row) => row[1]);
  if (rows.length === 0) return null;

  return (
    <section data-testid="gm-intervention-private-detail">
      <h4 className="text-text-theme-secondary text-xs font-semibold">
        GM Detail
      </h4>
      <dl className="space-y-1">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-text-theme-secondary text-xs">{label}</dt>
            <dd className="text-text-theme-primary">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
