/** A made-up biped with its left upper-arm cut, for the pod seat tests. */
import { BoxGeometry } from 'three';

import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionTreeForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryGeometry } from '../gallery/types';

import { geometrySurface } from './geometrySurface.test-support';

export const geometry: IGalleryGeometry = {
  configuration: C.BIPED,
  sections: sectionTreeForConfiguration(C.BIPED).map((n) => n.id),
  rigid: false,
  cockpit: [0, 12, 90, 5, 3],
  waist: 55,
};
export const cut: ISectionCut = {
  section: S.LEFT_UPPER_ARM,
  group: G.Upper,
  mode: SectionCutMode.CLIP_AND_CAP,
  plane: { point: [-10, 0, 0], normal: [-1, 0, 0] },
};
/** An upper armor box `width` wide on the left arm, and one below the waist. */
export function armor(width: number) {
  return [G.Upper, G.Lower].map((group) => {
    const mesh =
      group === G.Upper
        ? new BoxGeometry(width, 6, 20).translate(-15, 9, 40)
        : new BoxGeometry(5, 5, 20).translate(0, 0, 10);
    return geometrySurface(mesh, undefined, group);
  });
}
