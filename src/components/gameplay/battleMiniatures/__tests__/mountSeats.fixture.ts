/** The JagerMech rangefinder's seats: a big and a small bore in each arm. */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IChassisHardpointTable } from '../../miniatureHierarchy/hardpoints';

import { IDENTITY_FRAME } from '../../miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
} from '../../miniatureHierarchy/hardpoints';
import {
  SECTION_TREE,
  SectionId,
} from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup } from '../../tabletop/mechKitParts';

const arms = [
  ['la', MechLocation.LEFT_ARM, SectionId.LEFT_FOREARM, -12],
  ['ra', MechLocation.RIGHT_ARM, SectionId.RIGHT_FOREARM, 12],
] as const;
const bores = [
  ['big', 4.29, 38],
  ['small', 1.93, 32],
] as const;

export const twoBoreArms: IChassisHardpointTable = {
  version: 1,
  chassisId: 'jagermech-rangefinder',
  configuration: MechConfiguration.BIPED,
  source: ChassisSource.GALLERY_CANDIDATE,
  sections: SECTION_TREE.map((s) => s.id),
  joints: [],
  hardpoints: arms.flatMap(([arm, location, section, x]) =>
    bores.map(([bore, size, z]) => ({
      id: arm + '-' + bore,
      location,
      section,
      group: MechPartGroup.Upper,
      facing: HardpointFacing.FRONT,
      anchor: {
        kind: HardpointAnchorKind.SEAT as const,
        seatId: arm + '-' + bore,
        rest: { ...IDENTITY_FRAME, origin: [x, 4, z] as const, scale: 1 },
      },
      barrelFit: { width: size, height: size, front: 5 },
    })),
  ),
};
