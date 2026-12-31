/**
 * The sign beside the battle's menu button that says automatic resets are on.
 * A press opens the sandbox panel with their form in it, and so does the
 * battle's start where the setup page asked for the form.
 */
import React, { useEffect, useRef } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { GameStatus } from '@/types/gameplay';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

import type { IBattlePanelControls } from '../compactBattle/useBattlePanels';

import { useResets, useResetsForm } from './useResetsForm';

/**
 * Draws nothing outside the sandbox battle, once that battle is over, or while
 * every reset is off.
 */
export function SandboxResetsSign({
  panel,
  show,
}: Pick<IBattlePanelControls, 'panel' | 'show'>): React.ReactElement | null {
  const id = useGameplaySelector((state) => state.session?.id);
  const over = useGameplaySelector(
    (state) => state.session?.currentState.status === GameStatus.Completed,
  );
  const setShown = useResetsForm((state) => state.setShown);
  const { on } = useResets();
  const asked = useResetsForm((state) => state.asked);
  const sign = useRef<HTMLButtonElement>(null);
  const hidden = id !== SANDBOX_BATTLE_ID || over || !on;
  useEffect(() => {
    if (hidden || !asked || !sign.current) return;
    // The form is asked for only once the panel is open: the menu takes it
    // away while the panel is shut.
    if (panel !== 'sandbox') show('sandbox', sign.current);
    else useResetsForm.setState({ asked: false, shown: true });
  }, [hidden, asked, panel, show]);
  if (hidden) return null;
  return (
    <button
      ref={sign}
      type="button"
      data-testid="sandbox-resets-sign"
      title="Automatic Resets: On"
      aria-label="Automatic Resets: On"
      onClick={(event) => {
        setShown(true);
        // Pressed again it would close the panel.
        if (panel !== 'sandbox') show('sandbox', event.currentTarget);
      }}
    >
      <AppIcon name="loop" className="text-accent size-4" />
    </button>
  );
}
