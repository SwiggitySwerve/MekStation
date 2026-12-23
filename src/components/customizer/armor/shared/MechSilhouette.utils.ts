import { MechLocation } from '@/types/construction';

import { LocationPosition } from './MechSilhouette.types';

export function getLocationCenter(pos: LocationPosition): {
  x: number;
  y: number;
} {
  return {
    x: pos.x + pos.width / 2,
    y: pos.y + pos.height / 2,
  };
}

const TORSO_LOCATIONS = [
  MechLocation.CENTER_TORSO,
  MechLocation.LEFT_TORSO,
  MechLocation.RIGHT_TORSO,
] as const;

export function hasTorsoRear(location: MechLocation): boolean {
  return TORSO_LOCATIONS.includes(location as (typeof TORSO_LOCATIONS)[number]);
}
