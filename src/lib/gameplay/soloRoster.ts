/**
 * Project only the player's disclosed roster. Read the same movement
 * profiles and represented tonnage as the interactive session, once per
 * roster, without supplying any inferred opponent facts.
 * @spec openspec/specs/game-engine-orchestration/spec.md
 */
import type { ISoloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import type { IGameSession } from '@/types/gameplay';
import type { IMovementCapability } from '@/types/gameplay/HexGridInterfaces';

import { buildInteractiveSessionUnitMaps } from '@/engine/InteractiveSession.setup';

interface ISoloRoster {
  readonly playerIds: ReadonlySet<string>;
  readonly movementByUnit: ReadonlyMap<string, IMovementCapability>;
  readonly tonnageByUnit: ReadonlyMap<string, number>;
  readonly weaponNames: Readonly<Record<string, string>>;
}

export function projectSoloRoster(
  playerAdapted: ISoloPlayerView['playerAdapted'],
  units: IGameSession['units'],
): ISoloRoster {
  const { movementByUnit, tonnageByUnit } = buildInteractiveSessionUnitMaps(
    playerAdapted,
    [],
    units,
  );
  const weaponNames = Object.fromEntries(
    playerAdapted.flatMap((unit) =>
      unit.weapons.map((weapon) => [weapon.id, weapon.name]),
    ),
  );
  return {
    playerIds: new Set(playerAdapted.map((unit) => unit.id)),
    movementByUnit,
    tonnageByUnit,
    weaponNames,
  };
}
