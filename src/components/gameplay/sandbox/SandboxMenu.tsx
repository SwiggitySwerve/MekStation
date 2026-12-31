/**
 * What only the sandbox battle offers in its menu, in a row of its own. Each
 * asks first while the battle runs, since each ends the battle so far.
 */
import React, { useEffect, useRef, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { GameStatus } from '@/types/gameplay';

import type { IBattleFullscreen } from '../compactBattle/useBattleFullscreen';

import { BATTLE_MENU_ITEM } from '../compactBattle/GmToolsLink';
import { InlineOrderConfirmation } from '../compactBattle/InlineOrderConfirmation';
import { type ISandboxAction, useSandboxActions } from './useSandboxActions';

/** One action of the menu; its question takes the menu over. */
function MenuAction({
  open,
  finished,
  action,
}: {
  readonly open: boolean;
  readonly finished: boolean;
  readonly action: ISandboxAction;
}): React.ReactElement {
  const { icon, label, question, detail, testId, run } = action;
  const [asking, setAsking] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    if (!open) setAsking(false);
  }, [open]);
  useEffect(() => {
    if (asking || !cancelled.current) return;
    cancelled.current = false;
    trigger.current?.focus();
  }, [asking]);

  if (asking && !finished)
    return (
      <InlineOrderConfirmation
        takesOver
        title={question}
        confirmLabel={label}
        dangerConfirm
        testId={testId}
        onDismiss={() => setAsking(false)}
        onCancel={() => {
          cancelled.current = true;
          setAsking(false);
        }}
        onConfirm={() => {
          setAsking(false);
          run();
        }}
      >
        <p className="text-tactical-text-secondary text-xs">{detail}</p>
      </InlineOrderConfirmation>
    );
  return (
    <button
      ref={trigger}
      type="button"
      className={BATTLE_MENU_ITEM}
      title={label}
      aria-label={label}
      // After the end there is nothing left to lose.
      onClick={finished ? run : () => setAsking(true)}
    >
      <AppIcon name={icon} className="inline-block size-4" />
    </button>
  );
}

/** Draws nothing outside the sandbox battle. */
export function SandboxMenu({
  open,
  fullscreen,
}: {
  readonly open: boolean;
  readonly fullscreen: IBattleFullscreen;
}): React.ReactElement | null {
  const actions = useSandboxActions(fullscreen.exit);
  const finished = useGameplaySelector(
    (state) => state.session?.currentState.status === GameStatus.Completed,
  );
  if (!actions) return null;
  return (
    <>
      <hr
        aria-hidden="true"
        data-testid="sandbox-row"
        className="border-edge-box m-0 w-full basis-full"
      />
      {actions.map((action) => (
        <MenuAction
          key={action.testId}
          open={open}
          finished={finished}
          action={action}
        />
      ))}
    </>
  );
}
