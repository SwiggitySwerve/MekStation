/**
 * The sandbox battle's three actions: a fresh start, another map and back to
 * the setup. The battle menu and the finished battle offer the same ones.
 */
import { useRouter } from 'next/router';

import type { AppIconName } from '@/components/ui/AppIcon';

import {
  readSandboxSetup,
  SANDBOX_ROUTE,
  saveSandboxSetup,
} from '@/lib/sandbox/sandboxSetup';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { TerrainPreset } from '@/types/encounter';
import { newMapNumber } from '@/types/gameplay/BattleLimits';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

export interface ISandboxAction {
  readonly icon: AppIconName;
  readonly label: string;
  /** Asked before the action while the battle is still running. */
  readonly question: string;
  readonly detail: string;
  readonly testId: string;
  readonly run: () => void;
}

export const LOST = 'Everything since the start is lost.';

/**
 * The setup as it stands with another map number (a generated map takes it as
 * its seed) and other dice. A loaded board is one map and stays.
 */
function onNewMap(): void {
  const setup = readSandboxSetup();
  const map = setup?.map;
  if (!setup || !map || map.kind === 'board') return;
  saveSandboxSetup({
    ...setup,
    map:
      map.kind === 'generated'
        ? { ...map, recipe: { ...map.recipe, seed: newMapNumber() } }
        : { ...map, mapNumber: newMapNumber() },
    seed: newMapNumber(),
  });
}

/** Null outside the sandbox battle. */
export function useSandboxActions(
  exitFullscreen: () => Promise<void>,
): readonly ISandboxAction[] | null {
  const router = useRouter();
  const id = useGameplaySelector((state) => state.session?.id);
  const loadSession = useGameplaySelector((state) => state.loadSession);
  if (id !== SANDBOX_BATTLE_ID) return null;

  const map = readSandboxSetup()?.map;
  // Open ground and a loaded board have one map only.
  const otherMaps =
    map?.kind === 'generated' ||
    (map?.kind === 'preset' && map.terrain !== TerrainPreset.Clear);
  const restart = () => void loadSession(SANDBOX_BATTLE_ID);
  const reset: ISandboxAction = {
    icon: 'restart',
    label: 'Reset Battle',
    question: 'Reset this battle?',
    detail: `${LOST} Same map and dice.`,
    testId: 'sandbox-reset',
    run: restart,
  };
  const newMap: ISandboxAction = {
    icon: 'map-renew',
    label: 'New Map',
    question: 'Fight on a new map?',
    detail: `${LOST} New map and dice.`,
    testId: 'sandbox-new-map',
    run: () => {
      onNewMap();
      restart();
    },
  };
  const changeSetup: ISandboxAction = {
    icon: 'sliders',
    label: 'Change Setup',
    question: 'Change the setup?',
    detail: `${LOST} You will return to the sandbox.`,
    testId: 'sandbox-change-setup',
    run: () => void exitFullscreen().then(() => router.push(SANDBOX_ROUTE)),
  };
  return otherMaps ? [reset, newMap, changeSetup] : [reset, changeSetup];
}
