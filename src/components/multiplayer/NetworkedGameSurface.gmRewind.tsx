/**
 * The host GM's rewind control on the networked lobby surface.
 *
 * The page injects the producers. A refusal is shown as its own sentence;
 * a transport failure, a thrown fetch included, reaches this component as
 * `unavailable` and never shows what threw. Without a producer the control
 * is disabled and says why.
 */

import React, { useCallback, useId, useRef, useState } from 'react';

import type { IGmRewindPoint } from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { GameSide, IGameEvent } from '@/types/gameplay';

import type { GmRewindPreviewOutcome } from './gmRewindPreviewPhrasing';

import {
  type ConfirmGmRewind,
  GmRewindPreviewDialog,
} from './GmRewindPreviewDialog';
import { dispatchWhenArmed, rewindPreviewArm } from './gmRewindPreviewPhrasing';

export interface IGmRewindProducers {
  /**
   * Asks the authority what a rewind would touch. Commits nothing. Without
   * a revision it asks for the newest point the battle can go back to.
   */
  readonly onPreviewRewind?: (
    targetRevision?: number,
  ) => Promise<GmRewindPreviewOutcome>;
  /** Where the battle can go back to, as of the last preview. */
  readonly rewindPoints?: readonly IGmRewindPoint[];
  /** The battle's events, for the words of each point. */
  readonly events?: readonly IGameEvent[];
  /**
   * Applies the previewed rewind. The dialog awaits this and closes only
   * after a `committed` result — a refusal must stay on screen.
   */
  readonly onConfirmRewind?: ConfirmGmRewind;
}

interface INetworkedGmRewindControlsProps {
  readonly rewind: IGmRewindFlow;
  /** The battle waits, or this page catches up. No new rewind starts then. */
  readonly paused: boolean;
}

export interface IGmRewindFlow {
  /** Opens the dialog on a new question; absent without a producer. */
  readonly ask?: () => void;
  /** Where focus lands when the button the dialog was opened from is gone. */
  readonly controlsRef: React.RefObject<HTMLDivElement | null>;
  /** The open dialog, or null. */
  readonly dialog: React.ReactElement | null;
}

const NONE: readonly never[] = [];

/**
 * The question, its answer and the dialog. The surface holds this, not the
 * controls: after every rewind the page drops its copy of the battle and
 * builds it again, and the answer has to stay readable meanwhile.
 */
export function useGmRewindFlow({
  sideNames,
  onPreviewRewind,
  rewindPoints = NONE,
  events = NONE,
  onConfirmRewind,
}: IGmRewindProducers & {
  readonly sideNames: Readonly<Partial<Record<GameSide, string>>>;
}): IGmRewindFlow {
  const controlsRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<GmRewindPreviewOutcome | null>(null);

  const latestAskRef = useRef(0);

  const askForPreview = useCallback(
    async (targetRevision?: number): Promise<void> => {
      if (onPreviewRewind === undefined) return;
      // Only the answer to the newest question may be shown and confirmed.
      const ask = ++latestAskRef.current;
      const show = (answer: GmRewindPreviewOutcome): void => {
        if (ask === latestAskRef.current) setOutcome(answer);
      };
      // Clear first: the dialog opens on the in-flight body, so a second ask
      // never shows the previous answer as if it were the new one.
      setOutcome(null);
      setOpen(true);
      try {
        show(await onPreviewRewind(targetRevision));
      } catch {
        // What threw is a fact about a socket, not about this match, and it
        // is deliberately dropped rather than carried into the type.
        show({ kind: 'unavailable' });
      }
    },
    [onPreviewRewind],
  );

  return {
    ask:
      onPreviewRewind &&
      (() => {
        void askForPreview();
      }),
    controlsRef,
    dialog: open ? (
      <GmRewindPreviewDialog
        outcome={outcome}
        points={rewindPoints}
        events={events}
        sideNames={sideNames}
        onChoosePoint={(revision) => {
          void askForPreview(revision);
        }}
        fallbackFocusRef={controlsRef}
        onRetryPreview={() => {
          void askForPreview();
        }}
        onConfirmRewind={onConfirmRewind}
        onCancel={() => {
          setOpen(false);
          setOutcome(null);
        }}
      />
    ) : null,
  };
}

export function NetworkedGmRewindControls({
  rewind: { ask, controlsRef },
  paused,
}: INetworkedGmRewindControlsProps): React.ReactElement {
  const previewReasonId = useId();
  const previewArm = rewindPreviewArm(ask !== undefined, paused);
  return (
    <div
      ref={controlsRef}
      data-testid="networked-gm-rewind-controls"
      // Programmatically focusable so focus has somewhere to land when the
      // control the dialog was opened from is gone. Never in the tab order.
      tabIndex={-1}
      className="flex flex-wrap gap-2 rounded-lg border border-violet-700/60 bg-violet-950/30 p-2"
    >
      <button
        type="button"
        data-testid="networked-gm-rewind-preview-btn"
        disabled={!previewArm.enabled}
        aria-describedby={
          previewArm.disabledReason !== null ? previewReasonId : undefined
        }
        onClick={() => {
          dispatchWhenArmed(previewArm, () => ask?.());
        }}
        className="min-h-[44px] rounded border border-sky-500/50 bg-sky-600/20 px-3 py-1.5 text-sm font-medium text-sky-200 hover:bg-sky-600/30 focus:ring-2 focus:ring-sky-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
      >
        Rewind Battle…
      </button>

      {previewArm.disabledReason !== null && (
        <p
          id={previewReasonId}
          data-testid="networked-gm-rewind-unavailable"
          className="text-text-theme-secondary self-center text-xs"
        >
          {previewArm.disabledReason}
        </p>
      )}
    </div>
  );
}
