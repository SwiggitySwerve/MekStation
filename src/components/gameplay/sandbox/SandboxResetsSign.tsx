/**
 * The sign beside the battle's menu button that says automatic resets are on.
 * A press opens the menu with their form in it.
 */
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

import type { IBattlePanelControls } from '../compactBattle/useBattlePanels';

import { useResets, useResetsForm } from './useResetsForm';

/** Draws nothing outside the sandbox battle, or while every reset is off. */
export function SandboxResetsSign({
  panel,
  show,
}: Pick<IBattlePanelControls, 'panel' | 'show'>): React.ReactElement | null {
  const id = useGameplaySelector((state) => state.session?.id);
  const setShown = useResetsForm((state) => state.setShown);
  const { on } = useResets();
  if (id !== SANDBOX_BATTLE_ID || !on) return null;
  return (
    <button
      type="button"
      data-testid="sandbox-resets-sign"
      title="Automatic Resets: On"
      aria-label="Automatic Resets: On"
      onClick={(event) => {
        setShown(true);
        // Pressed again it would close the menu.
        if (panel !== 'menu') show('menu', event.currentTarget);
      }}
    >
      <AppIcon name="loop" className="text-accent size-4" />
    </button>
  );
}
