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
 * share. For what counts a side's units; not for what happens on the board.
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
