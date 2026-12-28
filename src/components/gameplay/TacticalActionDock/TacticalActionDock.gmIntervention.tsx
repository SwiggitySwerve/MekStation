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

import { AppIcon } from '@/components/ui/AppIcon';
import { LogSign } from '@/components/ui/Log';
import { KindLogRow } from '@/components/ui/LogKind';
import { type IGameSession } from '@/types/gameplay';
import { UNCHANGED } from '@/utils/gameplay/gmDamageRules';

import { BattleLogWords, openingSign } from '../battleLog/BattleLogWords';
import { LocationHost } from '../compactBattle/BattleFields';
import { BattleOutlet } from '../compactBattle/BattleSurface';
import {
  BattleHeading,
  BattleQuestion,
  BattleAction,
  battleWindowClass,
  BattleRow,
  BattleSection,
} from '../compactBattle/BattleWindow';
import { GM_COMMAND_DISPLAY } from './commands/gmReferralCommands';
import { battleUnitNames } from './gmAttackChoices';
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
  readonly session?: IGameSession;
  /** Fields for the values this command sets. */
  readonly children?: React.ReactNode;
  readonly onApprove?: () => void;
  readonly onCancel: () => void;
}

export function GmInterventionConfirmationPanel({
  previewState,
  session,
  onApprove,
  onCancel,
  children,
}: GmInterventionConfirmationPanelProps): React.ReactElement {
  const { commandLabel, preview } = previewState;
  const request = previewState.request;
  const display = request && GM_COMMAND_DISPLAY[request.commandId];
  const selected = request?.ctx.selectedUnitId ?? request?.ctx.activeUnitId;
  const unit =
    display?.needsUnit && selected && session?.currentState.units[selected];
  const name = unit && session ? battleUnitNames(session)(unit.id) : undefined;
  const [location, setLocation] = React.useState<HTMLDivElement | null>(null);
  const unchanged = preview.reason === UNCHANGED;
  const repeatsFields =
    request &&
    [
      'gm.set-damage',
      'gm.set-heat-ammo',
      'gm.set-position-facing',
      'gm.set-initiative',
      'gm.set-objective',
    ].includes(request.commandId);
  const panel = useFormInView<HTMLDivElement>(commandLabel);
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
    <BattleQuestion
      ref={panel}
      aria-labelledby={titleId}
      aria-describedby={
        approvalIssueId ? `${detailId} ${approvalIssueId}` : detailId
      }
      className="w-full outline-none"
      data-testid="gm-intervention-confirmation"
      data-gm-preview-status={preview.status}
    >
      <BattleHeading
        icon={display?.icon ?? 'edit'}
        label={display?.title ?? commandLabel}
        title={commandLabel}
        id={titleId}
        unit={name}
        fullUnit={session?.units.find(({ id }) => id === selected)?.name}
        side={unit ? unit.side : undefined}
      >
        {(request?.commandId === 'gm.set-damage' ||
          request?.commandId === 'gm.set-heat-ammo') && (
          <div data-place-choice="" ref={setLocation} />
        )}
        <BattleAction
          icon="close"
          label="Cancel"
          onClick={onCancel}
          data-testid="gm-intervention-cancel"
        />
      </BattleHeading>
      <div data-battle-scroll="">
        <LocationHost.Provider value={location}>
          {children}
        </LocationHost.Provider>
        <BattleSection>
          <BattleRow
            className={unchanged || (ready && repeatsFields) ? 'sr-only' : ''}
            id={detailId}
            aria-live="polite"
            data-testid={
              ready
                ? 'gm-intervention-public-effect'
                : 'gm-intervention-refusal'
            }
          >
            <AppIcon name={ready ? 'arrow-right' : 'warning'} size="inline" />
            <span>
              {ready ? (
                preview.publicEffect ? (
                  <CorrectionWords summary={preview.publicEffect.summary} />
                ) : (
                  'Players see no change.'
                )
              ) : (
                (preview.reason ?? 'This cannot be approved.')
              )}
            </span>
          </BattleRow>
          <PrivateDetail privateMetadata={preview.privateMetadata} />
          {conflicts.length > 0 && (
            <BattleSection
              data-testid="gm-intervention-conflicts"
              role="group"
              aria-label="Conflicts"
            >
              {conflicts.map(({ code, message }) => (
                <BattleRow key={code + ':' + message}>
                  <AppIcon name="warning" size="inline" />
                  {message}
                </BattleRow>
              ))}
            </BattleSection>
          )}
          {previewState.approvalIssue && (
            <BattleRow
              role="alert"
              id={approvalIssueId}
              data-testid="gm-intervention-approval-issue"
            >
              <AppIcon name="warning" size="inline" />
              {previewState.approvalIssue}
            </BattleRow>
          )}
        </BattleSection>
      </div>
      <BattleOutlet into="commit">
        {unchanged && (
          <span
            data-map-label-inset=""
            data-unchanged=""
            className={battleWindowClass}
          >
            No change
          </span>
        )}
        <BattleAction
          icon="check"
          tone="primary"
          label="Approve"
          title={approveDisabled ? (preview.reason ?? 'Approve') : 'Approve'}
          aria-describedby={detailId}
          onClick={onApprove}
          disabled={approveDisabled}
          data-testid="gm-intervention-approve"
        />
      </BattleOutlet>
    </BattleQuestion>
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
    <BattleSection
      data-testid="gm-intervention-private-detail"
      role="group"
      aria-label="GM Detail"
    >
      {rows.map(([label, value]) => (
        <BattleRow key={label}>
          <span>
            {label}: {value}
          </span>
        </BattleRow>
      ))}
    </BattleSection>
  );
}
