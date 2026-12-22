/**
 * Tests for the anatomical section hierarchy and omission resolver.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { getLocationsForConfiguration } from '@/utils/mech/mechLocationRegistry';

import {
  BIPED_LOCATION_SECTION,
  SECTION_TREE,
  SectionId,
  effectiveSection,
  legChainsForConfiguration,
  omitSectionParts,
  omittedSectionsForLocations,
  resolveOmittedSections,
  sectionParent,
  sectionSubtree,
  sectionTreeForConfiguration,
} from '../sectionHierarchy';

describe('sectionHierarchy', () => {
  it('keeps the 21 biped sections in order with every parent preceding its children', () => {
    const allIds = Object.values(SectionId).slice(0, 21);
    expect(allIds).toHaveLength(21);
    expect(SECTION_TREE.map((n) => n.id)).toEqual(allIds);
    expect(sectionTreeForConfiguration(MechConfiguration.BIPED)).toBe(
      SECTION_TREE,
    );

    const indexById = new Map(SECTION_TREE.map((n, i) => [n.id, i]));
    for (const node of SECTION_TREE) {
      if (node.id === SectionId.PELVIS) {
        expect(node.parent).toBeNull();
      } else {
        expect(node.parent).not.toBeNull();
        expect(indexById.get(node.parent!)).toBeLessThan(
          indexById.get(node.id)!,
        );
      }
    }
  });

  it('maps parent links and owning locations down to hands and feet', () => {
    expect(sectionParent(SectionId.PELVIS)).toBeNull();
    expect(sectionParent(SectionId.CENTER_TORSO)).toBe(SectionId.PELVIS);
    expect(sectionParent(SectionId.HEAD)).toBe(SectionId.CENTER_TORSO);
    expect(sectionParent(SectionId.LEFT_TORSO)).toBe(SectionId.CENTER_TORSO);
    expect(sectionParent(SectionId.LEFT_SHOULDER)).toBe(SectionId.LEFT_TORSO);
    expect(sectionParent(SectionId.LEFT_UPPER_ARM)).toBe(
      SectionId.LEFT_SHOULDER,
    );
    expect(sectionParent(SectionId.LEFT_FOREARM)).toBe(
      SectionId.LEFT_UPPER_ARM,
    );
    expect(sectionParent(SectionId.LEFT_HAND)).toBe(SectionId.LEFT_FOREARM);
    expect(sectionParent(SectionId.LEFT_HIP)).toBe(SectionId.PELVIS);
    expect(sectionParent(SectionId.LEFT_THIGH)).toBe(SectionId.LEFT_HIP);
    expect(sectionParent(SectionId.LEFT_SHIN)).toBe(SectionId.LEFT_THIGH);
    expect(sectionParent(SectionId.LEFT_FOOT)).toBe(SectionId.LEFT_SHIN);

    const byId = new Map(SECTION_TREE.map((n) => [n.id, n]));
    expect(byId.get(SectionId.PELVIS)?.location).toBe(
      MechLocation.CENTER_TORSO,
    );
    expect(byId.get(SectionId.LEFT_HIP)?.location).toBe(
      MechLocation.CENTER_TORSO,
    );
    expect(byId.get(SectionId.RIGHT_HIP)?.location).toBe(
      MechLocation.CENTER_TORSO,
    );
    expect(byId.get(SectionId.LEFT_SHOULDER)?.location).toBe(
      MechLocation.LEFT_TORSO,
    );
    expect(byId.get(SectionId.RIGHT_SHOULDER)?.location).toBe(
      MechLocation.RIGHT_TORSO,
    );
    expect(byId.get(SectionId.LEFT_HAND)?.location).toBe(MechLocation.LEFT_ARM);
    expect(byId.get(SectionId.RIGHT_FOOT)?.location).toBe(
      MechLocation.RIGHT_LEG,
    );
  });

  it('computes full subtrees in canonical order', () => {
    expect(sectionSubtree(SectionId.PELVIS)).toEqual(
      SECTION_TREE.map((n) => n.id),
    );
    expect(sectionSubtree(SectionId.HEAD)).toEqual([SectionId.HEAD]);
    expect(sectionSubtree(SectionId.LEFT_TORSO)).toEqual([
      SectionId.LEFT_TORSO,
      SectionId.LEFT_SHOULDER,
      SectionId.LEFT_UPPER_ARM,
      SectionId.LEFT_FOREARM,
      SectionId.LEFT_HAND,
    ]);
    expect(sectionSubtree(SectionId.RIGHT_TORSO)).toEqual([
      SectionId.RIGHT_TORSO,
      SectionId.RIGHT_SHOULDER,
      SectionId.RIGHT_UPPER_ARM,
      SectionId.RIGHT_FOREARM,
      SectionId.RIGHT_HAND,
    ]);
    expect(sectionSubtree(SectionId.LEFT_UPPER_ARM)).toEqual([
      SectionId.LEFT_UPPER_ARM,
      SectionId.LEFT_FOREARM,
      SectionId.LEFT_HAND,
    ]);
    expect(sectionSubtree(SectionId.LEFT_FOREARM)).toEqual([
      SectionId.LEFT_FOREARM,
      SectionId.LEFT_HAND,
    ]);
    expect(sectionSubtree(SectionId.LEFT_HAND)).toEqual([SectionId.LEFT_HAND]);
    expect(sectionSubtree(SectionId.LEFT_THIGH)).toEqual([
      SectionId.LEFT_THIGH,
      SectionId.LEFT_SHIN,
      SectionId.LEFT_FOOT,
    ]);
    expect(sectionSubtree(SectionId.RIGHT_THIGH)).toEqual([
      SectionId.RIGHT_THIGH,
      SectionId.RIGHT_SHIN,
      SectionId.RIGHT_FOOT,
    ]);
  });

  it('deduplicates and orders arbitrary omitted section roots', () => {
    expect(resolveOmittedSections([])).toEqual([]);
    expect(resolveOmittedSections([SectionId.LEFT_HAND])).toEqual([
      SectionId.LEFT_HAND,
    ]);
    expect(resolveOmittedSections([SectionId.LEFT_FOREARM])).toEqual([
      SectionId.LEFT_FOREARM,
      SectionId.LEFT_HAND,
    ]);
    expect(
      resolveOmittedSections([
        SectionId.RIGHT_FOOT,
        SectionId.LEFT_HAND,
        SectionId.LEFT_TORSO,
        SectionId.HEAD,
      ]),
    ).toEqual([
      SectionId.HEAD,
      SectionId.LEFT_TORSO,
      SectionId.LEFT_SHOULDER,
      SectionId.LEFT_UPPER_ARM,
      SectionId.LEFT_FOREARM,
      SectionId.LEFT_HAND,
      SectionId.RIGHT_FOOT,
    ]);
  });

  it('maps CombatLocation and MechLocation destroyed lists while preserving shoulders/hips and ignoring CT/non-biped/unknown', () => {
    expect(omittedSectionsForLocations(['head'])).toEqual([SectionId.HEAD]);
    expect(omittedSectionsForLocations(['left_torso'])).toEqual([
      SectionId.LEFT_TORSO,
      SectionId.LEFT_SHOULDER,
      SectionId.LEFT_UPPER_ARM,
      SectionId.LEFT_FOREARM,
      SectionId.LEFT_HAND,
    ]);
    expect(omittedSectionsForLocations(['right_torso_rear'])).toEqual([
      SectionId.RIGHT_TORSO,
      SectionId.RIGHT_SHOULDER,
      SectionId.RIGHT_UPPER_ARM,
      SectionId.RIGHT_FOREARM,
      SectionId.RIGHT_HAND,
    ]);
    // Arm loss leaves shoulder intact on the torso.
    expect(omittedSectionsForLocations(['left_arm'])).toEqual([
      SectionId.LEFT_UPPER_ARM,
      SectionId.LEFT_FOREARM,
      SectionId.LEFT_HAND,
    ]);
    // Leg loss leaves hip intact on the pelvis.
    expect(omittedSectionsForLocations([MechLocation.RIGHT_LEG])).toEqual([
      SectionId.RIGHT_THIGH,
      SectionId.RIGHT_SHIN,
      SectionId.RIGHT_FOOT,
    ]);
    // Overlapping LT + LA deduplicates cleanly.
    expect(omittedSectionsForLocations(['left_arm', 'left_torso'])).toEqual(
      omittedSectionsForLocations(['left_torso']),
    );

    // Center Torso destruction is wreck state, not section omission.
    expect(
      omittedSectionsForLocations([
        'center_torso',
        'center_torso_rear',
        MechLocation.CENTER_TORSO,
      ]),
    ).toEqual([]);

    // Non-biped, unknown, and prototype keys yield nothing.
    expect(
      omittedSectionsForLocations([
        'center_leg',
        MechLocation.FRONT_LEFT_LEG,
        MechLocation.LEFT_WING,
        'not_a_location',
        'toString',
        'constructor',
      ]),
    ).toEqual([]);
  });

  it('resolves effectiveSection for matching, cross-location hosted, undefined, and non-biped inputs', () => {
    expect(BIPED_LOCATION_SECTION[MechLocation.LEFT_ARM]).toBe(
      SectionId.LEFT_UPPER_ARM,
    );
    expect(
      effectiveSection(SectionId.LEFT_FOREARM, MechLocation.LEFT_ARM),
    ).toBe(SectionId.LEFT_FOREARM);
    expect(effectiveSection(SectionId.LEFT_SHIN, MechLocation.LEFT_LEG)).toBe(
      SectionId.LEFT_SHIN,
    );
    // Torso-hosted or shoulder-hosted arm pod belongs to LEFT_ARM -> LEFT_UPPER_ARM.
    expect(effectiveSection(SectionId.LEFT_TORSO, MechLocation.LEFT_ARM)).toBe(
      SectionId.LEFT_UPPER_ARM,
    );
    expect(
      effectiveSection(SectionId.LEFT_SHOULDER, MechLocation.LEFT_ARM),
    ).toBe(SectionId.LEFT_UPPER_ARM);
    // Undefined section falls back to BIPED_LOCATION_SECTION[location].
    expect(effectiveSection(undefined, MechLocation.RIGHT_LEG)).toBe(
      SectionId.RIGHT_THIGH,
    );
    // A special leg resolves even when a different location hosts the seat.
    expect(
      effectiveSection(SectionId.LEFT_THIGH, MechLocation.FRONT_LEFT_LEG),
    ).toBe(SectionId.FRONT_LEFT_THIGH);
    expect(effectiveSection(undefined, MechLocation.CENTER_LEG)).toBe(
      SectionId.CENTER_THIGH,
    );
    expect(effectiveSection(undefined, MechLocation.LEFT_WING)).toBeUndefined();
  });

  it.each([
    [MechConfiguration.BIPED, 2],
    [MechConfiguration.TRIPOD, 3],
    [MechConfiguration.QUAD, 4],
    [MechConfiguration.QUADVEE, 4],
  ] as const)(
    'maps each %s leg to its own chain and keeps its siblings intact',
    (config, count) => {
      const tree = sectionTreeForConfiguration(config);
      expect(new Set(tree.map((n) => n.location))).toEqual(
        new Set(getLocationsForConfiguration(config)),
      );
      expect(new Set(tree.map((n) => n.id)).size).toBe(tree.length);
      const legs = legChainsForConfiguration(config);
      expect(legs).toHaveLength(count);
      for (const { location, thigh, shin, foot } of legs) {
        expect(effectiveSection(undefined, location)).toBe(thigh);
        expect(sectionParent(shin)).toBe(thigh);
        expect(sectionParent(foot)).toBe(shin);
        expect(sectionSubtree(thigh)).toEqual([thigh, shin, foot]);
        expect(resolveOmittedSections([foot, shin])).toEqual([shin, foot]);
        expect(omittedSectionsForLocations([location], config)).toEqual([
          thigh,
          shin,
          foot,
        ]);
        expect(effectiveSection(foot, location)).toBe(foot);
      }
    },
  );

  it.each([MechConfiguration.QUAD, MechConfiguration.QUADVEE])(
    'maps %s runner slots without inventing arms',
    (config) => {
      // MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, QuadMek.java:66-70,88-96,570-578.
      expect(omittedSectionsForLocations(['left_torso_rear'], config)).toEqual([
        SectionId.LEFT_TORSO,
      ]);
      expect(
        omittedSectionsForLocations(
          ['left_arm', 'front_left_leg', 'FLL'],
          config,
        ),
      ).toEqual([
        SectionId.FRONT_LEFT_THIGH,
        SectionId.FRONT_LEFT_SHIN,
        SectionId.FRONT_LEFT_FOOT,
      ]);
      expect(omittedSectionsForLocations(['right_leg'], config)).toEqual([
        SectionId.REAR_RIGHT_THIGH,
        SectionId.REAR_RIGHT_SHIN,
        SectionId.REAR_RIGHT_FOOT,
      ]);
      expect(
        omittedSectionsForLocations(
          ['center_leg', 'center_torso', 'constructor'],
          config,
        ),
      ).toEqual([]);
    },
  );

  it('keeps tripod center leg damage separate from torso and arm damage', () => {
    expect(
      omittedSectionsForLocations(['center_leg'], MechConfiguration.TRIPOD),
    ).toEqual([
      SectionId.CENTER_THIGH,
      SectionId.CENTER_SHIN,
      SectionId.CENTER_FOOT,
    ]);
    expect(
      omittedSectionsForLocations(['left_torso'], MechConfiguration.TRIPOD),
    ).toEqual(omittedSectionsForLocations(['left_torso']));
  });

  it('filters parts by omitted sections and preserves reference identity when nothing is removed', () => {
    const parts = [
      { id: 'torso', section: SectionId.CENTER_TORSO },
      { id: 'arm-u', section: SectionId.LEFT_UPPER_ARM },
      { id: 'arm-h', section: SectionId.LEFT_HAND },
      { id: 'untagged' },
    ];

    expect(omitSectionParts(parts, [])).toBe(parts);
    expect(omitSectionParts(parts, [SectionId.RIGHT_FOOT])).toBe(parts);

    const afterHandLoss = omitSectionParts(parts, [SectionId.LEFT_HAND]);
    expect(afterHandLoss).not.toBe(parts);
    expect(afterHandLoss.map((p) => p.id)).toEqual([
      'torso',
      'arm-u',
      'untagged',
    ]);

    const afterArmLoss = omitSectionParts(
      parts,
      omittedSectionsForLocations(['left_arm']),
    );
    expect(afterArmLoss.map((p) => p.id)).toEqual(['torso', 'untagged']);
  });
});
