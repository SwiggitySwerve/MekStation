/**
 * The host GM's rewind control on the networked lobby surface.
 *
 * The page injects the producers. A refusal is shown as its own sentence;
 * a transport failure, a thrown fetch included, reaches this component as
 * `unavailable` and never shows what threw. Without a producer the control
 * is disabled and says why.
 */

import React, {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import type { IGmRewindPoint } from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { GameSide, IGameEvent } from '@/types/gameplay';

import { useBattleSurface } from '@/components/gameplay/compactBattle/BattleSurface';
import { BattleAction } from '@/components/gameplay/compactBattle/BattleWindow';

import type { GmRewindPreviewOutcome } from './gmRewindPreviewPhrasing';
import type { INetworkedGameSurfaceProps } from './NetworkedGameSurface';

import {
  type ConfirmGmRewind,
  GmRewindPreviewDialog,
} from './GmRewindPreviewDialog';
import { rewindPreviewArm } from './gmRewindPreviewPhrasing';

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
  /** Applies the previewed rewind. The dialog stays open until it is closed. */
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
  readonly fallbackFocusRef: React.RefObject<HTMLElement | null>;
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
  mirrorSession,
  status,
  hostPlayerId,
  onPreviewRewind,
  rewindPoints = NONE,
  events = NONE,
  onConfirmRewind,
}: IGmRewindProducers &
  Pick<
    INetworkedGameSurfaceProps,
    'mirrorSession' | 'status' | 'hostPlayerId'
  > & {
    readonly sideNames: Readonly<Partial<Record<GameSide, string>>>;
  }): IGmRewindFlow {
  const fallbackFocusRef = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<GmRewindPreviewOutcome | null>(null);

  const latestAskRef = useRef(0);
  const sent = useRef(false);
  const cancel = useCallback(() => {
    latestAskRef.current++;
    setOpen(false);
    setOutcome(null);
  }, []);

  // Only a preview of this board can be confirmed. Keep the receipt once the
  // GM has acted, including while our own rewind replaces the event stream.
  const last = events.at(-1);
  useLayoutEffect(() => {
    if (!sent.current) cancel();
  }, [
    cancel,
    last?.id,
    last?.sequence,
    mirrorSession?.id,
    mirrorSession?.currentState.status,
    status,
    hostPlayerId,
  ]);

  const askForPreview = useCallback(
    async (targetRevision?: number): Promise<void> => {
      if (onPreviewRewind === undefined) return;
      sent.current = false;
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
    fallbackFocusRef,
    dialog: open ? (
      <GmRewindPreviewDialog
        outcome={outcome}
        points={rewindPoints}
        events={events}
        sideNames={sideNames}
        onChoosePoint={(revision) => {
          void askForPreview(revision);
        }}
        fallbackFocusRef={fallbackFocusRef}
        onRetryPreview={() => {
          void askForPreview();
        }}
        onConfirmRewind={
          onConfirmRewind &&
          ((reason) => {
            sent.current = true;
            return onConfirmRewind(reason);
          })
        }
        onCancel={cancel}
      />
    ) : null,
  };
}

export function NetworkedGmRewindControls({
  rewind: { ask, fallbackFocusRef },
  paused,
}: INetworkedGmRewindControlsProps): React.ReactElement {
  const surface = useBattleSurface();
  const previewReasonId = useId();
  const previewArm = rewindPreviewArm(ask !== undefined, paused);
  return (
    <div
      data-testid="networked-gm-rewind-controls"
      className="border-edge-box flex flex-wrap gap-2 border-t p-2"
    >
      <BattleAction
        icon="step-back"
        label="Rewind Battle…"
        data-match-action
        type="button"
        data-testid="networked-gm-rewind-preview-btn"
        disabled={!previewArm.enabled}
        aria-describedby={
          previewArm.disabledReason !== null ? previewReasonId : undefined
        }
        onClick={(event) => {
          // Closing Match Details removes this button. Return to its persistent
          // opener on the same board without reopening the sheet.
          fallbackFocusRef.current =
            surface?.panelOpener?.current ?? event.currentTarget;
          surface?.dismissPanel?.();
          ask?.();
        }}
      />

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
