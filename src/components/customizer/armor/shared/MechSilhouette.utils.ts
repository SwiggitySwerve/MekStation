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

export { hasRearArmor as hasTorsoRear } from '@/types/construction/mechConfigHelpers';
