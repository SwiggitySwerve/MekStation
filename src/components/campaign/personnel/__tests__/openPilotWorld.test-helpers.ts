import { act } from '@testing-library/react';

import { getPilotRepository } from '@/services/pilots';
import { drain } from '@/stores/__tests__/heldPilotRequests.test-helpers';
import { buildBattleWorld } from '@/stores/campaign/__tests__/campaignDayWorld.test-helpers';
import { usePilotStore } from '@/stores/usePilotStore';

/** Gives the world's pilot `xp` and loads the list that shows it. */
export async function addXpAndReload(
  world: Awaited<ReturnType<typeof buildBattleWorld>>,
  xp: number,
): Promise<void> {
  getPilotRepository().addXp(world.pilotId, xp);
  await act(async () => {
    const loading = usePilotStore.getState().loadPilots();
    await drain(world.held);
    await loading;
  });
}

/** A battle world with its pilot list loaded, the pilot given `xp`. */
export async function openWorld(xp: number) {
  const world = await buildBattleWorld('single');
  await addXpAndReload(world, xp);
  return world;
}
