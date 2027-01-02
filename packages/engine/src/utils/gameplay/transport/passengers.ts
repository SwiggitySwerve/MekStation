/** Who rides aboard whom, read from the battle's state. */
import type {
  IGameState,
  IPassenger,
} from '@/types/gameplay/GameSessionStateTypes';

export type Aboard = Pick<IGameState, 'passengers'>;

/** The units aboard `carrierId`, in the order they boarded. */
export const passengersOf = (
  { passengers }: Aboard,
  carrierId: string,
): readonly IPassenger[] =>
  Object.values(passengers ?? {}).filter(
    (passenger) => passenger.carrierId === carrierId,
  );

/**
 * The units that are here: on the board, or aboard one that is, whose hex they
 * share. For what happens at a place, such as an exit hex or the air outside; a
 * unit in a tunnel is at no place. What a side still has is `unitsLeftTo`.
 */
export function unitsPresent({
  units,
  passengers,
}: Pick<IGameState, 'units' | 'passengers'>): IGameState['units'] {
  if (!passengers) return units;
  const present = { ...units };
  for (const [id, { carrierId, unit }] of Object.entries(passengers)) {
    const { position } = units[carrierId] ?? unit;
    present[id] = { ...unit, position };
  }
  return present;
}

/**
 * The units that are here and those in tunnels: what a side has in the battle
 * now. For what counts a side's units or their losses.
 */
export function unitsLeftTo(
  state: Pick<IGameState, 'units' | 'passengers' | 'below'>,
): IGameState['units'] {
  const present = unitsPresent(state);
  if (!state.below) return present;
  return {
    ...present,
    ...Object.fromEntries(
      Object.entries(state.below).map(([id, { unit }]) => [id, unit]),
    ),
  };
}

/** Names who rides in `carrierId`, as far as `roster` may tell them. */
export function passengerStatusLines(
  state: Aboard,
  carrierId: string,
  roster: readonly { readonly id: string; readonly name: string }[],
): readonly string[] {
  const names = passengersOf(state, carrierId).flatMap(
    ({ unit }) => roster.find(({ id }) => id === unit.id)?.name ?? [],
  );
  return names.length > 0 ? [`Carrying ${names.join(', ')}`] : [];
}
