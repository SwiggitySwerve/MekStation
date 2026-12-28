/**
 * The GM's rewind preview and confirmation. A refusal stays on screen, and
 * Confirm is off while a commit is in flight or done, so a second press cannot
 * apply the rewind twice. The overlay renders outside the transformed details
 * panel so the backdrop covers the whole battlefield.
 */

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import type {
  GmCombatRewindCommitResult,
  IGmRewindPoint,
} from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { GameSide, IGameEvent } from '@/types/gameplay';

import { battlePlace } from '@/components/gameplay/battleLog/rewindLogRow';
import { GmCombatRewindNotSentError } from '@/lib/multiplayer/client/commitGmCombatRewind';
import { trapFocus } from '@/utils/accessibility';

import type {
  GmRewindPreviewOutcome,
  IGmRewindArm,
} from './gmRewindPreviewPhrasing';

import {
  BattleAction,
  BattleBlocker,
  BattleHeading,
  BattleSection,
} from '../gameplay/compactBattle/BattleWindow';
import { rewindPointTurns } from './gmRewindPointLabels';
import { RewindPreviewBody } from './GmRewindPreviewDialog.body';
import {
  COMMIT_UNKNOWN_PHRASING,
  PREVIEW_UNAVAILABLE_PHRASING,
  describeRewindCommitted,
  describeRewindRefusal,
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
      className="fixed inset-0 z-[100] flex items-end justify-end overflow-auto overscroll-contain p-2"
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
      <BattleBlocker
        at="orders"
        ref={dialogRef}
        data-testid="gm-rewind-preview-dialog"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="relative bottom-12 flex max-h-[min(65svh,26rem)] w-full max-w-sm flex-col focus:outline-none"
      >
        <BattleHeading
          icon="restart"
          id={titleId}
          label="Rewind This Battle?"
        />
        <div
          data-battle-scroll=""
          className="min-h-0 overflow-auto px-2 text-sm"
        >
          {target !== undefined && !committed && (
            <>
              <label className="block">
                Go Back To
                <select
                  className="min-h-11 w-full truncate"
                  aria-label="Go Back To"
                  aria-describedby={titleId + '-point'}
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
                </select>
              </label>
              <p id={titleId + '-point'}>{inFull}</p>
            </>
          )}

          {outcome === null && commitResult === null && !commitUnavailable && (
            <p
              id={descriptionId}
              data-testid="gm-rewind-pending"
              className="text-tactical-text-strong mt-2 text-xs"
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
              className="text-tactical-text-strong mt-2 text-xs"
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
              className="text-tactical-text-strong mt-2 text-xs"
            >
              {commitResult?.kind === 'refused'
                ? describeRewindRefusal(commitResult)
                : outcome !== null && outcome.kind === 'refused'
                  ? describeRewindRefusal(outcome)
                  : commitFailure === 'unknown'
                    ? COMMIT_UNKNOWN_PHRASING
                    : PREVIEW_UNAVAILABLE_PHRASING}
            </p>
          )}

          {armedForClick.disabledReason !== null && !refused && !committed && (
            <p
              id={confirmReasonId}
              data-testid="gm-rewind-confirm-reason"
              className="text-tactical-text-strong mt-2 text-xs"
            >
              {armedForClick.disabledReason}
            </p>
          )}

          {target !== undefined && !committed && (
            <label className="block">
              Private Reason (GM Only)
              <input
                className="block min-h-11 w-full border-b"
                data-testid="gm-rewind-private-reason"
                maxLength={PRIVATE_REASON_MAX_LENGTH}
                disabled={committing}
                onChange={(event) => {
                  privateReasonRef.current = event.target.value;
                }}
              />
            </label>
          )}
        </div>
        <BattleSection
          data-testid="gm-rewind-preview-actions"
          className="flex flex-wrap justify-between gap-2"
        >
          <BattleAction
            icon="close"
            label={refused || committed ? 'Close' : 'Cancel'}
            ref={cancelRef}
            type="button"
            data-testid="gm-rewind-cancel"
            onClick={onCancel}
          />

          {refused ? (
            <BattleAction
              icon="refresh"
              label="Try Again"
              data-testid="gm-rewind-recovery"
              onClick={() => {
                if (chosen === null) onRetryPreview();
                else onChoosePoint(chosen);
              }}
            />
          ) : committed ? null : (
            <BattleAction
              icon="check"
              label="Rewind Battle"
              ref={confirmRef}
              type="button"
              tone="danger"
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
              onClick={() => {
                void askToConfirm();
              }}
            />
          )}
        </BattleSection>
      </BattleBlocker>
    </div>
  );

  return createPortal(overlay, document.body);
}
