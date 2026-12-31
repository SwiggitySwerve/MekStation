/**
 * The sign beside the battle's menu button that says automatic resets are on.
 * A press opens the sandbox panel with their form in it.
 */
import React from 'react';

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
  if (id !== SANDBOX_BATTLE_ID || over || !on) return null;
  return (
    <button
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
