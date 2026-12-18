/**
 * Fog rule for the physical attack panel's targets. Pure: reads the viewer's
 * visibility, never changes authoritative state.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { GameSide, type IGameSession, type IHexGrid } from '@/types/gameplay';
import {
  buildViewerVisibility,
  isUnitHiddenFromViewer,
} from '@/utils/gameplay/viewerVisibility';

/** Whether fog hides a unit's live state from the viewing side. */
export type PhysicalTargetHidden = (unitId: string) => boolean;

export const NEVER_HIDDEN: PhysicalTargetHidden = () => false;

/**
 * The viewer's fog rule for physical targets: the same
 * `isUnitHiddenFromViewer` verdict the map tokens and record sheet use, so a
 * concealed adjacent enemy (and any pod it carries) never reaches the target
 * list, options, forecast or intent arrow. With fog off nothing is hidden.
 */
export function physicalTargetHiddenPredicate(
  session: IGameSession | null,
  grid: IHexGrid | null,
  viewerSide: GameSide = GameSide.Player,
): PhysicalTargetHidden {
  if (!session || session.config.fogOfWar !== true) return NEVER_HIDDEN;
  const viewer = buildViewerVisibility(session, grid, viewerSide);
  return (unitId) => isUnitHiddenFromViewer(viewer, unitId);
}
