/**
 * Who commands which unit in a co-op mission. The server and the client
 * both read it here, so an order the client offers is one the server takes.
 *
 * @spec openspec/specs/multiplayer-server/spec.md
 */
import type { IGameState } from '@/types/gameplay/GameSessionInterfaces';

import { getUnitOperability } from '@/utils/gameplay/unitOperability';

/** Unit id to the player who deployed it. */
export type UnitOwners = ReadonlyMap<string, string>;

/** Owners as recorded when the mission launched. They never change. */
export function readUnitOwners(
  units:
    | readonly { readonly unitId: string; readonly ownerPlayerId?: string }[]
    | undefined,
): UnitOwners {
  const owners = new Map<string, string>();
  for (const { unitId, ownerPlayerId } of units ?? [])
    if (ownerPlayerId) owners.set(unitId, ownerPlayerId);
  return owners;
}

/** The player whose orders the unit takes now: its owner, or a stand-in. */
export function unitCommander(
  owners: UnitOwners,
  units: IGameState['units'],
  unitId: string,
): string | undefined {
  const owner = owners.get(unitId);
  return owner && (units[unitId]?.controllerPlayerId ?? owner);
}

export interface ICommandedUnit {
  readonly unitId: string;
  readonly owner: string;
  readonly commander: string;
}

/** Every crew unit still on the field, with its owner and its commander. */
export function fieldCommands(
  owners: UnitOwners,
  units: IGameState['units'],
): readonly ICommandedUnit[] {
  return Array.from(owners).flatMap(([unitId, owner]) => {
    const unit = units[unitId];
    return unit && getUnitOperability(unit).onField
      ? [{ unitId, owner, commander: unit.controllerPlayerId ?? owner }]
      : [];
  });
}
