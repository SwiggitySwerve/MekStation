/**
 * Location Mappings for Unit Conversion
 *
 * Normalizes location names from MegaMekLab format to MechLocation enum.
 * Handles abbreviated formats (LA, RA) and full names (Left Arm, Right Arm).
 */

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

// ============================================================================
// LOCATION NAME MAPPINGS
// ============================================================================

/**
 * Map of all possible location name variations to MechLocation enum
 * Supports both biped and quad configurations
 */
const LOCATION_MAP: Record<string, MechLocation> = {
  // Head
  Head: MechLocation.HEAD,
  HD: MechLocation.HEAD,
  H: MechLocation.HEAD,

  // Center Torso
  'Center Torso': MechLocation.CENTER_TORSO,
  CT: MechLocation.CENTER_TORSO,
  CenterTorso: MechLocation.CENTER_TORSO,

  // Left Torso
  'Left Torso': MechLocation.LEFT_TORSO,
  LT: MechLocation.LEFT_TORSO,
  LeftTorso: MechLocation.LEFT_TORSO,

  // Right Torso
  'Right Torso': MechLocation.RIGHT_TORSO,
  RT: MechLocation.RIGHT_TORSO,
  RightTorso: MechLocation.RIGHT_TORSO,

  // Left Arm (Biped)
  'Left Arm': MechLocation.LEFT_ARM,
  LA: MechLocation.LEFT_ARM,
  LeftArm: MechLocation.LEFT_ARM,

  // Right Arm (Biped)
  'Right Arm': MechLocation.RIGHT_ARM,
  RA: MechLocation.RIGHT_ARM,
  RightArm: MechLocation.RIGHT_ARM,

  // Left Leg (Biped)
  'Left Leg': MechLocation.LEFT_LEG,
  LL: MechLocation.LEFT_LEG,
  LeftLeg: MechLocation.LEFT_LEG,

  // Right Leg (Biped)
  'Right Leg': MechLocation.RIGHT_LEG,
  RL: MechLocation.RIGHT_LEG,
  RightLeg: MechLocation.RIGHT_LEG,

  // Front Left Leg (Quad)
  'Front Left Leg': MechLocation.FRONT_LEFT_LEG,
  FLL: MechLocation.FRONT_LEFT_LEG,
  FrontLeftLeg: MechLocation.FRONT_LEFT_LEG,

  // Front Right Leg (Quad)
  'Front Right Leg': MechLocation.FRONT_RIGHT_LEG,
  FRL: MechLocation.FRONT_RIGHT_LEG,
  FrontRightLeg: MechLocation.FRONT_RIGHT_LEG,

  // Rear Left Leg (Quad)
  'Rear Left Leg': MechLocation.REAR_LEFT_LEG,
  RLL: MechLocation.REAR_LEFT_LEG,
  RearLeftLeg: MechLocation.REAR_LEFT_LEG,

  // Rear Right Leg (Quad)
  'Rear Right Leg': MechLocation.REAR_RIGHT_LEG,
  RRL: MechLocation.REAR_RIGHT_LEG,
  RearRightLeg: MechLocation.REAR_RIGHT_LEG,
};

/**
 * Map a location string to MechLocation enum
 */
export function mapLocation(source: string): MechLocation | undefined {
  const normalized = source.trim();
  return LOCATION_MAP[normalized];
}
