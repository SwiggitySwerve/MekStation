import {
  MountLevel,
  sculpt,
  surfaces,
} from '../../miniatureAssets/weaponGeometry';
import { MechPartGroup, MechPartMaterial } from '../../tabletop/mechKitParts';

/** A centre torso and two arm blocks where the JagerMech fixtures seat guns. */
export const torsoAndArmBlocks = () =>
  surfaces(
    sculpt(MountLevel.Board, (f) => {
      f.block('ct', MechPartMaterial.Armor, [0, 0, 36], [8, 8, 12], 0.4, 0.1);
      f.block('la', MechPartMaterial.Armor, [-12, 0, 35], [5, 5, 10], 0.3, 0.1);
      f.block('ra', MechPartMaterial.Armor, [12, 0, 35], [5, 5, 10], 0.3, 0.1);
    }),
    MechPartGroup.Upper,
  );
