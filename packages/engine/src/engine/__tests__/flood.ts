/** Water over the whole map once the two units stand in place. */
import type { ICatalogBattle } from './catalogBattle';

export function flood<Battle extends Pick<ICatalogBattle, 'session'>>(
  battle: Battle,
  depth = 1,
  dryUnits: readonly string[] = [],
): Battle {
  const { hexes } = battle.session.getGrid();
  const { units } = battle.session.getSession().currentState;
  const dry = dryUnits.map((id) => units[id]!.position);
  const terrain = JSON.stringify([{ type: 'water', level: depth }]);
  for (const [key, hex] of hexes)
    if (!dry.some(({ q, r }) => q === hex.coord.q && r === hex.coord.r))
      hexes.set(key, { ...hex, terrain });
  return battle;
}
