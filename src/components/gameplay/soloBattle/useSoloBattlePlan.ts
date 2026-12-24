import { useCallback, useState } from 'react';

import type { Facing } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import type { SoloMovementType } from './soloBattleBoard.model';

/** The player's unsent choices for one server state. */
export interface ISoloBattlePlan {
  readonly key: string;
  readonly movementType: SoloMovementType;
  /** The unit walks backwards. */
  readonly backward: boolean;
  readonly destination: string | null;
  readonly facing: Facing | null;
  readonly targetId: string | null;
  readonly weaponIds: readonly string[];
  readonly physicalKey: string | null;
}

function emptyPlan(key: string): ISoloBattlePlan {
  return {
    key,
    movementType: MovementType.Walk,
    backward: false,
    destination: null,
    facing: null,
    targetId: null,
    weaponIds: [],
    physicalKey: null,
  };
}

/**
 * A plan belongs to the server state it was made against. Any accepted
 * event changes the key, so the same unit's next action starts clean while
 * a refused proposal keeps the player's choices for correction.
 */
export function useSoloBattlePlan(
  key: string,
): readonly [
  ISoloBattlePlan,
  (patch: Partial<Omit<ISoloBattlePlan, 'key'>>) => void,
] {
  const [stored, setStored] = useState(() => emptyPlan(key));
  const plan = stored.key === key ? stored : emptyPlan(key);
  const update = useCallback(
    (patch: Partial<Omit<ISoloBattlePlan, 'key'>>) =>
      setStored((previous) => ({
        ...(previous.key === key ? previous : emptyPlan(key)),
        ...patch,
      })),
    [key],
  );
  return [plan, update] as const;
}
