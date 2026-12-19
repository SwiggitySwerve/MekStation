/**
 * The miniature subset of binary glTF 2.0. The offline converter and the
 * two battle views use this contract without importing Three.js or Node.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type {
  MechPartGroup,
  MechPartMaterial,
  IPartMesh,
} from '../tabletop/mechKitParts';

export type MiniatureLevel = 'board' | 'studio';
export interface IMiniatureIdentity {
  readonly id: string;
  readonly sourceHash: string;
  readonly level: MiniatureLevel;
}
export interface IMiniatureSurface extends IPartMesh {
  readonly group: MechPartGroup;
  readonly material: MechPartMaterial;
}
export const GLB = {
  magic: 0x46546c67,
  version: 2,
  json: 0x4e4f534a,
  binary: 0x004e4942,
  triangles: 4,
  floats: 5126,
  ushort: 5123,
  uint: 5125,
  vertex: 34962,
  element: 34963,
} as const;
