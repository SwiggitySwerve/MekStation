/** The illustrated and Orbit boards use the same routes, widths and paint.
 * @spec docs/features/playing-a-battle.md
 */
import { HEX_SIZE } from '@/constants/hexMap';

const NORTH_SOUTH: readonly number[] = [0, 3];

export function routedDirections(
  directions: readonly number[],
): readonly number[] {
  return directions.length ? directions : NORTH_SOUTH;
}

export const ROAD = {
  shoulder: { color: '#4f555a', width: 12.5 },
  asphalt: { color: '#6e757a', width: 10 },
  centre: { color: '#d8d0b2', width: 0.9, dash: '3.5 3.5' },
} as const;

export const BRIDGE = {
  shadow: { color: '#1b2328', width: 14 },
  rail: { color: '#4f4335', width: 14 },
  deck: { color: '#ae9b7e', width: 10.5 },
  planks: { color: '#8f7d63', width: 10.5, dash: '1.2 3' },
} as const;

/** Distance from the centreline to the outside edge in hex radii. */
export function roadHalfWidth(bridge: boolean): number {
  return (bridge ? BRIDGE.rail.width : ROAD.shoulder.width) / (2 * HEX_SIZE);
}
