/**
 * Units that start a battle inside a vehicle. MegaMek 48fcb2f64 lets a side
 * load its own units before the battle too and deploys them inside the vehicle
 * (DeploymentServerHelper.java:74-84). The opening is asked for it by
 * `startAboard` and records the place in the vehicle as `aboard`, worked out
 * once. A unit that may not ride there starts on the map.
 */
import type { IGameConfig, IGameUnit } from '@/types/gameplay';

import { Facing } from '@/types/gameplay';

import { createInitialUnitState } from '../gameState/initialization';
import { carriesNobody } from './carrier';
import { freeRoomFor } from './troopRoom';

const NOWHERE = { q: 0, r: 0 };

/** The opening's units, each that rides with its place and none with the wish. */
export function withPassengersAboard({
  units,
  config,
}: {
  readonly units: readonly IGameUnit[];
  readonly config: Pick<
    IGameConfig,
    'campaignId' | 'contractId' | 'neuralInterfaceMode'
  >;
}): readonly IGameUnit[] {
  if (units.every(({ startAboard }) => startAboard === undefined)) return units;
  const stateOf = (unit: IGameUnit) =>
    createInitialUnitState(
      unit,
      NOWHERE,
      Facing.North,
      config.neuralInterfaceMode,
      unit.campaignCondition,
    );
  // Those already seated take up room for the next.
  let seated: Pick<Parameters<typeof freeRoomFor>[0], 'passengers'> = {};
  return units.map(({ startAboard, ...unit }) => {
    const carrier = units.find(({ id }) => id === startAboard);
    if (
      !carrier ||
      carrier.side !== unit.side ||
      // It comes with its vehicle, never on a turn of its own.
      carrier.arrivesOnTurn !== unit.arrivesOnTurn
    )
      return unit;
    const vehicle = stateOf(carrier);
    if (carriesNobody(vehicle, config)) return unit;
    const state = stateOf(unit);
    const place = freeRoomFor(seated, vehicle, state);
    if (!place) return unit;
    const aboard = { carrierId: carrier.id, ...place };
    seated = {
      passengers: {
        ...seated.passengers,
        [unit.id]: { ...aboard, unit: state },
      },
    };
    return { ...unit, aboard };
  });
}

/** The vehicles `unitId` may start in, beside those already asked for. */
export function startCarriersFor(
  units: readonly IGameUnit[],
  unitId: string,
): readonly string[] {
  const seatedWith = (startAboard: string | undefined) =>
    withPassengersAboard({
      units: units.map((unit) =>
        unit.id === unitId ? { ...unit, startAboard } : unit,
      ),
      config: {},
    }).filter(({ aboard }) => aboard).length;
  const others = seatedWith(undefined);
  return units
    .map(({ id }) => id)
    .filter((id) => id !== unitId && seatedWith(id) > others);
}
