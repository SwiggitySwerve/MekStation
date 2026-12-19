/**
 * Coverage, geometry-preservation, hardpoint-stamping, and location-loss
 * controls for section-tagged procedural miniatures.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IMiniatureMount } from '../loadout/types';

import { boardScale } from '../../battleMiniatures/boardScale';
import { proceduralHardpointTable } from '../../miniatureHierarchy/hardpointRegistry';
import { HardpointFacing } from '../../miniatureHierarchy/hardpoints';
import {
  BIPED_LOCATION_SECTION,
  SectionId,
  effectiveSection,
  omitSectionParts,
  omittedSectionsForLocations,
} from '../../miniatureHierarchy/sectionHierarchy';
import { buildWorkshopModel } from '../buildModel';
import { modelConfiguration, workshopRoster } from '../catalog';
import { buildEquippedModel, buildFittings } from '../loadout/equippedModel';
import { STUDY } from '../recipe';
import { buildSculpture } from '../sculpture/buildSculpture';
import { coreExceptionPartIds, tagSections } from '../sectionTags';

const bipeds = workshopRoster.filter(
  (recipe) => modelConfiguration(recipe.stance) === MechConfiguration.BIPED,
);
const validSections = new Set<string>(Object.values(SectionId));
const byId = (id: string) =>
  workshopRoster.find((recipe) => recipe.referenceId === id)!;

const mount = (
  instanceId: string,
  equipmentId: string,
  location: L,
  isRearMounted = false,
): IMiniatureMount => ({
  instanceId,
  equipmentId,
  name: equipmentId,
  location,
  isRearMounted,
});

const fullLoadout: readonly IMiniatureMount[] = [
  mount('hd-laser', 'small-laser', L.HEAD),
  mount('ct-laser', 'medium-laser', L.CENTER_TORSO),
  mount('ct-rear', 'small-laser', L.CENTER_TORSO, true),
  mount('lt-lrm', 'lrm-15', L.LEFT_TORSO),
  mount('lt-rear', 'medium-laser', L.LEFT_TORSO, true),
  mount('rt-ac', 'ac-10', L.RIGHT_TORSO),
  mount('la-ppc', 'ppc', L.LEFT_ARM),
  mount('ra-ppc', 'ppc', L.RIGHT_ARM),
  mount('ll-laser', 'medium-laser', L.LEFT_LEG),
  mount('rl-laser', 'medium-laser', L.RIGHT_LEG),
];

const armLegLoadout: readonly IMiniatureMount[] = [
  mount('la-gun', 'medium-laser', L.LEFT_ARM),
  mount('ra-gun', 'medium-laser', L.RIGHT_ARM),
  mount('ll-gun', 'small-laser', L.LEFT_LEG),
  mount('rl-gun', 'small-laser', L.RIGHT_LEG),
];

describe('sectionTags coverage across all biped recipes', () => {
  it('tags every part returned by buildSculpture with and without a loadout for every biped recipe', () => {
    const untagged: string[] = [];
    const coreExceptions: string[] = [];

    for (const recipe of bipeds) {
      const bare = buildSculpture(recipe);
      const equipped = buildSculpture(recipe, {
        detail: 1,
        equipment: fullLoadout,
      });
      for (const [mode, parts] of [
        ['bare', bare],
        ['equipped', equipped],
      ] as const) {
        for (const part of parts) {
          if (!part.section || !validSections.has(part.section)) {
            untagged.push(`${recipe.referenceId}[${mode}]:${part.id}`);
          }
        }
      }
      for (const id of coreExceptionPartIds(recipe.referenceId, bare)) {
        coreExceptions.push(`${recipe.referenceId}:${id}`);
      }
    }

    expect(untagged).toEqual([]);
    // Every biped torso core is accounted for explicitly under the core exception.
    expect(coreExceptions.length).toBeGreaterThan(0);
  });

  it('tags all detail=2 and detail=4 parts across studies and ordinary bipeds', () => {
    const samples = [
      STUDY.atlas,
      STUDY.marauder,
      STUDY.hunchback,
      STUDY.catapult,
      STUDY.warhammer,
      STUDY.kingCrab,
      'hussar-hsr-200-d',
      'spider-sdr-5v',
    ];
    const untagged: string[] = [];
    for (const id of samples) {
      const recipe = byId(id);
      for (const detail of [2, 4] as const) {
        const parts = buildEquippedModel(recipe, {
          detail,
          equipment: fullLoadout,
        });
        for (const part of parts) {
          if (!part.section || !validSections.has(part.section)) {
            untagged.push(`${id}[d=${detail}]:${part.id}`);
          }
        }
      }
    }
    expect(untagged).toEqual([]);
  });

  it('preserves geometry fields, order, and ids without modification', () => {
    const samples = [
      STUDY.marauder,
      STUDY.hunchback,
      STUDY.catapult,
      STUDY.warhammer,
      'hussar-hsr-200-d',
      'spider-sdr-5v',
    ];
    const geometryOf = (parts: ReturnType<typeof buildWorkshopModel>) =>
      parts.map(
        ({ id, material, group, center, size, bevel, pitch, roll, yaw }) => ({
          id,
          material,
          group,
          center,
          size,
          bevel,
          pitch,
          roll,
          yaw,
        }),
      );
    for (const id of samples) {
      const recipe = byId(id);
      const raw = buildWorkshopModel(recipe);
      const tagged = tagSections(recipe.referenceId, raw);
      expect(geometryOf(tagged)).toEqual(geometryOf(raw));
    }
  });
});

describe('location-loss control across all biped recipes', () => {
  it('removes at least one sculpture part for every non-CT location present and removes arm/leg fitted parts even on armless recipes', () => {
    const failures: string[] = [];
    const armlessIds = [
      'hussar-hsr-200-d',
      'spider-sdr-5v',
      'hollander-bzk-f3',
      'cicada-cda-2a',
    ];

    for (const recipe of bipeds) {
      const bare = buildSculpture(recipe, { detail: 1, equipment: [] });
      for (const [loc, combatLoc] of [
        [L.HEAD, 'head'],
        [L.LEFT_LEG, 'left_leg'],
        [L.RIGHT_LEG, 'right_leg'],
      ] as const) {
        const omitted = omittedSectionsForLocations([combatLoc]);
        if (omitSectionParts(bare, omitted).length >= bare.length) {
          failures.push(`${recipe.referenceId}:bare:${loc}`);
        }
      }
      if (recipe.arms[0] !== 'none') {
        const omitted = omittedSectionsForLocations(['left_arm']);
        if (omitSectionParts(bare, omitted).length >= bare.length) {
          failures.push(`${recipe.referenceId}:bare:LA`);
        }
      }
      if (recipe.arms[1] !== 'none') {
        const omitted = omittedSectionsForLocations(['right_arm']);
        if (omitSectionParts(bare, omitted).length >= bare.length) {
          failures.push(`${recipe.referenceId}:bare:RA`);
        }
      }
      if (recipe.arms[0] !== 'none' || recipe.shoulders[0] !== 'none') {
        const omitted = omittedSectionsForLocations(['left_torso']);
        if (omitSectionParts(bare, omitted).length >= bare.length) {
          failures.push(`${recipe.referenceId}:bare:LT`);
        }
      }
      if (recipe.arms[1] !== 'none' || recipe.shoulders[1] !== 'none') {
        const omitted = omittedSectionsForLocations(['right_torso']);
        if (omitSectionParts(bare, omitted).length >= bare.length) {
          failures.push(`${recipe.referenceId}:bare:RT`);
        }
      }

      const equipped = buildSculpture(recipe, {
        detail: 1,
        equipment: armLegLoadout,
      });
      for (const [combatLoc, instanceId] of [
        ['left_arm', 'la-gun'],
        ['right_arm', 'ra-gun'],
        ['left_leg', 'll-gun'],
        ['right_leg', 'rl-gun'],
      ] as const) {
        const fittedBefore = equipped.filter(
          (p) => p.mount?.instanceId === instanceId,
        );
        if (fittedBefore.length === 0) {
          failures.push(`${recipe.referenceId}:missing-fit:${instanceId}`);
          continue;
        }
        const remaining = omitSectionParts(
          equipped,
          omittedSectionsForLocations([combatLoc]),
        );
        const fittedAfter = remaining.filter(
          (p) => p.mount?.instanceId === instanceId,
        );
        if (fittedAfter.length !== 0) {
          failures.push(`${recipe.referenceId}:survived-fit:${combatLoc}`);
        }
      }
    }

    expect(failures).toEqual([]);
    // Explicitly confirm armless recipes were tested.
    for (const id of armlessIds) {
      expect(bipeds.some((r) => r.referenceId === id)).toBe(true);
    }
  });

  it('distal-location rule: arm pods on Catapult/Marauder/Locust and torso-hosted arm weapons on Hussar are removed on LA loss', () => {
    for (const id of [STUDY.catapult, STUDY.marauder, STUDY.locust]) {
      const bare = buildSculpture(byId(id), { detail: 1, equipment: [] });
      const leftPodParts = bare.filter((p) =>
        /^(pod-|forearm-|housing-).*-l$/.test(p.id),
      );
      expect(leftPodParts.length).toBeGreaterThan(0);
      const after = omitSectionParts(
        bare,
        omittedSectionsForLocations(['left_arm']),
      );
      expect(
        after.filter((p) => /^(pod-|forearm-|housing-).*-l$/.test(p.id)),
      ).toEqual([]);
    }

    const hussar = byId('hussar-hsr-200-d');
    const equipped = buildSculpture(hussar, {
      detail: 1,
      equipment: [mount('la-laser', 'medium-laser', L.LEFT_ARM)],
    });
    const laFitted = equipped.filter((p) => p.mount?.instanceId === 'la-laser');
    expect(laFitted.length).toBeGreaterThan(0);
    for (const part of laFitted) {
      expect(part.section).toBe(SectionId.LEFT_UPPER_ARM);
    }
    const after = omitSectionParts(
      equipped,
      omittedSectionsForLocations(['left_arm']),
    );
    expect(after.filter((p) => p.mount?.instanceId === 'la-laser')).toEqual([]);
  });
});

describe('fitted hardpoint stamping and boardScale preservation', () => {
  it('stamps hardpointId and effectiveSection on fitted parts and supports, and preserves both through boardScale', () => {
    const marauder = byId(STUDY.marauder);
    const table = proceduralHardpointTable(marauder.referenceId);
    const laFront = table.hardpoints.find(
      (h) => h.location === L.LEFT_ARM && h.facing === HardpointFacing.FRONT,
    )!;
    const rtFront = table.hardpoints.find(
      (h) => h.location === L.RIGHT_TORSO && h.facing === HardpointFacing.FRONT,
    )!;
    const ctRear = table.hardpoints.find(
      (h) => h.location === L.CENTER_TORSO && h.facing === HardpointFacing.REAR,
    )!;

    const fitted = buildFittings(marauder, {
      detail: 1,
      equipment: [
        mount('la-ppc', 'ppc', L.LEFT_ARM),
        mount('rt-ac5', 'ac-5', L.RIGHT_TORSO),
        mount('ct-rear-ml', 'medium-laser', L.CENTER_TORSO, true),
      ],
    });

    const laParts = fitted.filter((p) => p.mount?.instanceId === 'la-ppc');
    const rtParts = fitted.filter((p) => p.mount?.instanceId === 'rt-ac5');
    const ctRearParts = fitted.filter(
      (p) => p.mount?.instanceId === 'ct-rear-ml',
    );
    expect(laParts.length).toBeGreaterThan(0);
    expect(rtParts.some((p) => p.id.endsWith('/saddle'))).toBe(true);
    expect(ctRearParts.length).toBeGreaterThan(0);

    for (const p of laParts) {
      expect(p.hardpointId).toBe(laFront.id);
      expect(p.section).toBe(
        effectiveSection(SectionId.LEFT_FOREARM, L.LEFT_ARM),
      );
    }
    for (const p of rtParts) {
      expect(p.hardpointId).toBe(rtFront.id);
      expect(p.section).toBe(SectionId.RIGHT_TORSO);
    }
    for (const p of ctRearParts) {
      expect(p.hardpointId).toBe(ctRear.id);
      expect(p.section).toBe(SectionId.CENTER_TORSO);
    }

    // Atlas cast fitted parts also carry hardpointId and section.
    const atlas = byId(STUDY.atlas);
    const atlasTable = proceduralHardpointTable(atlas.referenceId);
    const atlasLa = atlasTable.hardpoints.find(
      (h) => h.location === L.LEFT_ARM && h.facing === HardpointFacing.FRONT,
    )!;
    const atlasEquipped = buildSculpture(atlas, {
      detail: 1,
      equipment: [mount('atlas-la', 'medium-laser', L.LEFT_ARM)],
    });
    const atlasLaParts = atlasEquipped.filter(
      (p) => p.mount?.instanceId === 'atlas-la',
    );
    expect(atlasLaParts.length).toBeGreaterThan(0);
    for (const p of atlasLaParts) {
      expect(p.hardpointId).toBe(atlasLa.id);
      expect(p.section).toBe(BIPED_LOCATION_SECTION[L.LEFT_ARM]);
    }

    // boardScale preserves section and hardpointId on every part.
    const scaled = boardScale(fitted, 75);
    expect(scaled.map((p) => [p.id, p.section, p.hardpointId])).toEqual(
      fitted.map((p) => [p.id, p.section, p.hardpointId]),
    );
  });
});
