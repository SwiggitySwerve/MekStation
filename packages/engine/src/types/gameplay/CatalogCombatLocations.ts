/**
 * Catalog names and abbreviations mapped to combat locations.
 * Quad legs use the arm and leg slots (MegaMek 48fcb2f64 QuadMek.java:66-70,88-96,570-578).
 * @spec openspec/specs/armor-diagram/spec.md
 */
export const CATALOG_TO_RUNNER_LOC: Readonly<Record<string, string>> = {
  HEAD: 'head',
  CENTER_TORSO: 'center_torso',
  LEFT_TORSO: 'left_torso',
  RIGHT_TORSO: 'right_torso',
  LEFT_ARM: 'left_arm',
  RIGHT_ARM: 'right_arm',
  LEFT_LEG: 'left_leg',
  RIGHT_LEG: 'right_leg',
  FRONT_LEFT_LEG: 'left_arm',
  FRONT_RIGHT_LEG: 'right_arm',
  REAR_LEFT_LEG: 'left_leg',
  REAR_RIGHT_LEG: 'right_leg',
  // Catalog armor allocations abbreviate the quad legs.
  FLL: 'left_arm',
  FRL: 'right_arm',
  RLL: 'left_leg',
  RRL: 'right_leg',
  CENTER_LEG: 'center_leg',
};
