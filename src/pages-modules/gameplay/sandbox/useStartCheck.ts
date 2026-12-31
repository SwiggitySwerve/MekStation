import { useEffect, useState } from 'react';

import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';
import type { IGameCreatedPayload } from '@/types/gameplay';

import { noStartReason } from '@/lib/gameplay/noStartReason';
import { logger } from '@/utils/logger';

type Fighting = Pick<ISandboxSetup, 'player' | 'opponent' | 'map'>;

/** Builds the battle that Fight would open and reads its opening. */
async function refusalOf(setup: Fighting): Promise<string | undefined> {
  const { createSandboxBattle } = await import('@/engine/sandboxBattle');
  // Where units start does not depend on the dice.
  const battle = await createSandboxBattle({ ...setup, version: 1, seed: 1 });
  return noStartReason(
    battle.getSession().events[0]!.payload as IGameCreatedPayload,
  );
}

/**
 * Whether every unit of a setup has a place to start, asked again for each new
 * `setup` object. `checking` until the answer for this one is in. A battle that
 * cannot be built gives no reason: the battle page says what is wrong with it.
 */
export function useStartCheck(setup: Fighting | undefined): {
  readonly checking: boolean;
  readonly reason?: string;
} {
  const [found, setFound] = useState<{ of: Fighting; reason?: string }>();
  useEffect(() => {
    if (!setup) return undefined;
    let left = false;
    refusalOf(setup).then(
      (reason) => {
        if (!left) setFound({ of: setup, reason });
      },
      (error: unknown) => {
        logger.warn('Start places were not checked:', error);
        if (!left) setFound({ of: setup });
      },
    );
    return () => {
      left = true;
    };
  }, [setup]);
  const answered = !!setup && found?.of === setup;
  return {
    checking: !!setup && !answered,
    reason: answered ? found.reason : undefined,
  };
}
