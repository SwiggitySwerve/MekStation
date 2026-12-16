import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

/** Vehicle armor locations in canonical record-sheet rendering order. */
export const RECORD_SHEET_VEHICLE_ARMOR_LOCATIONS = [
  'Front',
  'Left Side',
  'Right Side',
  'Front Left',
  'Front Right',
  'Rear Left',
  'Rear Right',
  'Rear',
  'Turret',
  'Turret 2',
  'Rotor',
  'Chin',
  'Body',
] as const;

export type RecordSheetVehicleArmorLocation =
  (typeof RECORD_SHEET_VEHICLE_ARMOR_LOCATIONS)[number];

/** Preserve the string-literal API while sharing the editor's motion vocabulary. */
export type RecordSheetVehicleMotionType = `${GroundMotionType}`;
export const RECORD_SHEET_VEHICLE_MOTION_TYPES: readonly RecordSheetVehicleMotionType[] =
  Object.values(GroundMotionType);

export type RecordSheetVehicleTurretConfig =
  | 'None'
  | 'Single'
  | 'Dual'
  | 'Front'
  | 'Rear'
  | 'Sponson';

/** Both extraction and template selection reject an unsupported turret layout. */
export function assertSupportedVehicleTurretLayout(
  motionType: RecordSheetVehicleMotionType,
  turretConfig: RecordSheetVehicleTurretConfig,
): void {
  if (motionType === 'VTOL' && turretConfig === 'Dual') {
    throw new Error(
      'Dual-turret VTOL record sheets are not supported: the pinned MegaMekLab assets have no matching template.',
    );
  }
}
