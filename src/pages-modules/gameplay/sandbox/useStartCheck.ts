import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';
import type { IGameCreatedPayload } from '@/types/gameplay';

import { useOpeningCheck } from '@/lib/gameplay/useOpeningCheck';

type Fighting = Pick<ISandboxSetup, 'player' | 'opponent' | 'map'>;

/** Builds the battle that Fight would open and reads its opening. */
async function openingOf(setup: Fighting): Promise<IGameCreatedPayload> {
  const { createSandboxBattle } = await import('@/engine/sandboxBattle');
  // Where units start does not depend on the dice.
  const battle = await createSandboxBattle({ ...setup, version: 1, seed: 1 });
  return battle.getSession().events[0]!.payload as IGameCreatedPayload;
}

/** `useOpeningCheck` of a sandbox setup. */
export const useStartCheck = (setup: Fighting | undefined) =>
  useOpeningCheck(setup, openingOf);
