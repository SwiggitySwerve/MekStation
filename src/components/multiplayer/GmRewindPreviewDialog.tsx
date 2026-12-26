/**
 * The GM's rewind preview and confirmation (umbrella 19.3).
 *
 * A rewind is the destructive authority action on a match: it takes the
 * history back and everything derived from the part it removes goes stale.
 * So the GM is shown the blast radius the preview computed - which costs
 * nothing, because previewing commits nothing - and asked before anything
 * is applied.
 *
 * A REFUSAL DOES NOT CLOSE THE DIALOG. Closing on a refusal would drop the
 * GM back to the surface with no statement of what happened. Confirm stays
 * disabled while a commit is in flight and after a committed result so a
 * second press cannot apply the same rewind twice.
 *
 * The preview arrives after the dialog opens. Follow its state while
 * preserving deliberate focus changes. Render outside the transformed
 * details panel so the backdrop covers the entire battlefield.
 */

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import type {
  GmCombatRewindCommitResult,
  IGmRewindPoint,
} from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { GameSide, IGameEvent } from '@/types/gameplay';

import { battlePlace } from '@/components/gameplay/battleLog/rewindLogRow';
import { Button, Input, Select } from '@/components/ui';
import { GmCombatRewindNotSentError } from '@/lib/multiplayer/client/commitGmCombatRewind';
import { trapFocus } from '@/utils/accessibility';

import type {
  GmRewindPreviewOutcome,
  IGmRewindArm,
} from './gmRewindPreviewPhrasing';

import { rewindPointTurns } from './gmRewindPointLabels';
import { RewindPreviewBody } from './GmRewindPreviewDialog.body';
import {
  describeCommitUnknown,
  describePreviewUnavailable,
  describeRewindCommitted,
  describeRewindRefusal,
  dispatchWhenArmed,
  rewindConfirmArm,
} from './gmRewindPreviewPhrasing';

export type { GmRewindPreviewOutcome };

/** Applies the previewed rewind with the GM's private reason, if any. */
export type ConfirmGmRewind = (
  reason: string,
) => Promise<GmCombatRewindCommitResult>;

/** The commit route refuses a longer reason (`isRewindCommitBody`). */
const PRIVATE_REASON_MAX_LENGTH = 2000;

export interface GmRewindPreviewDialogProps {
  /** The producer's answer; `null` while the request is in flight. */
  readonly outcome: GmRewindPreviewOutcome | null;
  /** Where the battle can go back to, oldest first. */
  readonly points: readonly IGmRewindPoint[];
  /** The battle's events, for the words of each point. */
  readonly events: readonly IGameEvent[];
  /** What this match calls its sides. */
  readonly sideNames: Readonly<Partial<Record<GameSide, string>>>;
  /** Asks for the effect of going back to another point. Commits nothing. */
  readonly onChoosePoint: (revision: number) => void;
  /** Asks the server again. Commits nothing - the recovery after a refusal. */
  readonly onRetryPreview: () => void;
  /**
   * Applies the previewed rewind. Absent until a page binds the commit
   * producer; while absent the confirm renders disabled with the reason.
   */
  readonly onConfirmRewind?: ConfirmGmRewind;
  /** Backs out, applying nothing. */
  readonly onCancel: () => void;
  /**
   * Where focus goes when the opener has left the DOM by the time the
   * dialog closes. Without it focus lands on a detached node, which
   * silently means <body>.
   */
  readonly fallbackFocusRef: React.RefObject<HTMLElement | null>;
}

type RewindFocusTarget = 'confirm' | 'cancel' | 'refusal' | 'dialog';

/**
 * True when focus may be moved without overriding a choice the GM made:
 * it is outside the dialog (or on <body> after its control unmounted), on
 * a disabled control, on the dialog itself, or still where the dialog put
 * it last.
 */
function focusIsUnclaimed(
  dialog: HTMLElement,
  lastPlaced: HTMLElement | null,
): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !dialog.contains(active)) return true;
  if (active === dialog || active === lastPlaced) return true;
  return active.hasAttribute('disabled');
}

/** Keys that activate a focused button. */
const ACTIVATION_KEYS = new Set(['Enter', ' ']);

const stopAtOverlay = (event: React.SyntheticEvent): void => {
  event.stopPropagation();
};

export function GmRewindPreviewDialog({
  outcome,
  points,
  events,
  sideNames,
  onChoosePoint,
  onRetryPreview,
  onConfirmRewind,
  onCancel,
  fallbackFocusRef,
}: GmRewindPreviewDialogProps): React.ReactElement {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const lastPlacedRef = useRef<HTMLElement | null>(null);
  // Escape reads the latest cancel through a ref so the open/close effect
  // never has to re-run (and re-capture the opener) when the parent
  // re-renders with a new callback.
  const onCancelRef = useRef(onCancel);
  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);
  const refusalRef = useRef<HTMLParagraphElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const confirmReasonId = useId();
  const [commitResult, setCommitResult] =
    useState<GmCombatRewindCommitResult | null>(null);
  const [committing, setCommitting] = useState(false);
  // How a confirm that threw ended: nothing left this page, or it did and no
  // answer came back.
  const [commitFailure, setCommitFailure] = useState<
    'not-sent' | 'unknown' | null
  >(null);
  const commitUnavailable = commitFailure !== null;
  const inFlightRef = useRef(false);
  // A ref, so what only the GM may read is never state that could be shown.
  const privateReasonRef = useRef('');

  const [chosen, setChosen] = useState<number | null>(null);
  const target =
    points.find(({ revision }) => revision === chosen) ?? points.at(-1);
  const choosePoint = (revision: number): void => {
    setChosen(revision);
    onChoosePoint(revision);
  };
  const previewed =
    outcome?.kind === 'preview'
      ? points.find(({ revision }) => revision === outcome.targetRevision)
      : undefined;
  const place = previewed ? battlePlace(previewed) : 'an earlier point';
  const turns = useMemo(
    () => rewindPointTurns(points, events),
    [points, events],
  );
  // The closed list names no turn, and a phone cuts its text off.
  const inFull = turns
    .flatMap(({ label, points: listed }) =>
      listed.map((point) => ({ ...point, label: `${label}, ${point.label}` })),
    )
    .find(({ revision }) => revision === target?.revision)?.label;

  const confirmArm: IGmRewindArm = rewindConfirmArm(
    outcome,
    onConfirmRewind !== undefined,
  );
  const committed = commitResult?.kind === 'committed';
  const confirmLocked = committing || committed || commitUnavailable;
  const confirmEnabled = confirmArm.enabled && !confirmLocked;
  const commitRefused = commitResult?.kind === 'refused';
  const refused =
    (outcome !== null && outcome.kind !== 'preview') ||
    commitRefused ||
    commitUnavailable;

  const focusTarget: RewindFocusTarget = refused
    ? 'refusal'
    : committing
      ? 'dialog'
      : confirmEnabled
        ? 'confirm'
        : 'cancel';

  useEffect(() => {
    // A new preview (or a retry that cleared the last one) is a different
    // question. The previous commit answer must not linger as if it were
    // this one's.
    setCommitResult(null);
    setCommitting(false);
    setCommitFailure(null);
    inFlightRef.current = false;
  }, [outcome]);

  useEffect(() => {
    // Mount/unmount only: the opener is read before any state-driven focus
    // move below, and re-running this would capture a control inside the
    // dialog as the place to return to.
    const opener = document.activeElement;
    const fallback = fallbackFocusRef;
    const dialog = dialogRef.current;
    const release = dialog ? trapFocus(dialog) : null;

    // Escape pressed inside the dialog is handled on the overlay; this
    // catches one pressed while focus has somehow left it.
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onCancelRef.current();
    };
    document.addEventListener('keydown', handleKey);

    return () => {
      release?.();
      document.removeEventListener('keydown', handleKey);
      if (opener instanceof HTMLElement && document.contains(opener)) {
        opener.focus();
        return;
      }
      fallback.current?.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    const target =
      focusTarget === 'refusal'
        ? refusalRef.current
        : focusTarget === 'confirm'
          ? confirmRef.current
          : focusTarget === 'cancel'
            ? cancelRef.current
            : dialog;
    if (target === null || !focusIsUnclaimed(dialog, lastPlacedRef.current))
      return;
    target.focus();
    lastPlacedRef.current = target;
  }, [focusTarget]);

  const askToConfirm = async (): Promise<void> => {
    if (onConfirmRewind === undefined || inFlightRef.current) return;
    if (commitResult?.kind === 'committed') return;
    // WHY: two clicks can land before React disables the button. The ref
    // is the guard the disabled attribute cannot be; without it a pending
    // producer is called twice and the match is rewound twice.
    inFlightRef.current = true;
    setCommitting(true);
    try {
      const result = await onConfirmRewind(privateReasonRef.current);
      setCommitResult(result);
    } catch (error) {
      setCommitFailure(
        error instanceof GmCombatRewindNotSentError ? 'not-sent' : 'unknown',
      );
    } finally {
      inFlightRef.current = false;
      setCommitting(false);
    }
  };

  const armedForClick: IGmRewindArm = confirmEnabled
    ? { enabled: true, disabledReason: null }
    : {
        enabled: false,
        disabledReason: confirmArm.disabledReason ?? 'Taking the battle back.',
      };

  const overlay = (
    // The backdrop covers the viewport and scrolls when the dialog is taller
    // than it, so every answer stays reachable. `m-auto` centres the dialog
    // without clipping its top the way `items-center` would on overflow.
    <div
      data-testid="gm-rewind-preview-overlay"
      className="fixed inset-0 z-[100] flex overflow-y-auto overscroll-contain bg-black/60 p-4"
      onPointerDown={stopAtOverlay}
      onMouseDown={(event) => {
        // A backdrop press must not move focus to the page behind the dialog.
        if (event.target === event.currentTarget) event.preventDefault();
        event.stopPropagation();
      }}
      onTouchStart={stopAtOverlay}
      onClick={stopAtOverlay}
      onDoubleClick={stopAtOverlay}
      onContextMenu={stopAtOverlay}
      onWheel={stopAtOverlay}
      onKeyDown={(event) => {
        // Keys pressed in the dialog belong to it, never to the board
        // hotkeys listening on window.
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancelRef.current();
        }
      }}
    >
      <div
        ref={dialogRef}
        data-testid="gm-rewind-preview-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className="bg-surface-base border-border-theme m-auto w-full max-w-lg rounded-lg border p-4 shadow-xl focus:outline-none"
      >
        <h4
          id={titleId}
          className="text-text-theme-primary text-sm font-semibold"
        >
          Rewind This Battle?
        </h4>

        {target !== undefined && !committed && (
          <div className="mt-3">
            <Select
              label="Go Back To"
              description={inFull}
              data-testid="gm-rewind-point"
              value={target.revision}
              disabled={committing}
              onChange={(event) => choosePoint(Number(event.target.value))}
            >
              {turns.map((turn) => (
                <optgroup key={turn.label} label={turn.label}>
                  {turn.points.map((point) => (
                    <option key={point.revision} value={point.revision}>
                      {point.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </div>
        )}

        {outcome === null && commitResult === null && !commitUnavailable && (
          <p
            id={descriptionId}
            data-testid="gm-rewind-pending"
            className="text-text-theme-secondary mt-2 text-xs"
          >
            Working out what a rewind would touch. Nothing has been changed.
          </p>
        )}

        {outcome !== null &&
          outcome.kind === 'preview' &&
          commitResult === null &&
          !commitUnavailable && (
            <RewindPreviewBody
              descriptionId={descriptionId}
              outcome={outcome}
              place={place}
              points={points}
              events={events}
              sideNames={sideNames}
              onChoosePoint={choosePoint}
            />
          )}

        {commitResult?.kind === 'committed' && (
          <p
            id={descriptionId}
            data-testid="gm-rewind-committed"
            className="mt-2 text-xs text-emerald-200"
          >
            {describeRewindCommitted(commitResult)}
          </p>
        )}

        {refused && (
          <p
            ref={refusalRef}
            id={descriptionId}
            data-testid="gm-rewind-refusal"
            tabIndex={-1}
            className="mt-2 text-xs text-amber-200"
          >
            {commitResult?.kind === 'refused'
              ? describeRewindRefusal(commitResult)
              : outcome !== null && outcome.kind === 'refused'
                ? describeRewindRefusal(outcome)
                : commitFailure === 'unknown'
                  ? describeCommitUnknown()
                  : describePreviewUnavailable()}
          </p>
        )}

        {armedForClick.disabledReason !== null && !refused && !committed && (
          <p
            id={confirmReasonId}
            data-testid="gm-rewind-confirm-reason"
            className="text-text-theme-muted mt-2 text-xs"
          >
            {armedForClick.disabledReason}
          </p>
        )}

        {target !== undefined && !committed && (
          <div className="mt-3">
            <Input
              label="Private Reason (GM Only)"
              data-testid="gm-rewind-private-reason"
              maxLength={PRIVATE_REASON_MAX_LENGTH}
              disabled={committing}
              onChange={(event) => {
                privateReasonRef.current = event.target.value;
              }}
            />
          </div>
        )}

        <div
          data-testid="gm-rewind-preview-actions"
          className="mt-4 flex flex-wrap justify-end gap-2"
        >
          <Button
            ref={cancelRef}
            type="button"
            data-testid="gm-rewind-cancel"
            onClick={onCancel}
          >
            {refused || committed ? 'Close' : 'Cancel'}
          </Button>

          {refused ? (
            <Button
              type="button"
              variant="primary"
              data-testid="gm-rewind-recovery"
              onClick={() => {
                if (chosen === null) onRetryPreview();
                else onChoosePoint(chosen);
              }}
            >
              Try Again
            </Button>
          ) : committed ? null : (
            <Button
              ref={confirmRef}
              type="button"
              variant="danger-confirm"
              data-testid="gm-rewind-confirm"
              disabled={!confirmEnabled}
              aria-describedby={
                armedForClick.disabledReason !== null
                  ? confirmReasonId
                  : undefined
              }
              onKeyDown={(event) => {
                // A held key that started on the opener auto-repeats onto
                // Confirm once focus lands here; only a fresh press counts.
                if (event.repeat && ACTIVATION_KEYS.has(event.key))
                  event.preventDefault();
              }}
              onClick={() =>
                dispatchWhenArmed(armedForClick, () => {
                  void askToConfirm();
                })
              }
            >
              Rewind Battle
            </Button>
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(overlay, document.body);
}
