import type { IHexCoordinate } from '@/types/gameplay/HexGridInterfaces';

/** The `config.optionalRules` id of tunnels. */
export const MEKSTATION_TUNNELS = 'mekstation_tunnels';

/**
 * A tunnel for infantry under the map, by MekStation's own rule
 * (`utils/gameplay/tunnels.ts`). It never changes in a battle: whether an
 * entrance still stands is read from the ground.
 */
export interface ITunnel {
  readonly id: string;
  /** As players read it, such as "Tunnel North". */
  readonly name: string;
  /** How big its entrances are: room for infantry. */
  readonly size: 'hatch';
  /** Two or more hexes, each with a bunker. Entrance 1 is the first. */
  readonly entrances: readonly IHexCoordinate[];
}
