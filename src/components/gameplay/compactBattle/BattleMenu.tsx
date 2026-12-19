/**
 * Compact battle menu: help, optional browser fullscreen and a confirmed exit
 * back to Games. Concede, withdraw and closing the menu belong to the shell
 * that hosts it, which also owns the interactive session.
 *
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import { useRouter } from 'next/router';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';

import { FOCUS_RING } from '@/components/gameplay/AttackIntentComposer/composer.theme';
import { AppIcon } from '@/components/ui/AppIcon';

import type { IBattleFullscreen } from './useBattleFullscreen';

export interface IBattleMenuProps {
  readonly additionalActions?: React.ReactNode;
  readonly fullscreen: IBattleFullscreen;
  readonly onHelp: () => void;
  readonly open?: boolean;
  readonly iconOnly?: boolean;
  readonly showFullscreen?: boolean;
}

const GAMES_ROUTE = '/gameplay/games';
const FULLSCREEN_REFUSED =
  'Fullscreen is not available here. The battle still fits this screen.';

const ITEM = `border-tactical-border bg-tactical-surface-raised text-tactical-text hover:bg-tactical-surface-hover min-h-11 w-full cursor-pointer rounded-md border px-3 text-left text-sm font-medium transition-colors ${FOCUS_RING}`;
const DANGER_ITEM = `border-tactical-danger bg-tactical-danger/15 text-tactical-text-strong hover:bg-tactical-danger/25 min-h-11 w-full cursor-pointer rounded-md border px-3 text-left text-sm font-semibold transition-colors ${FOCUS_RING}`;

export function BattleFullscreenButton({
  fullscreen,
  iconOnly,
}: Pick<IBattleMenuProps, 'fullscreen' | 'iconOnly'>): React.ReactElement {
  const [fullscreenMessage, setFullscreenMessage] = useState<string | null>(
    null,
  );
  useEffect(() => {
    if (!fullscreenMessage) return;
    const timer = window.setTimeout(() => setFullscreenMessage(null), 5000);
    return () => window.clearTimeout(timer);
  }, [fullscreenMessage]);
  const toggleFullscreen = (): void => {
    setFullscreenMessage(null);
    void fullscreen
      .toggle()
      .catch(() => setFullscreenMessage(FULLSCREEN_REFUSED));
  };

  return (
    <>
      {fullscreen.supported && (
        <button
          type="button"
          className={ITEM}
          aria-pressed={fullscreen.active}
          title={fullscreen.active ? 'Exit fullscreen' : 'Enter fullscreen'}
          aria-label={
            fullscreen.active ? 'Exit fullscreen' : 'Enter fullscreen'
          }
          onClick={toggleFullscreen}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="inline-block size-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path
              d={
                fullscreen.active
                  ? 'M21 10h-7V3m0 7 7-7M3 14h7v7m0-7-7 7'
                  : 'M14 3h7v7M21 3l-6.5 6.5M10 21H3v-7M3 21l6.5-6.5'
              }
            />
          </svg>
          {!iconOnly && (
            <span>
              {fullscreen.active ? 'Exit fullscreen' : 'Enter fullscreen'}
            </span>
          )}
        </button>
      )}
      {fullscreenMessage && (
        <p role="status" className="text-tactical-text-secondary px-1 text-xs">
          {fullscreenMessage}
        </p>
      )}
    </>
  );
}

export function BattleMenu({
  additionalActions,
  fullscreen,
  onHelp,
  open = true,
  iconOnly = false,
  showFullscreen = true,
}: IBattleMenuProps): React.ReactElement {
  return (
    <div
      role="group"
      aria-label="Battle menu"
      className="bg-tactical-surface flex max-h-full w-60 flex-col gap-2 overflow-y-auto overscroll-contain p-2"
    >
      <button
        type="button"
        className={ITEM}
        onClick={onHelp}
        aria-label="Help"
        title="Help"
      >
        <AppIcon name="info" className="inline-block size-4" />{' '}
        {!iconOnly && 'Help'}
      </button>
      {showFullscreen && open && (
        <BattleFullscreenButton fullscreen={fullscreen} iconOnly={iconOnly} />
      )}
      {additionalActions ?? (
        <LeaveLocalBattle
          fullscreen={fullscreen}
          iconOnly={iconOnly}
          open={open}
        />
      )}
    </div>
  );
}

function LeaveLocalBattle({
  fullscreen,
  iconOnly,
  open,
}: Pick<IBattleMenuProps, 'fullscreen' | 'iconOnly' | 'open'>) {
  const router = useRouter();
  const confirmTitleId = useId();

  const [confirmingExit, setConfirmingExit] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [routingFailed, setRoutingFailed] = useState(false);

  const backButtonRef = useRef<HTMLButtonElement>(null);
  const stayButtonRef = useRef<HTMLButtonElement>(null);
  const restoreBackFocus = useRef(false);

  useEffect(() => {
    if (!open && !leaving) {
      setConfirmingExit(false);
      setRoutingFailed(false);
    }
  }, [open, leaving]);

  useEffect(() => {
    if (confirmingExit) {
      stayButtonRef.current?.focus();
    } else if (restoreBackFocus.current) {
      restoreBackFocus.current = false;
      backButtonRef.current?.focus();
    }
  }, [confirmingExit]);

  const stay = useCallback(() => {
    setRoutingFailed(false);
    restoreBackFocus.current = true;
    setConfirmingExit(false);
  }, []);

  const leave = useCallback(async () => {
    setLeaving(true);
    setRoutingFailed(false);
    await fullscreen.exit();
    try {
      if (await router.push(GAMES_ROUTE)) return;
    } catch {
      // Next may either reject the transition or resolve it as cancelled.
    }
    setRoutingFailed(true);
    setLeaving(false);
    stayButtonRef.current?.focus();
  }, [router, fullscreen]);

  return confirmingExit ? (
    <div
      role="group"
      aria-labelledby={confirmTitleId}
      className="border-tactical-border-strong flex flex-col gap-2 rounded-md border p-2"
    >
      <p
        id={confirmTitleId}
        className="text-tactical-text-strong text-sm font-semibold"
      >
        Leave this battle?
      </p>
      <p className="text-tactical-text-secondary text-xs">
        You will return to Games.
      </p>
      {routingFailed && (
        <p role="alert">Could not return to Games. Stay here or try again.</p>
      )}
      <button
        ref={stayButtonRef}
        type="button"
        className={ITEM}
        onClick={stay}
        disabled={leaving}
      >
        Stay in battle
      </button>
      <button
        type="button"
        className={DANGER_ITEM}
        onClick={() => void leave()}
        disabled={leaving}
      >
        Leave battle
      </button>
    </div>
  ) : (
    <button
      ref={backButtonRef}
      title="Back to Games"
      aria-label="Back to Games"
      type="button"
      className={ITEM}
      onClick={() => setConfirmingExit(true)}
    >
      <AppIcon name="arrow-left" className="inline-block size-4" />{' '}
      {!iconOnly && 'Back to Games'}
    </button>
  );
}
