/** Shared by the SVG and optional WebGL renderers. Contains no session data.
 * @spec openspec/specs/unit-sprite-system/spec.md
 */
import type { IMechPart } from '../tabletop/mechKitParts';
import type { IMechMaterialPalette, IMechPose } from '../tabletop/mechMesh';

export interface IBattleMiniature {
  readonly parts: readonly IMechPart[];
  readonly pose: IMechPose;
  readonly palette: IMechMaterialPalette;
}
