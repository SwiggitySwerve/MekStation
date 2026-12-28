import { computeVehicleWeightBreakdown } from '../weightComposition';

/** What the accessories in `ids` add to the state's weight breakdown. */
export function accessoryMassDelta(
  state: Parameters<typeof computeVehicleWeightBreakdown>[0],
  ids: readonly string[],
  resolve: Parameters<typeof computeVehicleWeightBreakdown>[1],
) {
  const withIt = computeVehicleWeightBreakdown(state, resolve);
  const without = computeVehicleWeightBreakdown(
    {
      ...state,
      equipment: state.equipment.filter((m) => !ids.includes(m.equipmentId)),
    },
    resolve,
  );
  if (
    withIt.equipment === null ||
    without.equipment === null ||
    withIt.remaining === null ||
    without.remaining === null
  )
    throw Error('Native mass must be known');
  return {
    equipment: withIt.equipment - without.equipment,
    taken: without.remaining - withIt.remaining,
    remaining: withIt.remaining,
  };
}
