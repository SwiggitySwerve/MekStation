import { useEffect, useState } from 'react';

import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';
import type { IGameCreatedPayload } from '@/types/gameplay';
import type { IOpeningFigures } from '@/utils/gameplay/battlefield/opening';

import { noStartReason } from '@/lib/gameplay/noStartReason';
import { openingFigures } from '@/utils/gameplay/battlefield/opening';
import { logger } from '@/utils/logger';

type Fighting = Pick<ISandboxSetup, 'player' | 'opponent' | 'map'>;

/** What the opening of a setup says about it. */
interface IStartFacts {
  /** Why the battle cannot be opened. */
  readonly reason?: string;
  /** Only for an opening in which every unit has its place. */
  readonly opening?: IOpeningFigures;
}

/** Builds the battle that Fight would open and reads its opening. */
async function startFactsOf(setup: Fighting): Promise<IStartFacts> {
  const { createSandboxBattle } = await import('@/engine/sandboxBattle');
  // Where units start does not depend on the dice.
  const battle = await createSandboxBattle({ ...setup, version: 1, seed: 1 });
  const payload = battle.getSession().events[0]!.payload as IGameCreatedPayload;
  const reason = noStartReason(payload);
  return reason ? { reason } : { opening: openingFigures(payload) };
}

/**
 * Whether every unit of a setup has a place to start, and the figures of its
 * opening, asked again for each new `setup` object. `checking` until the answer
 * for this one is in, with nothing of an earlier one. A battle that cannot be
 * built gives neither: the battle page says what is wrong with it.
 */
export function useStartCheck(
  setup: Fighting | undefined,
): IStartFacts & { readonly checking: boolean } {
  const [found, setFound] = useState<IStartFacts & { of: Fighting }>();
  useEffect(() => {
    if (!setup) return undefined;
    let left = false;
    startFactsOf(setup).then(
      (facts) => {
        if (!left) setFound({ of: setup, ...facts });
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
    opening: answered ? found.opening : undefined,
  };
}
