import type { IProtoMechCombatState, IUnitGameState } from '@/types/gameplay';

import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

const PROTO_LOCATIONS: readonly ProtoLocation[] = Object.values(ProtoLocation);

export function isProtoLocation(value: string): value is ProtoLocation {
  return (PROTO_LOCATIONS as readonly string[]).includes(value);
}

/** What still protects a ProtoMech, by location. */
export interface IProtoMechLiveProtection {
  readonly armor: Partial<Record<ProtoLocation, number>>;
  readonly structure: Partial<Record<ProtoLocation, number>>;
  readonly destroyed: ReadonlySet<ProtoLocation>;
}

/**
 * A ProtoMech's armor, structure and lost locations now: the values its events
 * reduced onto the unit, and the values it was built with where it has no hit.
 */
export function protoMechLiveProtection(
  unit: Pick<IUnitGameState, 'armor' | 'structure' | 'destroyedLocations'>,
  proto: IProtoMechCombatState,
): IProtoMechLiveProtection {
  const armor: Partial<Record<ProtoLocation, number>> = {};
  const structure: Partial<Record<ProtoLocation, number>> = {};
  for (const location of PROTO_LOCATIONS) {
    const liveArmor = unit.armor[location] ?? proto.armorByLocation[location];
    const liveStructure =
      unit.structure[location] ?? proto.structureByLocation[location];
    if (liveArmor !== undefined) armor[location] = liveArmor;
    if (liveStructure !== undefined) structure[location] = liveStructure;
  }
  const destroyed = new Set<ProtoLocation>(proto.destroyedLocations);
  for (const location of unit.destroyedLocations) {
    if (isProtoLocation(location)) destroyed.add(location);
  }
  return { armor, structure, destroyed };
}
