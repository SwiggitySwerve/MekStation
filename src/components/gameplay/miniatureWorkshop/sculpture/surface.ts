/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import type { IPartMesh } from '../../tabletop/mechKitParts';
import type { IEquippedPart } from '../loadout/equippedModel';

export interface IAuthoredPart extends IEquippedPart {
  readonly skin: IPartMesh;
}
