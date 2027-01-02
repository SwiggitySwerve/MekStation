/**
 * The sandbox battle's three actions: a fresh start, another map and back to
 * the setup. The battle menu and the finished battle offer the same ones.
 */
import { useRouter } from 'next/router';

import type { AppIconName } from '@/components/ui/AppIcon';
import type { IMapPlace } from '@/types/battlefield/MapChoice';
import type { IClimateFacts } from '@/types/battlefield/SiteOptions';

import {
  readSandboxSetup,
  SANDBOX_ROUTE,
  saveSandboxSetup,
} from '@/lib/sandbox/sandboxSetup';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { campaignDateFrom } from '@/types/campaign/campaignStart';
import { TerrainPreset } from '@/types/encounter';
import { newMapNumber } from '@/types/gameplay/BattleLimits';
import { numberedMap } from '@/utils/gameplay/battlefield/siteChoice';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';
import { logger } from '@/utils/logger';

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
 * The setup as it stands with another map number and other dice; the number of
 * a generated map is its place too, on a planet a place of that planet. A
 * loaded board and River Tunnel are one map each and stay.
 */
function onNewMap(facts?: IClimateFacts): void {
  const setup = readSandboxSetup();
  const map = setup?.map;
  if (!setup || !map || map.kind === 'board' || map.kind === 'river-tunnel')
    return;
  const number = newMapNumber();
  saveSandboxSetup({
    ...setup,
    map:
      map.kind === 'generated'
        ? { kind: 'generated', ...numberedMap(map, number, facts) }
        : { ...map, mapNumber: number },
    seed: newMapNumber(),
  });
}

/** Nothing where the star map cannot be had: the site then stays as it is. */
async function planetFacts({
  system,
  date,
}: IMapPlace): Promise<IClimateFacts | undefined> {
  try {
    const [{ loadStarMap }, { climateFactsOf }] = await Promise.all([
      import('@/lib/starmap/starMap'),
      import('@/lib/starmap/climateFacts'),
    ]);
    await loadStarMap();
    return climateFactsOf(system, campaignDateFrom(date));
  } catch (error) {
    logger.error('The star map could not be loaded:', error);
    return undefined;
  }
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
  // Open ground, a loaded board and River Tunnel have one map only.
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
      const place = map?.kind === 'generated' ? map.place : undefined;
      const go = (facts?: IClimateFacts) => {
        onNewMap(facts);
        restart();
      };
      // Only a planet has something to wait for.
      if (place) void planetFacts(place).then(go);
      else go();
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
