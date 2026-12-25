import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { normalizedKey } from '@/utils/unit/mekUnitTypeTokens';

type TypeBucket =
  | 'infantry'
  | 'proto'
  | 'aero'
  | 'smallcraft'
  | 'dropship'
  | 'space'
  | 'vehicle'
  | 'vtol'
  | 'support_vehicle'
  | 'large_support_tank'
  | 'superheavy_tank';

/** The stacking class of each unit type name. */
export const TYPE_BUCKET_BY_KEY: Readonly<Record<string, TypeBucket>> =
  Object.fromEntries(
    (
      [
        ['infantry', 'infantry|conventionalinfantry|convinfantry|battlearmor'],
        ['proto', 'protomech|protomek'],
        [
          'aero',
          'aerospace|aerospacefighter|conventionalfighter|convfighter|fixedwingsupport',
        ],
        ['smallcraft', 'smallcraft|smallcrafts'],
        ['dropship', 'dropship|dropships'],
        ['space', 'jumpship|warship|spacestation'],
        ['vehicle', 'vehicle|combatvehicle|tank'],
        ['vtol', 'vtol|supportvtol'],
        ['support_vehicle', 'supportvehicle|supporttank'],
        ['large_support_tank', 'largesupporttank|largesupportvehicle'],
        ['superheavy_tank', 'superheavytank'],
      ] as const
    ).flatMap(([bucket, keys]) => keys.split('|').map((key) => [key, bucket])),
  );

/** Ground motive by its name without case or punctuation. */
export const GROUND_MOTION_BY_KEY: Readonly<Record<string, GroundMotionType>> =
  Object.fromEntries(
    Object.values(GroundMotionType).map((motion) => [
      normalizedKey(motion),
      motion,
    ]),
  );

/** Ships, hydrofoils and submarines (Tank.java:198-203, 48fcb2f64). */
export const NAVAL_MOTIONS: ReadonlySet<GroundMotionType | undefined> = new Set(
  [
    GroundMotionType.NAVAL,
    GroundMotionType.HYDROFOIL,
    GroundMotionType.SUBMARINE,
  ],
);

/**
 * Motives that stay on top of water; every other unit on the ground stands on
 * the bottom (Entity.java:2883-2900, 48fcb2f64).
 */
export const SURFACE_MOTIONS: ReadonlySet<GroundMotionType | undefined> =
  new Set([
    GroundMotionType.HOVER,
    ...NAVAL_MOTIONS,
    GroundMotionType.WIGE,
    GroundMotionType.VTOL,
  ]);
