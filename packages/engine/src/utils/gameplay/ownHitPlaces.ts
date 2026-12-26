import type { IGameUnit } from '@/types/gameplay';

/**
 * Whether a unit is a vehicle, a ProtoMech or an aircraft, whose hit places
 * are not those of a 'Mech. Infantry is not among them.
 */
export const hasOwnHitPlaces = (unit: IGameUnit | undefined): boolean =>
  Boolean(unit?.vehicleInit ?? unit?.protoMechInit ?? unit?.aerospaceInit);
