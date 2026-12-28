/**
 * Compact battle menu: help and a confirmed exit
 * back to Games. Concede, withdraw and closing the menu belong to the shell
 * that hosts it, which also owns the interactive session.
 */
import { useRouter } from 'next/router';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';

import { FOCUS_RING } from '@/components/gameplay/AttackIntentComposer/composer.theme';
import { AppIcon } from '@/components/ui/AppIcon';

import type { IBattleControlsProps } from './PlayableBattle';
import type { IBattleFullscreen } from './useBattleFullscreen';

import { BattleLayoutToggle } from './BattleLayoutToggle';
import {
  BATTLE_MENU_ITEM as ITEM,
  GAMES_ROUTE,
  GmToolsLink,
} from './GmToolsLink';
import mapStyles from './MapTools.module.css';

export interface IBattleMenuProps {
  readonly additionalActions?: React.ReactNode;
  readonly fullscreen: IBattleFullscreen;
  readonly onHelp: () => void;
  readonly open?: boolean;
}

const FULLSCREEN_REFUSED =
  'Fullscreen is not available here. The battle still fits this screen.';

const DANGER_ITEM = `border-tactical-danger bg-tactical-danger/15 text-tactical-text-strong hover:bg-tactical-danger/25 min-h-11 w-full cursor-pointer rounded-control border px-3 text-left text-sm font-semibold transition-colors ${FOCUS_RING}`;

export function BattleFullscreenButton({
  fullscreen,
}: Pick<IBattleMenuProps, 'fullscreen'>): React.ReactElement {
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
          <AppIcon
            name={fullscreen.active ? 'fullscreen-exit' : 'fullscreen'}
            size="inline"
          />
        </button>
      )}
      {fullscreenMessage && (
        <p
          role="status"
          data-fullscreen-refused
          className="text-tactical-text-secondary px-1 text-xs"
        >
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
        <AppIcon name="info" className="inline-block size-4" />
      </button>
      {additionalActions ?? (
        <>
          <GmToolsLink iconOnly />
          <LeaveLocalBattle fullscreen={fullscreen} open={open} />
        </>
      )}
    </div>
  );
}

function LeaveLocalBattle({
  fullscreen,
  open,
}: Pick<IBattleMenuProps, 'fullscreen' | 'open'>) {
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
      className="border-tactical-border-strong rounded-control flex flex-col gap-2 border p-2"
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
      <AppIcon name="arrow-left" className="inline-block size-4" />
    </button>
  );
}

/** Shared home for navigation, history and hosted actions at every width. */
export function BattleMenuPanel({
  game,
  panels,
}: IBattleControlsProps): React.ReactElement {
  const { view, fullscreen } = game;
  const { controls } = view;
  const { surface, openHelp } = panels;
  const { panel } = surface;
  return (
    <div hidden={panel !== 'menu'} className={mapStyles.actions}>
      {/* Filled where the map tools fold into this menu; empty otherwise. */}
      <div ref={panels.setTools} className={mapStyles.phoneTools} />
      <BattleMenu
        additionalActions={
          view.serverBattle && (
            <button
              type="button"
              className="rounded-control min-h-11 px-3 text-left"
              aria-label={view.serverBattle.detailsLabel}
              title={view.serverBattle.detailsLabel}
              onClick={(event) => panels.show('details', event.currentTarget)}
            >
              <AppIcon name="document" className="inline-block size-4" />
            </button>
          )
        }
        fullscreen={fullscreen}
        open={panel === 'menu'}
        onHelp={openHelp}
      />
      {controls.battleLayout && (
        <BattleLayoutToggle control={controls.battleLayout} />
      )}
      {/* Keep the dialog owner mounted while the toolbar changes sides.
              Its search, focus and scroll position belong to the battle. */}
      <div className={mapStyles.history}>{game.history}</div>
      <div className={mapStyles.danger} ref={panels.setMenu} />
    </div>
  );
}
