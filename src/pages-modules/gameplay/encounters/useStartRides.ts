import { useEffect, useMemo, useState } from 'react';

import type { IMapConfiguration } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IGameUnit } from '@/types/gameplay';

import { startCarriersFor } from '@/utils/gameplay/transport/startAboard';
import { logger } from '@/utils/logger';

/** The slots of the vehicles each slot's unit may start in. */
export type StartRides = Readonly<Record<string, readonly string[]>>;

const NO_UNITS: readonly IGameUnit[] = [];

/** One force as the battle would open with it, each unit under its slot id. */
async function openingUnits(
  force: IForce,
  arrivals: IMapConfiguration['arrivals'],
): Promise<readonly IGameUnit[]> {
  const [{ buildPreparedBattleData }, { gameUnitsWithAdaptedCombatSeeds }] =
    await Promise.all([
      import('@/lib/battle-session/preBattleSessionBuilder'),
      import('@/engine/InteractiveSession.setup'),
    ]);
  const { gameUnits, playerAdapted } = await buildPreparedBattleData({
    // Who pilots them changes nothing here, and may not be loaded yet.
    playerForce: {
      ...force,
      assignments: force.assignments.map((slot) => ({
        ...slot,
        pilotId: null,
      })),
    },
    opponentForce: undefined,
    pilots: [],
    arrivals,
  });
  const slots = force.assignments.filter(({ unitId }) => unitId);
  return gameUnitsWithAdaptedCombatSeeds(gameUnits, playerAdapted, []).flatMap(
    (unit, index) => {
      const slot = slots[index];
      return slot ? [{ ...unit, id: slot.id }] : [];
    },
  );
}

/**
 * Who of a force may start in which of its vehicles, by the battle's own rule.
 * No force where it is not the player's to choose. With `fixedArrivals`, the
 * turns a campaign has worked out, nobody rides in a vehicle that comes on
 * another turn: a late unit would come early that way.
 */
export function useStartRides(
  force: IForce | undefined,
  aboard: IMapConfiguration['aboard'],
  fixedArrivals?: IMapConfiguration['arrivals'],
): StartRides {
  const [units, setUnits] = useState(NO_UNITS);
  useEffect(() => {
    let cancelled = false;
    if (!force) {
      setUnits(NO_UNITS);
      return undefined;
    }
    openingUnits(force, fixedArrivals).then(
      (next) => {
        if (!cancelled) setUnits(next);
      },
      // The launch says what is wrong with the force.
      (error: unknown) => logger.warn('No rides offered:', error),
    );
    return () => {
      cancelled = true;
    };
  }, [force, fixedArrivals]);
  return useMemo(() => {
    const wishes = units.map((unit) => ({
      ...unit,
      startAboard: aboard?.[unit.id],
    }));
    return Object.fromEntries(
      units.map(({ id }) => [id, startCarriersFor(wishes, id)]),
    );
  }, [units, aboard]);
}
