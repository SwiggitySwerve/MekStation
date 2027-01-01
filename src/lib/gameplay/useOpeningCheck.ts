import { useEffect, useState } from 'react';

import type { IGameCreatedPayload } from '@/types/gameplay';
import type { IOpeningFigures } from '@/utils/gameplay/battlefield/opening';

import { openingFigures } from '@/utils/gameplay/battlefield/opening';
import { logger } from '@/utils/logger';

import { noStartReason } from './noStartReason';

/** What the opening of a battle says about it. */
export interface IOpeningFacts {
  /** Why the battle cannot be opened. */
  readonly reason?: string;
  /** Only for an opening in which every unit has its place. */
  readonly opening?: IOpeningFigures;
}

const factsOf = (payload: IGameCreatedPayload): IOpeningFacts => {
  const reason = noStartReason(payload);
  return reason ? { reason } : { opening: openingFigures(payload) };
};

/**
 * Whether every unit of a battle being set up has a place to start, and the
 * figures of its opening, asked again for each new `setup` object. `open`
 * builds the battle a launch would open, and must be the same function at every
 * render. `checking` until the answer for this setup is in, with nothing of an
 * earlier one. A battle that cannot be built gives neither: the launch says
 * what is wrong with it.
 */
export function useOpeningCheck<Setup extends object>(
  setup: Setup | undefined,
  open: (setup: Setup) => Promise<IGameCreatedPayload>,
): IOpeningFacts & { readonly checking: boolean } {
  const [found, setFound] = useState<IOpeningFacts & { of: Setup }>();
  useEffect(() => {
    if (!setup) return undefined;
    let left = false;
    open(setup).then(
      (payload) => {
        if (!left) setFound({ of: setup, ...factsOf(payload) });
      },
      (error: unknown) => {
        logger.warn('Start places were not checked:', error);
        if (!left) setFound({ of: setup });
      },
    );
    return () => {
      left = true;
    };
  }, [setup, open]);
  const answered = !!setup && found?.of === setup;
  return {
    checking: !!setup && !answered,
    reason: answered ? found.reason : undefined,
    opening: answered ? found.opening : undefined,
  };
}
