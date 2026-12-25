import React from 'react';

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
import { LogSign } from '@/components/ui/Log';
import { KindLogRow } from '@/components/ui/LogKind';
import { Notice } from '@/components/ui/Notice';

import { BattleLogWords, openingSign } from '../battleLog/BattleLogWords';
import { useFormInView } from './useFormInView';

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
}

export function GmInterventionConfirmationPanel({
  previewState,
  onApprove,
  onCancel,
  children,
}: GmInterventionConfirmationPanelProps): React.ReactElement {
  const { commandLabel, preview } = previewState;
  const panel = useFormInView<HTMLElement>(commandLabel);
  const titleId = `gm-intervention-confirm-title-${preview.interventionId}`;
  const detailId = `gm-intervention-confirm-detail-${preview.interventionId}`;
  // The refusal above already says what a conflict with the same words would.
  const conflicts = preview.conflicts.filter(
    ({ message }) => message !== preview.reason,
  );
  const ready = preview.status === 'ready';
  const approveDisabled = !ready || !onApprove;
  const approvalIssueId = previewState.approvalIssue
    ? `${detailId}-approval-issue`
    : undefined;

  return (
    <section
      ref={panel}
      role="dialog"
      tabIndex={-1}
      aria-modal="false"
      aria-labelledby={titleId}
      aria-describedby={
        approvalIssueId ? `${detailId} ${approvalIssueId}` : detailId
      }
      className="border-border-theme bg-surface-raised max-w-md rounded border p-3 text-sm shadow outline-none [&_:is(input,select)]:scroll-mb-20"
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
              {preview.publicEffect ? (
                <CorrectionWords summary={preview.publicEffect.summary} />
              ) : (
                'Players see no change.'
              )}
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
              {preview.reason ?? 'This cannot be approved.'}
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

      {/* In reach however long the form is. */}
      <div className="bg-surface-raised sticky bottom-0 mt-1 flex flex-wrap items-center gap-2 py-2">
        <Button
          variant="primary"
          type="button"
          onClick={onApprove}
          disabled={approveDisabled}
          data-testid="gm-intervention-approve"
        >
          Approve
        </Button>
      </div>
    </section>
  );
}

/** A correction in the words and icons of its row in the battle log. */
function CorrectionWords({
  summary,
}: {
  readonly summary: string;
}): React.ReactElement {
  return (
    <>
      {summary.split(' · ').map((part, index) => {
        const sign = openingSign(part);
        return (
          <React.Fragment key={index}>
            {index > 0 && ' · '}
            {sign && (
              <>
                <LogSign
                  icon={sign.icon}
                  className={sign.className}
                  word={sign.word}
                  title={sign.word}
                />{' '}
              </>
            )}
            <BattleLogWords text={sign ? sign.rest : part} />
          </React.Fragment>
        );
      })}
    </>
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
      aria-label="Corrections the Players See"
      className="text-text-theme-secondary max-w-sm text-xs"
      data-testid="gm-intervention-player-log"
    >
      {records.map((record) => (
        <KindLogRow
          key={record.id}
          kind="gameMaster"
          title={record.publicEffect.summary}
          iconTitle="Game Master"
          text={<CorrectionWords summary={record.publicEffect.summary} />}
          data-gm-log-record-id={record.id}
        />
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
