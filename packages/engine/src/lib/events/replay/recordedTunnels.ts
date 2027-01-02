import type { IGameCreatedPayload } from '@/types/gameplay/GameSessionInterfaces';
/** What an opening with tunnels must hold beside the shape of its fields. */
import type { IHexCoordinate } from '@/types/gameplay/HexGridInterfaces';

import { MEKSTATION_TUNNELS } from '@/types/battlefield/Tunnel';
import { isBunker } from '@/types/gameplay/Bunker';
import { isFreeForAll } from '@/types/gameplay/GameSessionCoreTypes';

const keyOf = ({ q, r }: IHexCoordinate): string => `${q},${r}`;

const allDiffer = (names: readonly string[]): boolean =>
  new Set(names).size === names.length;

/**
 * Tunnels need their rule and two sides, and every entrance a bunker of its own
 * in the ground the same opening records.
 */
export function assertTunnelsFit({
  config,
  hexTerrain = [],
  tunnels,
  units,
}: Pick<
  IGameCreatedPayload,
  'config' | 'hexTerrain' | 'tunnels' | 'units'
>): void {
  if (!tunnels) return;
  if (!config.optionalRules.includes(MEKSTATION_TUNNELS))
    throw new Error(`Tunnels need the rule ${MEKSTATION_TUNNELS}.`);
  if (isFreeForAll(units.map(({ side }) => side)))
    throw new Error('Tunnels need a battle of two sides.');
  const entrances = tunnels.flatMap((tunnel) => tunnel.entrances.map(keyOf));
  if (!allDiffer(tunnels.map(({ id }) => id)) || !allDiffer(entrances))
    throw new Error('A tunnel and an entrance can be named only once.');
  const bunkers = new Set(
    hexTerrain.flatMap(({ coordinate, features }) =>
      features.some(isBunker) ? [keyOf(coordinate)] : [],
    ),
  );
  const missing = entrances.find((key) => !bunkers.has(key));
  if (missing !== undefined)
    throw new Error(`There is no bunker at the tunnel entrance ${missing}.`);
}
