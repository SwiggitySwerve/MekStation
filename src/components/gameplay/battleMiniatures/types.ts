/** Shared by the SVG and optional WebGL renderers. Contains no session data.
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */
import type { IMechPart } from '../tabletop/mechKitParts';
import type { IMechMaterialPalette, IMechPose } from '../tabletop/mechMesh';

export interface IBattleMiniature {
  readonly parts: readonly IMechPart[];
  readonly pose: IMechPose;
  readonly palette: IMechMaterialPalette;
}
