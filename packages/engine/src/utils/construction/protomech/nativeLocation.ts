/** @spec openspec/specs/record-sheet-export/spec.md */
import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

interface INativeProtoLocation {
  readonly abbreviation: string;
  readonly index: number;
}

// MegaMek 48fcb2f64, ProtoMek.java:87-89,102-108. No Body or quad-only
// location is inferred from the six locations shared by the editor and BV.
const nativeLocations = new Map<string, INativeProtoLocation>([
  [ProtoLocation.HEAD, { abbreviation: 'HD', index: 1 }],
  [ProtoLocation.TORSO, { abbreviation: 'T', index: 2 }],
  [ProtoLocation.RIGHT_ARM, { abbreviation: 'RA', index: 3 }],
  [ProtoLocation.LEFT_ARM, { abbreviation: 'LA', index: 4 }],
  [ProtoLocation.LEGS, { abbreviation: 'L', index: 5 }],
  [ProtoLocation.MAIN_GUN, { abbreviation: 'MG', index: 6 }],
]);

export function getNativeProtoLocation(
  location: string,
): INativeProtoLocation | undefined {
  return nativeLocations.get(location);
}
