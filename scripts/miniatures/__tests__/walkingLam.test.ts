/** @spec docs/miniature-weapon-mounts.md */
import {
  ChassisSource,
  hardpointTableErrors,
  isGalleryConfiguration,
  SectionCutMode,
  type IChassisHardpointTable,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  legChainsForConfiguration,
  omittedSectionsForLocations,
  SectionId,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { armorDamage } from '../bodies/stockArmor';
import {
  checkedGalleryUnit,
  physicalSectionsForBody,
} from '../mounts/hardpoints';

const lam = MechConfiguration.LAM;
const stinger = 'stinger-lam-stg-a5';
const urban = 'urbanmech-lam-s-um-1xla';

it('preserves LAM identity and the walking model’s actual arm actuators', () => {
  expect(checkedGalleryUnit(stinger, lam).configuration).toBe(lam);
  expect(() => checkedGalleryUnit(stinger, MechConfiguration.BIPED)).toThrow(
    /Expected Biped/,
  );
  expect(legChainsForConfiguration(lam)).toHaveLength(2);
  const arms = physicalSectionsForBody(stinger, lam);
  expect(arms).toEqual(
    expect.arrayContaining([
      SectionId.LEFT_HAND,
      SectionId.RIGHT_HAND,
      SectionId.LEFT_FOOT,
      SectionId.RIGHT_FOOT,
    ]),
  );
  const handless = physicalSectionsForBody(urban, lam);
  expect(handless).toContain(SectionId.LEFT_FOREARM);
  expect(handless).not.toContain(SectionId.LEFT_HAND);
  expect(handless).not.toContain(SectionId.RIGHT_HAND);
  expect(omittedSectionsForLocations(['left_arm'], lam)).toEqual([
    SectionId.LEFT_UPPER_ARM,
    SectionId.LEFT_FOREARM,
    SectionId.LEFT_HAND,
  ]);
});

it('accepts walking LAM damage cuts without authorizing other layouts or prepared mounts', () => {
  const damage: IChassisHardpointTable = {
    version: 1,
    chassisId: 'stinger-lam-original',
    source: ChassisSource.GALLERY_CANDIDATE,
    configuration: lam,
    sections: [SectionId.LEFT_UPPER_ARM],
    joints: [],
    hardpoints: [],
    sectionCuts: [
      {
        section: SectionId.LEFT_UPPER_ARM,
        group: MechPartGroup.Upper,
        mode: SectionCutMode.REMOVE_SHELLS,
        plane: { point: [0, 0, 0], normal: [0, 0, 1] },
        bounds: { lo: [-3, -3, 0], hi: [3, 3, 3] },
      },
    ],
  };
  expect(hardpointTableErrors(damage)).toEqual([]);
  expect(armorDamage(damage, damage.chassisId)).toBe(damage);
  for (const change of [
    { source: ChassisSource.PREPARED_BODY },
    { source: ChassisSource.PROCEDURAL_RECIPE },
    { sections: [...damage.sections, SectionId.FRONT_LEFT_SHIN] },
    { configuration: 'AirMech' },
    {
      sectionCuts: [{ ...damage.sectionCuts![0], group: MechPartGroup.Lower }],
    },
  ])
    expect(hardpointTableErrors({ ...damage, ...change })).not.toEqual([]);
  for (const other of ['Fighter', 'AirMech', 'lam', undefined, 1])
    expect(isGalleryConfiguration(other)).toBe(false);
});
