/**
 * Record sheet rows for aircraft and ProtoMechs.
 *
 * Both read their maximums from the unit's own `combatState`, which keeps the
 * construction values, and key each row by the location a `DamageApplied`
 * event names, so a hit flashes its own row.
 */
import type {
  IAerospaceCombatState,
  IProtoMechCombatState,
  IUnitGameState,
} from '@/types/gameplay';

import { AerospaceArc } from '@/types/unit/AerospaceArcTypes';
import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';
import { arcArmorKey, getArcArmor } from '@/utils/gameplay/aerospace/state';
import { protoMechLiveProtection } from '@/utils/gameplay/protomech/liveProtection';
import { protoMechDamageLocations } from '@/utils/gameplay/protomech/structure';

import type { RecordSheetLocationProjection } from './recordSheetLiveFacts';

const ARC_LABELS: Readonly<
  Record<Exclude<AerospaceArc, AerospaceArc.FUSELAGE>, string>
> = {
  [AerospaceArc.NOSE]: 'Nose',
  [AerospaceArc.LEFT_WING]: 'Left Wing',
  [AerospaceArc.RIGHT_WING]: 'Right Wing',
  [AerospaceArc.LEFT_SIDE]: 'Left Side',
  [AerospaceArc.RIGHT_SIDE]: 'Right Side',
  [AerospaceArc.AFT]: 'Aft',
};

/** The same names by the place a weapon row states (`left_wing`). */
export const AIRCRAFT_WEAPON_LOCATION_LABELS: ReadonlyMap<string, string> =
  new Map(
    [...Object.values(ARC_LABELS), 'Fuselage', 'Hull'].map((label) => [
      label.toLowerCase().replace(' ', '_'),
      label,
    ]),
  );

/**
 * A row for each armor arc the craft was built with, and its one Structural
 * Integrity. Arcs have no structure and are never destroyed on their own.
 */
export function aerospaceLocations(
  aero: IAerospaceCombatState,
): RecordSheetLocationProjection {
  const maxByKey: Readonly<Record<string, number | undefined>> = {
    ...aero.armorByArcMax,
  };
  const arcs = Object.keys(ARC_LABELS) as (keyof typeof ARC_LABELS)[];
  return {
    status: 'available',
    rows: arcs.flatMap((arc) => {
      const maxArmor = maxByKey[arcArmorKey(arc)];
      if (maxArmor === undefined) return [];
      return {
        location: arc,
        label: ARC_LABELS[arc],
        armor: getArcArmor(aero, arc),
        maxArmor,
        destroyed: false,
      };
    }),
    structuralIntegrity: { current: aero.currentSI, max: aero.maxSI },
  };
}

/**
 * A row for each location this chassis takes damage in, with the live values
 * the hit resolver reads. Unavailable when any location lacks a maximum.
 */
export function protoMechLocations(
  unit: IUnitGameState,
  proto: IProtoMechCombatState,
): RecordSheetLocationProjection {
  const fitted = protoMechDamageLocations(proto.chassisType, proto.hasMainGun);
  const live = protoMechLiveProtection(unit, proto);
  const rows = Object.values(ProtoLocation)
    .filter((location) => fitted.includes(location))
    .map((location) => ({
      location,
      label: location,
      armor: live.armor[location] ?? 0,
      maxArmor: proto.armorByLocation[location],
      structure: live.structure[location] ?? 0,
      maxStructure: proto.structureByLocation[location],
      destroyed: live.destroyed.has(location),
    }));
  const complete = rows.flatMap(({ maxArmor, maxStructure, ...row }) =>
    maxArmor === undefined || maxStructure === undefined
      ? []
      : { ...row, maxArmor, maxStructure },
  );
  return complete.length === rows.length
    ? { status: 'available', rows: complete }
    : { status: 'unavailable', reason: 'missing-facts' };
}
