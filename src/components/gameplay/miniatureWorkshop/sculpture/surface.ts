import type { IPartMesh } from '../../tabletop/mechKitParts';
import type { IEquippedPart } from '../loadout/equippedModel';

export interface IAuthoredPart extends IEquippedPart {
  readonly skin: IPartMesh;
}
