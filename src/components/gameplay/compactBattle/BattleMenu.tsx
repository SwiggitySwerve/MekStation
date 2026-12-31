/**
 * Compact battle menu: help and a confirmed exit to Games, or to Gameplay
 * from a sandbox battle; the panel adds the sandbox's own actions. Concede,
 * withdraw and closing the menu belong to the shell that hosts it, which also
 * owns the interactive session.
 */
import { useRouter } from 'next/router';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { GameStatus } from '@/types/gameplay';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

import type { IBattleControlsProps } from './PlayableBattle';
import type { IBattleFullscreen } from './useBattleFullscreen';

import { SandboxMenu } from '../sandbox/SandboxMenu';
import { LOST } from '../sandbox/useSandboxActions';
import { BattleLayoutToggle } from './BattleLayoutToggle';
import { BattleAction, BattleRow, useHasFoldedMessages } from './BattleWindow';
import {
  BATTLE_MENU_ITEM as ITEM,
  GAMES_ROUTE,
  GmToolsLink,
} from './GmToolsLink';
import { InlineOrderConfirmation } from './InlineOrderConfirmation';
import mapStyles from './MapTools.module.css';

export interface IBattleMenuProps {
  readonly additionalActions?: React.ReactNode;
  readonly fullscreen: IBattleFullscreen;
  readonly onHelp: () => void;
  readonly open?: boolean;
}

const FULLSCREEN_REFUSED =
  'Fullscreen is not available here. The battle still fits this screen.';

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

  const fullscreenLabel = fullscreen.active
    ? 'Exit fullscreen'
    : 'Enter fullscreen';

  return (
    <>
      {fullscreen.supported && (
        <button
          type="button"
          className={ITEM}
          aria-pressed={fullscreen.active}
          title={fullscreenLabel}
          aria-label={fullscreenLabel}
          onClick={toggleFullscreen}
        >
          <AppIcon
            name={fullscreen.active ? 'fullscreen-exit' : 'fullscreen'}
            size="inline"
          />
        </button>
      )}
      {fullscreenMessage && (
        <BattleRow role="status" data-fullscreen-refused>
          {fullscreenMessage}
        </BattleRow>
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
      className="flex max-h-full w-60 flex-col gap-2 overflow-y-auto overscroll-contain p-2"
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
  const finished = useGameplaySelector(
    (state) => state.session?.currentState.status === GameStatus.Completed,
  );
  const sandbox =
    useGameplaySelector((state) => state.session?.id) === SANDBOX_BATTLE_ID;
  // A finished sandbox battle has nothing left to lose.
  const atOnce = sandbox && finished;
  // The sandbox's setup is Change Setup's; Leave goes past it.
  const destination = sandbox ? 'Gameplay' : 'Games';
  const route = sandbox ? '/gameplay' : GAMES_ROUTE;
  const back = `Back to ${destination}`;

  const [confirmingExit, setConfirmingExit] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [routingFailed, setRoutingFailed] = useState(false);

  const backButtonRef = useRef<HTMLButtonElement>(null);
  const restoreBackFocus = useRef(false);

  useEffect(() => {
    if (!open && !leaving) {
      setConfirmingExit(false);
      setRoutingFailed(false);
    }
  }, [open, leaving]);

  useEffect(() => {
    if (confirmingExit || !restoreBackFocus.current) return;
    restoreBackFocus.current = false;
    backButtonRef.current?.focus();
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
      if (await router.push(route)) return;
    } catch {
      // Next may either reject the transition or resolve it as cancelled.
    }
    setConfirmingExit(true);
    setRoutingFailed(true);
    setLeaving(false);
  }, [router, fullscreen, route]);

  return confirmingExit ? (
    <InlineOrderConfirmation
      takesOver
      title="Leave this battle?"
      confirmLabel="Leave Battle"
      dangerConfirm
      busy={leaving}
      onConfirm={() => void leave()}
      onCancel={stay}
      onDismiss={() => {
        if (!leaving) setConfirmingExit(false);
      }}
    >
      <p className="text-tactical-text-secondary text-xs">
        {sandbox && `${LOST} `}You will return to {destination}.
      </p>
      {routingFailed && (
        <p role="alert">
          Could not return to {destination}. Stay here or try again.
        </p>
      )}
    </InlineOrderConfirmation>
  ) : (
    <>
      {/* Wide menus hold six in a line: the ways out of a sandbox battle
          start their own, so none is left alone on the next. A short window,
          a phone on its side, has no room for that further line. */}
      {sandbox && (
        <span
          aria-hidden="true"
          className="hidden w-full basis-full md:[@media(min-height:520px)]:block"
        />
      )}
      <button
        ref={backButtonRef}
        title={back}
        aria-label={back}
        type="button"
        className={ITEM}
        onClick={atOnce ? () => void leave() : () => setConfirmingExit(true)}
      >
        <AppIcon name="arrow-left" className="inline-block size-4" />
      </button>
    </>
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
  const hasFoldedMessages = useHasFoldedMessages();
  return (
    <div hidden={panel !== 'menu'} className={mapStyles.actions}>
      {/* Filled where the map tools fold into this menu; empty otherwise. */}
      <div ref={panels.setTools} className={mapStyles.phoneTools} />
      <BattleAction
        icon="objective"
        label="Objective"
        onClick={(event) => panels.show('goal', event.currentTarget)}
      />
      {hasFoldedMessages && (
        <BattleAction
          icon="inbox"
          label="Battle messages"
          onClick={(event) => panels.show('messages', event.currentTarget)}
        />
      )}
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
      {/* Last, so that its row stands under the rest: a phone's menu has
          room for three rows. */}
      <SandboxMenu open={panel === 'menu'} fullscreen={fullscreen} />
    </div>
  );
}
