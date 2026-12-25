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

export { QUAD_SILHOUETTE } from './MechSilhouette.quad';

export { TRIPOD_SILHOUETTE } from './MechSilhouette.tripod';

export { FIGHTER_SILHOUETTE } from './MechSilhouette.fighter';

export { getLocationCenter, hasTorsoRear } from './MechSilhouette.utils';
