/**
 * Mech Silhouette SVG Paths
 *
 * Provides path data and positioning for different mech silhouette styles.
 */

export type {
  LocationPosition,
  SilhouetteConfig,
} from './MechSilhouette.types';

export { REALISTIC_SILHOUETTE } from './MechSilhouette.biped.realistic';
export { BATTLEMECH_SILHOUETTE } from './MechSilhouette.biped.battlemech';
export { MEGAMEK_SILHOUETTE } from './MechSilhouette.biped.megamek';
export { GEOMETRIC_SILHOUETTE } from './MechSilhouette.biped.geometric';

export { QUAD_SILHOUETTE } from './MechSilhouette.quad';

export { TRIPOD_SILHOUETTE } from './MechSilhouette.tripod';

export { FIGHTER_SILHOUETTE } from './MechSilhouette.fighter';

export {
  LOCATION_LABELS,
  QUAD_LOCATION_LABELS,
  FIGHTER_LOCATION_LABELS,
  TRIPOD_LOCATION_LABELS,
  LAM_LOCATION_LABELS,
  getLocationLabel,
} from './MechSilhouette.labels';

export {
  getLocationCenter,
  getTorsoSplit,
  TORSO_LOCATIONS,
  hasTorsoRear,
} from './MechSilhouette.utils';
